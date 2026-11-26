/**
 * The loading ring's arithmetic (2026-10-03): it eases towards the real
 * progress and never empties, and a loader's progress counts the bytes of the
 * files still arriving - Phaser's own event counts finished files only.
 */
import { describe, expect, it } from "vitest";
import { CREEP_SHARE, easeProgress, loaderFraction, ringProgress } from "./loadingRing";

describe("easeProgress", () => {
  it("moves part of the way per frame, and gets there", () => {
    let v = 0;
    v = easeProgress(v, 1, 16);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(0.2);
    for (let i = 0; i < 200; i++) v = easeProgress(v, 1, 16);
    expect(v).toBe(1);
  });

  it("never goes backwards when the caller's fraction drops", () => {
    expect(easeProgress(0.6, 0.3, 16)).toBe(0.6);
  });
});

describe("loaderFraction", () => {
  it("counts a file half downloaded as half a file", () => {
    expect(loaderFraction({ totalToLoad: 3, totalComplete: 1, inflight: [{ percentComplete: 0.5 }] })).toBeCloseTo(0.5);
  });

  it("is done when nothing is queued", () => {
    expect(loaderFraction({ totalToLoad: 0, totalComplete: 0 })).toBe(1);
  });
});

describe("ringProgress", () => {
  it("creeps inside a silent stage, never past the share of it it may claim", () => {
    let v = 0.2;
    for (let i = 0; i < 2000; i++) v = ringProgress(v, 0.2, 0.65, 16);
    expect(v).toBeGreaterThan(0.5);
    expect(v).toBeLessThanOrEqual(0.2 + 0.45 * CREEP_SHARE + 1e-9);
  });

  it("is moving after a second of silence - the stall the developer saw", () => {
    let v = 0.2;
    for (let i = 0; i < 60; i++) v = ringProgress(v, 0.2, 0.65, 16);
    expect(v).toBeGreaterThan(0.25);
  });

  it("a real measurement wins at once, and nothing moves backwards", () => {
    let v = 0.5;
    v = ringProgress(v, 0.3, 0.65, 16);
    expect(v).toBeGreaterThanOrEqual(0.5);
    for (let i = 0; i < 100; i++) v = ringProgress(v, 0.9, null, 16);
    expect(v).toBeCloseTo(0.9, 2);
  });
});
