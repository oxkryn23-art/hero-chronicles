<script lang="ts">
  /**
   * The world map as a layer of the village's screen on the PC layout
   * (world/sharedMap.ts), under the island's canvas and the HUD. Booted once the
   * village is up, when the browser is idle; asleep until Adventure opens. A press
   * wakes it and plays one camera move (world/villageFly.js, the developer's pick
   * of 2026-10-30: no fade and no blur): no new canvas, no download, no cover, and
   * the HUD stands. Under a window opened from the map it stays, inert, at the rate
   * the village keeps under a window.
   */
  import WorldMapScene from "./WorldMapScene.svelte";
  import { get } from "svelte/store";
  import { onDestroy, untrack } from "svelte";
  import { mapHost, mapApi, mapReady, mapProgress, mapFlying, villageGame, villageHold, MAP_FLY_MS } from "./world/sharedMap";
  import { PC_MAP_INSETS } from "./pcLayout";
  import { nextIdle } from "./world/idleSteps";
  // @ts-expect-error -- plain JS with no declarations, as Start.js
  import { copyVillageFrame, villageFly } from "./world/villageFly.js";

  let { account, villageUp, shown, live, asleep = false }: {
    account: { unlockedRegions?: string[] };
    /** The island is drawn: the map's turn. */
    villageUp: boolean;
    /** The map stands in the village's place. */
    shown: boolean;
    /** Adventure itself is open over it (not a window opened from it). */
    live: boolean;
    /** A fight stands over it (combat/battlePort.ts): nothing draws, and nothing boots. */
    asleep?: boolean;
  } = $props();

  /** The village's own first frames come first: one of them takes 220-300 ms on the GPU with
   *  no map anywhere (1920x1080, 2026-10-30), and the map's load should not sit on top of it. */
  const AFTER_VILLAGE_MS = 1200;
  /** How long the warm-up draws: the shader, the frame's copy, the canvas close in and on screen. */
  const WARM_MS = 500;
  /** Fewer frames than this in the warm-up: a flight would be a jump after a long wait (software
   *  GPU, CPU x4: 6.4 s to the map, 1-3 frames of flight, measured), so the switch is plain. */
  const SLOW_WARM_FRAMES = 6;
  /** A village that has not drawn by now is not going to: the switch goes without the flight. */
  const COPY_LIMIT_MS = 250;
  const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** The boot has been asked for. */
  let start = $state(false);
  let visible = $state(false);
  let warming = $state(false);
  let slow = false;
  let gone = false;
  let api: any = $state(null);
  $effect(() => { mapApi.set(api); });
  // a battle unmounts the village and this with it: the next one boots from nothing
  onDestroy(() => {
    gone = true;
    mapApi.set(null); mapReady.set(false); mapProgress.set(0); mapFlying.set(false); villageHold.set("none");
  });

  $effect(() => {
    if (start || !villageUp || asleep) return;
    let wanted = true;
    const id = setTimeout(() => { void nextIdle().then(() => { if (wanted) start = true; }); }, AFTER_VILLAGE_MS);
    return () => { wanted = false; clearTimeout(id); };
  });
  // pressed before the idle moment came: boot now
  $effect(() => { if (shown && !asleep) start = true; });
  // tools/adventure_map/preload.cjs measures from here
  $effect(() => { if (start) performance.mark("worldmap:preload"); });

  const villageStage = () => document.querySelector<HTMLElement>(".villagestage");
  const villageCamera = (vg: any) => vg.scene.getScenes(true)[0]?.cameras?.main;

  /** The village's next drawn frame, in the texture. False if it never drew. */
  function copyNextFrame(scene: any, vg: any): Promise<boolean> {
    return new Promise((ok) => {
      const onDrawn = () => { clearTimeout(t); copyVillageFrame(scene, vg.canvas); ok(true); };
      const t = setTimeout(() => { vg.events.off("postrender", onDrawn); ok(false); }, COPY_LIMIT_MS);
      vg.events.once("postrender", onDrawn);
    });
  }

  // The first flight paid for what the GPU had never done (50-180 ms frames, measured): the
  // shader, the frame's copy, the map's canvas drawn close in and on screen. Done once when
  // the map comes up, under the island's canvas: nobody sees it. Its frames also say whether
  // this machine can fly at all.
  $effect(() => {
    const a = api;
    if (!a) return;
    untrack(() => warmUp(a));
  });
  function warmUp(a: any) {
    const sc = a.scene, vg: any = get(villageGame);
    if (!vg || !sc.villageFrame || shown || flyingNow) return;
    warming = true;
    let frames = 0, fly: any = null;
    const count = () => { frames++; };
    a.game.events.on("postrender", count);
    vg.events.once("postrender", () => {
      if (gone || !warming || a !== api) return;
      copyVillageFrame(sc, vg.canvas);
      fly = villageFly(sc, vg.canvas, villageCamera(vg), sc.home());
      fly.seek(0.1);
    });
    setTimeout(() => {
      a.game.events.off("postrender", count);
      if (gone || a !== api) return;
      slow = frames < SLOW_WARM_FRAMES;
      if (slow) console.warn(`[worldmap] ${frames} frames in the warm-up: no camera flight here`);
      fly?.clear();
      if (!flyingNow) {
        const h = sc.home();
        sc.cameras.main.setZoom(h.zoom);
        sc.cameras.main.centerOn(h.x, h.y);
      }
      warming = false;
    }, WARM_MS);
  }

  // One move at a time: a press against one under way waits for it to land, 520 ms at most.
  let seen = false;
  let flyingNow = false;
  $effect(() => {
    void shown;
    untrack(() => void follow());
  });
  async function follow() {
    if (flyingNow) return;
    flyingNow = true;
    while (seen !== shown && !gone) {
      seen = shown;
      await transition(seen);
    }
    flyingNow = false;
    if (!gone) { mapFlying.set(false); villageHold.set("none"); }
  }

  /** The scene once it is up: a press may come before the idle boot has finished, under Adventure's cover. */
  const sceneUp = () => new Promise<any>((resolve) => {
    let off = () => {};
    off = mapApi.subscribe((a) => { if (a) { queueMicrotask(() => off()); resolve(a); } });
  });

  async function transition(toMap: boolean) {
    visible = true;
    const stage = villageStage();
    const ready = get(mapApi);
    // Pressed before the map was up: Adventure's cover is over it, nothing to fly past.
    const a = ready ?? (await sceneUp());
    if (gone) return;
    const vg: any = get(villageGame);
    const scene = a.scene;
    const ms = reduced() ? 0 : MAP_FLY_MS;
    const canFly = !!ready && !!vg && !!scene.villageFrame && !slow && villageUp;
    if (canFly) {
      const cam = scene.cameras.main;
      cam.panEffect.reset();
      cam.zoomEffect.reset();
      const camNow = { x: cam.midPoint.x, y: cam.midPoint.y, zoom: cam.zoom };
      scene._busy = true;
      scene.input.enabled = false;
      let copied = true;
      if (toMap) copied = await copyNextFrame(scene, vg);
      else if (!scene.villageSnapCopied) {
        // No frame to land on: a map that came up with Adventure already open (a battle's
        // return), or rebuilt after a lost context. One from the village, then frozen again.
        villageHold.set("awake");
        copied = await copyNextFrame(scene, vg);
        villageHold.set("sleep");
      }
      if (gone) return;
      if (copied) {
        const fly = villageFly(scene, vg.canvas, villageCamera(vg), toMap ? scene.home() : camNow);
        fly.seek(toMap ? 0 : 1);
        // the map's canvas has the same picture now: the island's own canvas can step aside
        if (toMap) {
          let n = 0;
          const swap = () => {
            if (++n < 2) return;
            a.game.events.off("postrender", swap);
            if (stage) stage.style.visibility = "hidden";
          };
          a.game.events.on("postrender", swap);
          villageHold.set("none");
        }
        await fly.run(toMap, ms);
        if (gone) return;
        if (toMap) fly.clear();
      }
      scene._busy = false;
      scene.input.enabled = true;
    }
    if (stage) stage.style.visibility = toMap ? "hidden" : "";
    if (!toMap) {
      visible = false;
      scene.villageSnap?.setVisible(false);
      a.controls?.reset();
    }
  }
</script>

{#if start}
  <div class="maplayer" class:on={visible || shown || warming}>
    <WorldMapScene
      fill
      awake={(visible || shown || warming) && !asleep}
      underWindow={shown && !live}
      rush={shown}
      insets={PC_MAP_INSETS}
      progress={{ unlocked: account.unlockedRegions ?? [] }}
      flyInto={$mapHost.flyInto}
      hoverInfo={$mapHost.hoverInfo}
      onEnter={(id) => $mapHost.onEnter?.(id)}
      closeUps={$mapHost.closeUps}
      onReady={() => mapReady.set(true)}
      onLost={() => mapReady.set(false)}
      onProgress={(p) => mapProgress.update((x) => Math.max(x, p))}
      inert={!live || $mapHost.inert || $mapFlying}
      bind:api
    />
  </div>
{/if}

<style>
  /* under the island's canvas (.world is its own stacking context), which stands over it until the camera's move has its picture */
  .maplayer { position: absolute; inset: 0; z-index: -1; visibility: hidden; overflow: hidden; background: #05070d; pointer-events: none; }
  .maplayer.on { visibility: visible; pointer-events: auto; }
</style>
