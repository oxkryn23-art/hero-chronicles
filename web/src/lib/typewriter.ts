/**
 * The rhythm of a typed-out line (Dialogue.svelte): how long after each
 * character the next one comes, and which characters make the typing sound.
 *
 * Kept apart from the component so the rules can be tested without timers.
 */
import { TEXT_DETUNE_CENTS } from "./audio/levels";

/** One character every this many ms: ~80 a second, the speed the line always had. */
export const CHAR_MS = 12;
/** The extra beat after a comma (and the other mid-sentence stops). */
export const PAUSE_COMMA_MS = 90;
/** The extra beat after a full stop (and ! ? and the ellipsis). */
export const PAUSE_STOP_MS = 180;

/** A letter or a digit: what is typed, as against spaces and punctuation. */
export function isTypedLetter(ch: string): boolean {
  return /[\p{L}\p{N}]/u.test(ch);
}

/** How long to wait after showing `ch` before the next character. */
export function delayAfter(ch: string): number {
  if (ch === "." || ch === "!" || ch === "?" || ch === "…") return CHAR_MS + PAUSE_STOP_MS;
  if (ch === "," || ch === ";" || ch === ":") return CHAR_MS + PAUSE_COMMA_MS;
  return CHAR_MS;
}

/**
 * Does the `n`th letter of a line (1-based, letters only) sound? Every second
 * one does (the developer, 2026-10-02): a sound per letter at this speed is a
 * buzz, not typing.
 */
export function lettersSounds(n: number): boolean {
  return n % 2 === 0;
}

/** A random detune within +-TEXT_DETUNE_CENTS, so the typing is not one note. */
export function textDetune(random: () => number = Math.random): number {
  return (random() * 2 - 1) * TEXT_DETUNE_CENTS;
}

/**
 * When each character of `text` is due, in ms from the line's start: the
 * `n`th entry is when `n + 1` characters are shown. The whole rhythm laid out
 * at once, so the line can be shown by the CLOCK (`shownBy`) rather than by a
 * chain of timers, each of which starts only when the one before it fired:
 * on a busy main thread every late timer pushed the rest of the line later,
 * and the typing caught and stumbled (2026-10-19, measured with
 * `walk.cjs --typing`).
 */
export function revealTimes(text: string): number[] {
  const out: number[] = [];
  let t = CHAR_MS;
  for (let i = 0; i < text.length; i++) {
    out.push(t);
    t += delayAfter(text[i]!);
  }
  return out;
}

/** How many characters are due `elapsed` ms into a line, by `revealTimes`. */
export function shownBy(times: readonly number[], elapsed: number): number {
  let lo = 0, hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= elapsed) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/**
 * Does any letter among the characters `from` (exclusive) to `to` (inclusive,
 * 1-based counts) of `text` sound? A frame can show several characters at
 * once - a late frame catches up - and they sound once, not as a burst.
 * `letters` is how many letters were shown before `from`; returns the count
 * after `to` with whether one of them sounds.
 */
export function soundsBetween(text: string, from: number, to: number, letters: number): { letters: number; sound: boolean } {
  let sound = false;
  for (let i = from; i < to; i++) {
    if (isTypedLetter(text[i]!) && lettersSounds(++letters)) sound = true;
  }
  return { letters, sound };
}

/**
 * The most of the line's clock one frame may move it on. A frame late by a
 * little is caught up - the characters it owes appear with it - but the page
 * freezing for longer (the village or a battle starting under the first line:
 * 115-261 ms frames measured on 2026-10-19) PAUSES the line instead: it goes on
 * typing where it stopped, rather than dumping a row of words at once.
 */
export const MAX_FRAME_MS = 100;
