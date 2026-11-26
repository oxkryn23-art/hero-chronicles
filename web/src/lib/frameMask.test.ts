/**
 * The reward panel's smoke is cut to the frame's OUTER edge by
 * web/public/chest/cisteborder-inside.png (tools/frame_inside_mask.py).
 * Held here against the frame itself, not against a copy of the mask:
 *
 *  - it never covers a pixel OUTSIDE the frame (clear and joined to the
 *    image's border) - the smoke must not spill out of the panel;
 *  - it covers every clear spot the frame ENCLOSES - the interior and the
 *    holes in the corner ornament - so the smoke fills the corners too.
 *
 * "Outside" is rebuilt from the frame's alpha by a flood fill in this test.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readPng } from "./test/readPng";

const FRAME = resolve(process.cwd(), "public/chest/cisteborder.png");
const MASK = resolve(process.cwd(), "public/chest/cisteborder-inside.png");
const CLEAR = 10; // the tool's --threshold
const ERODE = 2; // the tool's --erode, in frame pixels

const frame = readPng(FRAME);
const mask = readPng(MASK);
const { w: W, h: H } = frame;

/** Clear pixels 4-way joined to the image border: outside the frame. */
const outside = (() => {
  const out = new Uint8Array(W * H);
  const clear = (i: number) => frame.px[i * 4 + 3]! < CLEAR;
  const stack: number[] = [];
  const push = (i: number) => { if (!out[i] && clear(i)) { out[i] = 1; stack.push(i); } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (stack.length) {
    const i = stack.pop()!, x = i % W, y = (i - x) / W;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (y > 0) push(i - W);
    if (y < H - 1) push(i + W);
  }
  return out;
})();

const S = W / mask.w;
const masked = (fx: number, fy: number) => mask.px[(Math.floor(fy / S) * mask.w + Math.floor(fx / S)) * 4 + 3]! >= 128;

/** Is any pixel within `r` of (x, y) outside the frame? */
function nearOutside(x: number, y: number, r: number): boolean {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H || outside[ny * W + nx]) return true;
  }
  return false;
}

describe("the reward panel's smoke mask", () => {
  it("is the frame at half size", () => {
    expect([mask.w * 2, mask.h * 2]).toEqual([W, H]);
  });

  it("never covers a pixel outside the frame", () => {
    let bad = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (outside[y * W + x] && masked(x, y)) bad++;
    expect(bad).toBe(0);
  });

  it("covers every clear spot the frame encloses - its interior and its corners' holes", () => {
    // A clear pixel that is not outside, and further from outside than the
    // erosion plus one mask cell, must be covered.
    const margin = ERODE + S + 1;
    let enclosed = 0, missed = 0, inCorners = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (outside[i] || frame.px[i * 4 + 3]! >= CLEAR || nearOutside(x, y, margin)) continue;
      enclosed++;
      if ((x < W * 0.08 || x > W * 0.92) && (y < H * 0.12 || y > H * 0.88)) inCorners++;
      if (!masked(x, y)) missed++;
    }
    expect(enclosed).toBeGreaterThan(W * H * 0.5); // the interior is most of it
    expect(inCorners, "the corner regions hold enclosed clear spots, so they are tested").toBeGreaterThan(1000);
    expect(missed).toBe(0);
  });
});

describe("the frame's corner holes (tools/frame_open_holes.py, 2026-10-04)", () => {
  // The eight heart interiors, read from the tool itself - one list of them.
  const SPOTS = [...readFileSync(resolve(process.cwd(), "../tools/frame_open_holes.py"), "utf8")
    .matchAll(/\((\d+), (\d+), (\d+), (\d+)\)/g)].map((m) => m.slice(1, 5).map(Number) as [number, number, number, number]);

  it("names two hearts in each corner", () => {
    expect(SPOTS).toHaveLength(8);
    const corner = ([x, y]: number[]) => `${x! < W / 2 ? "L" : "R"}${y! < H / 2 ? "T" : "B"}`;
    const per = SPOTS.reduce<Record<string, number>>((n, s) => ({ ...n, [corner(s)]: (n[corner(s)] ?? 0) + 1 }), {});
    expect(per).toEqual({ LT: 2, RT: 2, LB: 2, RB: 2 });
  });

  it("each heart is see-through at its centre and most of its ellipse - and the smoke is under it", () => {
    for (const [cx, cy, rx, ry] of SPOTS) {
      expect(frame.px[(cy * W + cx) * 4 + 3], `(${cx},${cy}) clear`).toBeLessThan(CLEAR);
      expect(masked(cx, cy), `(${cx},${cy}) under the smoke`).toBe(true);
      let inEll = 0, clear = 0;
      for (let y = cy - ry; y <= cy + ry; y++) for (let x = cx - rx; x <= cx + rx; x++) {
        if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 > 1) continue;
        inEll++;
        if (frame.px[(y * W + x) * 4 + 3]! < CLEAR) clear++;
      }
      expect(clear / inEll, `(${cx},${cy}) mostly open`).toBeGreaterThan(0.6);
    }
  });
});
