/** The landing's mist (mist.ts): its noise has no seam, the pointer's wake closes, a jump is not a stroke. */
import { describe, it, expect } from "vitest";
import { CALM_RATE, Disturbance, FpsMeter, TRAIL, TRAIL_LIFE, WAVE_LIFE, mistStatus, tileNoise } from "./mist";

describe("tileNoise", () => {
  it("tiles: its last column and row run on into its first as smoothly as any two neighbours", () => {
    const n = 256, t = tileNoise(n);
    let seam = 0, inner = 0;
    for (let y = 0; y < n; y++) {
      seam += Math.abs(t[y * n + n - 1]! - t[y * n]!);
      inner += Math.abs(t[y * n + 100]! - t[y * n + 101]!);
    }
    for (let x = 0; x < n; x++) seam += Math.abs(t[(n - 1) * n + x]! - t[x]!);
    for (let x = 0; x < n; x++) inner += Math.abs(t[100 * n + x]! - t[101 * n + x]!);
    expect(seam / (2 * n)).toBeLessThan((inner / (2 * n)) * 2.5);
  });
  it("is the same every visit, and uses the whole range", () => {
    const a = tileNoise(), b = tileNoise();
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(Math.min(...a)).toBe(0);
    expect(Math.max(...a)).toBe(255);
  });
});

describe("Disturbance", () => {
  it("a moving pointer leaves a trail that closes after TRAIL_LIFE", () => {
    const d = new Disturbance();
    expect(d.active(0)).toBe(false);
    for (let i = 0; i <= 10; i++) d.move(0.2 + i * 0.03, 0.6, i * 0.03);
    const kept = Array.from({ length: TRAIL }, (_, i) => d.trail[i * 4 + 3]!).filter((s) => s > 0).length;
    expect(kept).toBe(10);
    expect(d.active(0.3)).toBe(true);
    expect(d.active(0.3 + TRAIL_LIFE + 0.01)).toBe(false);
  });

  it("a slow hand stirs it less than a quick one, and a flick is capped", () => {
    const slow = new Disturbance(), quick = new Disturbance();
    slow.move(0.5, 0.5, 0); slow.move(0.513, 0.5, 0.05);
    quick.move(0.5, 0.5, 0); quick.move(0.55, 0.5, 0.02);
    expect(slow.trail[3]!).toBeLessThan(quick.trail[3]!);
    expect(Math.hypot(quick.vel[0]!, quick.vel[1]!)).toBeLessThanOrEqual(1.5 + 1e-6);
  });

  it("a jump (the pointer left and came back elsewhere, a finger put down anew) is no stroke across the picture", () => {
    const d = new Disturbance();
    d.move(0.1, 0.5, 0);
    expect(d.move(0.9, 0.5, 0.03)).toBe(false);
    d.lift();
    expect(d.move(0.3, 0.3, 1)).toBe(true); // a new start: kept as the trail's first point, no velocity from before
    expect(Array.from(d.trail).filter((_, i) => i % 4 === 3 && d.trail[i]! > 0)).toHaveLength(0);
  });

  it("a press rings out for WAVE_LIFE, at most four at once", () => {
    const d = new Disturbance();
    for (let i = 0; i < 6; i++) d.press(0.1 * i, 0.5, i * 0.1);
    expect(d.waves.length).toBe(16);
    expect(d.active(0.5 + WAVE_LIFE - 0.01)).toBe(true);
    expect(d.active(0.5 + WAVE_LIFE + 0.01)).toBe(false);
  });
});

// `?mist=debug` (the developer's report of 2026-11-04, "the mist does not move"): the label has to say WHY.
describe("mistStatus", () => {
  const base = { renderer: "gl" as const, failure: null, reduced: false, hidden: false, loaded: true };
  it("names the mode and the reason: webgl, css with its failure, static for a hidden tab or a mask not yet there", () => {
    expect(mistStatus(base)).toEqual({ mode: "webgl", reason: "ok" });
    expect(mistStatus({ ...base, reduced: true })).toEqual({ mode: "webgl", reason: "reduced-motion (calm drift, no pointer)" });
    expect(mistStatus({ ...base, renderer: "css", failure: "no-webgl" })).toEqual({ mode: "css", reason: "no-webgl" });
    expect(mistStatus({ ...base, renderer: "css", failure: "context-lost", reduced: true }).reason).toBe("context-lost, reduced-motion (calm drift, no pointer)");
    expect(mistStatus({ ...base, hidden: true })).toEqual({ mode: "static", reason: "hidden-tab" });
    expect(mistStatus({ ...base, loaded: false })).toEqual({ mode: "static", reason: "loading-mask" });
    expect(mistStatus({ ...base, renderer: "pending" }).mode).toBe("static");
  });
  it("reduced motion slows the mist, never stops it", () => {
    expect(CALM_RATE).toBeGreaterThan(0.1);
    expect(CALM_RATE).toBeLessThan(0.5);
  });
});

describe("FpsMeter", () => {
  it("counts the frames of the last second", () => {
    const m = new FpsMeter();
    for (let t = 0; t <= 2000; t += 1000 / 60) m.tick(t);
    expect(Math.abs(m.fps(2000) - 60)).toBeLessThanOrEqual(1);
    expect(m.fps(4000), "nothing drawn for two seconds").toBe(0);
  });
});
