<script lang="ts">
  // Summoners-War-style dialogue: a black semi-transparent overlay with white
  // text at the bottom, a typewriter reveal, tap-to-advance (first tap completes
  // the line, next advances), and a Skip ▸ button top-right. Pure presentation.
  import { untrack } from "svelte";
  import Sprite from "./Sprite.svelte";
  import { blockCanvas } from "./tutorial/blockCanvas";
  import type { DialogueLine } from "./dialogues";
  import { play as playAudio, stopCue } from "./audio";
  import { revealTimes, shownBy, soundsBetween, textDetune, MAX_FRAME_MS } from "./typewriter";
  import { UI_ICON } from "./ui/uiIcons";

  let {
    lines,
    onDone,
    skippable = true,
    typeSound = false,
  }: {
    lines: DialogueLine[];
    onDone: () => void;
    /** False: no Skip button and no Escape — every line has to be tapped through. */
    skippable?: boolean;
    /** The typing sound, on every second letter. The tutorial's conversation
     *  only (the developer, 2026-10-02) - off unless asked for. */
    typeSound?: boolean;
  } = $props();

  let index = $state(0);
  let shown = $state(0); // chars revealed of the current line

  const line = $derived(lines[index]);
  const full = $derived(line?.text ?? "");
  const complete = $derived(shown >= full.length);

  // The line's TEXT, as a primitive: a $derived that settles on an equal
  // string does not wake its readers. The tutorial's lines come with the
  // account, which App re-fetches every few seconds, so `lines` is a new array
  // each time with the same words in it — keyed on the array, the typewriter
  // restarted on every refresh and a slow machine never finished a line.
  const lineText = $derived(lines[index]?.text ?? "");

  // Typewriter: restart on each line; ~80 characters a second, with a short
  // beat after a comma or a full stop (typewriter.ts). With `typeSound`, every
  // second letter sounds - spaces and punctuation never.
  //
  // Shown by the CLOCK, on the frame (2026-10-19). It was a chain of 12 ms
  // timers, one character each, every one started by the one before: a timer
  // the busy page served late pushed the whole rest of the line later, and
  // ~80 changes a second against 60 frames painted 1, 1, 2, 1, 1, 2... - the
  // typing caught and stumbled, worst on a slow phone. Now each frame shows
  // what the line's own rhythm says is due by then (revealTimes): a late frame
  // catches up instead of falling behind, and the line ends when it should.
  // A frame that comes after a FREEZE moves the clock on by MAX_FRAME_MS at
  // most: the line pauses with the page instead of dumping what it owes.
  // A timer at the next character's due time is the backstop for a page that
  // paints no frames (a hidden tab, the preview pane): the line still types.
  $effect(() => {
    const text = lineText; // re-runs on a new line, not on a new array
    // Read untracked: the line restarts on new WORDS only (see lineText).
    const sound = untrack(() => typeSound);
    shown = 0;
    const times = revealTimes(text);
    let last = performance.now();
    /** The line's own clock: real time, less any freeze beyond MAX_FRAME_MS. */
    let elapsed = 0;
    let letters = 0;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : null;
    const stop = () => {
      if (frame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
      frame = 0;
      timer = null;
    };
    const tick = () => {
      stop();
      // Tapped complete in the meantime: nothing left to type, nothing to sound.
      if (shown >= text.length) return;
      const now = performance.now();
      // no frames at all (the backstop timer alone): every timer counts in full
      elapsed += raf ? Math.min(now - last, MAX_FRAME_MS) : now - last;
      last = now;
      const due = Math.min(text.length, shownBy(times, elapsed));
      if (due > shown) {
        // a frame that shows several characters at once sounds once
        const s = soundsBetween(text, shown, due, letters);
        letters = s.letters;
        if (sound && s.sound) playAudio("tutorial.text", { detune: textDetune() });
        shown = due;
      }
      if (shown >= text.length) return;
      if (raf) frame = raf(tick);
      timer = setTimeout(tick, Math.max(0, times[shown]! - elapsed) + (raf ? 50 : 0));
    };
    // untracked: `tick` reads `shown`, and a line must not restart on its own progress
    untrack(tick);
    return stop;
  });

  // Empty script → nothing to show.
  $effect(() => { if (lines.length === 0) onDone(); });

  function advance() {
    if (!complete) {
      // The first tap finishes the line, and the typing stops with it.
      shown = full.length;
      stopCue("tutorial.text");
      return;
    }
    if (index < lines.length - 1) index += 1;
    else onDone();
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); advance(); }
    else if (e.key === "Escape" && skippable) onDone();
  }
</script>

<svelte:window onkeydown={onKey} />

{#if line}
  <!-- blockCanvas: it covers the live village, and a tap here must not ALSO
       land on the summon platform underneath (shieldCanvas). -->
  <div class="dlg" use:blockCanvas onclick={advance} role="presentation">
    {#if skippable}
      <button class="skip" onclick={(e) => { e.stopPropagation(); onDone(); }}>Skip ▸</button>
    {/if}
    <div class="box">
      {#if line.portrait}
        <img class="portrait pimg" src={line.portrait} alt={line.speaker ?? ""} />
      {:else if line.sprite}
        <div class="portrait"><Sprite name={line.sprite} size={92} /></div>
      {/if}
      <div class="text">
        {#if line.speaker}<div class="speaker">{line.speaker}</div>{/if}
        <!-- The whole line is laid out from its first character, the part not
             typed yet hidden (.rest), so the words never jump to the next row
             as they grow and the box never moves up a row mid-line. The caret
             keeps its place too, hidden until the line is done. -->
        <p><span class="shown">{full.slice(0, shown)}</span><span class="rest" aria-hidden="true">{full.slice(shown)}</span><span class="caret" class:pending={!complete} aria-hidden="true"><img src={UI_ICON.downPointer} alt="" /></span></p>
      </div>
    </div>
  </div>
{/if}

<style>
  .dlg {
    position: fixed; inset: 0; z-index: 200; cursor: var(--cursor-pointer);
    background: rgba(0, 0, 0, 0.55);
    display: flex; align-items: flex-end; justify-content: center;
    padding: 0 0 max(18px, env(safe-area-inset-bottom));
  }
  .skip {
    position: absolute; top: max(12px, env(safe-area-inset-top)); right: 14px;
    background: rgba(20, 16, 30, 0.8); border: 1px solid var(--border); color: #fff;
    border-radius: 999px; padding: 6px 14px; font-weight: 700;
  }
  /* The PC battle HUD's panel (PcBattleHud .tl): navy, one thin gold line,
     the speaker in Cinzel - the conversation was the one box left in the old
     purple-black glass (2026-10-19). Sizes as before: the typewriter's box
     must not move. */
  .box {
    width: min(820px, 94vw); display: flex; align-items: flex-end; gap: 12px;
    background: linear-gradient(180deg, rgba(10, 22, 44, 0.92), rgba(2, 10, 22, 0.95));
    border: 1px solid #b8873a; border-radius: 6px;
    padding: 14px 18px; box-shadow: 0 10px 40px rgba(0,0,0,0.5);
  }
  /* The PC kit's lines and corners; the box's size stays, so the typing does not move. */
  :global(html.pc) .box { border-radius: 0; background: var(--ob-win); border-color: var(--ob-line2); }
  :global(html.pc) .pimg { border-radius: 0; border-width: 1px; border-color: var(--ob-line2); }
  :global(html.pc) .skip { border-radius: 0; color: var(--obsidian-ink); background: var(--obsidian-fill); border-color: var(--obsidian-line); }
  :global(html.pc) .speaker { color: var(--ob-head); }
  .portrait { flex: 0 0 auto; align-self: flex-end; margin-bottom: -6px; }
  /* A painted portrait sits in the kit's gold line, not edge-to-edge. */
  .pimg {
    width: 92px; height: 92px; margin-bottom: 0; align-self: center;
    border-radius: 6px; border: 2px solid #b8873a; object-fit: cover;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
  }
  .text { flex: 1 1 auto; min-height: 64px; }
  .speaker { color: #f5d696; font: 700 15px/1.2 Cinzel, serif; letter-spacing: 0.06em; margin-bottom: 4px; }
  .text p { color: #f0ebe0; font-size: 16px; line-height: 1.5; margin: 0; text-shadow: 0 1px 2px #000; }
  .rest { visibility: hidden; }
  /* the painted gold pointer (ui/uiIcons.ts, the icon pack of 2026-10-28; a
     white ▼ until then), a line high */
  .caret { margin-left: 4px; animation: blink 1s steps(1) infinite; }
  .caret img { display: inline-block; width: 1.4em; height: 1.4em; margin: -0.3em 0; vertical-align: middle; }
  .caret.pending { visibility: hidden; animation: none; }
  @keyframes blink { 50% { opacity: 0; } }
  @media (max-width: 560px) {
    .portrait { display: none; }
    .text p { font-size: 15px; }
  }
</style>
