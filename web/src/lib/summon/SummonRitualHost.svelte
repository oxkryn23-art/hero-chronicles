<script lang="ts">
  /**
   * The Phaser host for the summon ritual — the thin wrapper the scene runs
   * inside, and the ONLY place that knows about the game.
   *
   * WHY A WRAPPER AND NOT EDITS IN THE SCENE. SummonRitualScene.js arrived
   * finished and approved; its timings, volumes, tweens and call order are not
   * ours to touch. Everything the game needs to say to it — which scroll, which
   * rarity, whose art, and "the ritual is over" — is said from out here through
   * its own public surface (`scrollType`, `runSummon`, the `hero` texture key,
   * and the `ritual-complete` event). The scene's own demo UI is simply never
   * called; see its create().
   *
   * THE ONE BEHAVIOUR THAT IS NOT THE SAME AS THE OLD HOST, and it is not a
   * choice this file could avoid: the previous scene could `beginPull()` before
   * the server had answered and take `setResult()` later, so the platform
   * reacted on the click. This scene cannot — `runSummon(rarity)` builds the
   * whole timeline from `SUMMON_FX[rarity].charge` at the first frame, so the
   * rarity has to be known before it starts. So the ritual begins when the
   * result lands, not when the button is pressed. On a local server that is
   * imperceptible; on a slow one it is a pause between the click and the
   * platform waking up. Flagged for the developer rather than papered over.
   */
  import { onDestroy } from "svelte";
  import { withRetry } from "../retry";
  import { DEV_SCENES } from "../devScenes";
  import { installBitmapImages, useBitmapImages } from "../phaserBitmaps";
  import type { Rarity } from "../api";
  import { frameStallDetector } from "./ritualWatchdog";
  import { blankHeroTexture, loadHeroTexture } from "./heroArt";
  import { platformTopInBox } from "./pityBar";

  let {
    rarity = null,
    heroArtUrl = null,
    pullRequest = null,
    resetSeq = 0,
    playing,
    onDone = () => {},
    inset = null,
    onPlatformTop,
  }: {
    /** null until the server's pull result lands. */
    rarity?: Rarity | null;
    /** The summoned hero's front art, once known. */
    heroArtUrl?: string | null;
    /** Bump `seq` (with the scroll of the moment) to arm a new pull. */
    pullRequest?: { seq: number; scrollType: "basic" | "premium" } | null;
    /** Bump to settle the platform back to idle. */
    resetSeq?: number;
    /**
     * The screen is still waiting on the ritual. False once it has handed the
     * result over by ANY route - including its own safety timer, which this
     * host never hears about. Required, not defaulted: it is the only thing
     * that lets go of the screen's input after that timer (see the markup).
     */
    playing: boolean;
    /** Fires once the ritual is over — naturally, or skipped. */
    onDone?: () => void;
    /**
     * The box the ritual plays in, as a CSS `inset` - the PC layout's window
     * (Summon.svelte `pc`). Null is the whole screen, as it always was. The
     * scene is the same either way: ENVELOP covers whatever box it is given.
     */
    inset?: string | null;
    /**
     * Where the platform's top edge is drawn, in this box's own CSS px - each
     * time the box or the canvas changes size. The screen stands its pity bar
     * above it (summon/pityBar.ts). Required: it is the bar's only source, and
     * a missing wiring would leave the bar under the header with nothing said.
     */
    onPlatformTop: (px: number) => void;
  } = $props();

  let container: HTMLDivElement;
  let game: any = null;
  /**
   * `scene`, `armed` and `webglOk` are STATE, and the ritual stops dead
   * without that.
   *
   * The effect that fires a pull is guarded on all three, but it can only
   * re-run for something it is subscribed to, and Svelte subscribes to what an
   * effect READS from state. As plain `let`s they were read and never
   * subscribed: a pull whose rarity landed BEFORE `game.events.once("ready")`
   * had assigned `scene` found the guard false, and the later assignment
   * re-ran nothing. Nothing then called `fire`, so nothing ever emitted
   * `ritual-complete`, so `onDone` never fired and Summon.svelte's `animActive`
   * stayed true for good: the ten scrolls were spent on the server, the result
   * window never opened, and every summon button stayed disabled.
   *
   * It is a boot race, so it only bites when the scene is still coming up —
   * a first visit on a cold cache, which is exactly when a new account walks
   * the tutorial into it (and the tutorial's own step is `quiet`, so the coach
   * says nothing at all while it happens).
   *
   * `$state.raw` for `scene`, not `$state`: it holds a live Phaser scene, and
   * a deep proxy around that is not something to hand to a renderer.
   */
  let scene: any = $state.raw(null);
  let armed: { seq: number; scrollType: "basic" | "premium" } | null = $state.raw(null);
  let lastSeq = 0;
  let lastReset = 0;
  let running = $state(false);
  /** false when the browser has no WebGL — then there is no ritual at all and
   *  a pull has to complete on its own, exactly as the previous host did. */
  let webglOk = $state(true);

  /** The hero's own art, under the key the scene draws with (heroArt.ts:
   *  swapped once, before the ritual starts, never after). */
  const loadHeroArt = (url: string) => loadHeroTexture(() => scene?.textures, url);

  async function fire(r: Rarity, art: string | null) {
    if (!webglOk) { onDone(); return; }
    if (!scene || running) return;
    // NO SILENT __MISSING. Phaser substitutes a magenta chequer for an absent
    // texture and the ritual would play through with it standing on the
    // platform, looking like a shader bug rather than a missing file.
    const ok = art ? await loadHeroArt(art) : false;
    if (!ok || !scene.textures.exists("hero")) {
      // LOUD, BUT NEVER BLOCKING. Phaser would substitute a magenta __MISSING
      // chequer and the ritual would play through with it standing on the
      // platform, which reads as a shader bug rather than a missing file — so
      // it is reported. But one absent PNG must not cost the player a pull:
      // the ritual runs without anybody on the platform, which is exactly what
      // the scene this replaced did when the art was null.
      console.error("[summon] no art for this hero — the ritual plays without one.", { heroArtUrl: art, rarity: r });
      // ...and "without one" has to be MADE true. revealHero() adds the image
      // unconditionally, so an absent key is the chequer, not an empty
      // platform. A 1x1 transparent texture under the same name draws nothing
      // and needs no change in the scene.
      // An earlier pull's picture still under the key is not "without one"
      // either: it put the previous hero on the platform.
      try {
        blankHeroTexture(scene.textures);
      } catch { /* a scene torn down mid-pull */ }
    }
    running = true;
    scene.scrollType = armed?.scrollType ?? "basic";
    try {
      scene.runSummon(r);
    } catch (e) {
      // A ritual that throws on its first line never starts, so nothing will
      // ever report it finished, and the loop goes on ticking, so the
      // watchdog below would not notice either. Hand over now - and let go of
      // the screen: `running` is what holds this layer's input over it.
      console.error("[summon] the ritual threw as it started — handing the result over now.", e);
      running = false;
      onDone();
      return;
    }
    watchRitualLoop();
  }

  /**
   * The ritual's render loop can die mid-pull, and the scene cannot notice:
   * noticing would need a frame, and there are no more frames. One exception
   * anywhere inside a Phaser step ends the loop for good — see
   * `ritualWatchdog.ts` for the line in Phaser that makes that true.
   *
   * So it is watched from out here. When the frame counter stops moving, the
   * player gets their Heroes now, not on the 25 s safety timer in
   * Summon.svelte — that stays as the net under this one, for a ritual that
   * keeps drawing but never finishes.
   */
  const LOOP_SAMPLE_MS = 250;
  const LOOP_STALL_MS = 1500;
  let loopTimer: ReturnType<typeof setInterval> | null = null;
  function stopWatchingLoop() {
    if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
  }
  function watchRitualLoop() {
    stopWatchingLoop();
    const detector = frameStallDetector({ stallMs: LOOP_STALL_MS });
    loopTimer = setInterval(() => {
      const frame = game?.loop?.frame;
      if (!running || typeof frame !== "number") { stopWatchingLoop(); return; }
      if (!detector.sample(frame, performance.now(), document.hidden)) return;
      console.error(
        "[summon] the ritual's render loop stopped mid-pull — handing the result over now. " +
        "An exception inside a Phaser step ends the loop for good; look for it above this line.",
      );
      stopWatchingLoop();
      running = false;
      onDone();
    }, LOOP_SAMPLE_MS);
  }

  $effect(() => {
    if (pullRequest && pullRequest.seq !== lastSeq) {
      lastSeq = pullRequest.seq;
      armed = pullRequest;
      // The rarity is not known yet on the click; the effect below fires the
      // ritual the moment it is. See the header.
      if (scene) scene.scrollType = pullRequest.scrollType;
    }
  });

  $effect(() => {
    // BOTH PROPS ARE READ FIRST, UNCONDITIONALLY, and that is the whole point
    // of the two lines. Written as `if (armed && rarity && ...)` this effect
    // never ran: `armed` is null on the first pass, `&&` short-circuits before
    // `rarity` is touched, and Svelte only subscribes to what an effect
    // actually READS - so the rarity landing later re-ran nothing and the
    // ritual never started. Measured live: runs 0, the button stuck on
    // SUMMONING, no error anywhere.
    const r = rarity;
    const art = heroArtUrl;
    if (armed && r && !running && (scene || !webglOk)) {
      armed = null;
      void fire(r, art);
    }
  });

  $effect(() => {
    if (resetSeq !== lastReset) {
      lastReset = resetSeq;
      if (scene && !running) scene.resetStage();
    }
  });

  $effect(() => {
    if (!container || game) return;
    let dead = false;
    void (async () => {
      // NO WEBGL, NO GAME - and this is not defensive tidiness. Phaser's own
      // module init paints to a 2D context the moment it is imported, and in
      // jsdom `getContext` returns null, so `import("phaser")` alone throws an
      // unhandled rejection inside the component test. The same probe the
      // previous host used, for the same reason, and released immediately:
      // leaked probe contexts across HMR reloads exhaust the browser's limit.
      const probe = document.createElement("canvas");
      const gl = (probe.getContext("webgl") || probe.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      if (!gl) {
        webglOk = false;
        return;
      }
      gl.getExtension("WEBGL_lose_context")?.loseContext();

      // A dropped connection fails the import ("Failed to fetch dynamically
      // imported module", tutorial step 7): tried again, and if it still
      // fails, the summon goes on without its ritual - the no-WebGL path -
      // rather than leaving the platform gone and the pull hanging.
      const load = () => Promise.all([import("phaser"), import("./SummonRitualScene.js")]);
      let mods: Awaited<ReturnType<typeof load>>;
      try {
        mods = await withRetry(load);
      } catch (e) {
        console.error("[summon] the ritual's scene did not load - summoning without it", e);
        if (!dead) webglOk = false;
        return;
      }
      const [{ default: Phaser }, { SummonRitual }] = mods;
      if (dead) return;
      const s = new SummonRitual();
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: container,
        // The scene is written against a fixed 1280x720 stage — cx = 640, the
        // skip zone, the platform layout. Same size and same scale mode the
        // previous host used, so nothing about its geometry has to move.
        width: 1280,
        height: 720,
        transparent: true,
        pixelArt: false,
        render: { antialias: true, roundPixels: false },
        scene: [s],
        // no pre-FX in this scene: without it Phaser builds ~100 render targets and the FX shaders per game (phaserRendering.test.ts)
        disablePreFX: true,
        // ENVELOP, not FIT, for the reason the previous host recorded: FIT
        // letterboxes on a non-16:9 viewport and the scene's own full-stage
        // overlays then cover only the letterboxed box, leaving undarkened
        // strips outside it.
        scale: { mode: Phaser.Scale.ENVELOP, autoCenter: Phaser.Scale.CENTER_BOTH },
      });
      // its pictures decoded off the main thread, the same texels for a PNG (phaserBitmaps.ts); none let go -
      // the game goes with its screen
      installBitmapImages(Phaser);
      useBitmapImages(game, { minPixels: Number.POSITIVE_INFINITY });
      // ON `ready`, NOT ON THE INSTANCE WE JUST BUILT. A Phaser.Scene has no
      // `events` emitter until the SceneManager has installed its Systems, and
      // that happens during the game's own boot - one tick after the
      // constructor returns. Subscribing straight after `new Phaser.Game`
      // throws on `undefined.on`, the effect dies, and the canvas mounts with
      // nothing listening. Found live: the canvas was there and no ritual ever
      // reported finishing.
      //
      // AND `scene` IS HANDED OUT ONLY ONCE THE SCENE HAS RUN ITS OWN create().
      // `ready` is the GAME's boot, not the scene's: the scene preloads its
      // images and decodes its sounds after it, and create() - which fills the
      // fields runSummon() reads - runs only when that is done. A pull that
      // landed in between called runSummon() on a scene with no `buttons`
      // yet, which threw "Cannot read properties of undefined (reading
      // 'forEach')" and left the ritual unstarted. Found on 2026-10-04 by three
      // SwiftShader walkers at once, where the preload is slow enough to lose
      // that race; one browser never lost it.
      game.events.once("ready", () => {
        const live = game.scene.getScene("SummonRitual") ?? s;
        live.events.on("ritual-complete", () => {
          stopWatchingLoop();
          running = false;
          onDone();
        });
        const created = () => {
          scene = live;
          if (DEV_SCENES && typeof window !== "undefined") (window as any).__summonScene = game; // not in a release build
        };
        // Already created when there was nothing to load; else on its event.
        if (live.sys?.settings?.status >= Phaser.Scenes.RUNNING) created();
        else live.events.once(Phaser.Scenes.Events.CREATE, created);
      });
    })();
    return () => { dead = true; };
  });

  /**
   * The platform the scene drew, measured on the scene's own objects - its
   * public `platform` image and the canvas ENVELOP sized - one frame after a
   * change, so Phaser has set the canvas's size and centring margins first.
   */
  let topFrame = 0;
  function reportPlatformTop() {
    cancelAnimationFrame(topFrame);
    topFrame = requestAnimationFrame(() => {
      const canvas: HTMLCanvasElement | undefined = game?.canvas;
      const platform = scene?.platform;
      if (!canvas || !platform) return;
      const px = platformTopInBox(canvas, game.scale.height, platform);
      if (px != null) onPlatformTop(px);
    });
  }
  $effect(() => {
    if (!scene || !container) return;
    reportPlatformTop();
    const ro = new ResizeObserver(reportPlatformTop);
    ro.observe(container);
    game.scale.on("resize", reportPlatformTop);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(topFrame);
      try { game?.scale?.off("resize", reportPlatformTop); } catch { /* torn down */ }
    };
  });

  onDestroy(() => {
    stopWatchingLoop();
    try { game?.destroy(true); } catch { /* already gone */ }
    game = null; scene = null;
    if (typeof window !== "undefined") delete (window as any).__summonScene;
  });
</script>

<!-- pointer-events follows the ritual, which is the previous host's own
     answer and the only one that works: the canvas is a full-screen sibling of
     .swrap and sits ABOVE it, so left interactive it swallows the click meant
     for SUMMON (measured: sceneDown 1, runs 0), and pushed below .swrap it
     disappears behind the background photo entirely (measured: nothing drawn
     at all). `none` while idle hands clicks to the DOM chrome; `auto` while
     the ritual runs hands them to the scene's own skip zone.
     ...and only while the screen is still WAITING on it (`playing`). A ritual
     that never reports finishing keeps `running` true for good; Summon.svelte
     then shows the result on its safety timer, and this full-screen layer went
     on swallowing every press over the screen - the home button included,
     which is the tutorial's only way forward there (found 2026-10-04: the
     coach found the canvas, not the button, at the button's centre). -->
<div class="ritual" bind:this={container} style:inset style="pointer-events: {running && playing ? 'auto' : 'none'}"></div>

<style>
  /* The same box the previous host used, and for its reasons. `fixed` with
     z-index 92 puts the platform above the screen's background photo and
     scrim but below the DOM chrome; `overflow: hidden` crops the canvas,
     which Scale.ENVELOP deliberately oversizes to COVER this box - without
     it the oversized edge either scrolls the page or bleeds past the
     viewport. Measured first as a bug: with `position: absolute` and no
     z-index the platform rendered but sat under the background image, so the
     screen looked correct and empty. */
  .ritual {
    position: fixed;
    inset: 0;
    /* ABOVE the screen's background and its chrome, and both halves were
       measured. `.swrap` is the stacking context (z-index 92) and everything
       inside it is 4-5. This div is a SIBLING of `.swrap`, not a child, so 92
       and a later DOM position put it above - which is what the platform
       needs. Clicks are handed back by the pointer-events switch above, not by
       lowering this. */
    z-index: 92;
    /* ENVELOP oversizes the canvas to COVER this box; without this the
       overflow either scrolls the page or bleeds past the viewport. */
    overflow: hidden;
  }
  /* No width/height override - ENVELOP owns the canvas size. The scene's own
     skip zone needs the clicks; the DOM chrome sits above this box. */
  .ritual :global(canvas) {
    position: relative;
    z-index: 1;
  }
</style>
