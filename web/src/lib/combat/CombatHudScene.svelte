<script lang="ts">
  // Svelte wrapper for CombatHudScene.js — same dynamic-import + WebGL-probe +
  // pre-decode-images-BEFORE-new-Phaser.Game pattern as every other *Scene.svelte
  // in this kit (see SettingsScene.svelte).
  //
  // ONE real architecture difference from every other scene here, and it's
  // load-bearing: this canvas is meant to sit ON TOP of whatever real battle
  // content is rendering BEHIND it (Sprite Lab's own Three.js scene today; a
  // real dungeon-map view eventually) with the developer's own explicit rule
  // that only the four corners are this component's territory — nothing
  // in the middle. A full-viewport `transparent:true` Phaser canvas is
  // VISUALLY transparent in the middle, but as a DOM element it still
  // intercepts every mouse/touch event across its whole bounding box
  // (Phaser's InputManager listens on the canvas element itself, unrelated
  // to what's drawn where) — so left as a plain full-canvas overlay it would
  // silently make the ENTIRE battle scene underneath unclickable, breaking
  // Sprite Lab's own click-to-target interactive-attack feature.
  //
  // Fixed with a two-mode input split:
  //   - no window open (the common case): the canvas itself gets CSS
  //     `pointer-events: none` — Phaser stops receiving any browser pointer
  //     events at all, and clicks pass straight through to whatever's
  //     behind it. The four ALWAYS-VISIBLE HUD buttons (gear + 3 speed +
  //     AUTO) are instead driven by small, real, absolutely-positioned DOM
  //     buttons layered on top (pointer-events: auto), computed from the
  //     scene's OWN hudHotzones() design-space rects (imported straight
  //     from CombatHudScene.js, never duplicated — position drift between
  //     "what's drawn" and "what's clickable" is structurally impossible)
  //     converted through the canvas's own live getBoundingClientRect() —
  //     Scale.FIT sizes the CANVAS ELEMENT itself to the 1672x941 design
  //     space 1:1 in CSS, so that rect IS the design->screen transform,
  //     exactly the technique the social windows' own TextFieldOverlay uses
  //     for real <input> fields over a Phaser scene.
  //   - a window (pause or quit-confirm) is open: the canvas switches to
  //     `pointer-events: auto` — the WHOLE canvas starts capturing again,
  //     correctly blocking every click to the battle scene underneath
  //     (matches the spec's own "the fight pauses while it is open" — the fight
  //     genuinely should be unclickable while paused) — and Phaser's own
  //     native pointerdown handlers (already wired on every window button)
  //     take over; the small DOM hit-zones disable themselves at the same
  //     time so nothing double-fires.
  //
  // BOD 1 (2026-08-26): booted under Scale.FIT with a fixed 1672x941 design
  // canvas — fine for every OTHER *Scene.svelte in this kit (all centred,
  // fixed-aspect modal panels, where a Scale.FIT letterbox gap is invisible/
  // harmless), wrong for THIS scene: its corner controls have to hug the
  // TRUE corners of `.battle` (Battle.svelte's own position:fixed;inset:0 —
  // i.e. the real browser viewport, whatever aspect ratio it happens to be),
  // and a letterboxed fixed-aspect canvas centred inside a differently-
  // shaped container left visible gaps between the letterbox edge and the
  // real corner. Switched to Scale.RESIZE, mirroring BattleSpriteScene.
  // svelte's own already-proven setup verbatim (width/height:"100%",
  // NO_CENTER, parent tracked automatically by Phaser's own internal resize
  // handling — see that file's own comment on why a SEPARATE manual
  // game.scale.resize() call from an external observer hung the renderer
  // when tried). CombatHudScene.js's own build*() methods now read
  // this.cameras.main.width/height fresh every time instead of a fixed
  // design constant, and rebuild themselves via `this.scale.on("resize",
  // ...)` — see that file's own handleResize() for how. The ONE consequence
  // of leaving Scale.FIT: this scene's own hotzones/canvas rect are now
  // 1:1 with real CSS px (no more design->screen scale factor to divide
  // out), so `recomputeBoxes()` below both simplified AND has to run on
  // every resize now, not just once at boot — hudHotzones() itself takes
  // the live width/height as of THIS change.
  import { onMount } from "svelte";
  import { destroyGame, keepGame, takeKeptGame } from "./keptGame";
  import { DEV_SCENES } from "../devScenes";
  import { shieldCanvas } from "../shieldCanvas";
  import { HUD_Z, rowTipAnchor } from "./hudLayers";
  import { registerTarget, tutTarget } from "../tutorial/targets";
  import { stageActive, stageHudBattle } from "../landscapeStage";
  import { battleStage, battleView, PORT_CANVAS_HUD_MIN } from "./battlePort";
  /** The dev row stands over the chat's folded button, in the map's rectangle (CombatHudScene.js, which loads later). */
  const DEV_OVER_CHAT_BUTTON = 130;
  let setDevLift: (px: number) => void = () => {};
  import { hudFactorFor } from "./fieldZone";
  import { UI_ICON } from "../ui/uiIcons";
  import { skillIconUrl } from "../skillIcons";
  import { paintSpellIcon } from "../spellIconCanvas";

  let {
    elapsedSec = 0,
    mapCurrent = 1,
    mapTotal = 1,
    mapLabel = undefined,
    speed = 1,
    autoUnlocked = false,
    autoActive = false,
    skills = [],
    music = 100,
    sound = 100,
    devTools = false,
    showTimeMap = true,
    showSpeedAuto = true,
    showGear = true,
    kitWindows = false,
    showSkills = true,
    onSpeed = () => {},
    onToggleAuto = () => {},
    onSetSetting = () => {},
    onPauseChange = () => {},
    onQuit = () => {},
    quitKind = "dungeon",
    onInstakill,
    onSetOneHp,
    onForceCrit,
    onInstalose,
    onSkillClick,
    rowTip = null,
  }: {
    elapsedSec?: number;
    mapCurrent?: number;
    mapTotal?: number;
    /** A ready-made map coordinate ("1-3"), or `null` for a fight with no map
     *  at all (PvP) — then no map plate is drawn and only the clock stays.
     *  Left `undefined` (Sprite Lab) keeps the original MAP n / n wording. */
    mapLabel?: string | null;
    speed?: number;
    autoUnlocked?: boolean;
    autoActive?: boolean;
    skills?: Array<{ state: "ready" | "cooldown" | "locked"; turns?: number; id?: string; element?: string | null; monster?: boolean; label?: string; selected?: boolean; busy?: boolean }>;
    music?: number;
    sound?: number;
    /** Dev-only instakill corner button — hidden entirely unless true. */
    devTools?: boolean;
    /** Battle.svelte sets false — TIME/MAP isn't among the four named corner
     *  controls this migration covers (gear/speed/auto/instakill). Sprite Lab
     *  never sets it, so it keeps its full HUD. */
    showTimeMap?: boolean;
    /** The speed row and AUTO, bottom left - Try Spells sets false: it has its own speeds, and these stood
     *  over the figure in ally slot 1 (2026-10-08). Read once at boot, as showTimeMap. */
    showSpeedAuto?: boolean;
    /** The cog - false in the fight's box, where PcBattleHud draws it and calls pressGear. Read once at boot. */
    showGear?: boolean;
    /** The pause and quit windows in the PC windows' look (the fight's box). Read once at boot. */
    kitWindows?: boolean;
    /** REACTIVE, unlike showTimeMap — Battle.svelte flips this with autoOn
     *  (skill slots hide during autoplay, corner controls stay put), on an
     *  already-booted scene mid-battle. Read once at boot into sceneData like
     *  every other field, but ALSO included in the reactive refreshData()
     *  effect below so a later change actually reaches the scene. */
    showSkills?: boolean;
    onSpeed?: (n: number) => void;
    onToggleAuto?: () => void;
    onSetSetting?: (key: "music" | "sound", value: number) => void;
    onPauseChange?: (paused: boolean) => void;
    onQuit?: () => void;
    /** What the pause window's second button leaves: "dungeon" (QUIT DUNGEON
     *  and its warning) or "forfeit" (the Arena: FORFEIT, then a compact
     *  "Forfeit?" YES / NO). Read once at boot. */
    quitKind?: "dungeon" | "forfeit";
    onInstakill?: () => void;
    /** Dev-only corner button — sets every living enemy to 1 HP so the next
     *  hit is a killing blow. Same devTools-gated visibility as onInstakill;
     *  built FROM the instakill row for a consistent look (second row). */
    onSetOneHp?: () => void;
    /** Dev-only corner button — arms the next attack as a guaranteed crit.
     *  Same devTools-gated visibility + placement as onSetOneHp. */
    onForceCrit?: () => void;
    /** Dev-only LOSE (PvP): end the match now as a loss. Opt-in like the
     *  others AND gated on devTools; left out, the dev row has no third button. */
    onInstalose?: () => void;
    /** Opt-in, like onInstakill — Sprite Lab never sets it, so
     *  its skill slots stay purely decorative (no hotzone, no hand cursor;
     *  see hudHotzones()'s own comment on why existence itself is gated
     *  here rather than just the click behaviour). Called with the slot's
     *  DATA index (0=leftmost); Battle.svelte maps that back onto its own
     *  skillCircles array. */
    onSkillClick?: (index: number) => void;
    /** A short word about the speed row and AUTO ("Autoplay not unlocked"), shown just ABOVE them while
     *  set. Drawn here, over the HUD's own buttons (HUD_Z.tip), because only this layer knows where they
     *  are; from the stage below it was covered by them (2026-10-10). */
    rowTip?: string | null;
  } = $props();

  let container = $state<HTMLDivElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let noWebgl = $state(false);
  let modalOpen = $state(false); // pause OR quit-confirm — canvas captures fully while true
  const KIT_BASE = "/ui/equipment_v3";

  let sceneRef: (() => any) | null = null;

  // Each spell's socket, painted once (spellIconCanvas.ts) and handed to the
  // scene with its slot; a slot shows the spell's name until its icon is here.
  const spellKey = (s: { id?: string }) => `spell_${s.id}`;
  const paintStarted = new Set<string>();
  let painted = $state.raw<Record<string, HTMLCanvasElement>>({});
  $effect(() => {
    if (!showSkills) return;
    for (const s of skills) {
      const url = skillIconUrl(s.id);
      const key = spellKey(s);
      if (!url || paintStarted.has(key)) continue;
      paintStarted.add(key);
      const img = new Image();
      img.onload = () => { painted = { ...painted, [key]: paintSpellIcon(img, 256) }; };
      img.src = url;
    }
  });
  const paintedSkills = $derived(skills.map((s) => {
    const key = spellKey(s);
    return painted[key] ? { ...s, iconKey: key, iconCanvas: painted[key] } : s;
  }));
  // Set once, inside onMount's dynamic import — kept as a plain function
  // reference (not re-imported) so recomputeBoxes() can call it fresh on
  // every resize, not just once at boot.
  let hudHotzonesFn: ((w: number, h: number, devTools: boolean, interactiveSkills: boolean, showSpeedAuto?: boolean, edge?: boolean, devLose?: boolean, showGear?: boolean) => Array<{ id: string; x: number; y: number; w: number; h: number }>) | null = null;
  let boxes = $state<Array<{ id: string; left: number; top: number; width: number; height: number }>>([]);
  // The boxes are in CLIENT coordinates (the tutorial measures presses
  // against them); a hotzone is placed in its containing block's, which is
  // the viewport on a desktop (origin 0) and the landscape stage on a phone
  // (landscapeStage.ts).
  let origin = $state({ x: 0, y: 0 });
  // On the landscape stage the buttons go round the field's edges instead of
  // lying across the ally figures (CombatHudScene.js, hudLayout). Fixed for
  // the life of the HUD: whether the stage is on never changes after boot.
  const edgeLayout = stageActive();

  // THE HUD UNDER 1920x1080 ON A DESKTOP (2026-10-13). The battle field shrinks with a smaller
  // window (fieldZone.ts) and the HUD shrinks with it, by the field's own factor and never above 1:
  // laid out 1/factor of the window and drawn back to its size, as the landscape stage does with its
  // factor (landscapeStage.css). At 1920x1080 and above the factor is 1 and nothing changes. On the
  // stage the factor is the stage's (HUD_SCALE_BATTLE), set by landscapeStage.css.
  const deskFactor = () => {
    const v = battleView(), f = Math.max(v.port ? PORT_CANVAS_HUD_MIN : 0, hudFactorFor(v.w, v.h));
    setDevLift(v.port ? DEV_OVER_CHAT_BUTTON / f : 0);
    return f;
  };
  let hudF = $state(typeof window !== "undefined" && !stageActive() ? deskFactor() : 1);
  const hudFactor = () => (stageActive() ? stageHudBattle() : hudF);
  const layerStyle = $derived(
    !stageActive() && hudF !== 1
      ? `inset:auto; left:0; top:0; width:calc(100% / ${hudF}); height:calc(100% / ${hudF}); transform:scale(${hudF}); transform-origin:left top;`
      : "",
  );

  // BOD 1: Scale.RESIZE means the canvas element's own CSS box (forced to
  // 100% of the container via the :global(canvas) rule below) IS the live
  // design space now — no more Scale.FIT scale factor to divide out, so
  // `z.x`/`z.y`/`z.w`/`z.h` map onto real CSS px 1:1. hudHotzones() itself
  // now needs the live width/height (its right-/bottom-anchored zones
  // depend on it), so this recomputes THEM too, every time — not just the
  // boxes — unlike the old Scale.FIT version where the zones themselves
  // never changed and only their on-screen scale did.
  /** The HUD's Phaser game, for onWindowResize - set once it exists, cleared with it. */
  let hudGame: { scale: { resize: (w: number, h: number) => void } } | null = null;
  // A desktop window's new size: the factor, then - once the layer has its new layout box - the
  // canvas's size given outright (Scale.NONE), which the scene lays itself out for ("resize").
  function onWindowResize() {
    if (!stageActive()) {
      hudF = deskFactor();
      requestAnimationFrame(() => {
        hudF = deskFactor(); // the box of battlePort.ts has its new size by now
        if (hudGame && container && container.clientWidth > 0) hudGame.scale.resize(container.clientWidth, container.clientHeight);
        recomputeBoxes();
      });
    }
    recomputeBoxes();
  }

  function recomputeBoxes() {
    if (!canvasEl || !hudHotzonesFn) { boxes = []; return; }
    const rect = canvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const view = battleStage();
    origin = { x: view.left, y: view.top };
    // The scene lays out in the canvas's OWN size (its layout box); the layer
    // may be drawn bigger than that (the landscape stage's HUD factor,
    // landscapeStage.css), so a zone goes through the drawn/laid-out ratio.
    // Off the stage nothing scales it, and the rect is used as it always was.
    const scaled = hudFactor() !== 1 && canvasEl.clientWidth > 0;
    const lw = scaled ? canvasEl.clientWidth : rect.width, lh = scaled ? canvasEl.clientHeight : rect.height;
    const k = rect.width / lw;
    const zones = hudHotzonesFn(lw, lh, devTools, !!onSkillClick, showSpeedAuto, edgeLayout, !!onInstalose, showGear);
    boxes = zones.map((z) => ({
      id: z.id,
      left: rect.left + z.x * k,
      top: rect.top + z.y * k,
      width: z.w * k,
      height: z.h * k,
    }));
  }

  /**
   * The battle-speed row as ONE tutorial target: the step that explains speed
   * talks about "1x / 2x / 3x" as a group, and a ring around just `speed1`
   * would point at a third of what the sentence names. The rect is the union
   * of the three zones; a press on any of them counts.
   */
  $effect(() => {
    const off = registerTarget("battle-speedrow", () => {
      const row = boxes.filter((b) => /^speed\d$/.test(b.id));
      if (row.length === 0) return null;
      const left = Math.min(...row.map((b) => b.left));
      const top = Math.min(...row.map((b) => b.top));
      const right = Math.max(...row.map((b) => b.left + b.width));
      const bottom = Math.max(...row.map((b) => b.top + b.height));
      return {
        rect: { left, top, width: right - left, height: bottom - top },
        hits: (el: Element | null) => !!el && /^speed\d$/.test(el.getAttribute?.("aria-label") ?? ""),
        ready: true,
      };
    });
    return off;
  });

  /** A tutorial target (`battle-<zone id>`) is only offered when pressing it
   *  would do something: a skill slot that is ready and not mid-sequence. */
  function zoneReady(id: string): boolean {
    const m = /^skill(\d)$/.exec(id);
    if (!m) return true;
    const sk = skills?.[Number(m[1])];
    return !!sk && sk.state === "ready" && !sk.busy;
  }

  function clickDomZone(id: string) {
    sceneRef?.()?.clickHotzone?.(id);
  }

  /**
   * Esc while a window of this layer is up: one step back out (RETURN / NO, then RESUME), on every
   * layout - the phone included, which has no key map of their own. Taken in the capture phase
   * so the fight's own Esc (Battle.svelte pcKeys: open the window) never runs on the same press.
   */
  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || !modalOpen) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    e.stopPropagation();
    sceneRef?.()?.escape?.();
  }

  /** A press on a cog drawn elsewhere (PcBattleHud): what this layer's own does. */
  export function pressGear() {
    clickDomZone("gear");
  }

  onMount(() => {
    let game: any = null;
    let ro: ResizeObserver | null = null;
    /** The slot this HUD's game is kept in between battles (keptGame.ts): one per scale mode. */
    let keptSlot = "";
    /** False once this HUD has left the page: a boot still under way then takes and adds nothing. */
    let alive = true;
    (async () => {
      const probe = document.createElement("canvas");
      const gl = (probe.getContext("webgl") || probe.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      if (!gl || !container) {
        noWebgl = true;
        return;
      }
      gl.getExtension("WEBGL_lose_context")?.loseContext();

      const sources: Record<string, string> = {
        frame_rect: `${KIT_BASE}/frames/frame_rect.png`,
        frame_button: `${KIT_BASE}/frames/frame_button.png`,
        frame_slot: `${KIT_BASE}/frames/frame_slot.png`,
        icon_settings: `${KIT_BASE}/icons_ui/icon_settings.png?v=2`,
        icon_music: `${KIT_BASE}/icons_audio/icon_music.png`,
        icon_sound: `${KIT_BASE}/icons_audio/icon_sound.png`,
        // drawPadlock's painted padlock (equipment/shared.js PADLOCK_TEXTURE)
        ui_padlock: UI_ICON.padlock,
      };
      const images: Record<string, HTMLImageElement> = {};
      await Promise.all(
        Object.entries(sources).map(([key, src]) => {
          const img = new Image();
          images[key] = img;
          return new Promise<void>((res) => {
            const done = () => res();
            img.onload = done;
            img.onerror = done;
            img.src = src;
            setTimeout(done, 2000);
          });
        }),
      );

      const Phaser = (await import("phaser")).default;
      (globalThis as any).Phaser = Phaser;
      const { CombatHudScene, hudHotzones, setHudDevLift } = await import("./CombatHudScene.js");
      setDevLift = setHudDevLift;
      // left before its game existed (a fight swapped while the pictures loaded): no game to take or build
      if (!alive || !container) return;
      if (!stageActive()) deskFactor();
      hudHotzonesFn = hudHotzones;

      // BOD 1: Scale.RESIZE, mirroring BattleSpriteScene.svelte's own proven
      // config verbatim (width/height:"100%", NO_CENTER — Phaser's own
      // internal resize handling then tracks `container` on its own; see
      // this file's own header comment for why a competing manual resize
      // call is NOT added here either).
      // A desktop's factor changes with the window (deskFactor), so off the stage the size is ALWAYS
      // given outright and kept by onWindowResize below - at factor 1 that is the window, as RESIZE gave.
      const hudScaled = (!stageActive() || stageHudBattle() !== 1) && container.clientWidth > 0;
      // THE LAST BATTLE'S HUD GAME, when it had this scale mode (keptGame.ts, as the battle's own): its
      // context and shaders are there, and only the scene below is new; a given size is given again
      keptSlot = hudScaled ? "hud-sized" : "hud-resize";
      const kept = takeKeptGame(keptSlot, container);
      if (kept && hudScaled) kept.scale.resize(container.clientWidth, container.clientHeight);
      game = kept ?? new Phaser.Game({
        type: Phaser.AUTO,
        // no pre-FX in this scene: without it Phaser builds ~100 render targets and the FX shaders per game (phaserRendering.test.ts)
        disablePreFX: true,
        parent: container,
        transparent: true,
        // On the landscape stage this layer is laid out 1/factor of the stage
        // and DRAWN at the stage's size (landscapeStage.css). RESIZE would
        // read the parent's drawn box (getBoundingClientRect is after the
        // transform) and lay the HUD out for the whole stage - so there the
        // size is the layer's own layout box, given outright, and kept on a
        // resize below. Everywhere else, RESIZE as always.
        scale: hudScaled
          ? {
            mode: Phaser.Scale.NONE,
            parent: container,
            width: container.clientWidth,
            height: container.clientHeight,
            autoCenter: Phaser.Scale.NO_CENTER,
          }
          : {
            mode: Phaser.Scale.RESIZE,
            parent: container,
            width: "100%",
            height: "100%",
            autoCenter: Phaser.Scale.NO_CENTER,
          },
        banner: false,
      });

      const bootedGame = game;
      await new Promise<void>((resolve) => {
        if (bootedGame.isBooted) { resolve(); return; }
        bootedGame.events.once("ready", () => resolve());
        setTimeout(resolve, 3000);
      });
      // gone while booting: the cleanup below has already parked or destroyed the game - add no scene to it
      if (!alive) return;
      // This layer draws ONE canvas, this game's. Anything else in it is a dead game's frozen frame - the
      // last battle's HUD standing over this fight, its windows unpressable (2026-11-11): never left there.
      for (const c of [...container.querySelectorAll("canvas")]) if (c !== game.canvas) c.remove();

      const sceneData = {
        images, elapsedSec, mapCurrent, mapTotal, mapLabel, speed, autoUnlocked, autoActive, skills: paintedSkills, music, sound,
        devTools, showTimeMap, showSpeedAuto, showGear, kitWindows, showSkills, edgeLayout, quitKind,
        paused: false,
        onSpeed: (n: number) => onSpeed(n),
        onToggleAuto: () => onToggleAuto(),
        onSetSetting: (key: "music" | "sound", value: number) => onSetSetting(key, value),
        onPauseChange: (p: boolean) => { onPauseChange(p); modalOpen = p || (sceneRef?.()?.confirmOpen ?? false); },
        onConfirmChange: (c: boolean) => { modalOpen = c || (sceneRef?.()?.paused ?? false); },
        onQuit: () => onQuit(),
        onInstakill: onInstakill ? () => onInstakill() : undefined,
        onSetOneHp: onSetOneHp ? () => onSetOneHp() : undefined,
        onForceCrit: onForceCrit ? () => onForceCrit() : undefined,
        onInstalose: onInstalose ? () => onInstalose() : undefined,
        onSkillClick: onSkillClick ? (i: number) => onSkillClick(i) : undefined,
      };
      game.scene.add("CombatHud", CombatHudScene, true, sceneData);
      sceneRef = () => game!.scene.getScene("CombatHud") as any;

      canvasEl = game.canvas as HTMLCanvasElement;
      hudGame = game as unknown as typeof hudGame;
      ro = new ResizeObserver(() => recomputeBoxes());
      ro.observe(container);
      // The stage moves on a phone that turns while its size stays 1920x1080,
      // which the observer above never sees (landscapeStage.ts).
      window.addEventListener("resize", onWindowResize);
      recomputeBoxes();

      if (DEV_SCENES) (window as any).__combatHud = { game, scene: sceneRef }; // a console handle, not in a release build
    })().catch((e) => console.error("[combat-hud] scene failed", e));
    return () => {
      alive = false;
      ro?.disconnect();
      window.removeEventListener("resize", onWindowResize);
      hudGame = null;
      // a parked canvas keeps its inline style: it never comes back taking presses
      if (game?.canvas) game.canvas.style.pointerEvents = "none";
      // parked for the next battle when it can be (keptGame.ts); its few textures are kept whole
      const kept = !!game && !!keptSlot && keepGame(keptSlot, game, "CombatHud", Number.POSITIVE_INFINITY, () => false);
      if (!kept && game) destroyGame(game);
    };
  });

  // The actual pointer-events toggle described in this file's own header
  // comment — CSS alone can't reach `game.canvas` (Phaser creates it outside
  // this component's markup), so it's set imperatively here whenever
  // modalOpen changes.
  $effect(() => {
    if (canvasEl) canvasEl.style.pointerEvents = modalOpen ? "auto" : "none";
  });

  // Reactive refresh — same convention as every other *Scene.svelte wrapper:
  // push whatever changed straight into the already-booted scene, never
  // reboot Phaser just because a prop changed. showSkills is included here
  // (unlike showTimeMap, which Battle.svelte never changes after mount) —
  // see its own prop-level comment above for why.
  $effect(() => {
    const es = elapsedSec, mc = mapCurrent, mt = mapTotal, ml = mapLabel, sp = speed,
      au = autoUnlocked, aa = autoActive,
      sk = paintedSkills, mu = music, so = sound, ss = showSkills;
    sceneRef?.()?.refreshData?.({
      elapsedSec: es, mapCurrent: mc, mapTotal: mt, mapLabel: ml, speed: sp,
      autoUnlocked: au, autoActive: aa, skills: sk, music: mu, sound: so, showSkills: ss,
    });
  });
</script>

<svelte:window onkeydowncapture={onKey} />
<div class="combathudlayer" style="z-index:{HUD_Z.layer}; {layerStyle}" bind:this={container}>
  {#if noWebgl}
    <div class="fallback">Combat HUD needs WebGL — not available in this browser.</div>
  {/if}
</div>
{#if !noWebgl && !modalOpen}
  <!-- Skill hotzones are filtered out here whenever showSkills is false —
       the visual skillGroup already hides via refreshData() (see above), but
       these small real DOM buttons are a SEPARATE layer (see this file's own
       header comment on why) and would otherwise stay clickable over now-
       invisible content. Every other zone is unaffected by showSkills. -->
  {#each boxes.filter((b) => showSkills || !b.id.startsWith("skill")) as b (b.id)}
    <!-- use:shieldCanvas — without it Phaser also takes this press from its
         window listener and fires the slot drawn beneath: one click called
         a skill slot twice, so a single-target skill was selected and at
         once deselected (hudSkillClick toggles). -->
    <button
      class="hotzone"
      use:shieldCanvas
      use:tutTarget={{ id: `battle-${b.id}`, ready: zoneReady(b.id) }}
      style="left:{b.left - origin.x}px; top:{b.top - origin.y}px; width:{b.width}px; height:{b.height}px; z-index:{HUD_Z.hotzone};"
      aria-label={b.id}
      onclick={() => clickDomZone(b.id)}
    ></button>
  {/each}
{/if}
{#if rowTip}
  <!-- Over the row it is about, never on it; pointer-events:none, so it takes no press from the
       buttons under its corner. With no row measured (no WebGL) it keeps the old bottom-left spot. -->
  <!-- On the landscape stage the speed row is at the top and AUTO alone is in the bottom-left corner
       (CombatHudScene.js hudLayout, edge): the tip goes over AUTO, the button it is about. The boxes are
       client coordinates and this fixed tip is placed in its containing block's - the stage there. -->
  {@const at = rowTipAnchor(edgeLayout ? boxes.filter((b) => b.id === "auto") : boxes)}
  <div class="rowtip" class:anchored={!!at} role="status"
    style="{at ? `left:${at.left - origin.x}px; top:${at.bottom - origin.y}px;` : 'left:14px; bottom:66px;'} z-index:{HUD_Z.tip};">{rowTip}</div>
{/if}

<style>
  /* pointer-events:none by default — this layer must never block clicks
     meant for whatever real battle content sits behind it; the canvas only
     re-enables capture while a window (pause/quit-confirm) is open, via the
     :global() override below, since Svelte scopes class:X selectors to
     elements it can see and `game.canvas` is created outside this
     component's own markup. */
  /* z-index: HUD_Z (hudLayers.ts), set inline */
  .combathudlayer { position: fixed; inset: 0; pointer-events: none; }
  /* BOD 1: Scale.RESIZE sizes the drawing BUFFER; this forces the canvas
     element's own CSS box to track the wrapper too — the exact same rule
     BattleSpriteScene.svelte uses for the same reason, and its `!important`
     is needed for the same reason: Phaser sets its own inline width/height
     style on the canvas element, which a plain (non-!important) rule here
     wouldn't reliably win against. */
  .combathudlayer :global(canvas) { display: block; width: 100% !important; height: 100% !important; pointer-events: none; }
  .fallback {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    color: #8c9cb6; font-family: Manrope, sans-serif; font-size: 16px; text-align: center; padding: 24px;
    pointer-events: none;
  }
  .rowtip {
    position: fixed; white-space: nowrap; pointer-events: none;
    background: rgba(40,12,16,0.92); border: 1px solid var(--enemy, #ff6b6b); color: #ff8d8d;
    font-size: 12px; font-weight: 700; padding: 5px 10px; border-radius: 8px;
  }
  /* `top` is the row's top minus the gap: the tip hangs from it, its bottom edge on that line. */
  .rowtip.anchored { transform: translateY(-100%); }
  .hotzone {
    position: fixed; background: none; border: none; padding: 0; margin: 0;
    cursor: var(--cursor-pointer); pointer-events: auto;
  }
</style>
