/**
 * Auto waits for the screen (autoPace.ts): the next step is asked for once the
 * screen has played the last one AND the old delay has passed - never sooner
 * than before, never ahead of the screen; a screen that never reports lets it
 * go on after the cap; auto switched off ends the wait at once.
 */
import { describe, it, expect } from "vitest";
import { paceAutoStep } from "./autoPace";

/** A clock the waits move, so a test of seconds runs in no time. */
function fakeTime() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => { t += ms; }, at: () => t };
}

describe("paceAutoStep", () => {
  it("waits for the screen however long it plays - the speed's delay is only the floor", async () => {
    for (const floorMs of [900, 450, 150]) {
      const time = fakeTime();
      const out = await paceAutoStep({ floorMs, caughtUp: () => time.at() >= 4_000, active: () => true, ...time });
      expect(out).toBe("caught-up");
      expect(time.at()).toBeGreaterThanOrEqual(4_000);
      expect(time.at()).toBeLessThan(4_000 + 50);
    }
  });

  it("a screen already done waits the old delay, no more - 2x and 3x stay faster", async () => {
    for (const floorMs of [900, 450, 150]) {
      const time = fakeTime();
      expect(await paceAutoStep({ floorMs, caughtUp: () => true, active: () => true, ...time })).toBe("caught-up");
      expect(time.at()).toBe(floorMs);
    }
  });

  it("a screen that never reports holds auto only up to the cap", async () => {
    const time = fakeTime();
    expect(await paceAutoStep({ floorMs: 900, caughtUp: () => false, active: () => true, capMs: 10_000, ...time })).toBe("cap");
    expect(time.at()).toBeGreaterThanOrEqual(10_000);
    expect(time.at()).toBeLessThan(10_100);
  });

  it("auto switched off (or the fight over) ends the wait at once", async () => {
    const time = fakeTime();
    let on = true;
    const out = paceAutoStep({ floorMs: 900, caughtUp: () => false, active: () => on, ...time, sleep: async (ms) => { await time.sleep(ms); if (time.at() >= 300) on = false; } });
    expect(await out).toBe("stopped");
    expect(time.at()).toBeLessThan(400);
  });
});
