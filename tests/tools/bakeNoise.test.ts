/**
 * tools/bake_variants/noise.ts - what a repaint may differ by and still be
 * kept as the old file (2026-10-04). Measured on a real baked tile: the
 * bake's own run-to-run noise (a few pixels, each off by 1 to 4) is kept;
 * anything more is written.
 */
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { onlyNoise, NOISE } from "../../tools/bake_variants/noise";
import { readPng, type Png } from "../../web/src/lib/test/readPng";

const BAKED = resolve(__dirname, "..", "..", "web", "public", "heroes", "baked");
const tile = readPng(resolve(BAKED, "avatars", "walyn", "128-slot.png"));

/** The tile with `n` pixels' red moved by `by`, spread over its middle. */
function nudged(src: Png, n: number, by: number): Png {
  const px = new Uint8Array(src.px);
  for (let k = 0; k < n; k++) {
    const i = ((Math.floor(src.h / 2) * src.w) + Math.floor(src.w / 4) + k * 3) * 4;
    px[i] = px[i]! > 127 ? px[i]! - by : px[i]! + by;
  }
  return { w: src.w, h: src.h, px };
}

describe("a repaint that is only noise is kept", () => {
  it("the same picture, and the bake's own noise: a few pixels a few levels off", () => {
    expect(onlyNoise(tile, tile)).toBe(true);
    expect(onlyNoise(tile, nudged(tile, 3, 4))).toBe(true);
    expect(onlyNoise(tile, nudged(tile, NOISE.maxPixels, 1))).toBe(true);
  });

  it("anything more is a real change and is written - the check can fail", () => {
    expect(onlyNoise(tile, nudged(tile, NOISE.maxPixels + 1, 1)), "one pixel too many").toBe(false);
    expect(onlyNoise(tile, nudged(tile, 1, NOISE.maxDelta + 1)), "one pixel too far").toBe(false);
    // a different hero's tile of the same size
    expect(onlyNoise(tile, readPng(resolve(BAKED, "avatars", "lena", "128-slot.png")))).toBe(false);
    // a different size
    expect(onlyNoise(tile, readPng(resolve(BAKED, "avatars", "walyn", "176.png")))).toBe(false);
  });
});
