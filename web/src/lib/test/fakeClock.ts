/**
 * TEST HELPER - the battle on fake clocks, for a test that holds a time against a bound (2026-10-17).
 *
 * A bound on the real clock measures the machine as much as the code: with several test suites running at
 * once, victoryDelay.test.ts read 3374 ms against its 3368 ms limit. On these clocks only the test moves time,
 * so the same bound reads the same number on every run. As victoryDelay.test.ts (b473e05c): every clock the
 * battle reads is faked - timers, animation frames, performance and Date.
 */
import { vi } from "vitest";

/** Every clock Battle.svelte and its scene read. */
export function useFakeClocks(): void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
}

/** How far the clocks move in one step: a number or a sound found after a step may be up to this much late. */
export const STEP = 5;

/** Moves the fake clocks on in STEP ms steps until `done`, at most `limit` ms; the fake time it took. */
export async function advanceUntil(done: () => boolean, limit: number, what = "the condition"): Promise<number> {
  const from = performance.now();
  while (!done()) {
    if (performance.now() - from > limit) throw new Error(`${what}: not within ${limit} ms of fake time`);
    await vi.advanceTimersByTimeAsync(STEP);
  }
  return performance.now() - from;
}

/** The fake clock vitest installed (@sinonjs/fake-timers hangs it on every method it fakes). */
interface FakeClock { jump(ms: number): void }

/**
 * A long frame: the thread is busy for `ms` - the clocks move on and nothing else runs - and then whatever fell
 * due in it runs at once, one animation frame with the whole `ms` as its delta, as after a real long frame.
 * fake-timers' `jump`, which `vi` does not offer: `vi.advanceTimersByTime` would play the frames in between,
 * each 16 ms, and a frame clock that loses a long delta would then never meet one. No clock to jump is an
 * error, never a no-op: the test that blocks would pass without any block.
 */
export function longFrame(ms: number): void {
  const clock = (globalThis.setTimeout as unknown as { clock?: FakeClock }).clock;
  if (!clock || typeof clock.jump !== "function") throw new Error("longFrame needs the fake clocks (useFakeClocks)");
  clock.jump(ms);
}
