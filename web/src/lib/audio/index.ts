// ===========================================================================
//  index.ts — the audio API the rest of the app uses.
//
//  Nothing outside this directory constructs an engine, touches a bus or knows
//  what a cue sounds like. Call sites say WHAT happened (`play("shop.buy")`),
//  never how it should sound.
// ===========================================================================

import { subscribeSettings, getSetting } from "../settingsStore";
import { AudioEngine, type Playing, type PlayOptions } from "./engine";
import { summonCue, equipCue, type CueId } from "./cues";
import type { AnyCueId } from "./table";

export { summonCue, equipCue, type CueId, type AnyCueId };
export { AudioEngine, sliderToGain, silentOutput, audioDebugOn, fitToSpeed, maxRateAt, CUT_FADE_S, type Output, type PlayRequest, type Playing, type PlayOptions } from "./engine";
export { CUES, type Bus, type Cue, type Tone } from "./cues";

let engine: AudioEngine | null = null;

/**
 * Wire audio to the page. Called once from main.ts.
 *
 * Cheap on purpose: no AudioContext, no fetch, no decode. All of that waits
 * for a first gesture (browsers require it) and a first `play` (nothing should
 * be downloaded before somebody needs it). Booting the game is not slower for
 * having sound.
 */
export function initAudio(): void {
  if (engine || typeof document === "undefined") return;
  engine = new AudioEngine({
    music: getSetting("music"),
    sound: getSetting("sound"),
  });

  subscribeSettings(() => engine?.setVolumes(getSetting("music"), getSetting("sound")));

  document.addEventListener("visibilitychange", () => engine?.setHidden(document.hidden));
  engine.setHidden(document.hidden);

  installPointerCues(document, play, () => void engine?.unlock());
}

/**
 * The click and hover cues, delegated on one pair of listeners.
 *
 * Delegated rather than wired into components: there are 189 `onclick`
 * handlers in this client and every one of them would have needed a line. One
 * listener also covers buttons that do not exist yet. Phaser's canvas is a
 * single element so its own buttons are not covered — deliberately left for
 * later rather than faked here.
 *
 * `sink` and `onDown` are parameters so this can be exercised without an
 * AudioContext: the rule about WHEN a hover sounds is the part that has been
 * wrong, and it is not testable through a real engine in jsdom.
 */
export function installPointerCues(
  root: Document,
  sink: (cue: CueId) => void,
  onDown?: () => void,
): void {
  root.addEventListener(
    "pointerdown",
    (e) => {
      onDown?.();
      const el = clickable(e.target);
      if (el && !isDisabled(el)) sink("ui.click");
    },
    { capture: true },
  );

  /**
   * Hover.
   *
   * THREE THINGS IT MUST NOT DO, each of which it would do without a guard:
   *
   *  - fire on touch. `pointerover` is dispatched before `pointerdown` on a
   *    tap, so on a phone every tap would play hover AND click. The event
   *    carries what kind of pointer it is; nothing else can tell.
   *  - fire on a disabled control. A dead button that answers is worse than a
   *    silent one.
   *  - fire twice for one entry. `pointerover` bubbles from descendants, so
   *    moving across the label inside a button re-fires it. Remembering the
   *    last element hovered is what makes it once per button.
   */
  let lastHover: Element | null = null;
  /**
   * The box the pointer has to get out of before `lastHover` re-arms: the
   * button's own box as it was when the pointer left it, grown by
   * REARM_MARGIN. Null while the pointer is on the button, or once re-armed.
   */
  let leftBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const rearm = () => { lastHover = null; leftBox = null; };
  root.addEventListener(
    "pointerover",
    (e) => {
      if ((e as PointerEvent).pointerType === "touch") return;
      const el = clickable(e.target);
      if (!el) return;
      // Back on the button it never really left: the same entry, no cue.
      if (el === lastHover) { leftBox = null; return; }
      lastHover = el;
      leftBox = null;
      if (!isDisabled(el)) sink("ui.hover");
    },
    { capture: true },
  );
  /**
   * Leaving the button is what arms the next hover; without this, coming back
   * to the button you just left would be silent.
   *
   * AND "LEAVING" IS NOT "A pointerout WHOSE TARGET IS IN THIS BUTTON", which
   * is what this used to test and why the cue spammed. `pointerout` fires on
   * every boundary INSIDE the button too — crossing from its `<img>` to its
   * `<span>` dispatches one with both of them inside the same button — so the
   * old check disarmed on an internal crossing and the very next `pointerover`
   * played again. Measured in Chrome on the World screen's Adventure button:
   * entering played once and four crossings between its icon and its label
   * played four more, one per crossing, without the pointer ever leaving the
   * button.
   *
   * `relatedTarget` is where the pointer went. If that is still inside this
   * button, nothing has been left and the cue stays armed against it.
   *
   * AND A REAL pointerout IS NOT YET "LEFT" EITHER (2026-09-30). A button that
   * lifts on :hover (`.navmini`, 2px) moves out from under a pointer resting
   * on its bottom edge: the browser sends pointerout, the lift comes off, the
   * button drops back under the pointer and sends pointerover - one cue per
   * pixel of mouse movement along that edge. Measured in Chrome on a copy of
   * `.navmini`: five small moves at its bottom edge played six cues, the same
   * moves on a button that does not lift played one. So leaving only records
   * where the button was, and the cue re-arms once the pointer has gone
   * REARM_MARGIN past that box - further than any hover lift in this client
   * moves a button. Leaving the page (no relatedTarget) re-arms at once, and
   * another button plays at once whatever this one is waiting for.
   */
  root.addEventListener(
    "pointerout",
    (e) => {
      const el = clickable(e.target);
      if (el !== lastHover || !el) return;
      const to = (e as PointerEvent).relatedTarget as Node | null;
      if (to && el.contains(to)) return;
      if (!to) { rearm(); return; }
      const r = el.getBoundingClientRect();
      leftBox = { x0: r.left - REARM_MARGIN, y0: r.top - REARM_MARGIN, x1: r.right + REARM_MARGIN, y1: r.bottom + REARM_MARGIN };
    },
    { capture: true },
  );
  root.addEventListener(
    "pointermove",
    (e) => {
      if (!leftBox) return;
      const { clientX: x, clientY: y } = e as PointerEvent;
      if (x < leftBox.x0 || x > leftBox.x1 || y < leftBox.y0 || y > leftBox.y1) rearm();
    },
    { capture: true, passive: true },
  );
}

/** How far past a button's box the pointer must go before its hover cue can
 *  play again, in CSS px. Twice the largest hover lift in the client (2px). */
const REARM_MARGIN = 4;

/** The interactive ancestor of an event target, or null. One selector, used by
 *  the click and the hover listener alike, so they can never disagree. */
function clickable(target: EventTarget | null): Element | null {
  const el = target as Element | null;
  return el?.closest?.("button, [role=button], a[href]") ?? null;
}

/** `disabled` covers real controls; `aria-disabled` covers the ones that only
 *  look disabled. Both are silent. */
function isDisabled(el: Element): boolean {
  return (el as HTMLButtonElement).disabled === true || el.getAttribute("aria-disabled") === "true";
}

/**
 * Play a cue once. Silent no-op before audio is allowed, or where there is
 * none. Hands back a way to stop it and its length, or null when nothing
 * started (see the engine's `play`). `detune` is in cents.
 */
export function play(cue: AnyCueId, opts: PlayOptions = {}): Playing | null {
  return engine?.play(cue, opts) ?? null;
}

/** Stop every instance of a cue that is still sounding (a skipped reward scene). */
export function stopCue(cue: AnyCueId): void {
  engine?.stopCue(cue);
}

/** Seconds of a cue's decoded file, or null while it is not loaded (or there is no audio). */
export function cueDuration(cue: AnyCueId): number | null {
  return engine?.duration(cue) ?? null;
}

/** Load these cues' files now. Resolves once each is decoded or given up on. */
export function preloadCues(cues: readonly AnyCueId[]): Promise<void> {
  return engine?.preload(cues) ?? Promise.resolve();
}

/**
 * MUSIC IS BACK ON (2026-09-12), because there is now a real recording.
 *
 * It was off from 2026-09-08: the looping tracks were the only cues whose
 * placeholder did not merely sound cheap, it sounded broken. A one-shot blip
 * is over in 40ms and reads as "a sound will go here"; a three-oscillator
 * drone held under the whole screen reads as a bug, and it was the first thing
 * anyone heard. The village has its own track now and `music.village` plays it.
 *
 * Since the developer's package (2026-10-02) every looping track has a file -
 * village, world map, combat - and a track whose file is not in yet is silent
 * rather than the drone (engine.ts, `mutedPlaceholder`).
 */
const MUSIC_ENABLED = true;

/** Start (or switch to) the looping track. Remembered if sound is not allowed yet. */
export function playMusic(cue: CueId): void {
  if (!MUSIC_ENABLED) return;
  engine?.playLoop(cue);
}

/** Stop the loop and forget it — for leaving a screen that owns its own music. */
export function stopMusic(): void {
  engine?.clearLoop();
}

/** Fade the loop out over `ms` and stop it — before a victory or defeat sound. */
export function fadeOutMusic(ms: number): void {
  engine?.fadeOutLoop(ms);
}

/** The looping track asked for last, or null. */
export function currentMusic(): AnyCueId | null {
  return engine?.currentLoop() ?? null;
}

/**
 * Fade the music down (or back up) without touching anything else.
 *
 * `target` is a FRACTION of the player's own volume setting, not a gain: 0.7
 * is "seven tenths of whatever they chose". Used by a screen that wants its
 * own sounds heard over the bed — see Summon.svelte, which is the only caller
 * today. A screen that ducks MUST restore, including when it is destroyed
 * mid-ritual; nothing here does it for them.
 */
export function duckMusic(target: number, ms: number): void {
  engine?.duckMusic(target, ms);
}

/**
 * Hold the music down while a CONDITION lasts — today, while the tutorial is
 * running, because a new player cannot reach the volume slider: the coach
 * locks the UI to the control it is pointing at, and Settings is never it.
 *
 * Rides BESIDE `duckMusic` rather than sharing with it (see the engine): the
 * tutorial walks the player through the summon screen, which ducks on entry
 * and restores to full on destroy, and one shared multiplier would let that
 * restore turn the music back up in the middle of the tutorial.
 *
 * `target` is a fraction of the player's own volume setting, not a gain.
 */
export function dimMusic(target: number, ms: number): void {
  engine?.setMusicDim(target, ms);
}

/** Test hook. */
export function _resetAudioForTests(): void {
  engine = null;
}
