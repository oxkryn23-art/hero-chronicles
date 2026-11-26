/**
 * The admin panel's bot signals (src/server/adminInspect.ts): each one's
 * level moves with what it measures, from both sides of its thresholds, and
 * none of them does anything but describe.
 */
import { describe, it, expect } from "vitest";
import { actionRhythmSignal, battleRateSignal, minigameSignal, SIGNAL_THRESHOLDS as T } from "../../src/server/adminInspect";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { humanFloorOf } from "../../src/game/minigame";
import type { MinigameLogEntry } from "../../src/game/types";

const HOUR = 3_600_000;
const NOW = 100 * 24 * HOUR;

describe("battles per hour", () => {
  it("no battles is no data", () => {
    expect(battleRateSignal([], NOW).level).toBe("no-data");
  });

  it("a normal evening is ok, a full hour is watch, more than energy allows is unusual", () => {
    const evenly = (n: number, spanMs: number) => Array.from({ length: n }, (_, i) => ({ at: NOW - spanMs + (i * spanMs) / n }));
    expect(battleRateSignal(evenly(12, 3 * HOUR), NOW).level).toBe("ok");
    expect(battleRateSignal(evenly(T.battlesPerHourWatch, HOUR - 1000), NOW).level).toBe("watch");
    const many = battleRateSignal(evenly(T.battlesPerHourUnusual, HOUR - 1000), NOW);
    expect(many.level).toBe("unusual");
    expect(many.data).toMatchObject({ peakPerHour: T.battlesPerHourUnusual, lastHour: T.battlesPerHourUnusual });
  });

  it("a battle in nearly every hour of the day is unusual even at a low rate", () => {
    const allDay = Array.from({ length: 23 }, (_, h) => ({ at: NOW - h * HOUR - 60_000 }));
    const s = battleRateSignal(allDay, NOW);
    expect(s.data).toMatchObject({ activeHours: 23, peakPerHour: 1 });
    expect(s.level).toBe("unusual");
    expect(battleRateSignal(allDay.slice(0, 8), NOW).level).toBe("ok");
  });

  it("only the last 24 hours count", () => {
    const old = Array.from({ length: 100 }, (_, i) => ({ at: NOW - 30 * HOUR + i }));
    expect(battleRateSignal(old, NOW).level).toBe("no-data");
  });
});

describe("time between battle actions", () => {
  const from = (gaps: number[]) => gaps.reduce<number[]>((t, g) => [...t, t.at(-1)! + g], [0]);

  it("too few actions say nothing", () => {
    expect(actionRhythmSignal(from(Array(T.minActionSamples - 1).fill(2000))).level).toBe("no-data");
  });

  it("uneven presses are ok; presses like a clock are unusual", () => {
    const uneven = Array.from({ length: 60 }, (_, i) => 1200 + ((i * 7919) % 5000));
    expect(actionRhythmSignal(from(uneven)).level).toBe("ok");
    const clock = Array.from({ length: 60 }, (_, i) => 1500 + (i % 2 ? 20 : -20));
    const s = actionRhythmSignal(from(clock));
    expect(s.level).toBe("unusual");
    expect((s.data as { cv: number }).cv).toBeLessThan(T.actionCvUnusual);
  });

  it("presses faster than a person reads are watch, a few of them unusual", () => {
    const uneven = Array.from({ length: 60 }, (_, i) => 1200 + ((i * 7919) % 5000));
    expect(actionRhythmSignal(from([...uneven, 100])).level).toBe("watch");
    expect(actionRhythmSignal(from([...uneven, 100, 90, 80])).level).toBe("unusual");
  });

  it("breaks are left out of the rhythm", () => {
    const uneven = Array.from({ length: 60 }, (_, i) => 1200 + ((i * 7919) % 5000));
    const withBreaks = from([...uneven, 10 * 60_000, 30 * 60_000]);
    expect((actionRhythmSignal(withBreaks).data as { samples: number }).samples).toBe(60);
  });
});

describe("Arena minigame times", () => {
  const cfg = DEFAULT_CONFIG.pvp.minigame;
  const entry = (ms: number, inhuman = false): MinigameLogEntry => ({ kind: "math", passed: !inhuman, ms, matchId: "m", at: NOW, ...(inhuman ? { reason: "inhuman" as const } : {}) });

  it("none played is no data; human times are ok", () => {
    expect(minigameSignal([], undefined, DEFAULT_CONFIG).level).toBe("no-data");
    const human = [2100, 3400, 1800, 2900, 4100].map((ms) => entry(ms));
    const s = minigameSignal(human, undefined, DEFAULT_CONFIG);
    expect(s.level).toBe("ok");
    expect((s.data as { perKind: Array<{ floorMs: number }> }).perKind[0]!.floorMs).toBe(humanFloorOf("math", cfg));
  });

  it("one answer under the floor is watch; the server's pattern is unusual", () => {
    const floor = humanFloorOf("math", cfg);
    const human = [2100, 3400, 1800, 2900].map((ms) => entry(ms));
    expect(minigameSignal([...human, entry(floor - 1, true)], undefined, DEFAULT_CONFIG).level).toBe("watch");
    const under = Array.from({ length: cfg.review.minUnderFloor }, () => entry(floor - 1, true));
    expect(minigameSignal([...human, ...under], undefined, DEFAULT_CONFIG).level).toBe("unusual");
  });

  it("an account the minigame review already marked is unusual", () => {
    expect(minigameSignal([entry(2500)], { firstAt: 1, lastAt: 2, count: 4 }, DEFAULT_CONFIG).level).toBe("unusual");
  });
});
