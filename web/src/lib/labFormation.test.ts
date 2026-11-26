/**
 * LINE UP — four figures side by side on one depth, at a tilt.
 *
 * The chessboard formation stands a team in alternating depth, which reads as
 * a zig-zag rather than a line-up. This is the other option: the flat row's own
 * four x positions, one depth per side, tilted by however much the map's own
 * painted perspective wants.
 *
 * Two things here are easy to get wrong and invisible when you do, so they are
 * what the tests are about: that the tilt pivots around the row instead of
 * dragging the whole side nearer the camera, and that lining up preserves the
 * depth the developer already tuned rather than resetting it to a constant.
 */
import { describe, expect, it } from "vitest";
import { FLAT_X, LINE_UP_X, lineUpSpots, LINE_UP_GAP, lineUpAround, middleMost, gapPctToWorld, gapWorldToPct } from "./labFormation";

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe("the row itself", () => {
  it("spaces the row EVENLY, across the flat layout's own span", () => {
    // FLAT_X's own gaps are 2.6/3.2/2.6 — a wider hole in the middle. Lining a
    // team up means equal gaps, so the span is inherited and the gaps are not.
    const spots = lineUpSpots([-3.6, -3.6, -3.6, -3.6], 0);
    const xs = spots.map((s) => s.x);
    expect(xs).toEqual(LINE_UP_X);
    expect(xs[0]).toBe(FLAT_X[0]);                       // same left edge
    expect(xs[xs.length - 1]).toBe(FLAT_X[FLAT_X.length - 1]); // same right edge
    const gaps = xs.slice(1).map((x, i) => +(x - xs[i]!).toFixed(9));
    expect(new Set(gaps).size, `gaps ${gaps.join(", ")}`).toBe(1);
    // and it really is a different row from FLAT_X, or this test proves nothing
    expect(xs).not.toEqual(FLAT_X);
  });

  it("is flat at zero degrees", () => {
    const spots = lineUpSpots([-0.4, -0.4, -0.4, -0.4], 0);
    expect(spots.every((s) => Math.abs(s.y - -0.4) < 1e-12)).toBe(true);
  });

  it("removes the zig-zag but keeps where the side was standing", () => {
    // A freshly placed chessboard: the stagger is +-0.319 around -0.4.
    const chess = [-0.4 + 0.319, -0.4 - 0.319, -0.4 + 0.319, -0.4 - 0.319];
    const spots = lineUpSpots(chess, 0);
    expect(mean(spots.map((s) => s.y))).toBeCloseTo(-0.4, 12);
    // and they are all on the same depth now
    expect(new Set(spots.map((s) => s.y.toFixed(9))).size).toBe(1);
  });

  it("keeps a depth the developer moved the side to", () => {
    // Not a constant: lining up must not undo a deliberate move.
    const moved = [-2.0, -2.0, -2.0, -2.0];
    expect(mean(lineUpSpots(moved, 0).map((s) => s.y))).toBeCloseTo(-2.0, 12);
    expect(mean(lineUpSpots(moved, 6).map((s) => s.y))).toBeCloseTo(-2.0, 12);
  });
});

describe("the tilt", () => {
  it("is y = y0 + x * tan(angle)", () => {
    const y0 = -3.6;
    for (const deg of [-12, -6, 0, 3.5, 6, 20]) {
      const spots = lineUpSpots([y0, y0, y0, y0], deg);
      const slope = Math.tan((deg * Math.PI) / 180);
      spots.forEach((s, i) => {
        expect(s.y, `${deg}deg slot ${i}`).toBeCloseTo(y0 + LINE_UP_X[i]! * slope, 12);
      });
    }
  });

  it("pivots around the row, it does not move the side", () => {
    // The failure this guards: a tilt that quietly walks the whole team toward
    // or away from the camera as the slider moves. LINE_UP_X is symmetric
    // about zero, so the mean must not budge.
    const ys = [-0.4, -0.4, -0.4, -0.4];
    const base = mean(lineUpSpots(ys, 0).map((s) => s.y));
    for (const deg of [-20, -6, 6, 20]) {
      expect(mean(lineUpSpots(ys, deg).map((s) => s.y)), `${deg}deg`).toBeCloseTo(base, 12);
    }
  });

  it("tilts the row the way the sign says", () => {
    const up = lineUpSpots([-0.4, -0.4, -0.4, -0.4], 6);
    expect(up[0]!.y).toBeLessThan(up[3]!.y); // left end nearer the viewer
    const down = lineUpSpots([-0.4, -0.4, -0.4, -0.4], -6);
    expect(down[0]!.y).toBeGreaterThan(down[3]!.y);
  });

  it("spreads the row by the angle, and 6 degrees is a small lean", () => {
    const span = (deg: number) => {
      const s = lineUpSpots([-0.4, -0.4, -0.4, -0.4], deg);
      return s[3]!.y - s[0]!.y;
    };
    expect(span(0)).toBeCloseTo(0, 12);
    expect(span(6)).toBeCloseTo((LINE_UP_X[3]! - LINE_UP_X[0]!) * Math.tan((6 * Math.PI) / 180), 12);
    expect(Math.abs(span(6))).toBeLessThan(Math.abs(span(20)));
  });
});

describe("edges", () => {
  it("answers with nothing for an empty side", () => {
    expect(lineUpSpots([], 6)).toEqual([]);
  });

  it("handles fewer than four", () => {
    const two = lineUpSpots([-0.4, -0.4], 0);
    expect(two).toHaveLength(2);
    expect(two.map((s) => s.x)).toEqual(LINE_UP_X.slice(0, 2));
  });

  it("does not fall off the end of FLAT_X", () => {
    // Slots are 0..3 today; a fifth figure must still land somewhere real
    // rather than at NaN.
    const five = lineUpSpots([-0.4, -0.4, -0.4, -0.4, -0.4], 6);
    expect(five).toHaveLength(5);
    expect(five.every((s) => Number.isFinite(s.x) && Number.isFinite(s.y))).toBe(true);
  });
});

describe("the lab uses it, and does not keep its own copy", () => {
  it("imports both, and declares neither locally", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const lab = readFileSync(resolve(process.cwd(), "src", "lib", "SpriteLab.svelte"), "utf8");
    expect(lab).toContain('import { FLAT_X, LINE_UP_GAP, gapPctToWorld, gapWorldToPct, lineUpAround, middleMost } from "./labFormation";');
    expect(lab).not.toMatch(/const FLAT_X\s*=/);
    expect(lab).not.toMatch(/function lineUpAround\s*\(/);
    // and the button actually reaches it (round 3: with its gap)
    expect(lab).toContain("lineUp: (tiltDeg: number, gapPct: number)");
    expect(lab).toContain("api()?.lineUp?.(lineUpTilt, lineUpGapPct)");
  });

  it("moves only x and y, so size and rotation stay the developer's", () => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const { resolve } = require("node:path") as typeof import("node:path");
    const lab = readFileSync(resolve(process.cwd(), "src", "lib", "SpriteLab.svelte"), "utf8");
    const from = lab.indexOf("lineUp: (tiltDeg: number, gapPct: number)");
    // to the end of that function, not to some later one: the api object has
    // plenty after it, and a loose slice would read the whole scene back.
    const body = lab.slice(from, lab.indexOf("return out;", from));
    expect(from).toBeGreaterThan(-1);
    expect(body.length).toBeLessThan(2000);
    expect(body).toContain("e.pivot.position.x = spot.x;");
    expect(body).toContain("e.pivot.position.y = spot.y;");
    expect(body).not.toContain("scaleMult =");
    expect(body).not.toContain("rotation");
    expect(body).not.toContain("e.row =");
    // depth follows from the new y through the same call a drag makes
    expect(body).toContain("applyDepth(e)");
  });
});

// round 3: Line up keeps an anchor in place and stands the rest round it, at a set gap, on the map
describe("Line up round an anchor", () => {
  const side = [{ x: -4, y: -3.4 }, { x: -1, y: -3.9 }, { x: 2.5, y: -3.5 }, { x: 4.6, y: -3.6 }];

  it("the anchor stays exactly where it is; the rest stand a gap apart, in slot order, on the tilted row through it", () => {
    const spots = lineUpAround(side, 1, 2.5, 6);
    expect(spots[1]).toEqual(side[1]);
    expect(spots.map((s) => s.x)).toEqual([-3.5, -1, 1.5, 4]);
    spots.forEach((s) => expect(s.y).toBeCloseTo(-3.9 + (s.x + 1) * Math.tan((6 * Math.PI) / 180), 9));
  });

  it("kept on the map: nobody is stood off its edge or off the ground", () => {
    const spots = lineUpAround(side, 3, 4, 20, { minX: -8, maxX: 8, minY: -4.8, maxY: 1.5 });
    expect(spots[3]).toEqual(side[3]);
    expect(spots.every((s) => s.x >= -8 && s.x <= 8 && s.y >= -4.8 && s.y <= 1.5)).toBe(true);
    expect(spots[0]!.x, "pressed against the edge, not past it").toBe(-7.4);
  });

  it("nobody picked: the figure nearest the middle stays", () => {
    expect(middleMost(side)).toBe(1);
  });

  it("the gap reads in % of the map's width; today's spacing is LINE_UP_X's own step", () => {
    expect(LINE_UP_GAP).toBeCloseTo(LINE_UP_X[1]! - LINE_UP_X[0]!, 6);
    expect(gapPctToWorld(gapWorldToPct(2.8, 16 / 9), 16 / 9)).toBeCloseTo(2.8, 9);
    expect(gapPctToWorld(10, 2)).toBe(2);
  });
});
