<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { randomTip, TIP_ROTATE_MS } from "./tips";
  import { FINISH, finishFill, finishFillMs, finishTotalMs, ringProgress } from "./loadingRing";
  import { PLATE_FALLBACK, PLATE_SIZES, PLATE_SRCSET, TITLE_FONT, TITLE_SVG, TITLE_TEXT, splashPicked } from "./boot/bootLook";
  import { splashPresent } from "./boot/bootSplash";
  import { holdMist, takeMist } from "./landing/mistKeeper";
  import type { Mist } from "./landing/mist";

  let {
    message = "Loading…",
    /**
     * 0..1 when the caller genuinely knows how far along it is, else null.
     * The line FILLS with it: eased, so a burst of finished files does not
     * snap it across, and never backwards. null is a glint running along it - the
     * screen has nothing true to say about how far along it is.
     */
    progress = null,
    /**
     * Where the stage the load is in now ends, 0..1 (loadingRing.ts's
     * ringProgress): inside a stage that reports nothing, the line creeps
     * toward it rather than standing still, and never reaches it before the
     * caller's own `progress` does. null: no stage known.
     */
    ceiling = null,
    /**
     * THE ESCAPE HATCH, and only when a caller supplies one.
     *
     * Nothing on this screen is on a timer: the pre-battle warm-up used to
     * reveal a half-built fight when its ceiling expired, and the fix was to
     * let only the scene end it (see App.svelte's beginWarm). That leaves one
     * case with no way out at all — a request that neither finishes nor fails.
     * Phaser's `loader.timeout` defaults to 0 and this game never sets it, so
     * a hung sheet fires neither COMPLETE nor an error and the wait is
     * genuinely forever. So after a hard limit the PLAYER is offered the way
     * out, in as many words. Still no timer reveals anything.
     */
    action = null,
    /**
     * The same line and message INSIDE a window's own panel (the developer,
     * 2026-10-12: one loading design
     * everywhere) rather than over the whole screen: it fills its positioned
     * parent, on that parent's own background, with no tips.
     */
    inline = false,
    /**
     * What it covers is ready. The line runs to 100%, holds, the screen fades
     * (loadingRing.ts FINISH), and THEN `onFinished` - the caller removes the
     * screen there and starts whatever was waiting for it to go. The end runs
     * on timers, not on frames, so a backgrounded tab still gets there.
     */
    done = false,
    onFinished,
  }: {
    message?: string;
    progress?: number | null;
    ceiling?: number | null;
    action?: { label: string; onclick: () => void } | null;
    inline?: boolean;
    done?: boolean;
    onFinished?: () => void;
  } = $props();

  // Rotate rather than pick once: on a slow link this screen can outlast a
  // single tip, and one tip held for ten seconds reads as a frozen screen.
  // On a fast link it never gets to rotate at all — the screen is gone first.
  let tip = $state(randomTip());
  const rotate = setInterval(() => {
    // Avoid repeating the tip currently on screen (only possible with >1 tip).
    let next = randomTip();
    for (let i = 0; i < 4 && next === tip; i++) next = randomTip();
    tip = next;
  }, TIP_ROTATE_MS);
  onDestroy(() => clearInterval(rotate));

  const target = $derived(progress === null ? null : Math.min(1, Math.max(0, progress)));
  // What the line shows: starts where the caller already is (a second screen
  // of the same load picks up where the first left off, it does not refill
  // from empty), then eases towards the target every frame.
  let shown = $state(0);
  let started = false;
  $effect(() => {
    if (target !== null && !started) { started = true; shown = target; }
  });
  // The end (see `done`): where the line was when it started, and when.
  let finishing = $state(false);
  let fading = $state(false);
  let finishFrom = 0;
  let finishT0 = 0;
  const finishTimers: ReturnType<typeof setTimeout>[] = [];
  $effect(() => {
    if (!done || finishing) return;
    finishing = true;
    // a screen with no number runs its line from empty
    finishFrom = target === null ? 0 : shown;
    if (target === null) shown = 0;
    finishT0 = performance.now();
    finishTimers.push(setTimeout(() => (fading = true), finishFillMs(finishFrom) + FINISH.HOLD_MS));
    finishTimers.push(setTimeout(() => { shown = 1; onFinished?.(); }, finishTotalMs(finishFrom)));
  });
  onDestroy(() => finishTimers.forEach(clearTimeout));

  /*
   * The whole screen: index.html's loading look (the developer's brief, 2026-11-05) - the landing's painting in the
   * landing's own box, darkened, its title where the landing has it, the mist moving, the line at the foot. The
   * classes are index.html's (`.bl-*`, in its <style id="boot-look">), so the splash before the script and this
   * screen are one drawing: nothing moves when one gives way to the other.
   *
   * The picture: by the time this mounts the splash or the landing has fetched it, so it is normally up at once (no
   * fade - it would read as a blink); otherwise it fades in over the inlined blurred plate, as on the splash. The
   * title is text (bootLook.ts TITLE_SVG): up at once when its face is there, else faded in when it has come.
   *
   * The mist: the CSS strips, set to where strips started with the page would be now (--bl-t), so the splash's
   * drift carries on. After PLAY the landing's WebGL mist is taken over too (landing/mistKeeper.ts) - the very canvas,
   * still rolling - and the strips under it stay faded by as much as it shows (--gl).
   */
  // the very file the boot splash drew (bootLook.ts splashPicked)
  const picked = splashPicked();
  let scene = $state<HTMLDivElement>();
  let plate = $state<HTMLImageElement>();
  let plateIn = $state(false);
  let titleIn = $state(false);
  let plateNow = $state(false);
  let titleNow = $state(false);
  const mistT = (() => {
    const t = typeof document !== "undefined" ? document.timeline?.currentTime : null;
    return typeof t === "number" ? Math.round(t) / 1000 : 0;
  })();
  let gl: Mist | null = null;
  let glFade = $state(0);
  /** Came from the landing (its mist taken over): the shade and the line come in, the rest is already there. */
  let arrive = $state(false);
  let glResize: ResizeObserver | null = null;
  onMount(() => {
    if (inline) return;
    if (plate?.complete && plate.naturalWidth) { plateNow = true; plateIn = true; }
    const faces = document.fonts as FontFaceSet | undefined;
    try {
      if (!faces?.load) titleIn = true;
      else if (faces.check(TITLE_FONT, TITLE_TEXT)) { titleNow = true; titleIn = true; }
      else void faces.load(TITLE_FONT, TITLE_TEXT).then(() => (titleIn = true), () => (titleIn = true));
    } catch {
      titleIn = true;
    }
    // under the splash the splash still shows its own mist; it is the landing's to take over
    if (splashPresent() || !scene) return;
    const m = takeMist();
    if (!m) return;
    gl = m;
    arrive = true;
    scene.appendChild(m.element);
    m.resize();
    if (document.visibilityState !== "hidden") m.start();
    glFade = m.fade;
    glResize = typeof ResizeObserver === "function" ? new ResizeObserver(() => gl?.resize()) : null;
    glResize?.observe(scene);
    // Once this screen has come in, the WebGL mist gives way to the CSS strips (they rise by as much as it fades,
    // --gl) and is let go: what this screen covers - the village - starts its own WebGL, and a second scene drawn
    // beside it cost the village's warm-up ~200 ms at Fast 4G and 4x CPU (2026-11-05).
    handBack = setTimeout(() => gl?.fadeOut(GL_OUT_S), GL_HOLD_MS);
  });
  /** How long the taken-over mist stays before it gives way, and how long it takes to. */
  const GL_HOLD_MS = 700;
  const GL_OUT_S = 1.2;
  let handBack: ReturnType<typeof setTimeout> | undefined;
  function letGo() {
    if (!gl) return;
    glResize?.disconnect();
    gl.element.remove();
    gl.destroy();
    gl = null;
  }
  onDestroy(() => {
    clearTimeout(handBack);
    glResize?.disconnect();
    // the next loading screen of the same load takes it over; nobody does: it is dropped (mistKeeper KEEP_MS)
    if (gl) holdMist(gl);
    gl = null;
  });

  onMount(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      if (finishing) shown = finishFill(finishFrom, now - finishT0);
      else if (target !== null) shown = ringProgress(shown, target, ceiling, dt);
      if (gl) {
        glFade = gl.fade;
        if (gl.out) letGo();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });
  const pct = $derived(target === null && !finishing ? null : Math.round(shown * 100));
</script>

{#snippet bar(cls: string)}
  <div
    class="line {cls}"
    class:indeterminate={pct === null}
    class:indet={pct === null}
    role="progressbar"
    aria-label={message}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={pct ?? undefined}
  >
    <div class="fill {cls ? 'bl-fill' : ''}" style:width={pct === null ? null : `${shown * 100}%`}></div>
  </div>
{/snippet}

{#if inline}
  <!-- Inside a window's panel: the message, the line and its percent on the panel's own background. -->
  <div class="loading inline" class:fading style:--fade-ms={`${FINISH.FADE_MS}ms`}>
    <div class="stack">
      <p class="msg">{message}</p>
      {@render bar("")}
      <div class="row">
        {#if pct !== null}<span class="pct">{pct}%</span>{/if}
      </div>
    </div>
  </div>
{:else}
  <div class="loading bl" class:fading class:arrive style:--fade-ms={`${FINISH.FADE_MS}ms`} style:--bl-t={mistT} style:--gl={glFade}>
    <div class="bl-scene" bind:this={scene}>
      <picture>
        {#if !picked}<source type="image/webp" srcset={PLATE_SRCSET} sizes={PLATE_SIZES} />{/if}
        <img class="bl-plate" class:in={plateIn} class:now={plateNow} bind:this={plate} src={picked?.plate ?? PLATE_FALLBACK} alt="" decoding="async"
          onload={() => (plateIn = true)} />
      </picture>
      <div class="bl-mist" aria-hidden="true">
        <div class="bl-fogs"><div class="bl-fog far"><i></i></div><div class="bl-fog mid"><i></i></div><div class="bl-fog low"><i></i></div></div>
        <div class="bl-fog veil"><i></i></div>
      </div>
    </div>
    <div class="bl-shade"></div>
    <div class="bl-ui">
      <div class="bl-nav"></div>
      <div class="bl-title" class:in={titleIn} class:now={titleNow}>{@html TITLE_SVG}</div>
      <div class="bl-room"></div>
      <div class="bl-bottom">
        <div class="bl-row"><p class="bl-msg">{message}</p>{#if pct !== null}<span class="bl-pct pct">{pct}%</span>{/if}</div>
        {@render bar("bl-line")}
        <div class="tipbox">
          {#if tip}
            <p class="tip"><span class="lbl">Tip:</span> {tip}</p>
          {/if}
          {#if action}
            <button class="escape" onclick={action.onclick}>{action.label}</button>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  /* the last step of `done`; the caller removes the screen once it has run */
  .loading.fading { opacity: 0; transition: opacity var(--fade-ms) ease-in; }

  /* ---- the whole screen: index.html's `.bl-*` draw it; only what is this screen's own is here ---- */
  .loading.bl { font-family: Manrope, sans-serif; }
  /* after the landing: the picture, the title and the mist are already there - the shade and the line come in */
  @keyframes arrive { from { opacity: 0; } }
  .arrive .bl-shade, .arrive .bl-bottom { animation: arrive 0.45s ease-out both; }
  .tipbox {
    display: flex; flex-direction: column; gap: 10px; align-items: center;
    margin-top: 4px;
  }
  .tip {
    margin: 0; text-align: center; font-size: 13px; color: #a9aec0; line-height: 1.5;
    min-height: 40px; /* reserve space so the layout doesn't jump between tips */
    text-shadow: 0 1px 4px #000, 0 0 14px rgba(0, 0, 0, 0.85), 0 0 4px rgba(0, 0, 0, 0.9);
  }
  .tip .lbl { color: #d6b06c; font-weight: 700; }
  :global(html.pc) .escape { font-size: 13px; }
  .escape {
    margin-top: 6px;
    font: 700 12px Manrope, sans-serif;
    color: #ffe9a8;
    background: rgba(7, 8, 12, 0.6);
    border: 1px solid rgba(214, 176, 108, 0.55);
    border-radius: 6px;
    padding: 8px 16px;
    cursor: var(--cursor-pointer);
  }
  .escape:hover { filter: brightness(1.15); }

  /* ---- inside a window's panel: the line and its message on the panel's own background ---- */
  .loading.inline {
    position: absolute; inset: 0; padding: 0 16px;
    display: flex; align-items: center; justify-content: center;
    font-family: Manrope, sans-serif;
  }
  .stack {
    position: relative; z-index: 1;
    width: min(520px, 76%);
    display: flex; flex-direction: column; align-items: center; gap: 14px;
    text-align: center;
  }
  .msg {
    margin: 0;
    font: 700 15px Cinzel, serif; letter-spacing: 0.42em; text-transform: uppercase;
    /* the letter-spacing trails after the last letter: pull it back so the
       word sits on the centre */
    margin-right: -0.42em;
    color: #d3d8e2; text-shadow: 0 2px 8px #000, 0 0 14px rgba(0, 0, 0, 0.85), 0 0 4px rgba(0, 0, 0, 0.9);
  }
  .inline .line {
    position: relative; width: 100%; height: 2px;
    background: rgba(211, 216, 226, 0.16);
    box-shadow: 0 0 6px 1px rgba(0, 0, 0, 0.55);
  }
  .inline .fill {
    position: absolute; left: 0; top: 0; bottom: 0;
    background: linear-gradient(90deg, rgba(214, 176, 108, 0.2), #ffe9a8);
    box-shadow: 0 0 10px rgba(255, 220, 150, 0.75);
  }
  /* the line's bright head */
  .inline .fill::after {
    content: ""; position: absolute; right: -3px; top: 50%;
    width: 7px; height: 7px; transform: translateY(-50%) rotate(45deg);
    background: #fff6d8; box-shadow: 0 0 12px 3px rgba(255, 220, 150, 0.9);
  }
  /* Nothing true to say about how far along it is: a short glint runs the
     length of the line instead, so the screen still reads as alive. */
  .inline .line.indeterminate .fill { width: 22%; animation: glint 1.6s ease-in-out infinite; }
  @keyframes glint {
    from { left: -22%; }
    to { left: 100%; }
  }
  .inline .line.indeterminate { overflow: hidden; }
  .row { display: flex; justify-content: flex-end; width: 100%; min-height: 15px; }
  .inline .pct {
    font: 700 12px Manrope, sans-serif; letter-spacing: 0.18em; color: #ffe9a8;
    text-shadow: 0 1px 3px #000, 0 0 10px rgba(0, 0, 0, 0.8);
  }
  :global(html.pc) .inline .pct { font-size: 13px; }
  @media (max-width: 600px) {
    .inline .msg { font-size: 13px; letter-spacing: 0.32em; margin-right: -0.32em; }
  }
  @media (prefers-reduced-motion: reduce) {
    .inline .line.indeterminate .fill { animation: none; left: 39%; }
  }
</style>
