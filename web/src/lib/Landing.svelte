<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { StatsView } from "./api";
  import { landingMusic } from "./audio/landingMusic";
  import { FpsMeter, createMist, mistStatus, type Mist, type MistFailure } from "./landing/mist";
  import { holdMist, releaseFromSplash, splashMist, takeMist } from "./landing/mistKeeper";
  import { onSplashFade, splashPresent } from "./boot/bootSplash";
  import { TITLE_FONT, TITLE_SVG, TITLE_TEXT, splashPicked } from "./boot/bootLook";
  import maskUrl from "./boot/fog-mask-lqip.webp";

  /*
   * The landing page, v2 (the developer's reference, 2026-11-03): a wanderer with a glowing staff on a stone path, a
   * cathedral across a lake, graves in the foreground. Three painted layers from his export
   * (tools/landing/make_assets.py): the clean plate and the foreground cut out of it pixel for pixel; the title is
   * text, "HERO CHRONICLES" in Cinzel, engraved silver (bootLook.ts TITLE_SVG, the splash's own markup). Between
   * plate and foreground, the mist: one WebGL canvas since 2026-11-03 (landing/mist.ts - it rolls, breathes, parts
   * round the pointer and rings out from a press), the three CSS strips of v2's first version only where WebGL is
   * not there. A breathing violet on the staff and the rose window, a few fireflies. Reduced motion stops the glows,
   * the fireflies and the parallax (his brief) and leaves the mist a slow drift that answers no pointer (2026-11-04,
   * mist.ts says why); a hidden tab pauses it. `?mist=debug` labels how the mist is drawn, why, and its frame rate.
   * Every control and word is HTML.
   *
   * The music starts on the visitor's first press (a browser allows no sound before one).
   *
   * The scene is one 16:9 box sized like `object-fit: cover` (container units), so the glows and the mist stay on
   * the painting's own places at any window; `--fx`/`--fy` are its object-position.
   */
  let {
    stats,
    busy = false,
    onPlay,
    onDrawn,
  }: {
    /** The server's counts (GET /api/stats); null until they arrive. */
    stats: StatsView | null;
    /** A game start is under way: PLAY waits. */
    busy?: boolean;
    /** PLAY: a guest account (or the one this browser already has), then the name window or the village. */
    onPlay: () => void;
    /**
     * The page is drawn: its picture decoded and its title's face (Cinzel) loaded (or failed to come). index.html's boot splash covers the
     * page until then (App.svelte) - the landing never shows as a black page waiting for its painting.
     */
    onDrawn?: () => void;
  } = $props();

  const fmt = (n: number) => n.toLocaleString("en-US");

  // The page's music (audio/landingMusic.ts): fetched on arrival, started by the
  // visitor's first press - a browser allows no sound before one - and faded
  // out as the page goes. A press on the switch, on PLAY or in the name window
  // over the page does not count as that first press: the switch decides for
  // itself, and the other two lead straight into the game, so starting there
  // would be a few seconds of music fading straight out.
  const music = landingMusic();
  let musicOn = $state(music.on);
  const GESTURES = ["pointerdown", "keydown", "touchend"] as const;
  function firstPress(e: Event) {
    const t = e.target as Element | null;
    if (t?.closest?.(".sound, .play, .name")) return;
    for (const g of GESTURES) window.removeEventListener(g, firstPress, true);
    music.firstGesture();
  }

  // A hidden tab pauses every animation; reduced motion has none to pause and no parallax.
  let hidden = $state(typeof document !== "undefined" && document.visibilityState === "hidden");
  function onVisibility() {
    hidden = document.visibilityState === "hidden";
    if (hidden) { cancelAnimationFrame(raf); raf = 0; mist?.stop(); }
    else mist?.start();
  }
  const reducedQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;

  // Parallax on the mouse: the mist strips and the foreground a few px against the plate, eased in one rAF loop that
  // stops once it has caught up. Transforms only, written straight to the layers.
  const layers: HTMLElement[] = $state([]);
  const DEPTH = [2, 4, 6, 2, 8]; // far mist, mid mist, low mist, foreground, the veil over it - px at the window's edge
  let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
  function step() {
    cx += (tx - cx) * 0.08;
    cy += (ty - cy) * 0.08;
    layers.forEach((el, i) => { if (el) el.style.transform = `translate3d(${(cx * DEPTH[i]!).toFixed(2)}px, ${(cy * DEPTH[i]! * 0.5).toFixed(2)}px, 0)`; });
    mist?.parallax(cx, cy);
    raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.002 ? requestAnimationFrame(step) : 0;
  }

  // The mist (landing/mist.ts): "pending" until onMount has tried WebGL (or while it waits for the splash's), then
  // "gl", or "css" - the CSS strips.
  let mistMode = $state<"pending" | "gl" | "css">("pending");
  /** Why the mist is the CSS strips: no WebGL, a shader that would not build, a context the GPU took back. */
  let mistFailure = $state<string | null>(null);
  /** Where the mist's canvas goes: the splash's own canvas is moved in here, or one made here (useMist). */
  let mistSlot: HTMLDivElement | undefined = $state();
  let mistCanvas: HTMLCanvasElement | null = null;
  let mist: Mist | null = null;
  let gone = false;
  let mistBox: DOMRect | null = null;
  let mistResize: ResizeObserver | null = null;
  /** The pointer in the mist's own 0..1 (the painting's box, which is wider or taller than the window). */
  function mistAt(e: PointerEvent): [number, number] | null {
    if (!mist || !mistCanvas) return null;
    mistBox ??= mistCanvas.getBoundingClientRect();
    if (!mistBox.width || !mistBox.height) return null;
    return [(e.clientX - mistBox.left) / mistBox.width, (e.clientY - mistBox.top) / mistBox.height];
  }
  /** What a press on the page is not "into the mist" on: a control, a link, a window over the page. */
  const UI = "button, a, input, label, nav, .name .card";

  function onPointer(e: PointerEvent) {
    if (reducedQuery?.matches || hidden) return;
    const at = mistAt(e);
    // a mouse stirs the mist as it passes; a finger only while it is down (a pen likewise)
    if (at && (e.pointerType === "mouse" || e.buttons)) mist!.pointer(at[0], at[1]);
    if (e.pointerType !== "mouse") return;
    tx = (e.clientX / innerWidth) * 2 - 1;
    ty = (e.clientY / innerHeight) * 2 - 1;
    if (!raf) raf = requestAnimationFrame(step);
  }
  function onPress(e: PointerEvent) {
    if (reducedQuery?.matches || hidden) return;
    if ((e.target as Element | null)?.closest?.(UI)) return;
    const at = mistAt(e);
    if (at) { mist!.lift(); mist!.press(at[0], at[1]); mist!.pointer(at[0], at[1]); }
  }
  function onLift(e: PointerEvent) {
    if (e.pointerType !== "mouse") mist?.lift();
  }
  function onLeave(e: MouseEvent) {
    if (!e.relatedTarget) mist?.lift();
  }
  /**
   * The mist this page shows. Under index.html's splash it is the splash's own (boot/bootMist.ts, kept in
   * landing/mistKeeper.ts), taken over as the splash fades: the very canvas moves in here, so the mist that was
   * already rolling goes on rolling - it never starts again. Without one (no splash, no WebGL there, a shader that
   * failed), the page makes its own, as it always did.
   */
  function startMist() {
    if (!mistSlot) { mistMode = "css"; return; }
    if (splashPresent()) {
      onSplashFade(adoptSplashMist);
      if (splashMist()) return; // under the splash until it fades: "pending", the slot empty
    }
    const kept = takeMist();
    if (kept) useMist(kept);
    else ownMist();
  }
  function adoptSplashMist() {
    if (gone) return;
    releaseFromSplash();
    const m = takeMist();
    if (m) {
      if (mist && mist !== m) dropOwn();
      useMist(m);
    } else if (!mist && mistMode !== "css") ownMist();
  }
  function ownMist() {
    const canvas = document.createElement("canvas");
    canvas.className = "bl-gl";
    const m = createMist(canvas, { mask: maskUrl, calm: !!reducedQuery?.matches, onFail: mistFailed }, mistFailed);
    if (!m) { mistMode = "css"; return; }
    useMist(m);
  }
  function useMist(m: Mist) {
    if (!mistSlot) return;
    mist = m;
    mistCanvas = m.element;
    mistBox = null;
    mistSlot.appendChild(mistCanvas);
    mistCanvas.addEventListener("webglcontextlost", onContextLost);
    mistMode = "gl";
    m.setCalm(!!reducedQuery?.matches);
    m.resize();
    if (hidden) m.stop(); else m.start();
    mistResize?.disconnect();
    mistResize = typeof ResizeObserver === "function" ? new ResizeObserver(() => { mistBox = null; mist?.resize(); }) : null;
    mistResize?.observe(mistCanvas);
  }
  function dropOwn() {
    mistCanvas?.removeEventListener("webglcontextlost", onContextLost);
    mistCanvas?.remove();
    mist?.destroy();
    mist = null;
    mistCanvas = null;
  }
  function mistFailed(why: MistFailure) {
    mistFailure = why;
    dropOwn();
    mistMode = "css";
  }
  function onContextLost(e: Event) {
    e.preventDefault();
    mistFailed("context-lost");
  }
  /** Reduced motion switched while the page is open: the mist goes on at the pace it now should have. */
  function onReducedChange() {
    reduced = !!reducedQuery?.matches;
    mist?.setCalm(reduced);
  }
  let reduced = $state(!!reducedQuery?.matches);

  // `?mist=debug`: a small label with the mist's mode (webgl / css / static), why, and the frames a second - the
  // WebGL loop's own count, or the page's frames where the mist is CSS.
  const mistDebug = typeof location !== "undefined" && new URLSearchParams(location.search).get("mist") === "debug";
  let debugText = $state("");
  function debugTick() {
    const st = mistStatus({ renderer: mistMode, failure: mistFailure, reduced, hidden, loaded: !!mist?.loaded });
    const now = performance.now();
    const fps = mist ? mist.meter.fps(now) : pageMeter.fps(now);
    debugText = `mist: ${st.mode} | ${st.reason} | ${fps} fps`;
  }
  const pageMeter = new FpsMeter();
  let debugRaf = 0;
  const pageFrame = (t: number) => { pageMeter.tick(t); debugRaf = requestAnimationFrame(pageFrame); };
  onMount(() => {
    if (!mistDebug) return;
    debugRaf = requestAnimationFrame(pageFrame);
    const id = setInterval(debugTick, 500);
    debugTick();
    return () => { clearInterval(id); cancelAnimationFrame(debugRaf); };
  });
  const dropBox = () => (mistBox = null);

  onMount(() => {
    music.arm();
    for (const g of GESTURES) window.addEventListener(g, firstPress, true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPress, { passive: true });
    window.addEventListener("pointerup", onLift, { passive: true });
    window.addEventListener("pointercancel", onLift, { passive: true });
    window.addEventListener("resize", dropBox, { passive: true });
    document.addEventListener("mouseout", onLeave);
    reducedQuery?.addEventListener?.("change", onReducedChange);
    startMist();
  });
  onDestroy(() => {
    for (const g of GESTURES) window.removeEventListener(g, firstPress, true);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("pointerdown", onPress);
    window.removeEventListener("pointerup", onLift);
    window.removeEventListener("pointercancel", onLift);
    window.removeEventListener("resize", dropBox);
    document.removeEventListener("mouseout", onLeave);
    reducedQuery?.removeEventListener?.("change", onReducedChange);
    cancelAnimationFrame(raf);
    mistResize?.disconnect();
    gone = true;
    // the loading screen after PLAY takes this very mist over (landing/mistKeeper.ts); nobody does: it is dropped
    if (mist) {
      mistCanvas?.removeEventListener("webglcontextlost", onContextLost);
      mist.parallax(0, 0);
      mist.lift();
      holdMist(mist);
    }
    mist = null;
    music.leave();
  });

  // Drawn: the painting decoded and the title's face loaded - or failed, or DRAWN_CAP_MS passed (a request that never
  // ends must not leave the splash over the page for good). The face first, so the title the splash hands over to is
  // never drawn in another one.
  const DRAWN_CAP_MS = 10000;
  let plateImg: HTMLImageElement | undefined = $state();
  onMount(() => {
    let off = false;
    const done = () => { if (!off) { off = true; onDrawn?.(); } };
    const decoded = (img?: HTMLImageElement) =>
      img && typeof img.decode === "function" ? img.decode().catch(() => {}) : Promise.resolve();
    const face = (): Promise<unknown> => {
      try {
        return typeof document !== "undefined" && document.fonts?.load ? document.fonts.load(TITLE_FONT, TITLE_TEXT).catch(() => {}) : Promise.resolve();
      } catch {
        return Promise.resolve();
      }
    };
    void Promise.all([decoded(plateImg), face()]).then(done);
    const cap = setTimeout(done, DRAWN_CAP_MS);
    return () => { off = true; clearTimeout(cap); };
  });
  // Under the splash the page's words, controls and lights wait, and come in as it fades (its title is where the
  // splash's own title is, so that one stays).
  let veiled = $state(splashPresent());
  onMount(() => {
    if (veiled) onSplashFade(() => (veiled = false));
  });

  // The play a window came from gets the focus back when the window is gone (the page as it was before the press).
  let opener: HTMLElement | null = null;
  function play(e: MouseEvent, go: () => void) {
    opener = e.currentTarget as HTMLElement;
    go();
  }
  $effect(() => {
    if (busy || !opener) return;
    const b = opener;
    opener = null;
    queueMicrotask(() => { if (b.isConnected) b.focus({ preventScroll: true }); });
  });
  function toggleSound() {
    musicOn = music.toggle();
    for (const g of GESTURES) window.removeEventListener(g, firstPress, true);
  }

  const V = "/landing/v2/";
  // the very file the boot splash drew, when there was one (bootLook.ts splashPicked says why)
  const picked = splashPicked();
  // the scene's drawn width: the window's, or wider when the window is taller than 16:9
  const SIZES = "max(100vw, 177.7vh)"; // not 177.78: at exactly 16:9 that rounds past 1920 and fetches the 2560
  const srcset = (name: string) => [1280, 1920, 2560, 3840].map((w) => `${V}${name}-${w}.webp ${w}w`).join(", ");
  // fireflies over the lake shore and the path: left %, top % of the painting, seconds of a loop, its offset
  const FLIES = [[37, 60, 9, 0], [44, 66, 12, 3], [53, 61, 10, 6], [61, 67, 13, 1], [33, 72, 11, 5], [79, 63, 14, 8], [49, 55, 15, 4]] as const;
</script>

<div class="landing" class:paused={hidden} class:veiled>
  <div class="scene">
    <picture>
      {#if !picked}<source type="image/webp" srcset={srcset("plate")} sizes={SIZES} />{/if}
      <img class="plate" bind:this={plateImg} src={picked?.plate ?? `${V}plate-1920.jpg`} alt="A hooded wanderer with a glowing violet staff walks a stone path towards a cathedral across a lake at night" fetchpriority="high" decoding="async" />
    </picture>
    <div class="glows" aria-hidden="true">
      <div class="glow staff"></div>
      <div class="glow rose"></div>
      <div class="glow mirror"></div>
    </div>
    {#if mistMode === "css"}
      <div class="fogs" aria-hidden="true">
        <div class="fog far" bind:this={layers[0]}><i></i></div>
        <div class="fog mid" bind:this={layers[1]}><i></i></div>
        <div class="fog low" bind:this={layers[2]}><i></i></div>
      </div>
    {/if}
    <picture>
      <source type="image/webp" srcset={srcset("fore")} sizes={SIZES} />
      <img class="fore" bind:this={layers[3]} src="{V}fore-1920.png" alt="" decoding="async" />
    </picture>
    {#if mistMode === "css"}
      <!-- a thin veil over the foreground's own ground, so the cut-out's edge never shows against the mist behind it -->
      <div class="fog veil" aria-hidden="true" bind:this={layers[4]}><i></i></div>
    {:else}
      <!-- the mist (landing/mist.ts), over the foreground: its valley layers masked off the foreground, its veil on it.
           Its canvas is the splash's own, moved in here, or one made here (startMist). -->
      <div class="mistslot" bind:this={mistSlot} aria-hidden="true"></div>
    {/if}
    <div class="flies" aria-hidden="true">
      {#each FLIES as [x, y, d, dl]}
        <span style="left: {x}%; top: {y}%; --d: {d}s; --dl: -{dl}s"></span>
      {/each}
    </div>
  </div>

  <!-- The page's words and controls in one column (2026-11-04, the developer's 960x830 report): the menu, the title
       under it, then the room left, then PLAY and the counts. Nothing is placed on its own any
       more, so nothing can stand over anything else; on a short window the title gives way first, then the counts
       (tools/screen_fit/landing_grid.cjs holds it over a grid of sizes). -->
  <div class="ui">
  <header class="top">
    <nav aria-label="Sound">
      <button class="sound" onclick={toggleSound} aria-pressed={musicOn} aria-label="Music" title={musicOn ? "Music on" : "Music off"}>
        {@render soundIcon(musicOn)}
      </button>
    </nav>
  </header>

  <!-- the game's name as text (bootLook.ts TITLE_SVG): the splash's very markup, in the splash's very place -->
  <h1 class="title">{@html TITLE_SVG}</h1>

  <div class="room" aria-hidden="true"></div>

  <div class="bottom">
    <div class="plays">
      <button class="play main" disabled={busy} onclick={(e) => play(e, onPlay)}>
        <span class="frame" aria-hidden="true"></span>
        <span class="lbl">PLAY</span><span class="sep" aria-hidden="true"></span><small>AS A GUEST</small>
      </button>
    </div>
    <!-- Only the server's numbers (/api/stats); until they arrive the row is not there - never a stand-in count. -->
    {#if stats}
      <div class="stats">
        <span class="rule" aria-hidden="true"></span>
        <span class="stat"><span class="live-dot" aria-hidden="true"></span><b class="live">{fmt(stats.live)}</b> LIVE PLAYERS</span>
        <span class="vsep" aria-hidden="true"></span>
        <span class="stat"><b>{fmt(stats.total)}</b> TOTAL HEROES</span>
        <span class="rule" aria-hidden="true"></span>
      </div>
    {/if}
  </div>
  </div>

  {#if mistDebug}
    <output class="mistdebug" aria-live="off">{debugText}</output>
  {/if}
</div>

{#snippet soundIcon(on: boolean)}
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path fill="currentColor" d="M3 9.5h3.6L11 5.6v12.8l-4.4-3.9H3z"/>
    {#if on}
      <path d="M14.5 9.2a4 4 0 0 1 0 5.6M17 6.7a7.5 7.5 0 0 1 0 10.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    {:else}
      <path d="M15 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    {/if}
  </svg>
{/snippet}

<style>
  .landing {
    /* one px of the 1920x1080 design at this window: a length, resolved in the children against this container */
    --u: min(calc(100cqw / 1920), calc(100cqh / 1080));
    --ink: #e6e8f2; --muted: #a9adc4; --silver: #c9cdda; --live: #3ee0b8;
    position: relative; width: 100%; height: 100vh; height: 100dvh; overflow: hidden; container-type: size;
    background: #070a17; color: var(--ink);
  }

  /* ---- the scene: a 16:9 box covering the window, focused on the wanderer and the cathedral ---- */
  .scene {
    --fx: 0.5; --fy: 0.55;
    --sw: max(100cqw, calc(100cqh * 16 / 9)); --sh: max(100cqh, calc(100cqw * 9 / 16));
    position: absolute; width: var(--sw); height: var(--sh);
    left: calc((100cqw - var(--sw)) * var(--fx)); top: calc((100cqh - var(--sh)) * var(--fy));
  }
  .scene img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 50%; display: block; }
  .scene .fore { z-index: 3; will-change: transform; }
  .scene::after { /* the title's sky and the controls' ground a little darker, as in the reference */
    content: ""; position: absolute; inset: 0; z-index: 5; pointer-events: none;
    background: linear-gradient(180deg, rgba(4, 6, 16, .45), transparent 22%, transparent 64%, rgba(4, 6, 16, .55)); }

  /* the violet light: the staff's crystal, the rose window, its streak on the lake */
  .glows { position: absolute; inset: 0; z-index: 1; pointer-events: none; }
  .glow { position: absolute; border-radius: 50%; pointer-events: none; translate: -50% -50%;
    animation: pulse 4.6s ease-in-out infinite; will-change: opacity; }
  .glow.staff { left: 30%; top: 47.7%; width: 7%; aspect-ratio: 1; background: radial-gradient(circle, rgba(190, 120, 255, .55), rgba(150, 80, 255, .18) 38%, transparent 68%); }
  .glow.rose { left: 72.9%; top: 30.9%; width: 5%; aspect-ratio: 1; background: radial-gradient(circle, rgba(200, 140, 255, .5), rgba(160, 100, 255, .14) 40%, transparent 68%); animation-duration: 6.2s; animation-delay: -2s; }
  .glow.mirror { left: 72.7%; top: 54%; width: 3%; aspect-ratio: 0.3; background: radial-gradient(ellipse, rgba(190, 130, 255, .35), transparent 70%); animation-duration: 6.2s; animation-delay: -2s; }
  @keyframes pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }

  /* the mist: thin over the valley, thicker low and at the lake; one texture, three strips, three speeds. Its mask
     (baked from the foreground's alpha) thins it from the top down and lets it fade before the foreground's cut
     edge, so no edge of mist shows against the ground in front. */
  .fogs { position: absolute; inset: 0; z-index: 2; pointer-events: none;
    -webkit-mask: url("/landing/v2/fog-mask.png") 0 0 / 100% 100% no-repeat;
    mask: url("/landing/v2/fog-mask.png") 0 0 / 100% 100% no-repeat; }
  .fog { position: absolute; left: -2%; right: -2%; will-change: transform; }
  .fog i { position: absolute; top: 0; bottom: 0; left: 0; width: 200%; will-change: transform;
    background: url("/landing/v2/fog.png") repeat-x 0 0 / 50% 100%;
    background-image: image-set(url("/landing/v2/fog.webp") type("image/webp"), url("/landing/v2/fog.png") type("image/png"));
    animation: drift-r 150s linear infinite; }
  .fog.far { top: 40%; height: 24%; opacity: .5; }
  .fog.mid { top: 47%; height: 28%; opacity: .36; }
  .fog.mid i { animation-name: drift-l; animation-duration: 105s; background-position: 37% 0; }
  .fog.low { top: 54%; height: 28%; opacity: .28; }
  .fog.low i { animation-duration: 72s; background-position: 71% 0; }
  /* over the foreground, low: the reference's mist across the bottom corners */
  .fog.veil { z-index: 4; top: 64%; height: 50%; opacity: .26; pointer-events: none;
    -webkit-mask-image: linear-gradient(90deg, #000, rgba(0, 0, 0, .35) 35%, rgba(0, 0, 0, .35) 65%, #000);
    mask-image: linear-gradient(90deg, #000, rgba(0, 0, 0, .35) 35%, rgba(0, 0, 0, .35) 65%, #000); }
  .fog.veil i { animation-name: drift-l; animation-duration: 90s; background-position: 13% 0; }
  @keyframes drift-r { from { transform: translate3d(-50%, 0, 0); } to { transform: translate3d(0, 0, 0); } }
  @keyframes drift-l { from { transform: translate3d(0, 0, 0); } to { transform: translate3d(-50%, 0, 0); } }

  .flies { position: absolute; inset: 0; z-index: 6; pointer-events: none; }
  .flies span { position: absolute; width: max(3px, calc(var(--u) * 4)); aspect-ratio: 1; border-radius: 50%;
    background: #f1e2ff; box-shadow: 0 0 6px 2px rgba(200, 150, 255, .7);
    animation: fly var(--d) ease-in-out var(--dl) infinite; will-change: transform, opacity; }
  @keyframes fly {
    0% { transform: translate3d(0, 0, 0); opacity: 0; }
    20% { opacity: .9; }
    50% { transform: translate3d(calc(var(--u) * 26), calc(var(--u) * -18), 0); opacity: .35; }
    75% { opacity: .85; }
    100% { transform: translate3d(calc(var(--u) * -14), calc(var(--u) * -34), 0); opacity: 0; }
  }

  /* the mist's canvas: the painting's box, drawn at half its size (mist.ts) and scaled up - soft on purpose. The
     canvas itself is index.html's `.bl-gl` (it may be the splash's, moved in). */
  .scene .mistslot { position: absolute; inset: 0; z-index: 4; pointer-events: none; }
  .mistslot :global(canvas) { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }

  /* Under index.html's splash: the words, the controls and the lights wait, and come in as the
     splash fades (its title stands where this one does, so the title is not faded). */
  .top, .bottom, .glows, .flies { transition: opacity 0.45s ease-out; }
  .veiled :is(.top, .bottom, .glows, .flies) { opacity: 0; }

  .paused .scene *, .paused .live-dot { animation-play-state: paused !important; }
  /* Reduced motion: no pulse, no fireflies; the CSS mist (no WebGL) keeps a drift four times slower, as the WebGL
     one keeps its calm one (mist.ts) - a still mist read as a broken page. */
  @media (prefers-reduced-motion: reduce) {
    .glow, .flies span, .live-dot { animation: none !important; }
    .glow { opacity: .8; }
    .flies { display: none; }
    .fog i { animation-duration: 600s; }
    .fog.mid i { animation-duration: 420s; }
    .fog.low i { animation-duration: 288s; }
    .fog.veil i { animation-duration: 360s; }
  }

  .mistdebug { position: absolute; z-index: 60; left: 8px; bottom: 8px; padding: 3px 7px; pointer-events: none;
    background: rgba(0, 0, 0, .72); color: #9ef7d2; font: 12px/1.3 ui-monospace, Consolas, monospace; white-space: nowrap; }

  /* ---- the controls: HTML in the PC kit's letters (Cinzel over Manrope), silver and violet ---- */
  .landing button { background: none; border: 0; border-radius: 0; padding: 0; color: inherit; font: inherit; }
  .landing :focus-visible { outline: 2px solid #f4ecff; outline-offset: 4px; }

  /* The column the words and controls stand in. At 1920x1080: the menu's top 46 px down, the title's 92, and the
     last row (the counts, or PLAY while the counts are not there) 46 px up - as far from the foot as the menu
     is from the top. */
  .ui {
    --nav-f: clamp(13px, calc(var(--u) * 15), 20px); /* the menu's letters; its line is 1.4 of them */
    position: absolute; inset: 0; z-index: 10; box-sizing: border-box; display: flex; flex-direction: column; align-items: center;
    padding: calc(var(--u) * 46) 0; pointer-events: none; }
  .top, .bottom { pointer-events: auto; }
  /* the menu's line is 1.4 of its letters, as index.html's .bl-nav is: the title under it stands where the splash's
     does, to the pixel (the sound button alone is only 1.25 of them tall) */
  .top { flex: none; align-self: flex-end; margin-right: calc(var(--u) * 72); height: calc(var(--nav-f) * 1.4); display: flex; align-items: center; }
  .top nav { flex: 1 1 auto; display: flex; align-items: center; gap: calc(var(--u) * 46); }
  .top nav button {
    display: flex; align-items: center; gap: 10px; text-decoration: none; white-space: nowrap; line-height: 1.4;
    font: 600 var(--nav-f) / 1.4 Manrope, sans-serif; letter-spacing: .22em; color: var(--ink);
    text-shadow: 0 1px 3px rgba(0, 0, 0, .8); }
  .top nav button:hover:not(:disabled) { color: #fff; text-shadow: 0 0 12px rgba(214, 170, 255, .8); }
  .top nav button:disabled { opacity: 1; cursor: var(--cursor); }
  .top nav svg { width: 1.25em; height: 1.25em; }
  .top .sound { padding: 4px; margin: -4px; }
  .top .sound[aria-pressed="false"] { color: var(--muted); }

  /* The title: under the menu, never beside it on its line; the one part that gives way when the window is short -
     it shrinks (a flex item, the words kept whole by the SVG's view box) down to 34 px, the room under it going first.
     The same box, size and shadow as index.html's .bl-title svg, so the splash's title and this one are one. */
  .title { flex: 0 1 auto; min-height: 34px; width: 100%; box-sizing: border-box; margin: max(8px, calc(var(--u) * 46 - var(--nav-f) * 1.4)) 0 0;
    display: flex; justify-content: center; pointer-events: none; }
  .title :global(svg) { display: block; width: min(calc(var(--u) * 960), 100%); height: auto; max-height: 100%; overflow: visible;
    filter: drop-shadow(0 3px 6px rgba(0, 0, 0, .55)) drop-shadow(0 0 10px rgba(0, 0, 0, .35)); }
  .room { flex: 1 1 0; min-height: 8px; }

  .bottom { flex: none; width: 100%; box-sizing: border-box; padding: 0 16px; display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * 34); }
  /* the row PLAY stands in, centred */
  .plays { display: flex; flex-wrap: wrap; justify-content: center; gap: calc(var(--u) * 34); align-items: stretch; }

  /* PLAY: a chamfered plate, a 1.5 px rim, the label | its line */
  .play {
    --c: max(7px, calc(var(--u) * 12)); /* the cut corner */
    --chamfer: polygon(var(--c) 0, calc(100% - var(--c)) 0, 100% var(--c), 100% calc(100% - var(--c)), calc(100% - var(--c)) 100%, var(--c) 100%, 0 calc(100% - var(--c)), 0 var(--c));
    position: relative; isolation: isolate; display: inline-flex; align-items: center; justify-content: center;
    gap: calc(var(--u) * 20); min-width: calc(var(--u) * 600); min-height: max(48px, calc(var(--u) * 76)); padding: 0 max(28px, calc(var(--u) * 40));
    cursor: var(--cursor-pointer); transition: transform .08s, filter .15s; }
  /* its side room: `.landing button` above zeroed the padding, so on a narrow window the words met the rim; at
     1920 the label already has 33 px each side inside the 600, so nothing there moves */
  .landing .play { padding: 0 max(16px, calc(var(--u) * 32)); }
  .play .frame { position: absolute; inset: 0; z-index: -1; clip-path: var(--chamfer); transition: background .15s; }
  .play .frame::after { content: ""; position: absolute; inset: 1.5px; clip-path: var(--chamfer); transition: background .15s; }
  .play { --lbl: clamp(15px, calc(var(--u) * 23), 30px); }
  .play .lbl { font: 600 var(--lbl) Cinzel, Georgia, serif; letter-spacing: .1em; white-space: nowrap; }
  .play small { font: 600 clamp(13px, calc(var(--u) * 14), 18px) Cinzel, Georgia, serif; letter-spacing: .14em; white-space: nowrap; }
  .play .sep { align-self: center; width: 1px; height: calc(var(--u) * 30); min-height: 18px; }
  /* PLAY: light violet, its own glow */
  .play.main { color: #2a1640; }
  .play.main::before { content: ""; position: absolute; inset: calc(var(--u) * -30) calc(var(--u) * -46); z-index: -2;
    background: radial-gradient(closest-side, rgba(220, 170, 255, .75) 50%, rgba(214, 160, 255, .28) 76%, transparent); opacity: .65; transition: opacity .15s; }
  .play.main .frame { background: linear-gradient(180deg, #fbefff, #e3c3f7); }
  .play.main .frame::after { background: linear-gradient(180deg, #ecd4fb 0%, #dcb6f5 55%, #cfa3ef 100%); box-shadow: inset 0 0 18px rgba(255, 255, 255, .5); }
  .play.main small { color: #5b3a7c; }
  .play.main .sep { background: rgba(60, 30, 90, .35); }
  .play.main:hover:not(:disabled)::before, .play.main:focus-visible::before { opacity: 1; }
  .play.main:hover:not(:disabled) .frame::after { background: linear-gradient(180deg, #faf0ff 0%, #eed6fd 55%, #e2c2f8 100%); }

  .play:active:not(:disabled) { transform: translateY(1px); }
  .play:disabled { opacity: .55; cursor: var(--cursor); }

  /* the counts, between two silver lines */
  .stats { display: flex; align-items: center; gap: calc(var(--u) * 28); white-space: nowrap; }
  .stats .rule { width: calc(var(--u) * 110); height: 1px; background: linear-gradient(90deg, transparent, rgba(201, 205, 218, .7), transparent); }
  .stats .vsep { width: 1px; height: calc(var(--u) * 26); min-height: 16px; background: rgba(201, 205, 218, .5); }
  .stat { display: flex; align-items: center; gap: 12px; font: 600 clamp(13px, calc(var(--u) * 16), 21px) Manrope, sans-serif; letter-spacing: .2em; color: var(--silver); text-shadow: 0 1px 3px rgba(0, 0, 0, .9); }
  .stat b { font: 700 clamp(16px, calc(var(--u) * 24), 32px) Cinzel, Georgia, serif; letter-spacing: .04em; color: #f2f3f8; }
  .stat b.live { color: var(--live); }
  .live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--live); box-shadow: 0 0 10px var(--live); animation: blink 2s infinite; }
  @keyframes blink { 50% { opacity: .35; } }

  /* A short landscape window (a phone on its side without the stage, a squat browser): PLAY's small line goes
     under the label. */
  @media (max-height: 500px) and (min-width: 701px) {
    .scene { --fy: 0.45; }
    .ui { padding: 14px 0; }
    .title { margin-top: max(6px, calc(36px - var(--nav-f) * 1.4)); }
    .title :global(svg) { width: min(40cqw, 420px, 100%); }
    .play { flex-wrap: wrap; column-gap: 12px; row-gap: 0; min-width: 0; }
    .landing .play { padding: 6px 30px; }
    .play .lbl { letter-spacing: .06em; }
    .play .sep { display: none; }
    .bottom { gap: 10px; }
    .top { margin-right: 20px; }
    .top nav { gap: 22px; }
  }

  /* An upright window: the painting as a band across the middle, cut so the wanderer and the cathedral are both in
     it, fading into a blurred copy of itself; the title above, PLAY below. */
  @media (max-width: 700px) {
    /* blurred this much, index.html's inlined 240 px plate (--bl-lqip) is the 1280 one - and needs no request */
    .landing::before { content: ""; position: absolute; inset: -40px; filter: blur(18px) brightness(.5) saturate(.9);
      background: #0b0f22 var(--bl-lqip, url("/landing/v2/plate-1280.webp")) 30% 50% / cover no-repeat; }
    .scene { --sw: calc(100cqw / 0.6); --sh: calc(100cqw / 0.6 * 9 / 16);
      left: calc(100cqw / 0.6 * -0.215); top: calc(40cqh - 100cqw / 0.6 * 9 / 32);
      -webkit-mask-image: linear-gradient(180deg, transparent, #000 14%, #000 84%, transparent);
      mask-image: linear-gradient(180deg, transparent, #000 14%, #000 84%, transparent); }
    .ui { padding: 14px 16px; }
    .top { align-self: stretch; margin-right: 0; }
    .top nav { justify-content: flex-end; gap: 8px; }
    .top nav button { letter-spacing: .14em; }
    /* where v2 had it: max(64px, 9cqh) from the top */
    .title { margin-top: max(8px, calc(max(64px, 9cqh) - 14px - var(--nav-f) * 1.4)); }
    .title :global(svg) { width: min(100%, 520px); }
    .bottom { padding: 0; gap: 16px; }
    .plays { flex-direction: column; flex-wrap: nowrap; width: 100%; max-width: 440px; gap: 12px; }
    .play { flex-wrap: wrap; column-gap: 12px; row-gap: 2px; min-width: 0; width: 100%; }
    .landing .play { padding: 8px 16px; }
    .play .sep { display: none; }
    .play { --lbl: 16px; }
    .stats { gap: 14px; }
    .stats .rule { display: none; }
    .stat { letter-spacing: .12em; gap: 8px; }
  }

  /* A very short window (a zoomed-in browser, a phone's strip): the counts give way before anything is cut - PLAY
     stays whole (landing_grid.cjs). */
  @container (max-height: 380px) {
    .stats { display: none; }
  }
  @container (max-height: 300px) {
    .bottom, .plays { gap: 8px; }
    .landing .play { min-height: 40px; padding-top: 3px; padding-bottom: 3px; row-gap: 0; }
  }
</style>
