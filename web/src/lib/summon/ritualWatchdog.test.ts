import { describe, it, expect } from "vitest";
import { frameStallDetector } from "./ritualWatchdog";

/**
 * The detector stands in for a question nothing else can answer: the ritual's
 * Phaser loop dies silently (see ritualWatchdog.ts), and a dead loop cannot
 * report itself. Every case below is a run the player actually has.
 */
describe("the ritual's frame watchdog", () => {
  it("says nothing while the loop is drawing", () => {
    const d = frameStallDetector({ stallMs: 1500 });
    let stalled = false;
    for (let i = 0; i < 40; i++) stalled = d.sample(100 + i, i * 250, false) || stalled;
    expect(stalled, "10 seconds of a healthy ritual").toBe(false);
  });

  it("calls a loop dead once the counter has not moved for the whole window", () => {
    const d = frameStallDetector({ stallMs: 1500 });
    expect(d.sample(512, 0, false)).toBe(false);
    expect(d.sample(512, 1000, false), "still inside the window").toBe(false);
    expect(d.sample(512, 1499, false), "one millisecond short").toBe(false);
    expect(d.sample(512, 1500, false), "the window has passed").toBe(true);
  });

  it("stays dead once it has said so, so the caller hands over exactly once", () => {
    const d = frameStallDetector({ stallMs: 1000 });
    d.sample(7, 0, false);
    expect(d.sample(7, 1000, false)).toBe(true);
    // A loop cannot come back: Phaser stopped asking for frames. Even a
    // moving counter here must not take the verdict back, or the caller
    // would be told to hand over twice.
    expect(d.sample(8, 1200, false)).toBe(true);
  });

  it("does not count time the player could not see", () => {
    // rAF is stopped for a hidden tab, so the counter freezes for a reason
    // that has nothing to do with the ritual. A player who alt-tabs through a
    // summon must not come back to a ritual declared dead.
    const d = frameStallDetector({ stallMs: 1500 });
    d.sample(200, 0, false);
    expect(d.sample(200, 5_000, true), "five seconds hidden").toBe(false);
    expect(d.sample(200, 6_000, false), "the clock restarts on return").toBe(false);
    expect(d.sample(200, 7_499, false)).toBe(false);
    expect(d.sample(200, 7_500, false), "1500ms of watched time since the return").toBe(true);
  });

  it("a loop that recovers between samples never counts as stalled", () => {
    const d = frameStallDetector({ stallMs: 500 });
    d.sample(1, 0, false);
    d.sample(1, 400, false);
    expect(d.sample(2, 800, false), "it drew again").toBe(false);
    expect(d.sample(2, 1200, false), "the window restarts from that frame").toBe(false);
    expect(d.sample(2, 1300, false)).toBe(true);
  });
});
