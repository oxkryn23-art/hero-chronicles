/**
 * The tutorial's typewriter sound (the developer, 2026-10-02): every second
 * letter, never a space or punctuation, a beat after a comma or a full stop,
 * a random detune within +-40 cents, and silence the moment the line is
 * tapped complete. The audio module is a recorder, so the count is exact.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const played: { cue: string; detune?: number }[] = [];
const stopped: string[] = [];
vi.mock("./audio", () => ({
  play: (cue: string, opts: { detune?: number } = {}) => {
    played.push({ cue, detune: opts.detune });
    return { stop: () => {}, duration: 0.018 };
  },
  stopCue: (cue: string) => stopped.push(cue),
}));

import Dialogue from "./Dialogue.svelte";
import { CHAR_MS, PAUSE_COMMA_MS, PAUSE_STOP_MS, delayAfter, isTypedLetter, lettersSounds, textDetune, revealTimes, shownBy, soundsBetween, MAX_FRAME_MS } from "./typewriter";
import { TEXT_DETUNE_CENTS } from "./audio/levels";

const LINE = "Welcome, hero. The gate opens at dawn!";
const LETTERS = [...LINE].filter((ch) => /[\p{L}\p{N}]/u.test(ch)).length;

// The line is shown by the clock on each frame (Dialogue.svelte), so the
// clock and the frames are faked with the timers.
const FAKE = ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance", "requestAnimationFrame", "cancelAnimationFrame"] as const;
/** What the line SHOWS: its paragraph without the caret and the hidden, untyped rest. */
const shownText = (c: Element) => {
  const p = c.querySelector(".text p");
  const all = (p?.textContent ?? "").replace("▼", "");
  return all.slice(0, all.length - (p?.querySelector(".rest")?.textContent.length ?? 0));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: [...FAKE] });
  played.length = 0;
  stopped.length = 0;
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("the rhythm", () => {
  it("letters type, spaces and punctuation do not", () => {
    for (const ch of ["a", "Z", "é", "7"]) expect(isTypedLetter(ch), ch).toBe(true);
    for (const ch of [" ", ",", ".", "!", "?", "—", "'", "…"]) expect(isTypedLetter(ch), ch).toBe(false);
  });

  it("a beat after a comma, a longer one after a full stop", () => {
    expect(delayAfter("a")).toBe(CHAR_MS);
    expect(delayAfter(",")).toBe(CHAR_MS + PAUSE_COMMA_MS);
    expect(delayAfter(".")).toBe(CHAR_MS + PAUSE_STOP_MS);
    expect(PAUSE_STOP_MS).toBeGreaterThan(PAUSE_COMMA_MS);
  });

  it("every second letter sounds", () => {
    expect([1, 2, 3, 4, 5, 6].map(lettersSounds)).toEqual([false, true, false, true, false, true]);
  });

  it("the detune stays within +-TEXT_DETUNE_CENTS, both ends reachable", () => {
    expect(textDetune(() => 0)).toBe(-TEXT_DETUNE_CENTS);
    expect(textDetune(() => 0.5)).toBe(0);
    expect(textDetune(() => 0.999999)).toBeCloseTo(TEXT_DETUNE_CENTS, 3);
  });
});

describe("in the conversation", () => {
  it("a whole line: one sound per two letters, each detuned within range", async () => {
    const { container } = render(Dialogue, { props: { lines: [{ text: LINE }], onDone: () => {}, typeSound: true } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(shownText(container)).toBe(LINE);
    expect(played.every((p) => p.cue === "tutorial.text")).toBe(true);
    expect(Math.abs(played.length - LETTERS / 2)).toBeLessThanOrEqual(1);
    for (const p of played) expect(Math.abs(p.detune!)).toBeLessThanOrEqual(TEXT_DETUNE_CENTS);
    expect(new Set(played.map((p) => p.detune)).size, "not one note").toBeGreaterThan(1);
  });

  it("a tap mid-line completes it, stops the sound, and nothing sounds after", async () => {
    const { container } = render(Dialogue, { props: { lines: [{ text: LINE }], onDone: () => {}, typeSound: true } });
    await vi.advanceTimersByTimeAsync(100);
    const sofar = played.length;
    expect(sofar).toBeGreaterThan(0);
    await fireEvent.click(container.querySelector(".dlg") as Element);
    expect(stopped).toEqual(["tutorial.text"]);
    expect(shownText(container)).toBe(LINE);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(played.length).toBe(sofar);
  });

  it("silent unless asked for: only the tutorial types with sound", async () => {
    render(Dialogue, { props: { lines: [{ text: LINE }], onDone: () => {} } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(played).toEqual([]);
  });
});

describe("the line by the clock", () => {
  it("lays the rhythm out at once: CHAR_MS to the first character, then each one's beat", () => {
    const times = revealTimes("Hi, yo.");
    expect(times[0]).toBe(CHAR_MS);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!, `after ${"Hi, yo."[i - 1]}`).toBe(delayAfter("Hi, yo."[i - 1]!));
  });

  it("shows what is due by then, and all of it at once after a late frame", () => {
    const times = revealTimes(LINE);
    expect(shownBy(times, 0)).toBe(0);
    expect(shownBy(times, CHAR_MS)).toBe(1);
    expect(shownBy(times, times[9]! - 1)).toBe(9);
    expect(shownBy(times, times[9]!)).toBe(10);
    expect(shownBy(times, 1e9)).toBe(LINE.length);
  });

  it("a frame that shows several letters sounds once, and the count runs on", () => {
    // "abcd": letters 1..4, the 2nd and the 4th sound
    expect(soundsBetween("abcd", 0, 1, 0)).toEqual({ letters: 1, sound: false });
    expect(soundsBetween("abcd", 1, 4, 1)).toEqual({ letters: 4, sound: true });
    expect(soundsBetween("a, b", 1, 3, 1)).toEqual({ letters: 1, sound: false });
  });

  /** When the line's last character is due, by its own rhythm. */
  const lineMs = (text: string) => revealTimes(text).at(-1)!;

  it("types the line in its own time, ending when its rhythm says", async () => {
    const { container } = render(Dialogue, { props: { lines: [{ text: LINE }], onDone: () => {} } });
    await vi.advanceTimersByTimeAsync(lineMs(LINE) - 20);
    expect(shownText(container).length).toBeLessThan(LINE.length);
    await vi.advanceTimersByTimeAsync(40);
    expect(shownText(container)).toBe(LINE);
  });

  // The stutter the developer saw (2026-10-19): a busy page serves timers late,
  // and a chain of one-character timers fell further behind with every one of
  // them. Every timer here comes 40 ms late and no frame is painted at all:
  // the line still ends within one late timer of when it is due.
  it("a page that serves every timer late does not push the line later", async () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    const onTime = globalThis.setTimeout;
    vi.stubGlobal("setTimeout", ((fn: () => void, ms?: number) => onTime(fn, (ms ?? 0) + 40)) as typeof setTimeout);
    const { container } = render(Dialogue, { props: { lines: [{ text: LINE }], onDone: () => {} } });
    await vi.advanceTimersByTimeAsync(lineMs(LINE) + 45);
    expect(shownText(container)).toBe(LINE);
  });

  it("paints from the frames: a page with frames needs no timer to type", async () => {
    vi.stubGlobal("setTimeout", (() => 0) as unknown as typeof setTimeout);
    const { container } = render(Dialogue, { props: { lines: [{ text: LINE }], onDone: () => {} } });
    await vi.advanceTimersByTimeAsync(lineMs(LINE) + 20);
    expect(shownText(container)).toBe(LINE);
  });

  // The whole line is laid out from the start, the untyped rest hidden, so the
  // words do not jump rows and the box does not grow mid-line.
  it("lays the whole line out from its first character, hiding what is not typed yet", async () => {
    const { container } = render(Dialogue, { props: { lines: [{ text: LINE }], onDone: () => {} } });
    // shown on the frame after it is due: within one frame (16 ms), before the 6th is due
    await vi.advanceTimersByTimeAsync(revealTimes(LINE)[4]! + 8);
    const p = container.querySelector(".text p")!;
    expect(p.querySelector(".shown")?.textContent).toBe(LINE.slice(0, 5));
    expect(p.querySelector(".rest")?.textContent).toBe(LINE.slice(5));
    expect(p.querySelector(".caret")?.classList.contains("pending")).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(p.querySelector(".rest")?.textContent).toBe("");
    expect(p.querySelector(".caret")?.classList.contains("pending")).toBe(false);
  });
});

describe("a page that freezes under the line", () => {
  // The village or a battle starting under the first line held the page for
  // 115-261 ms (measured 2026-10-19), and the line came back with a row of
  // words at once. Small lateness is caught up; a freeze pauses the line.
  it("pauses the line through a freeze instead of dumping what it owes", async () => {
    // a freeze: nothing runs, then the clock is 400 ms on
    const fakeNow = performance.now.bind(performance);
    let frozen = 0;
    vi.spyOn(performance, "now").mockImplementation(() => fakeNow() + frozen);
    const { container } = render(Dialogue, { props: { lines: [{ text: LINE }], onDone: () => {} } });
    await vi.advanceTimersByTimeAsync(50);
    const before = shownText(container).length;
    frozen += 400;
    await vi.advanceTimersByTimeAsync(17); // the first frame after it
    const after = shownText(container).length;
    const times = revealTimes(LINE);
    // no more than MAX_FRAME_MS and that frame of the line, never the 400 ms that went by
    const owed = times.filter((t) => t <= times[before - 1]! + MAX_FRAME_MS + 17 + 16).length - before;
    expect(after - before).toBeGreaterThan(0);
    expect(after - before).toBeLessThanOrEqual(owed);
    expect(times.filter((t) => t <= 50 + 400 + 17).length - before, "what a catch-up would show").toBeGreaterThan(owed);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(shownText(container)).toBe(LINE);
  });
});
