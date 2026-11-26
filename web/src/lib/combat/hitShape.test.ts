import { describe, it, expect } from "vitest";
import { silhouetteOf, insideShape, hitBoxOf } from "./hitShape";

/** A sheet of `frames` frames, `cols` to a row, each gw x gh, with `paint(i, x, y)` opaque. */
function sheet(cols: number, frames: number, gw: number, gh: number, paint: (i: number, x: number, y: number) => boolean) {
  const rows = Math.ceil(frames / cols), width = cols * gw;
  const px = new Uint8ClampedArray(width * rows * gh * 4);
  for (let i = 0; i < frames; i++)
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++)
        if (paint(i, x, y)) px[((Math.floor(i / cols) * gh + y) * width + (i % cols) * gw + x) * 4 + 3] = 255;
  return { px, width };
}

describe("hitShape - a fighter is pressed on its silhouette", () => {
  // a thin figure standing in a column, x 14..17 of 32, from y 10 down to the floor
  const column = (_i: number, x: number, y: number) => x >= 14 && x <= 17 && y >= 10;

  it("is the figure, not its frame: the empty corners of the frame are not it", () => {
    const { px, width } = sheet(1, 1, 32, 48, column);
    const s = silhouetteOf(px, width, 1, 1)!;
    expect(insideShape(s, 0.5, 0.6), "the body").toBe(true);
    expect(insideShape(s, 0.1, 0.6), "beside it").toBe(false);
    expect(insideShape(s, 0.5, 0.05), "over its head").toBe(false);
  });

  it("is the union of every idle frame - an arm that swings out in one frame counts", () => {
    // frame 1 holds an arm out to x 26 at y 20
    const arm = (i: number, x: number, y: number) => column(i, x, y) || (i === 1 && y === 20 && x >= 14 && x <= 26);
    const { px, width } = sheet(2, 2, 32, 48, arm);
    const s = silhouetteOf(px, width, 2, 2)!;
    expect(insideShape(s, 25.5 / 32, 20.5 / 48)).toBe(true);
    // ... and only the frames asked for: with one frame the arm is not there
    const one = silhouetteOf(px, width, 2, 1)!;
    expect(insideShape(one, 25.5 / 32, 20.5 / 48)).toBe(false);
  });

  it("reads alpha only, and an empty sheet has no shape", () => {
    const { px, width } = sheet(1, 1, 32, 48, () => false);
    expect(silhouetteOf(px, width, 1, 1)).toBeNull();
  });

  it("lays the shape on the stage where the scene draws the frame", () => {
    const { px, width } = sheet(1, 1, 32, 48, column);
    const s = silhouetteOf(px, width, 1, 1)!;
    // a 320 x 480 frame drawn at half size with its feet at (500, 400), origin (0.5, 1)
    const b = hitBoxOf({ x: 500, y: 400, scale: 0.5, originX: 0.5, feetOf: 1, frameWidth: 320, frameHeight: 480 }, s);
    // the column is cells 13..18 with its slack, 13/32..19/32 of 160 px from the frame's left at 420
    expect(b.left).toBeCloseTo(420 + (13 / 32) * 160, 6);
    expect(b.width).toBeCloseTo((6 / 32) * 160, 6);
    expect(b.top + b.height).toBeCloseTo(400, 6);
    expect(b.feet).toBe(400);
    expect(b.clip.startsWith("polygon(")).toBe(true);
  });
});
