<script lang="ts">
  // A region battle's chapter card (locationIntro.ts; the developer's pick "A",
  // 2026-10-19): letterbox bars slide in over the fight, "CHAPTER I" between
  // two ticks over a double gold rule with its diamonds, the region's name in
  // its metal, the location, its subtitle between two short lines and a line in
  // italics; then it all leaves, and the battle's bars and HUD come in (App's
  // `introVeil`, Battle). `short`: a location seen before - the name and the
  // location, ~1 s.
  //
  // Under it is the fight's real scene, its map, monsters and heroes (since
  // 2026-11-02; only the HUD is hidden): a little blurred and darkened ("soft"),
  // or as it is with a band of shade behind the words ("sharp") -
  // featureFlags' CHAPTER_CARD_BACKDROP. Neither is animated: the shade only
  // fades out, by opacity, as the card leaves.
  //
  // It is put on the page as a still screen and starts to move only once
  // the page draws smoothly (waitForQuiet) and its lettering is decoded - at
  // most QUIET.MAX_MS late: the battle's first frames are the heaviest the game
  // draws, and a title flying through them jerked (2026-10-19). What moves is
  // only transform and opacity, on layers of their own.
  //
  // A click, Space or Esc sends it off at once. `onShow` fires when it starts
  // to move (the battle's start sound goes with it); `onRelease` and `onDone`
  // when it is gone - the battle's first turn may start then.
  import { onMount } from "svelte";
  import { INTRO_MS, QUIET, letteringReady, preloadLettering, waitForQuiet, type LocationIntroInfo } from "./locationIntro";
  import { CHAPTER_CARD_BACKDROP } from "./featureFlags";

  let {
    intro,
    short = false,
    onShow,
    onRelease,
    onDone,
  }: { intro: LocationIntroInfo; short?: boolean; onShow: () => void; onRelease: () => void; onDone: () => void } = $props();

  const beats = $derived(short ? INTRO_MS.SHORT : INTRO_MS.FULL);
  /** wait: still and dark; in: arriving; hold; out: leaving. */
  let phase = $state<"wait" | "in" | "hold" | "out">("wait");
  let leaveMs = $state<number>(INTRO_MS.FULL.LEAVE);
  let timers: ReturnType<typeof setTimeout>[] = [];
  let gone = false;
  let ended = false;

  function end() {
    if (ended) return;
    ended = true;
    onRelease();
    onDone();
  }
  function leave(ms: number) {
    if (gone || phase === "out") return;
    for (const t of timers) clearTimeout(t);
    timers = [];
    leaveMs = ms;
    phase = "out";
    timers.push(setTimeout(end, ms));
  }
  function play() {
    if (gone || phase !== "wait") return;
    phase = "in";
    onShow();
    timers.push(
      setTimeout(() => { if (phase === "in") phase = "hold"; }, beats.ARRIVE),
      setTimeout(() => leave(beats.LEAVE), beats.ARRIVE + beats.HOLD),
    );
  }
  /** Click, Space, Esc: off at once. Before it moved at all, it simply ends. */
  function skip() {
    if (ended) return;
    if (phase === "wait") { gone = true; for (const t of timers) clearTimeout(t); end(); return; }
    leave(INTRO_MS.SKIP_LEAVE);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key !== " " && e.key !== "Escape" && e.key !== "Enter") return;
    // the battle's own keys (Esc: the pause window) must not see it
    e.preventDefault();
    e.stopPropagation();
    skip();
  }

  onMount(() => {
    const quiet = waitForQuiet();
    const lettering = letteringReady(intro.lettering) ? Promise.resolve() : preloadLettering(intro.lettering);
    void Promise.all([quiet.done, lettering]).then(play);
    timers.push(setTimeout(play, QUIET.MAX_MS));
    return () => {
      gone = true;
      quiet.cancel();
      for (const t of timers) clearTimeout(t);
    };
  });
</script>

<svelte:window onkeydowncapture={onKey} />

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="locintro {phase} {CHAPTER_CARD_BACKDROP}"
  class:short
  style="--arrive:{beats.ARRIVE}ms; --leave:{leaveMs}ms"
  role="presentation"
  aria-live="polite"
  data-testid="locintro"
  onclick={skip}
>
  <div class="veil"></div>
  <div class="band"></div>
  {#if !short}<div class="lb top"></div><div class="lb bot"></div>{/if}
  <div class="card" class:lettered={!!intro.lettering}>
    {#if !short && intro.chapter}
      <div class="ch"><i aria-hidden="true"></i>{intro.chapter}<i aria-hidden="true"></i></div>
      <div class="rule" aria-hidden="true"><i></i><s></s><b></b><s></s><i></i></div>
    {/if}
    {#if intro.lettering}
      <img class="lettering" src={intro.lettering} alt={intro.name} width="813" height="145" />
    {:else}
      <div class="name">{intro.name}</div>
    {/if}
    <div class="part">{intro.part}</div>
    {#if !short && intro.subtitle}<div class="sub">{intro.subtitle}</div>{/if}
    {#if !short && intro.quote}<div class="quote"><span class="qm" aria-hidden="true">&ldquo;</span>{intro.quote}<span class="qm" aria-hidden="true">&rdquo;</span></div>{/if}
    {#if !short}<div class="foot" aria-hidden="true"><i></i><b></b><i></i></div>{/if}
  </div>
</div>

<style>
  .locintro { position: fixed; inset: 0; z-index: 65; cursor: var(--cursor); }
  /* The shade over the fight's scene, there from the first frame and still:
     "soft" blurs and darkens it, "sharp" only darkens its edges. Its blur is
     never animated; the whole layer only fades out (opacity) as the card
     leaves. */
  .veil, .band {
    position: absolute; inset: 0; pointer-events: none;
    will-change: opacity;
    transition: opacity var(--leave) ease-in-out;
  }
  .soft .veil {
    background: radial-gradient(ellipse 72% 62% at 50% 48%, rgba(3, 6, 14, 0.08), rgba(3, 6, 14, 0.32) 72%, rgba(0, 0, 0, 0.55));
    -webkit-backdrop-filter: blur(3px) brightness(0.85) saturate(0.9);
    backdrop-filter: blur(3px) brightness(0.85) saturate(0.9);
  }
  .sharp .veil { background: radial-gradient(ellipse 80% 70% at 50% 48%, transparent 52%, rgba(0, 0, 0, 0.5)); }
  .short.soft .veil {
    -webkit-backdrop-filter: blur(2px) brightness(0.8);
    backdrop-filter: blur(2px) brightness(0.8);
  }
  /* a band of shade where the words stand, fading out to the scene above and below */
  .band {
    background: linear-gradient(180deg, transparent 22%, rgba(3, 6, 14, 0.62) 36%, rgba(3, 6, 14, 0.66) 50%, rgba(3, 6, 14, 0.62) 64%, transparent 78%);
  }
  .soft .band { opacity: 0.5; }
  .short .band { background: linear-gradient(180deg, transparent 32%, rgba(3, 6, 14, 0.6) 43%, rgba(3, 6, 14, 0.6) 57%, transparent 68%); }
  .out .veil, .out .band { opacity: 0; }

  .lb { position: absolute; left: 0; right: 0; height: 9.5vh; background: #000; will-change: transform; transition: transform var(--arrive) cubic-bezier(0.2, 0.8, 0.2, 1); }
  /* the bars' inner edges: the windows' double gold line (ui/pcKit.css --ob-line2, --ob-line) */
  .lb.top { top: 0; transform: translateY(-100%); background: linear-gradient(180deg, #000 60%, #03060d); box-shadow: 0 1px 0 rgba(214, 176, 108, 0.62), 0 4px 0 #000, 0 5px 0 rgba(214, 176, 108, 0.3); }
  .lb.bot { bottom: 0; transform: translateY(100%); background: linear-gradient(0deg, #000 60%, #03060d); box-shadow: 0 -1px 0 rgba(214, 176, 108, 0.62), 0 -4px 0 #000, 0 -5px 0 rgba(214, 176, 108, 0.3); }
  .in .lb, .hold .lb { transform: none; }
  .out .lb { transition-duration: var(--leave); transition-timing-function: ease-in; }

  .card {
    position: absolute; left: 0; right: 0; top: 50%;
    display: flex; flex-direction: column; align-items: center; text-align: center;
    /* not 0: at 0 the browser does not paint it, and the first frame it
       showed in had all of it to paint at once (a 60-110 ms frame, measured);
       at 0.002 it is painted while the card waits, and still not seen */
    opacity: 0.002; transform: translateY(calc(-50% + 28px)) scale(0.96);
    will-change: transform, opacity;
    transition: opacity var(--arrive) ease-out, transform var(--arrive) cubic-bezier(0.16, 0.84, 0.3, 1);
  }
  .in .card, .hold .card { opacity: 1; transform: translateY(-50%); }
  .out .card {
    opacity: 0; transform: translateY(calc(-50% - 16px)) scale(1.02);
    transition: opacity var(--leave) ease-in, transform var(--leave) ease-in;
  }

  /* CHAPTER I between two short ticks, in the word's own size */
  .ch {
    display: flex; align-items: center;
    font: 700 clamp(13px, 1.15vw, 24px) / 1 Cinzel, serif; letter-spacing: 0.6em;
    color: #e4c07e; text-shadow: 0 1px 1px #000, 0 0 10px rgba(0, 0, 0, 0.9), 0 0 24px rgba(228, 192, 126, 0.28);
  }
  .ch i { display: block; width: 2.2em; height: 1px; }
  .ch i:first-child { margin-right: 0.9em; background: linear-gradient(90deg, transparent, rgba(214, 176, 108, 0.8)); }
  .ch i:last-child { margin-left: 0.3em; background: linear-gradient(90deg, rgba(214, 176, 108, 0.8), transparent); }
  /* a double line, a small diamond, the diamond with its dot, a small diamond, a double line */
  .rule { display: flex; align-items: center; gap: 0.75vw; margin: 0.45vw 0 0.2vw; }
  .rule i {
    display: block; width: clamp(80px, 11.5vw, 240px); height: 4px;
    background:
      linear-gradient(90deg, transparent, rgba(214, 176, 108, 0.85) 70%, #e4c07e) top / 100% 1px no-repeat,
      linear-gradient(90deg, transparent, rgba(214, 176, 108, 0.32)) bottom / 100% 1px no-repeat;
  }
  .rule i:last-child { transform: scaleX(-1); }
  .rule s { display: block; width: 4px; height: 4px; transform: rotate(45deg); background: #e4c07e; opacity: 0.75; }
  .rule b {
    display: block; width: 9px; height: 9px; transform: rotate(45deg); border: 1px solid #e4c07e; background: var(--ob-deep);
    box-shadow: inset 0 0 0 2px var(--ob-deep), inset 0 0 0 3px rgba(228, 192, 126, 0.85), 0 0 10px rgba(228, 192, 126, 0.35);
  }

  /* a region's own lettering: sharp up to its 813 px, so never drawn wider;
     a cold glow under it, the moon on its metal */
  .lettering { display: block; width: min(37vw, 813px); height: auto; aspect-ratio: 813 / 145;
    filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.9)) drop-shadow(0 0 22px rgba(120, 160, 230, 0.3));
  }
  .name {
    font: 900 clamp(34px, 5.2vw, 104px) / 1 Cinzel, serif; color: #eef2f8; text-transform: uppercase; letter-spacing: 0.06em; margin-right: -0.06em;
    text-shadow: 0 2px 3px #000, 0 3px 14px #000, 0 0 30px rgba(150, 185, 230, 0.55), 0 1px 0 #b9c4d6;
  }
  /* the location, in the lettering's metal (its colours measured off the PNG) */
  .part {
    margin-top: 0.75vw; margin-right: -0.46em;
    font: 700 clamp(15px, 1.8vw, 36px) / 1 Cinzel, serif; letter-spacing: 0.46em; text-transform: uppercase;
    background: linear-gradient(180deg, #ececeb 0%, #d4d4d4 30%, #a8a8a8 50%, #5f5f5f 68%, #5a5a5a 85%, #444 100%);
    -webkit-background-clip: text; background-clip: text; color: transparent;
    filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.9)) drop-shadow(0 0 12px rgba(0, 0, 0, 0.6));
  }
  /* the subtitle between two short lines of its own size */
  .sub {
    display: flex; align-items: center;
    margin-top: 0.55vw; font: 600 clamp(12px, 0.95vw, 19px) / 1.2 Cinzel, serif; letter-spacing: 0.24em;
    color: #e4c07e; text-transform: uppercase; text-shadow: 0 1px 1px #000, 0 0 10px rgba(0, 0, 0, 0.9);
  }
  .sub::before, .sub::after { content: ""; display: block; width: 2.4em; height: 1px; }
  .sub::before { margin-right: 0.9em; background: linear-gradient(90deg, transparent, rgba(214, 176, 108, 0.7)); }
  .sub::after { margin-left: 0.66em; background: linear-gradient(90deg, rgba(214, 176, 108, 0.7), transparent); }
  .quote {
    margin-top: 0.9vw; max-width: min(88vw, 900px); padding: 0 12px; box-sizing: border-box;
    font: 400 clamp(13px, 1.1vw, 22px) / 1.4 Manrope, sans-serif; font-style: italic; letter-spacing: 0.02em;
    color: #dde3ee; text-shadow: 0 1px 2px #000, 0 0 14px rgba(0, 0, 0, 0.95);
  }
  /* its marks in the gold and the capitals' face */
  .qm { font: 700 1.3em / 0 Cinzel, serif; font-style: normal; color: #e4c07e; padding: 0 0.12em; position: relative; top: 0.14em; }
  /* the card's foot: one small diamond between two hairlines, the rule's echo */
  .foot { display: flex; align-items: center; gap: 0.6em; margin-top: 0.9em; font-size: clamp(13px, 1.1vw, 22px); }
  .foot i { display: block; width: 3.2em; height: 1px; background: linear-gradient(90deg, transparent, rgba(214, 176, 108, 0.5)); }
  .foot i:last-child { transform: scaleX(-1); }
  .foot b { display: block; width: 5px; height: 5px; transform: rotate(45deg); border: 1px solid rgba(228, 192, 126, 0.75); }

  /* a phone on its side: landscapeStage.css sets the card's sizes in the
     stage's own px (vw there is the phone's, not the 1920-wide stage's) */

  /* any other short window: the card fits between the bars */
  @media (max-height: 520px) {
    .lb { height: 8vh; }
    .lettering { width: min(46vw, 813px); }
    .ch { font-size: 11px; }
    .part { font-size: 14px; margin-top: 6px; }
    .sub { font-size: 10px; margin-top: 5px; }
    .quote { font-size: 12px; margin-top: 7px; max-width: 80vw; }
    .foot { font-size: 12px; margin-top: 6px; }
  }
  @media (max-aspect-ratio: 1/1) {
    .lettering { width: min(80vw, 813px); }
    .name { font-size: clamp(34px, 11vw, 104px); }
    .part { font-size: clamp(14px, 4.4vw, 36px); margin-top: 1.6vw; }
  }
  @media (prefers-reduced-motion: reduce) {
    .card, .in .card, .hold .card, .out .card { transform: translateY(-50%); }
  }
</style>
