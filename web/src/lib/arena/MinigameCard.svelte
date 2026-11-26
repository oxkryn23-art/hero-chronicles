<script lang="ts">
  /**
   * The Arena's minigame on screen (src/game/minigame.ts): a small card over
   * the fight - the battle stays in view under a light veil - with the 3-2-1,
   * the game, and both results once it is over.
   *
   * It decides nothing. The challenge comes from the server only at its reveal
   * (`fetchChallenge`, a request the server holds until then), the clock this
   * card keeps is only the client's half of the time (`clientMs`, counted from
   * the moment the challenge arrived; the server takes it within a tolerance
   * of its own measure, or its own), and the verdict is the server's (`view`).
   *
   * The input is the old skill check's (SkillCheck.svelte, gone): Space or a
   * tap for the needle and the reaction, 1-4 or a tap for the sum, the arrow
   * keys / WASD or a swipe for the arrows.
   */
  import { onDestroy } from "svelte";
  import { shieldCanvas } from "../shieldCanvas";
  import ArrowGlyph from "./ArrowGlyph.svelte";
  import { countdownDigit } from "./minigameCountdown";
  import { needleAt, type MinigameAnswer, type MinigameChallenge, type MinigameView } from "../../../../src/game/minigame";

  let {
    view,
    receivedAt,
    rewardText,
    fetchChallenge,
    submit,
  }: {
    /** The server's view of the minigame, as of `receivedAt` (performance.now()). */
    view: MinigameView;
    receivedAt: number;
    /** What passing wins, in words ("FURY +30% DMG"). */
    rewardText: string;
    /** The challenge, from the server at its reveal; null if it is gone (the minigame is over). */
    fetchChallenge: () => Promise<MinigameChallenge | null>;
    submit: (answer: MinigameAnswer) => Promise<void> | void;
  } = $props();

  const TITLE: Record<MinigameView["kind"], string> = {
    math: "QUICK MATH",
    reaction: "WAIT FOR GREEN",
    needle: "HIT THE MARK",
    arrows: "5 ARROWS",
  };
  const REASON: Record<string, string> = { wrong: "wrong", late: "too late", early: "too early", missed: "missed", absent: "no answer", inhuman: "too fast" };
  const DIRS = ["up", "right", "down", "left"] as const;
  type Dir = (typeof DIRS)[number];
  const KEY: Record<string, Dir> = {
    ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left",
    w: "up", d: "right", s: "down", a: "left", W: "up", D: "right", S: "down", A: "left",
  };

  let challenge = $state<MinigameChallenge | null>(null);
  /** performance.now() when the challenge arrived: the client's zero. */
  let t0 = 0;
  let sent = $state(false);
  let now = $state(performance.now());
  // needle
  let pos = $state(0);
  // reaction
  let green = $state(false);
  // arrows
  let index = $state(0);
  let keys: string[] = [];
  let times: number[] = [];
  let flash = $state<"" | "hit" | "miss">("");

  let raf = 0;
  let timers: ReturnType<typeof setTimeout>[] = [];
  const clear = () => { cancelAnimationFrame(raf); for (const t of timers) clearTimeout(t); timers = []; };
  /**
   * Set once the card is off the screen. Its challenge request may still come
   * back after that (the server holds it until the reveal): a gone card must
   * neither arm its give-up timers nor send - it once did, and its empty
   * arrows answer reached the server first and failed the player (live
   * ranked, 2026-10-18).
   */
  let gone = false;
  onDestroy(() => { gone = true; clear(); });

  const done = $derived(view.phase === "done");
  const countdown = $derived(countdownDigit(view, receivedAt, now));
  /** The card is smaller and more see-through for the needle and the arrows (the developer, 2026-10-17). */
  const light = $derived(view.kind === "needle" || view.kind === "arrows");

  function frame(t: number) {
    now = t;
    const c = challenge;
    if (c && !sent) {
      const ms = t - t0;
      if (c.kind === "needle") pos = needleAt(ms, c.sweepMs);
      if (c.kind === "reaction" && !green && ms >= c.greenAtMs) green = true;
    }
    if (!done) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  // The challenge is asked for at once: the server holds the request until its reveal.
  let asked = false;
  $effect(() => {
    if (asked || done) return;
    asked = true;
    void fetchChallenge().then((c) => {
      if (!c || sent || gone) return;
      t0 = performance.now();
      challenge = c;
      arm(c);
    }).catch(() => { /* the deadline fails an unanswered minigame; nothing to do here */ });
  });

  /** The give-up timers: an unanswered game is sent as it stands, and the server grades it. */
  function arm(c: MinigameChallenge) {
    if (c.kind === "math" || c.kind === "needle") timers.push(setTimeout(() => send({}), c.limitMs + 100));
    if (c.kind === "reaction") timers.push(setTimeout(() => send({}), c.greenAtMs + c.maxMs + 400));
    if (c.kind === "arrows") armArrow(c, 0);
  }

  function send(answer: MinigameAnswer) {
    if (sent || !challenge || gone) return;
    sent = true;
    clear();
    raf = requestAnimationFrame(frame);
    void submit(answer);
  }

  const elapsed = () => Math.round(performance.now() - t0);

  // --- the games -------------------------------------------------------------

  function pickChoice(i: number) {
    if (challenge?.kind !== "math") return;
    send({ choice: i, clientMs: elapsed() });
  }

  function press() {
    if (!challenge || sent) return;
    if (challenge.kind === "needle" || challenge.kind === "reaction") send({ clientMs: elapsed() });
  }

  function armArrow(c: Extract<MinigameChallenge, { kind: "arrows" }>, i: number) {
    timers.push(setTimeout(() => {
      if (sent || index !== i) return;
      // this arrow's time ran out: what was pressed goes as it is, and fails
      send({ keys: [...keys], times: [...times] });
    }, c.perArrowMs));
  }

  function hitArrow(dir: Dir) {
    const c = challenge;
    if (c?.kind !== "arrows" || sent) return;
    const i = index;
    keys.push(dir);
    times.push(elapsed());
    flash = c.seq[i] === dir ? "hit" : "miss";
    timers.push(setTimeout(() => (flash = ""), 140));
    if (i + 1 >= c.seq.length) {
      send({ keys: [...keys], times: [...times] });
      return;
    }
    index = i + 1;
    armArrow(c, i + 1);
  }

  let sx = 0;
  let sy = 0;
  function onPointerDown(e: PointerEvent) {
    sx = e.clientX;
    sy = e.clientY;
  }
  function onPointerUp(e: PointerEvent) {
    if (challenge?.kind !== "arrows") return;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return; // a tap, not a swipe
    hitArrow(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");
  }

  function onKey(e: KeyboardEvent) {
    const c = challenge;
    if (!c || sent || e.ctrlKey || e.altKey || e.metaKey) return;
    if (c.kind === "math") {
      const i = Number(e.key) - 1;
      if (Number.isInteger(i) && i >= 0 && i < c.choices.length) { e.preventDefault(); pickChoice(i); }
      return;
    }
    if (c.kind === "arrows") {
      const dir = KEY[e.key];
      if (dir) { e.preventDefault(); hitArrow(dir); }
      return;
    }
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); press(); }
  }

  /** The draining bar: the share of the game's time still left. */
  const left = $derived.by(() => {
    const c = challenge;
    if (!c || sent) return sent ? 0 : 1;
    const ms = now - t0;
    if (c.kind === "math" || c.kind === "needle") return Math.max(0, 1 - ms / c.limitMs);
    if (c.kind === "arrows") return Math.max(0, 1 - ms / (c.seq.length * c.perArrowMs));
    return green ? Math.max(0, 1 - (ms - c.greenAtMs) / c.maxMs) : 1;
  });

  function verdict(r: MinigameView["yours"]): string {
    if (!r) return "";
    if (r.passed) return "PASSED";
    return r.reason ? `FAILED · ${REASON[r.reason] ?? r.reason}` : "FAILED";
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="mglay" use:shieldCanvas role="dialog" aria-label="Minigame" onpointerdown={onPointerDown} onpointerup={onPointerUp}>
  <div class="card" class:light data-kind={view.kind}>
    <h3>{TITLE[view.kind]}</h3>
    <div class="rw">Reward: {rewardText}</div>

    {#if done}
      <div class="res" class:ok={view.yours?.passed} class:bad={view.yours && !view.yours.passed}>
        {view.yours ? verdict(view.yours) : "-"}{view.yours?.passed ? ` · ${rewardText}` : ""}
      </div>
      {#if view.yours?.ms != null && view.kind === "reaction"}<div class="ms">{view.yours.ms} ms</div>{/if}
      <div class="opp">Opponent: {view.theirs ? (view.theirs.passed ? "PASSED" : "FAILED") : "-"}</div>
    {:else if !challenge}
      <div class="count" aria-live="polite">{countdown > 0 ? countdown : "…"}</div>
    {:else if sent}
      <div class="res" class:ok={view.yours?.passed} class:bad={view.yours && !view.yours.passed}>{view.yours ? verdict(view.yours) : "Sent"}</div>
      <div class="opp">Waiting for the opponent…</div>
    {:else if challenge.kind === "math"}
      <div class="big">{challenge.a} × {challenge.b}</div>
      <div class="opts">
        {#each challenge.choices as v, i (i)}
          <button onclick={() => pickChoice(i)}><span class="k">{i + 1}</span>{v}</button>
        {/each}
      </div>
    {:else if challenge.kind === "reaction"}
      <button class="react" class:green onpointerdown={press}>{green ? "NOW!" : "WAIT…"}</button>
    {:else if challenge.kind === "needle"}
      <button class="needle" onpointerdown={press} aria-label="Hit the mark">
        <span class="z" style="left:{(challenge.center - challenge.passZone) * 100}%; width:{challenge.passZone * 200}%"></span>
        <span class="n" style="left:{pos * 100}%"></span>
      </button>
      <div class="hint">space / tap</div>
    {:else if challenge.kind === "arrows"}
      <div class="arrows">
        {#each challenge.seq as dir, i (i)}
          <span class="slot" class:past={i < index} class:now={i === index}>{#if i < index}<ArrowGlyph {dir} size={15} />{/if}</span>
        {/each}
      </div>
      <div class="glyph {flash}"><ArrowGlyph dir={challenge.seq[index] ?? "up"} size={58} /></div>
      <div class="hint">arrow keys / swipe</div>
    {/if}

    {#if !done}<div class="bar"><i style="width:{left * 100}%"></i></div>{/if}
  </div>
</div>

<style>
  .mglay {
    position: absolute; inset: 0; z-index: 450; display: grid; place-items: center;
    background: rgba(3, 6, 14, 0.25); touch-action: none; font-family: Manrope, sans-serif; color: #e9e2cf;
  }
  .card {
    width: min(360px, 92%); box-sizing: border-box; padding: 14px 16px 16px; text-align: center; border-radius: 10px;
    background: rgba(12, 14, 22, 0.8); backdrop-filter: blur(3px); border: 1px solid rgba(245, 214, 150, 0.55);
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.5);
  }
  .card.light { width: min(320px, 92%); background: rgba(12, 14, 22, 0.6); }
  /* the phone's landscape stage draws the 1920x1080 field small: the card grows as the battle HUD does (x1.6), a
     little more, so its buttons stay a thumb wide (an 844 px phone: about 250 px of card) */
  :global(html.ls-stage) .card { scale: 1.8; }
  h3 { font: 800 16px Cinzel, serif; color: #f5d696; margin: 0 0 2px; letter-spacing: 0.06em; }
  .rw { font: 600 11px Manrope, sans-serif; color: #d8c48a; margin-bottom: 10px; }
  .count { font: 800 64px Cinzel, serif; color: #f5d696; line-height: 1.1; }
  .big { font: 800 40px Cinzel, serif; color: #fff6da; margin: 6px 0 10px; }
  .opts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .opts button, .react, .needle { cursor: var(--cursor-pointer); font: inherit; }
  .opts button {
    position: relative; min-height: 44px; padding: 10px; border-radius: 7px; background: #1b1f2b; border: 1px solid #4a4130;
    color: #e9e2cf; font: 700 18px Manrope, sans-serif;
  }
  .opts button:hover { border-color: #f5d696; }
  .opts .k { position: absolute; left: 8px; top: 4px; font-size: 10px; color: #8d8572; }
  .react {
    width: 100%; height: 150px; border: 0; border-radius: 8px; display: grid; place-items: center; user-select: none;
    background: #6b1f1f; color: #ffd6d0; font: 800 20px Cinzel, serif;
  }
  .react.green { background: #1f6b35; color: #d6ffe0; }
  .needle {
    position: relative; display: block; width: 300px; max-width: 100%; height: 34px; margin: 10px auto; padding: 0;
    border: 1px solid rgba(245, 214, 150, 0.55); border-radius: 4px; background: rgba(0, 0, 0, 0.35); overflow: hidden;
  }
  .needle .z { position: absolute; top: 0; bottom: 0; background: rgba(245, 214, 150, 0.45); }
  .needle .n { position: absolute; top: -4px; bottom: -4px; width: 3px; margin-left: -1.5px; background: #fff6da; box-shadow: 0 0 6px #fff; }
  .arrows { display: flex; gap: 6px; justify-content: center; margin: 6px 0; }
  .slot { width: 26px; height: 26px; display: grid; place-items: center; border: 1px solid #4a4130; border-radius: 4px; font-size: 13px; opacity: 0.5; }
  .slot.now { opacity: 1; border-color: #f5d696; }
  .slot.past { opacity: 0.6; }
  .glyph { display: grid; place-items: center; height: 70px; color: #fff6da; transition: color 0.1s, transform 0.1s; }
  .glyph.hit { color: #6ac87a; transform: scale(1.12); }
  .glyph.miss { color: #e23b3b; transform: scale(0.9); }
  .hint { font-size: 11px; color: #8d8572; }
  .bar { height: 5px; background: #262a36; border-radius: 3px; overflow: hidden; margin: 10px 0 0; }
  .bar i { display: block; height: 100%; background: #f5d696; }
  .res { font: 800 18px Cinzel, serif; margin-top: 10px; min-height: 24px; }
  .res.ok { color: #6ac87a; }
  .res.bad { color: #e23b3b; }
  .ms { font-size: 12px; color: #d8c48a; }
  .opp { font-size: 11px; color: #8d8572; margin-top: 2px; min-height: 15px; }
</style>
