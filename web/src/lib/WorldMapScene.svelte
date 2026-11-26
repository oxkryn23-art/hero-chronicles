<script lang="ts">
  /**
   * WorldMapScene.svelte — Svelte wrapper that boots the developer's tested,
   * self-contained Phaser 3.88 world-map scene (web/src/lib/world/Start.js,
   * copied verbatim — see that file's own header). The app runs Phaser only
   * inside Svelte wrappers (the VillageScene pattern); this is the same:
   * dynamic-import Phaser, WebGL probe + static-image fallback, mount a
   * Phaser.Game into a container.
   *
   * Start.js references a GLOBAL `Phaser` (e.g. `extends Phaser.Scene`), so
   * we set `globalThis.Phaser` BEFORE dynamically importing it.
   *
   * Start.js exposes a public `locked` Set + `applyLocked()` + `unlockRegion()`
   * + `checkUnlocks(ctx)` (its own rule-driven progression — see its own
   * UNLOCK_RULES). This wrapper drives the INITIAL `locked` set from the
   * outside (via the `progress.unlocked` prop — the server-persisted list of
   * already-unlocked region ids, from `account.unlockedRegions`) so Start.js
   * itself never needs to know about accounts/save layers; `api.checkUnlocks`
   * exposes the ongoing rule-check so the host can call it with fresh game
   * facts (player level, dungeon wins, ...) whenever the map is open.
   */
  import { onMount, untrack } from "svelte";
  import { DEV_SCENES } from "./devScenes";
  // plain data, NOT imported from Start.js itself — see worldRegions.js's own
  // header comment for why (Start.js is `class Start extends Phaser.Scene`
  // at module scope; importing it outside the guarded boot path below throws)
  import { REGIONS, PLAQUES, MAP_NATIVE_H, HOVER_LIT } from "./world/worldRegions.js";
  import { play as playAudio } from "./audio";
  import { loaderFraction } from "./loadingRing";
  import { registerTarget, tutTarget } from "./tutorial/targets";
  import { plaqueEntered, plaqueProbe, plaqueTargetId } from "./world/plaqueTargets";
  // What the map cannot be shown without, and what a boot that lost it should
  // do. Start.js's own create() guard uses the same helper — see mapAssets.ts
  // for why a missing texture is invisible to the scene itself.
  import { MAP_BACKDROP_FILE, bootOutcome, chooseMapFile, mapFile, mapSrcset, missingTextures } from "./world/mapAssets";
  import { setLoopMode } from "./villageLoop";
  // @ts-expect-error -- plain JS with no declarations, as Start.js
  import { attachMapControls } from "./world/mapControls.js";
  import { prepareMap, prepareStaticData, type PreparedMap } from "./world/mapPreload";
  import { nextIdle } from "./world/idleSteps";
  import { COMING_SOON, openRegions, open as notComingSoon, taggedSoon } from "./world/comingSoon";

  let {
    progress,
    flyInto,
    onEnter,
    onReady,
    onProgress,
    inert = false,
    hoverInfo = {},
    fill = false,
    awake = true,
    underWindow = false,
    rush = false,
    insets = { left: 0, top: 0, right: 0, bottom: 0 },
    onLost,
    closeUps = {},
    api = $bindable(),
  }: {
    progress: { unlocked: string[] };
    /** The regions a press flies the camera onto before `onEnter` (Start.js
     *  enterRegion): the ones whose own screen the host opens on the map, so
     *  the map behind it is the island close up. Back out with `api.flyHome()`. */
    flyInto: readonly string[];
    onEnter: (id: string) => void;
    /** Fires exactly once, either once the Phaser scene has fully booted
     *  (map + overlays + plaques + waves all built) OR once boot gives up
     *  and falls back to the static accessible map — either way, "there is
     *  something real to show now, stop covering this with a loading
     *  screen." Deliberately NOT tied to Start.js's own unlock-reveal
     *  animation (a region unlocking after a level-up/boss win) — that
     *  animation is meant to be SEEN by the player as a reveal moment, not
     *  hidden behind a loading screen; it only ever starts after this fires
     *  (checkUnlocks() runs off the `api` binding, which is set after this
     *  callback), so a caller gating a loading overlay on this never ends
     *  up hiding that cinematic. */
    onReady?: () => void;
    /** How far the boot is, 0..1, for the host's loading line: the engine
     *  booting, then the map's files by bytes (loaderFraction). Can step back
     *  on a reboot; the host keeps the highest. */
    onProgress?: (p: number) => void;
    inert?: boolean;
    /** A card shown beside a region's plaque while the pointer is on its island
     *  or plaque (Start.js `region:hover`): what is there, before any press. */
    hoverInfo?: Record<string, { title: string; kind: string; text: string; line: string; locked: boolean }>;
    /** The map as a layer of the village (MapLayer.svelte): the canvas fills it, the
     *  camera pans and zooms (mapControls.js), and the boot runs behind the
     *  running village (mapPreload.ts, Start.js create()). */
    fill?: boolean;
    /** `fill`: false puts the game's loop to sleep; the map stays booted. */
    awake?: boolean;
    /** `fill`: a window stands over the map: the rate the village keeps under one. */
    underWindow?: boolean;
    /** `fill`: someone is waiting for this boot: no waiting for idle time. */
    rush?: boolean;
    /** `fill`: the part of the layer the HUD leaves free: the camera's rest view covers it. */
    insets?: { left: number; top: number; right: number; bottom: number };
    /** `fill`: the map is not up (any more): a reboot, a lost WebGL context. */
    onLost?: () => void;
    /** `fill`: the regions whose host screen stands over the map close up, with each one's focus (Start.js closeUpView). */
    closeUps?: Record<string, number>;
    api?: any;
  } = $props();

  /** The region under the pointer, for its hover card. */
  let hoverId = $state<string | null>(null);
  /**
   * The COMING SOON tags (world/comingSoon.ts): on each closed region's plaque,
   * following the camera as the hover card does. A picture, never a target -
   * the island under it stays dark and locked, and a press on it is the
   * scene's locked answer.
   */
  const soonAt = $derived.by(() => {
    void viewTick;
    return COMING_SOON.filter(taggedSoon).map((id) => {
      const p = PLAQUES[id]!;
      const c = fill ? api?.controls?.project(p.cx, p.cy + p.h * 0.95) : null;
      return { id, x: c ? `${c.x}px` : `${p.cx * 100}%`, y: c ? `${c.y}px` : `${(p.cy + p.h * 0.95) * 100}%` };
    });
  });
  const hoverCard = $derived(hoverId ? hoverInfo[hoverId] ?? null : null);

  /** `fill`: as close as the wheel goes. */
  const MAP_FILL_MAX_ZOOM = 2;

  let gameRef: any = $state(null);
  /** Bumped by the camera, so the hover card follows the plaque it stands beside. */
  let viewTick = $state(0);
  const hoverAt = $derived.by(() => {
    void viewTick;
    const p = hoverId ? PLAQUES[hoverId] : null;
    const c = fill && p ? api?.controls?.project(p.cx, p.cy) : null;
    return c && p ? { x: c.x, y: c.y, w: p.w * c.scale } : null;
  });
  /** `fill`: the first frames are drawn hidden: textures on the GPU, shaders compiled. */
  const WARM_FRAMES = 3;
  let warming = $state(false);
  $effect(() => {
    const g = gameRef;
    if (!g || !fill || !ready || warming) return;
    setLoopMode(g.loop, !awake ? "sleep" : underWindow ? "throttle" : "full", true);
  });
  $effect(() => { if (fill && !ready) untrack(() => onLost?.()); });
  // the regions with a card light up, and HOVER_LIT; Adventure names the cards after the boot now
  const lit = () => new Set([...Object.keys(hoverInfo), ...HOVER_LIT]);
  $effect(() => {
    const sc = api?.scene;
    if (sc) sc.lightOnHover = lit();
  });
  $effect(() => {
    const sc = api?.scene;
    if (sc) sc.closeUps = closeUps;
  });
  // the live scene follows the list (a reboot on resize reads it at boot, below)
  $effect(() => {
    const ids = flyInto.filter(notComingSoon);
    const sc = api?.scene;
    if (sc) sc.flyInto = new Set(ids);
  });
  // disable the Phaser scene's input while an overlay covers the map (clicks go
  // to the overlay, not the map — the village `inert` pattern)
  $effect(() => {
    const g = gameRef;
    if (!g?.input) return;
    // covered: nothing is under the pointer any more, and Phaser will not say so
    if (inert) { hoverId = null; untrack(() => api)?.scene?.clearHover?.(); }
    g.input.enabled = !inert;
    try { if (g.canvas) g.canvas.style.pointerEvents = inert ? "none" : "auto"; } catch { /* noop */ }
  });

  /**
   * Where a boot that has not come up yet is. A change in it is the boot
   * moving: the scene's status, the files done, every byte that arrives and
   * a file going from download to decode. What a timeout says, too.
   */
  function bootPhase(g: any, s: any): string {
    if (!g?.isBooted) return "game not booted";
    if (!s) return "no scene";
    const load = s.load;
    const inflight: string[] = [];
    load?.inflight?.iterate?.((f: any) => { inflight.push(`${f.key} state ${f.state} ${f.bytesLoaded ?? 0} bytes`); });
    return `scene status ${s.sys?.settings?.status}, loader ${load?.totalComplete ?? "?"}/${load?.totalToLoad ?? "?"} files`
      + (inflight.length ? ` (${inflight.join(", ")})` : "");
  }

  /** The same boot as a fraction for the loading line: a tenth for the engine,
   *  the rest for the map's files by bytes. */
  function bootFraction(g: any, s: any): number {
    // Phaser's scene status: 3 LOADING, 4 CREATING. Before LOADING the loader
    // has queued nothing yet, and an empty loader reads as finished.
    const status = s?.sys?.settings?.status ?? 0;
    if (!g?.isBooted || status < 3) return 0.1;
    if (status > 3) return 0.95;
    return 0.1 + 0.85 * loaderFraction(s.load);
  }

  /**
   * A boot gives up after this long WITHOUT MOVING, not after this long. On a
   * busy page the map art alone (then 8.8 MB, decoded to 6656 x 3712) took longer
   * than 6 s to arrive; the wall-clock deadline killed a boot that was still
   * downloading it, and its retry started the download over (seen live on
   * 2026-10-11, three walks at 4x CPU throttle: `scene status 3, loader 2/3
   * files`, and the retry then took 25 s). A boot that is truly stuck still
   * fails in 6 s, and none takes longer than the cap, so the host's loading
   * cover always lifts.
   */
  const BOOT_STALL_MS = 6000;
  const BOOT_CAP_MS = 60000;

  /**
   * The error panel boots the map again by itself, after these waits (the
   * last one repeats). The tutorial's "Select Nelychbo." has nothing to point
   * at while the panel is up - no plaque, and its copy does not name Try
   * again - so the map must not wait for a press nothing leads to.
   */
  const AUTO_RETRY_MS = [3000, 6000, 12000, 20000];

  let container: HTMLDivElement | undefined = $state();
  let ready = $state(false);
  let failed = $state(false);
  /** The map art never arrived, and a silent retry did not fix it. */
  let assetsFailed = $state(false);
  /** Offered to the player by the error panel; assigned inside onMount. */
  let retryMap: () => void = () => {};

  onMount(() => {
    let game: any = null;
    let destroyed = false;
    let PhaserMod: any = null;
    let StartClass: any = null;
    let bootGen = 0;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    let cleanupRO: (() => void) | null = null;
    /** Consecutive boots that came up without the map art (see mapAssets.ts). */
    let mapAttempt = 0;
    /** The error panel's own retries since the last good boot (AUTO_RETRY_MS). */
    let autoRetries = 0;
    let autoRetryTimer: ReturnType<typeof setTimeout> | null = null;
    /** The container's size the current game was booted at. */
    let bootedSize = "";
    /** A context lost is a reboot; one lost over and over is the static map. */
    let contextRebootsLeft = 3;

    /** The game goes. A sleeping loop has to wake for it: destroy() only flags
     *  the game and the next step does the work (VillageScene does the same). */
    function endGame() {
      const g = game;
      game = null;
      ready = false;
      if (fill) { try { api?.controls?.off(); } catch { /* noop */ } api = null; }
      try { g?.loop?.wake(); g?.destroy(true); } catch { /* noop */ }
    }

    // Tutorial targets, one per region plaque (`map-<id>`, world/plaqueTargets.ts).
    // Registered once for the component and resolved against whatever game is
    // CURRENT, because a resize destroys the game and boots a new one. A
    // plaque is a target only while a press on it would act — not locked, the
    // scene's input on, the camera at rest — and its step ends on the scene's
    // own `region:enter` (below), not on a press the coach saw.
    const offTargets = REGIONS.map((r: { id: string }) =>
      registerTarget(plaqueTargetId(r.id), () => {
        const sc = ready && game ? game.scene?.getScene?.("Start") : null;
        return sc ? plaqueProbe(game, sc, r.id) : null;
      }),
    );

    // Start.js lays out the map/masks/camera bounds ONCE in create(), from
    // whatever this.scale.width/height are AT THAT MOMENT — it has no resize
    // handler of its own. A live container-size change AFTER boot (window
    // resize, dragging to another monitor, orientation flip, toggling F11)
    // would otherwise leave the map positioned/sized for the OLD dimensions
    // even though the canvas itself grows/shrinks (confirmed live: the map
    // stayed pinned to its original small size in the corner of a much
    // bigger canvas after a resize). Reproducing Start.js's own layout math
    // outside the file would mean rewriting it — explicitly not allowed —
    // so instead this fully destroys and reboots the Phaser.Game on a
    // (debounced) size change, which re-runs create() at the new size
    // untouched. `bootGen` guards against two boots racing if a resize
    // fires again while one is still in flight.
    async function boot() {
      const myGen = ++bootGen;
      if (destroyed || !container) return;
      assetsFailed = false; // a boot that is under way is not a boot that failed

      const probe = document.createElement("canvas");
      const gl = (probe.getContext("webgl") || probe.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      if (!gl) {
        console.warn("[worldmap] no WebGL context — static fallback");
        failed = true;
        onReady?.(); // the fallback renders synchronously — nothing more to wait for
        return;
      }
      gl.getExtension("WEBGL_lose_context")?.loseContext();

      if (!PhaserMod) {
        PhaserMod = (await import("phaser")).default;
        // Start.js references a global Phaser at class-eval time → set it first
        (globalThis as any).Phaser = PhaserMod;
      }
      if (!StartClass) {
        StartClass = (await import("./world/Start.js")).Start;
      }
      // which copy of the map art this screen and browser get (mapAssets.ts);
      // decided once, so a resize reboot reloads the same file
      await chooseMapFile();
      if (destroyed || myGen !== bootGen || !container) return;

      // Behind the village: the map's files and pixels off the main thread
      // first, then one idle moment for the engine's own start.
      let prepared: PreparedMap | null = null;
      if (fill) {
        prepared = await prepareMap();
        if (destroyed || myGen !== bootGen || !container) return;
        if (!rush) await nextIdle();
        if (destroyed || myGen !== bootGen || !container) return;
      } else {
        // A screen of its own, under Adventure's cover: the pixel work off the main thread all the same.
        StartClass.staticData = await prepareStaticData();
        if (destroyed || myGen !== bootGen || !container) return;
      }
      StartClass.prepared = prepared;
      StartClass.rush = () => rush;

      // Wait for the container to have real, non-zero dimensions before booting.
      // Booting into a 0×0 parent makes Phaser measure default 800×600 (or a
      // fallback) → the "small box bottom-right" bug. (Poll cheaply; the layout
      // usually settles within a frame or two.)
      await new Promise<void>((res) => {
        const t0 = Date.now();
        const tick = () => {
          if (destroyed || myGen !== bootGen) return res();
          if ((container?.clientWidth ?? 0) > 0 && (container?.clientHeight ?? 0) > 0) return res();
          if (Date.now() - t0 > 4000) return res();
          setTimeout(tick, 30);
        };
        tick();
      });
      if (destroyed || myGen !== bootGen || !container) return;

      // Region-plaque labels are Cinzel Black (fontStyle '900'). Phaser
      // rasterizes a Text object's canvas bitmap using whatever font is
      // ACTUALLY available in the browser at that instant — if the webfont
      // (index.html's /fonts/fonts.css <link>) hasn't finished loading yet, the
      // browser silently substitutes the CSS fallback (Georgia) for that
      // one render, and Phaser never re-rasterizes it later even once the
      // real font arrives (no repaint-on-font-load hook wired up). That
      // produces exactly the reported symptom — visibly different glyph
      // shapes/metrics between labels, incl. a shifted final letter, is the
      // classic tell of a fallback-font render. Block on the Font Loading
      // API for the EXACT weight+family used, plus the broader `.ready`
      // (covers any other pending font on the page), BEFORE Start.js's
      // create() (and its buildPlaques()) ever runs, so every label is
      // guaranteed to rasterize with the real font from its first paint.
      if (typeof document !== "undefined" && (document as any).fonts) {
        try {
          await (document as any).fonts.load("900 32px Cinzel");
          await (document as any).fonts.ready;
        } catch { /* noop — Font Loading API not supported; falls back to whatever's cached */ }
        // Developer-requested diagnostic — logged right before any Text is
        // created (Start.js's create() runs synchronously once the Game
        // below is constructed).
        console.log(
          "[worldmap] Cinzel ready?",
          "700:", (document as any).fonts.check("700 100px Cinzel"),
          "900 (actual weight used):", (document as any).fonts.check("900 100px Cinzel"),
        );
      }

      const Phaser = PhaserMod;
      // NOTE: a `resolution:` key used to sit in this config, with a long
      // comment claiming it fixed a DPR-related whole-canvas blur. It did
      // nothing — `resolution` is NOT a Phaser 3.88 game-config key at all
      // (it does not appear anywhere in phaser/src/core/Config.js; it was a
      // Phaser 2 / early-3 idea that was removed). Dropped rather than left
      // in place looking load-bearing. Per-Text sharpness is handled by
      // PLAQUE_TEXT_RESOLUTION in Start.js, which IS a real TextStyle option.
      StartClass.freeCamera = fill;
      bootedSize = `${container.clientWidth}x${container.clientHeight}`;
      const newGame = new Phaser.Game({
        type: Phaser.AUTO,
        parent: container,
        transparent: true,
        banner: false,
        // The HUD stands over this canvas while it is live, and a press or a
        // release on a panel must not count as one on the map: Phaser's window
        // listeners take any of them for a press at that point of the canvas.
        // No AudioContext either: it is a third of the engine's start (~30 ms of the
        // longest task behind the village), and this scene plays nothing through Phaser.
        ...(fill ? { input: { windowEvents: false }, audio: { noAudio: true } } : {}),
        // `render` and `fps` are left at Phaser's defaults — antialias on,
        // roundPixels off, no fps limit — which is what the removed HIGH
        // preset set (see settingsStore.ts for why there is no setting).
        scale: {
          mode: Phaser.Scale.RESIZE,
          parent: container,
          width: "100%",
          height: "100%",
          autoCenter: Phaser.Scale.NO_CENTER,
        },
        scene: [StartClass],
      });
      game = newGame;
      gameRef = game; // for the inert $effect

      // The SceneManager boots asynchronously; poll for the created scene instead
      // of calling scene.add() synchronously (returns null before boot).
      // Start.js's own scene key is 'Start' (super('Start')).
      const scene: any = await new Promise((resolve, reject) => {
        const t0 = Date.now();
        let phase = "", moved = t0;
        const tick = () => {
          if (destroyed || myGen !== bootGen) return reject(new Error("superseded"));
          const s = newGame?.scene?.getScene?.("Start");
          if (s && s.sys?.isActive?.()) {
            console.log(`[worldmap] scene up in ${Date.now() - t0} ms`);
            return resolve(s);
          }
          onProgress?.(bootFraction(newGame, s));
          const now = Date.now(), at = bootPhase(newGame, s);
          if (at !== phase) { phase = at; moved = now; }
          if (now - moved > BOOT_STALL_MS || now - t0 > BOOT_CAP_MS) {
            return reject(new Error(`scene boot timeout after ${now - t0} ms (${at})`));
          }
          setTimeout(tick, 40);
        };
        tick();
      }).catch((e) => { if (String(e?.message) !== "superseded") throw e; return null; });
      if (destroyed || myGen !== bootGen || !scene) return;

      // Its steps need no frames, and the village wants every one going.
      if (scene.built) {
        setLoopMode(newGame.loop, "sleep", true);
        await scene.built;
        if (destroyed || myGen !== bootGen) return;
      }

      // A scene whose map texture never loaded boots, builds every one of its
      // objects and reports nothing wrong (mapAssets.ts explains why), so the
      // textures have to be checked by hand before this counts as ready. The
      // first miss is retried silently — the map already destroys and reboots
      // itself on every resize, so this is machinery that runs anyway — and a
      // second one goes on screen instead of leaving a black rectangle.
      const missing = missingTextures((key: string) => scene.textures.exists(key));
      const outcome = bootOutcome(missing, ++mapAttempt);
      if (outcome !== "ok") {
        endGame();
        if (outcome === "retry") {
          console.warn("[worldmap] map art missing after boot — retrying once:", missing.join(", "));
          return boot();
        }
        console.error("[worldmap] map art still missing after a retry:", missing.join(", "));
        assetsFailed = true;
        onReady?.(); // never leave the host's loading cover up over an error
        const wait = AUTO_RETRY_MS[Math.min(autoRetries++, AUTO_RETRY_MS.length - 1)];
        autoRetryTimer = setTimeout(() => {
          autoRetryTimer = null;
          if (!destroyed && assetsFailed) retryMap();
        }, wait);
        return;
      }
      mapAttempt = 0; // a good boot restores the budget for the next one
      autoRetries = 0;

      scene.events.on("region:enter", (id: string) => {
        onEnter?.(id);
        // after the host has opened the region's screen, and it is on show (Start.js `landing`)
        if (scene.landing) void scene.landing.then(() => plaqueEntered(id));
        else plaqueEntered(id);
      });
      // A tap on an island that is still locked (ui.error's own cooldown keeps
      // a burst of taps to a few sounds, never a stack).
      scene.events.on("region:locked", () => playAudio("ui.error"));
      scene.events.on("region:hover", (id: string) => { if (!inert) hoverId = id; });
      scene.events.on("region:hout", (id: string) => { if (hoverId === id) hoverId = null; });

      // Start.js's OWN create() already starts every region locked. Drive the
      // initial state from the server-persisted `progress.unlocked` (account
      // .unlockedRegions) instead: everything NOT in that list stays locked,
      // no animation — this just reflects what was already unlocked in a
      // prior session. `checkUnlocks` (below) handles freshly-qualifying
      // regions WITH the reveal animation.
      if (progress) {
        // A coming-soon region stays dark even on a save that unlocked it
        // before it was closed (world/comingSoon.ts).
        const unlocked = new Set(openRegions(progress.unlocked ?? []));
        for (const id of unlocked) scene.locked.delete(id);
        scene.applyLocked();
      }
      scene.flyInto = new Set(flyInto.filter(notComingSoon));
      scene.closeUps = closeUps;
      scene.lightOnHover = lit();

      let controls: any = null;
      if (fill) {
        // the camera's rest view has to exist before the first frame is drawn
        controls = attachMapControls(scene, newGame.canvas, { insets: () => insets, maxZoom: MAP_FILL_MAX_ZOOM });
        scene.events.on("view:changed", () => { viewTick++; });
        warming = true;
        setLoopMode(newGame.loop, "full", true);
        let frames = 0;
        const warm = () => {
          if (++frames < WARM_FRAMES) return;
          newGame.events.off("postrender", warm);
          warming = false;
        };
        newGame.events.on("postrender", warm);
        // A lost context leaves the loop running and nothing redrawn, and on a
        // sleeping map nothing would ever say so. As the village does: a fresh
        // game (and a context with it). Ending a game loses its own: not this.
        newGame.canvas.addEventListener("webglcontextlost", (e: Event) => {
          e.preventDefault();
          if (destroyed || game !== newGame) return;
          console.error("[worldmap] WebGL context LOST - rebooting the map");
          ready = false;
          if (contextRebootsLeft-- <= 0) {
            endGame();
            failed = true;
            onReady?.();
            return;
          }
          setTimeout(() => {
            if (destroyed || game !== newGame) return;
            endGame();
            bootOrFallBack("context lost");
          }, 150);
        });
      }

      ready = true;
      onReady?.();

      // public API for the parent: drive Start.js's own public surface
      // (locked Set / applyLocked / unlockRegion / checkUnlocks) — never
      // re-implemented.
      api = {
        setLocked: (ids: string[]) => { scene.locked = new Set(ids); scene.applyLocked(); },
        unlockRegion: (id: string) => scene.unlockRegion(id),
        checkUnlocks: (ctx: Record<string, unknown>) => scene.checkUnlocks(ctx),
        flyHome: () => scene.flyHome(),
        controls,
        scene,
        game: newGame,
      };
      if (DEV_SCENES) (window as any).__worldmap = api; // debug handle, not in a release build
    }

    /**
     * Every boot goes through here, the resize reboot included - and the
     * reboot is the one that counts: the observer below fires once as soon as
     * it observes, so the first boot is superseded ~200 ms in. It used to log
     * a failure and nothing else, so a scene that took longer than its 6 s to
     * come up left "Loading adventure…" over the map for good (found live on
     * 2026-10-04: the first map open after a page reload, three SwiftShader
     * browsers at once, 3 of 3 walks). A slow boot gets one more go, then the
     * static fallback, never the cover.
     */
    let bootFailures = 0;
    function bootOrFallBack(label: string) {
      const gen = bootGen + 1; // the generation boot() is about to take
      boot().then(
        () => { bootFailures = 0; },
        (e) => {
          // a newer boot owns the map now: its game is not this one's to destroy
          if (destroyed || gen !== bootGen) return;
          console.error(`[worldmap] ${label} failed`, e);
          // the game whose scene never came up is still alive: not two at once
          endGame();
          if (++bootFailures <= 1) return bootOrFallBack(`${label} (again)`);
          failed = true;
          onReady?.();
        },
      );
    }

    bootOrFallBack("boot");

    // The error panel's "Try again", pressed or run by the panel itself
    // (AUTO_RETRY_MS): a fresh retry budget and a clean boot, through the
    // same destroy+reboot path the ResizeObserver below uses.
    retryMap = () => {
      if (destroyed) return;
      if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = null; }
      if (autoRetryTimer) { clearTimeout(autoRetryTimer); autoRetryTimer = null; }
      mapAttempt = 0;
      bootFailures = 0;
      endGame();
      bootOrFallBack("retry");
    };

    // debounced full reboot on container-size change (see boot()'s own
    // comment for why a simple setGameSize() isn't enough here)
    const ro = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          // The observer's first report is the size the game was booted at. On the
          // map behind the village a reboot for it is a second boot for nothing.
          if (fill) {
            const size = `${container?.clientWidth}x${container?.clientHeight}`;
            const first = !bootedSize;
            if (size === bootedSize) return;
            bootedSize = size;
            if (first) return;
          }
          if (resizeTimer) clearTimeout(resizeTimer);
          resizeTimer = setTimeout(() => {
            if (destroyed) return;
            endGame();
            // NOT reset here: destroying the game and swapping the panel in is
            // itself enough to make this observer fire, and each reset handed
            // out another silent retry (three create()s for a budget of one,
            // measured). A good boot clears it, and so does "Try again".
            bootOrFallBack("reboot");
          }, 200);
        })
      : null;
    if (container) ro?.observe(container);
    cleanupRO = () => { ro?.disconnect(); if (resizeTimer) clearTimeout(resizeTimer); };

    return () => {
      destroyed = true;
      bootGen++; // invalidate any in-flight boot
      if (autoRetryTimer) clearTimeout(autoRetryTimer);
      for (const off of offTargets) off();
      try { cleanupRO?.(); } catch { /* noop */ }
      endGame();
      delete (window as any).__worldmap;
    };
  });
</script>

<!-- blurred full-bleed map behind everything: fills any letterbox edge with a
     soft continuation instead of flat black (Start.js's own camera is
     cover-fit so this is mostly a safety net, e.g. while WebGL boots) -->
<div class="wmbackdrop" class:fill style="background-image: url({MAP_BACKDROP_FILE})"></div>
<div class="worldmapwrap" bind:this={container} class:ready class:fill style:--ins-l="{insets.left}px" style:--ins-t="{insets.top}px">
  {#if hoverCard && hoverId && PLAQUES[hoverId] && !failed}
    {@const p = PLAQUES[hoverId]}
    <!-- beside the plaque, toward the map's middle; a picture, never a target -->
    <div class="wmcard" class:left={p.cx > 0.6} style:--px={hoverAt ? `${hoverAt.x}px` : `${p.cx * 100}%`} style:--py={hoverAt ? `${hoverAt.y}px` : `${p.cy * 100}%`} style:--pw={hoverAt ? `${hoverAt.w}px` : `${p.w * 100}%`} aria-hidden="true">
      <b>{hoverCard.title}</b><span class="wmkind">{hoverCard.kind}</span>
      <span class="wmtext">{hoverCard.text}</span>
      <span class="wmline" class:lock={hoverCard.locked}>{#if hoverCard.locked}<img src="/ui/icons/padlock.png" alt="" />{/if}{hoverCard.line}</span>
    </div>
  {/if}
  {#if ready && !failed}
    {#each soonAt as s (s.id)}
      <div class="wmsoon" data-soon={s.id} style:--px={s.x} style:--py={s.y} aria-hidden="true">COMING SOON</div>
    {/each}
  {/if}
  {#if failed}
    {#each soonAt as s (s.id)}
      <div class="wmsoon onstatic" data-soon={s.id} style:--px={s.x} style:--py={s.y} aria-hidden="true">COMING SOON</div>
    {/each}
  {/if}
  {#if assetsFailed}
    <!-- The art never arrived and a silent retry did not fix it. All this adds
         is a sentence and a button: no static-map-plus-region-buttons stand-in,
         which reads as unfinished and is only half a map anyway. The point is
         that the blank area stops being SILENT, not that something is put in
         the map's place. -->
    <div class="wmerror" role="alert">
      <p class="wmerrtitle">Something went wrong</p>
      <p class="wmerrbody">We are currently investigating the issue.</p>
      <button class="wmretry" onclick={retryMap}>Try again</button>
    </div>
  {/if}
  {#if failed}
    <!-- the static map, for no WebGL or a scene that missed its boot
         deadline: each region's name drawn ON its baked plaque, at the
         scene's own position, size and ink (worldRegions.js PLAQUES), the
         plaque itself the button. Mirrors the scene: OPEN -> enter, a locked
         one does nothing. Each is its region's tutorial target, as the
         scene's plaque is (ready while open), and an enter reports to the
         tutorial as the scene's `region:enter` does: without both, "Select
         Nelychbo" had no pointer and could never end on this map. -->
    <div class="fbbox" class:fill>
    <picture>
      <source type="image/avif" srcset={mapSrcset("avif")} sizes="100vw" />
      <source type="image/webp" srcset={mapSrcset("webp")} sizes="100vw" />
      <img class="fallback" src={mapFile(4096, "jpg")} srcset={mapSrcset("jpg")} sizes="100vw" alt="World map" />
    </picture>
    {#each REGIONS as r (r.id)}
      {@const locked = !openRegions(progress?.unlocked ?? []).includes(r.id)}
      {@const p = PLAQUES[r.id]}
      <button
        class="fbregion" class:locked
        style="left:{p.cx * 100}%; top:{p.cy * 100}%; width:{p.w * 130}%; height:{p.h * 180}%; font-size:{(p.fontPx / MAP_NATIVE_H) * 100}cqh"
        aria-label={r.name}
        disabled={locked}
        use:tutTarget={{ id: plaqueTargetId(r.id), ready: !locked }}
        onclick={() => { onEnter?.(r.id); plaqueEntered(r.id); }}
      ><span>{r.name}</span></button>
    {/each}
    </div>
  {/if}
</div>

<style>
  .wmbackdrop {
    position: absolute;
    inset: 0;
    z-index: 0;
    background: #05070d center/cover no-repeat; /* the image: MAP_BACKDROP_FILE, inline */
    filter: blur(26px) brightness(0.5);
  }
  /* Past the map's own edge when it is pulled over it (mapControls.js): the blur's
     own soft border stays outside the window. */
  .wmbackdrop.fill { inset: -60px; filter: blur(26px) brightness(0.42) saturate(0.9); }
  /* CONTAIN-fit at the map's own exact pixel aspect ratio (the master is
     6656×3712), centered — same technique the old pre-Phaser DOM map used.
     Start.js itself always COVER-fits (Math.max) whatever container it's
     given, with no resize-aware re-layout of its own (untouched — see
     boot()'s comment) — outside real OS fullscreen the browser window's own
     aspect essentially never matches the map's, so leaving `.worldmapwrap`
     at 100% viewport made Start.js's cover-fit crop the sides. Locking this
     container to the map's own ratio makes cover-fit and contain-fit the
     SAME thing (zero crop, by construction) without touching Start.js's
     math; whatever margin this leaves outside the box shows `.wmbackdrop`'s
     full-bleed blurred copy behind it, exactly like the old map's behavior. */
  .worldmapwrap {
    position: absolute;
    left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: min(100vw, calc(100dvh * (6656 / 3712)));
    height: min(100dvh, calc(100vw / (6656 / 3712)));
    overflow: hidden;
    background: transparent; /* blurred backdrop shows through the letterbox edges */
    z-index: 1;
  }
  /* The layer of the village: the canvas fills it, and the camera does the rest. */
  .worldmapwrap.fill { left: 0; top: 0; transform: none; width: 100%; height: 100%; }
  /* The static map has no camera: its box covers the free area, as the camera's
     rest view does. Everywhere else the plaques go by the wrap's own box. */
  .fbbox { display: contents; }
  .fbbox.fill {
    display: block; position: absolute; container-type: size;
    left: calc(var(--ins-l) + (100cqw - var(--ins-l)) / 2); top: calc(var(--ins-t) + (100cqh - var(--ins-t)) / 2); translate: -50% -50%;
    width: max(100cqw - var(--ins-l), (100cqh - var(--ins-t)) * (6656 / 3712)); aspect-ratio: 6656 / 3712;
  }
  .fallback {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* Phaser canvas fills the wrap; Scale.RESIZE sizes the drawing buffer */
  .worldmapwrap :global(canvas) {
    display: block;
    width: 100% !important;
    height: 100% !important;
  }
  /* the static map's plaque buttons: the hit area the scene gives a plaque
     (1.3 x its width, 1.8 x its height), nothing drawn but the name, in the
     scene's own label style (Start.js buildPlaques: Cinzel 900, the unlocked
     ink, the cream halo) */
  .worldmapwrap { container-type: size; }
  .fbregion {
    position: absolute;
    margin: 0; padding: 0;
    translate: -50% -50%;
    display: flex; align-items: center; justify-content: center;
    background: transparent; border: none; border-radius: 0; box-shadow: none;
    font-family: Cinzel, Georgia, serif; font-weight: 900;
    color: #14100a;
    text-shadow: 0 0 0.18em #fbeecb;
    line-height: 1;
    cursor: var(--cursor-pointer);
    white-space: nowrap;
  }
  .fbregion.locked { cursor: var(--cursor); }

  /* COMING SOON on a closed region's plaque (world/comingSoon.ts): the kit's
     own glass, line and heading ink - a label, not a button, and no icon. */
  .wmsoon {
    position: absolute; z-index: 2; pointer-events: none; box-sizing: border-box;
    left: var(--px); top: var(--py); translate: -50% 0;
    padding: 0.35em 0.9em 0.3em; border-radius: 4px; white-space: nowrap;
    background: var(--ob-glass, rgba(6, 13, 27, 0.94)); border: 1px solid var(--ob-line2, rgba(220, 232, 255, 0.42));
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.6);
    font: 700 clamp(10px, 1.35cqh, 15px)/1 Cinzel, Georgia, serif; letter-spacing: 0.14em;
    color: var(--ob-head, #f0d595);
  }
  .wmsoon.onstatic { z-index: 4; }

  /* the hover card: right of the plaque (left of one on the map's right side), its top at the plaque's */
  .wmcard {
    position: absolute; z-index: 3; pointer-events: none; box-sizing: border-box;
    left: calc(var(--px) + var(--pw) * 0.75 + 12px); top: var(--py); translate: 0 -50%;
    width: clamp(230px, 22cqw, 380px); padding: 14px 18px 16px; border-radius: 8px;
    background: linear-gradient(180deg, rgba(14, 24, 52, 0.97), rgba(6, 12, 30, 0.97)); border: 1px solid #b8873a;
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.75); display: flex; flex-direction: column;
    font: 500 clamp(12px, 1.5cqh, 16px)/1.5 Manrope, sans-serif; color: #d8d2c4;
    animation: wmcardin 0.14s ease-out both;
  }
  .wmcard.left { left: auto; right: calc(100% - var(--px) + var(--pw) * 0.75 + 12px); }
  @keyframes wmcardin { from { opacity: 0; translate: 0 calc(-50% + 6px); } }
  .wmcard b { font: 800 clamp(16px, 2.2cqh, 24px) Cinzel, serif; letter-spacing: 0.08em; color: #ffe2a0; }
  .wmkind { margin: 2px 0 8px; font: 800 clamp(10px, 1.2cqh, 13px) Manrope, sans-serif; letter-spacing: 0.14em; color: #e3bd6e; }
  .wmline { margin-top: 10px; display: flex; align-items: center; gap: 6px; font-weight: 700; color: #f3ead6; }
  .wmline.lock { color: #d6b06c; }
  .wmline img { width: 1.3em; height: 1.3em; object-fit: contain; }

  /* Centred on the empty area it is explaining — there is nothing else in the
     wrap to sit above or below. Onyx & Gold tokens from app.css, so this reads
     as the same surface as every other panel in the game rather than a
     one-off error style. */
  .wmerror {
    position: absolute;
    left: 50%; top: 50%;
    transform: translate(-50%, -50%);
    z-index: 2;
    max-width: min(520px, 86%);
    padding: 22px 32px 24px;
    border-radius: 12px;
    text-align: center;
    background: var(--panel-grad);
    border: 1px solid var(--border);
    box-shadow: 0 10px 34px rgba(0, 0, 0, 0.6);
  }
  .wmerrtitle {
    margin: 0 0 6px;
    font-family: Cinzel, Georgia, serif;
    font-weight: 700;
    font-size: 20px;
    letter-spacing: 0.3px;
    color: var(--gold);
  }
  .wmerrbody {
    margin: 0 0 16px;
    font-size: 13.5px;
    line-height: 1.5;
    color: var(--muted);
  }
  .wmretry {
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 0.2px;
    color: var(--gold-ink);
    background: var(--gold-fill);
    border: 1px solid rgba(255, 238, 190, 0.7);
    border-radius: 8px;
    padding: 8px 22px;
    cursor: var(--cursor-pointer);
  }
  .wmretry:hover { filter: brightness(1.08); }
</style>
