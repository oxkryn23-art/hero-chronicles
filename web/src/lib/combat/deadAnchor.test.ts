/**
 * Every packed death STARTS where its idle stands (2026-10-04).
 *
 * The packer anchors each take with one constant shift measured on its FIRST
 * frame (tools/repack_sheets.py, band_centroid against the idle's first
 * frame; shared as the median across views on a directional character).
 * `dead` was the one take it skipped ("falling sideways is the intent") - but
 * a death's first frame is the standing pose, so skipping it only left the
 * raw render's offset in: longbo's death began 28.7 px off his idle and he
 * stepped sideways the instant he died. `--anchor-dead` re-anchored the
 * shipped sheets and ANCHOR_SKIP_ANIMS is empty now; this reads the shipped
 * sheets and fails on a death that starts off its idle - unless the fall
 * already touches the frame's edge on that side, which is where the packer's
 * own clamp stops a shift too (a wider crop box needs a full repack).
 *
 * band_centroid is re-implemented here rather than shared, the arrangement
 * spritePipeline.test.ts already has for the sheet hash: a test that called
 * the packer's own function would agree with any bug in it.
 */
import { describe, it, expect } from "vitest";
import { HAS_PACKED_PNG } from "../test/pipelineSources";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readPng, type Png } from "../test/readPng";
import manifest from "../../../public/sprites/packed/manifest.json";

const PACKED = resolve(dirname(fileURLToPath(import.meta.url)), "../../../public/sprites/packed");
const BAND_FRAC = 0.4;      // ANCHOR_BAND_FRAC
const CLIP_PX = 35;         // ANCHOR_CLIP_PX
const TOLERANCE_PX = 1;     // the shift is whole pixels; the centroid is not

type Entry = { frameWidth: number; frameHeight: number; cols: number; frames: number };
const man = manifest as unknown as Record<string, Entry & { views?: string[] }>;

/** Alpha of frame `i` of a sheet, as rows of the frame. */
function frameAlpha(png: Png, e: Entry, i: number): Uint8Array {
  const r = Math.floor(i / e.cols), c = i % e.cols;
  const out = new Uint8Array(e.frameWidth * e.frameHeight);
  for (let y = 0; y < e.frameHeight; y++) {
    for (let x = 0; x < e.frameWidth; x++) {
      out[y * e.frameWidth + x] = png.px[((r * e.frameHeight + y) * png.w + c * e.frameWidth + x) * 4 + 3]!;
    }
  }
  return out;
}

/** The packer's band_centroid: alpha-weighted x centroid of the bottom 40%
 *  of the frame's own alpha bbox (alpha > 8). */
function bandCentroid(a: Uint8Array, w: number, h: number): number | null {
  let y0 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x]! > 8) { if (y0 < 0) y0 = y; y1 = y; }
  if (y0 < 0) return null;
  const top = Math.floor(y1 - (y1 - y0 + 1) * BAND_FRAC);
  let tot = 0, sum = 0;
  for (let y = Math.max(0, top); y <= y1; y++) for (let x = 0; x < w; x++) { const v = a[y * w + x]!; tot += v; sum += v * x; }
  return tot > 0 ? sum / tot : null;
}

/** Leftmost and rightmost column with any alpha, across every frame of a take. */
function extent(png: Png, e: Entry): [number, number] {
  let lo = Infinity, hi = -1;
  for (let i = 0; i < e.frames; i++) {
    const a = frameAlpha(png, e, i);
    for (let y = 0; y < e.frameHeight; y++) for (let x = 0; x < e.frameWidth; x++) {
      if (a[y * e.frameWidth + x]! > 0) { if (x < lo) lo = x; if (x > hi) hi = x; }
    }
  }
  return [lo, hi];
}

const chars = Object.keys(man).filter((k) => k.startsWith("_meta_")).map((k) => k.slice("_meta_".length));

describe("a death starts where the idle stands", () => {
  it.skipIf(!HAS_PACKED_PNG)("every packed dead take's first frame sits on its idle's anchor", () => {
    const off: string[] = [];
    let checked = 0;
    for (const char of chars) {
      const views = man[`_meta_${char}`]!.views ?? [];
      const idle0: Record<string, number> = {};
      for (const v of views) {
        const e = man[`${char}_${v}_idle`];
        if (!e) continue;
        const c = bandCentroid(frameAlpha(readPng(resolve(PACKED, `${char}_${v}_idle.png`)), e, 0), e.frameWidth, e.frameHeight);
        if (c !== null) idle0[v] = c;
      }
      const vals = Object.values(idle0).sort((a, b) => a - b);
      const median = vals.length % 2 ? vals[(vals.length - 1) / 2]! : (vals[vals.length / 2 - 1]! + vals[vals.length / 2]!) / 2;
      for (const v of views) {
        const e = man[`${char}_${v}_dead`];
        if (!e || idle0[v] === undefined) continue;
        const ref = views.length > 2 ? median : idle0[v]!;
        const png = readPng(resolve(PACKED, `${char}_${v}_dead.png`));
        const c = bandCentroid(frameAlpha(png, e, 0), e.frameWidth, e.frameHeight);
        if (c === null) continue;
        checked++;
        const need = ref - c;
        if (Math.abs(need) <= TOLERANCE_PX || Math.abs(need) > CLIP_PX) continue;
        // the packer clamps at the frame edge: off is fine only if the fall
        // already touches the edge it would have to move towards
        const [lo, hi] = extent(png, e);
        const room = need > 0 ? e.frameWidth - 1 - hi : lo;
        if (room > 0) off.push(`${char} ${v}: death starts ${(-need).toFixed(1)} px off its idle with ${room} px to spare`);
      }
    }
    expect(checked).toBeGreaterThan(20);
    expect(off).toEqual([]);
  }, 120000);
});
