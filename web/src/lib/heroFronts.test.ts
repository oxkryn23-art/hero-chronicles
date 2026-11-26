/**
 * The full-body renders beside the head avatars (heroArt.ts frontOf), as they
 * are on disk.
 *
 * Every screen stands them by a promise, not by looking: the top of the head
 * 20% down the canvas, the soles 4% up from the bottom, the feet on the centre
 * line (tools/blender/render_avatar.py --full-body). The platform anchors the
 * feet on the sign by that promise and Heroes lines the body up by it, so here
 * it is checked on the pixels, together with the one thing a recolour needs:
 * the mask sitting on the art exactly, from the same render. The head line is
 * a bone, not a pixel, so the pixels can only bound it: hair sits on it or
 * above, and what reaches higher - a staff, a raised hand - stays inside.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";
import { HEAD_MASK_ART, frontOf, frontMaskOf, FRONT_FIGURE, frontInBox, PLATFORM_BODY_PX } from "./heroArt";

const PUBLIC = resolve(__dirname, "..", "..", "public");

/** 8-bit RGB/RGBA PNG pixels, as RGBA. */
function readPng(file: string): { w: number; h: number; px: Uint8Array } {
  const buf = readFileSync(file);
  let off = 8, w = 0, h = 0, ct = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.subarray(off + 4, off + 8).toString("ascii");
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]!; }
    if (type === "IDAT") idat.push(data);
    off += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(w * h * 4);
  const prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0, p = 0; y < h; y++) {
    const f = raw[p++]!;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp]! : 0, b = prev[x]!, c = x >= bpp ? prev[x - bpp]! : 0, v = raw[p++]!;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      cur[x] = (v + pred) & 255;
    }
    for (let x = 0; x < w; x++) {
      out[(y * w + x) * 4] = cur[x * bpp]!; out[(y * w + x) * 4 + 1] = cur[x * bpp + 1]!;
      out[(y * w + x) * 4 + 2] = cur[x * bpp + 2]!; out[(y * w + x) * 4 + 3] = bpp === 4 ? cur[x * bpp + 3]! : 255;
    }
    prev.set(cur);
  }
  return { w, h, px: out };
}
const onDisk = (url: string) => resolve(PUBLIC, url.split("?")[0]!.slice(1));

describe("the full-body fronts", () => {
  const bases = [...HEAD_MASK_ART];

  it("every hero with a head avatar has one, and every variant shares its base's", () => {
    expect(bases.length).toBe(11);
    for (const b of bases) {
      expect(frontOf(b), b).toMatch(new RegExp(`^/heroes/fronts/${b}\\.png\\?v=\\d+$`));
      expect(frontMaskOf(b), b).toMatch(new RegExp(`^/heroes/fronts/${b}_mask\\.png\\?v=\\d+$`));
    }
    for (const v of ELEMENTAL_VARIANTS.filter((x) => HEAD_MASK_ART.has(x.base))) {
      expect(frontOf(v.id), v.id).toBe(frontOf(v.base));
      expect(frontMaskOf(v.id), v.id).toBe(frontMaskOf(v.base));
    }
    expect(frontOf("skeleton")).toBeNull();
    expect(frontMaskOf("skeleton")).toBeNull();
  });

  for (const b of [...HEAD_MASK_ART]) {
    it(`${b}: the size every screen assumes, the figure where it promises, the mask on the art`, () => {
      const art = readPng(onDisk(frontOf(b)!));
      const mask = readPng(onDisk(frontMaskOf(b)!));
      expect([art.w, art.h]).toEqual([FRONT_FIGURE.width, FRONT_FIGURE.height]);
      expect([mask.w, mask.h]).toEqual([art.w, art.h]);
      let top = art.h, union = 0, both = 0;
      const halfFoot = Math.round(art.w * 0.2);
      let sole = 0, left = art.w, right = 0;
      for (let y = 0; y < art.h; y++) {
        let under = 0;
        for (let x = 0; x < art.w; x++) {
          const i = (y * art.w + x) * 4 + 3;
          const a = art.px[i]! > 10, m = mask.px[i]! > 10;
          if (a || m) union++;
          if (a && m) both++;
          if (a) {
            top = Math.min(top, y);
            left = Math.min(left, x); right = Math.max(right, x);
            if (Math.abs(x - art.w / 2) < halfFoot) under++;
          }
        }
        // a sole is a row of shoe, not the tip of grayet's staff resting on
        // the ground 7 px lower: at least 12 px drawn round the feet
        if (under >= 12) sole = y;
      }
      expect(both / union, `${b}: the mask does not sit on the art`).toBeGreaterThan(0.999);
      // the head line is the skull's top: the hair is on it or a little above,
      // never far below - which is where a figure framed by anything else lands
      expect(top, `${b}: drawn top at ${top}, below the head line`).toBeLessThanOrEqual(art.h * FRONT_FIGURE.head + 4);
      expect(Math.abs(sole - art.h * FRONT_FIGURE.feet), `${b}: soles at ${sole}`).toBeLessThanOrEqual(4);
      // nothing reaches the canvas edge: a staff, a hand or a book cut off by the frame
      expect(top, `${b}: touches the top edge`).toBeGreaterThan(0);
      expect(left, `${b}: touches the left edge`).toBeGreaterThan(0);
      expect(right, `${b}: touches the right edge`).toBeLessThan(art.w - 1);
    });
  }

  it("the roster is framed by the head, not by the highest pixel", () => {
    // Most heroes hold nothing over their heads, so their drawn top is their
    // hair, just over the head line. Framed by the highest pixel instead,
    // every one of them would sit at the canvas's very top.
    const atHead = bases.filter((b) => {
      const art = readPng(onDisk(frontOf(b)!));
      for (let y = 0; y < art.h; y++)
        for (let x = 0; x < art.w; x++)
          if (art.px[(y * art.w + x) * 4 + 3]! > 10) return art.h * FRONT_FIGURE.head - y <= 30;
      return false;
    });
    expect(atHead.length, `drawn top within 30 px of the head line: ${atHead.join(", ")}`).toBeGreaterThanOrEqual(6);
  });

  it("the platform stands a front by the same numbers heroArt.ts promises", () => {
    const scene = readFileSync(resolve(__dirname, "summon", "SummonRitualScene.js"), "utf8");
    const m = scene.match(/const FRONT_W = (\d+), FRONT_H = (\d+), FRONT_HEAD = ([\d.]+), FRONT_FEET = ([\d.]+);/);
    expect(m, "SummonRitualScene.js no longer names the front's geometry").not.toBeNull();
    expect(m!.slice(1).map(Number)).toEqual([FRONT_FIGURE.width, FRONT_FIGURE.height, FRONT_FIGURE.head, FRONT_FIGURE.feet]);
    // ...and stands the body as tall as heroArt.ts says, which the platform's glow is sized against
    const hh = scene.match(/const HERO_HEIGHT_PX = (\d+);/), fh = scene.match(/const FRONT_HEIGHT_PX = Math\.round\(HERO_HEIGHT_PX \* ([\d.]+)\);/);
    expect(hh && fh, "SummonRitualScene.js no longer names the body's height").toBeTruthy();
    expect(Math.round(Number(hh![1]) * Number(fh![1]))).toBe(PLATFORM_BODY_PX);
  });

  it("a panel box: the body takes the box's 4%..96%, the room above the head spills upwards", () => {
    const box = frontInBox(160, 440);
    expect(box.top + FRONT_FIGURE.head * box.height).toBeCloseTo(160 + 0.04 * 440, 6);
    expect(box.top + FRONT_FIGURE.feet * box.height).toBeCloseTo(160 + 0.96 * 440, 6);
    expect(box.top).toBeLessThan(160);
  });
});
