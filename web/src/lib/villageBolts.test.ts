import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { readPng } from "./test/readPng";
import { clampToEllipse, maskEllipse, pointInEllipse } from "./villageBolts";

/** A seeded generator, so a failure repeats. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe("villageBolts", () => {
  it("a strike starts inside the ellipse and spreads over all of it, not just its middle", () => {
    const rnd = lcg(7);
    let outer = 0;
    for (let i = 0; i < 4000; i++) {
      const p = pointInEllipse(100, 50, 40, 20, rnd);
      const d = Math.hypot((p.x - 100) / 40, (p.y - 50) / 20);
      expect(d).toBeLessThanOrEqual(1 + 1e-9);
      if (d > 0.7) outer++;
    }
    // uniform over the area: 1 - 0.7^2 = 51% lies beyond 0.7 of the radius
    expect(outer / 4000).toBeGreaterThan(0.45);
  });

  it("a bolt's end past the rim is pulled back onto it, along the line from the centre", () => {
    expect(clampToEllipse(10, 5, 0, 0, 40, 20)).toEqual({ x: 10, y: 5 });
    const p = clampToEllipse(100, 0, 0, 0, 40, 20);
    expect(p.x).toBeCloseTo(40);
    expect(p.y).toBeCloseTo(0);
    const q = clampToEllipse(0, -90, 0, 0, 40, 20);
    expect(q.y).toBeCloseTo(-20);
  });

  it("reads the deck's own ellipse from locationSummon.png", () => {
    const png = readPng(resolve(__dirname, "..", "..", "public/village/locationSummon.png"));
    const e = maskEllipse(png.px, png.w, png.h)!;
    // the deck as measured when the mask was re-drawn (commit 8a5ec70a):
    // centre 1527.2,698.4, r 83.1x48.7 of the 2560x1428 picture
    expect(e.cx * 2560).toBeCloseTo(1527, -1);
    expect(e.cy * 1428).toBeCloseTo(698, -1);
    expect(e.rx * 2560).toBeGreaterThan(75);
    expect(e.rx * 2560).toBeLessThan(92);
    expect(e.ry * 1428).toBeGreaterThan(42);
    expect(e.ry * 1428).toBeLessThan(55);
  });

  it("an empty mask has no ellipse", () => {
    expect(maskEllipse(new Uint8Array(4 * 4 * 4), 4, 4)).toBeNull();
  });
});
