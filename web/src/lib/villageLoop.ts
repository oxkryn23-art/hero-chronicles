/**
 * How the village's Phaser loop runs while something is open over it
 * (VillageScene.svelte):
 *   full     — no window: every frame, no limit;
 *   throttle — a window over a still-visible village: UNDER_WINDOW_FPS;
 *   sleep    — the village is not visible at all: the loop stops.
 */
export type VillageLoopMode = "full" | "throttle" | "sleep";

/** Render rate of the village while a window is open over it (developer, 2026-09-16). */
export const UNDER_WINDOW_FPS = 30;

/** The part of Phaser's TimeStep this touches. */
export interface LoopLike {
  fpsLimit: number;
  hasFpsLimit: boolean;
  _limitRate: number;
  running: boolean;
  sleep(): void;
  wake(): void;
}

/**
 * Phaser picks its step function (plain, or fps-limited) when the loop
 * STARTS, from `hasFpsLimit`, so a limit changed at runtime only takes
 * effect through a sleep() + wake(). Before the first step (`started` false)
 * the loop has not started yet: the limit fields are simply set and start()
 * reads them, and sleep()/wake() are left alone — sleep() on a loop that is
 * not running does nothing, which is how a window opened on load
 * (`?screen=shop`) used to leave the village running at full rate underneath.
 * The caller applies the mode again once the loop has stepped.
 */
export function setLoopMode(loop: LoopLike | null | undefined, mode: VillageLoopMode, started: boolean): void {
  if (!loop) return;
  const limit = mode === "throttle" ? UNDER_WINDOW_FPS : 0;
  const limitChanged = loop.fpsLimit !== limit;
  loop.fpsLimit = limit;
  loop.hasFpsLimit = limit > 0;
  // 90% of the frame interval: the limiter steps once the accumulated delta
  // reaches this, and on a 60Hz display two frames (33.3ms) can land a hair
  // under a full 1000/30 — which would skip to every third frame (20fps).
  loop._limitRate = limit > 0 ? (1000 / limit) * 0.9 : 0;
  if (!started) return;
  if (mode === "sleep") { loop.sleep(); return; }
  if (!loop.running) { loop.wake(); return; }
  if (limitChanged) { loop.sleep(); loop.wake(); }
}
