/** The village loop under a window: a real Phaser TimeStep, fed frame
 * timestamps at common display rates, steps the game at ~30fps when
 * throttled and at every frame otherwise; and a mode set before the loop has
 * started (a window opened on load) is still in force once it starts. */

import { describe, it, expect, beforeAll } from "vitest";
import { setLoopMode, UNDER_WINDOW_FPS } from "./villageLoop";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let TimeStep: any;
beforeAll(async () => {
  // TimeStep alone: importing "phaser" whole runs its canvas feature probe,
  // which jsdom cannot satisfy (see CombatHudScene.test.ts).
  // @ts-expect-error — Phaser's CommonJS source has no type declarations
  TimeStep = (await import("phaser/src/core/TimeStep.js")).default;
});

/** A TimeStep whose RAF is a no-op, stepped by hand over one second at `hz`. */
function stepsInOneSecond(mode: "full" | "throttle", hz: number): number {
  const loop = new TimeStep({ config: { fps: {} } }, {});
  let calls = 0;
  loop.callback = () => calls++;
  loop.raf = { start() {}, stop() {}, isRunning: false };
  setLoopMode(loop, mode, false);
  const step = (loop.hasFpsLimit ? loop.stepLimitFPS : loop.step).bind(loop);
  // What start() does before the first step: seed the delta history, reset.
  for (let i = 0; i < loop.deltaSmoothingMax; i++) loop.deltaHistory[i] = loop._target;
  loop.resetDelta();
  let t = 1000;
  loop.lastTime = t;
  for (let i = 0; i < hz; i++) { t += 1000 / hz; step(t); }
  return calls;
}

describe("setLoopMode", () => {
  for (const hz of [60, 144, 165]) {
    it(`throttle steps the village ~${UNDER_WINDOW_FPS} times a second on a ${hz}Hz display`, () => {
      const n = stepsInOneSecond("throttle", hz);
      expect(n).toBeGreaterThanOrEqual(28);
      expect(n).toBeLessThanOrEqual(34);
    });
    it(`full steps every frame on a ${hz}Hz display`, () => {
      expect(stepsInOneSecond("full", hz)).toBe(hz);
    });
  }

  it("a mode set before the loop starts is not lost: sleep/wake are left to the caller", () => {
    let slept = 0, woke = 0;
    const loop = { fpsLimit: 0, hasFpsLimit: false, _limitRate: 0, running: false, sleep: () => slept++, wake: () => woke++ };
    setLoopMode(loop, "sleep", false);
    expect([slept, woke]).toEqual([0, 0]);
    setLoopMode(loop, "throttle", false);
    expect(loop.hasFpsLimit).toBe(true);
    expect(woke).toBe(0);
  });

  it("once started, throttle -> full rebinds the step through sleep + wake, and sleep stops it", () => {
    const calls: string[] = [];
    const loop = { fpsLimit: UNDER_WINDOW_FPS, hasFpsLimit: true, _limitRate: 30, running: true,
      sleep() { calls.push("sleep"); this.running = false; }, wake() { calls.push("wake"); this.running = true; } };
    setLoopMode(loop, "full", true);
    expect(calls).toEqual(["sleep", "wake"]);
    expect(loop.hasFpsLimit).toBe(false);
    setLoopMode(loop, "sleep", true);
    expect(loop.running).toBe(false);
    setLoopMode(loop, "throttle", true);
    expect(loop.running).toBe(true);
  });
});
