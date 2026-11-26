/**
 * The installed avatar masks ARE their source mask with their overlay laid on.
 *
 * WHY. `web/public/heroes/avatars/<id>_mask.png` is what the game loads, and it
 * is made of two things kept in tools/blender/mask_edits/: the mask the render
 * wrote (`<id>_source/mask.png`) and the hand-checked overlay
 * (`<id>_mask_edit.png`). If the shipped file is not exactly the one on top of
 * the other, somebody edited a mask by hand or installed a render without its
 * overlay, and the next re-render silently loses the difference. This proves
 * ORIGIN from the three files themselves, with no recorded hash to go stale.
 *
 * It also holds the one thing the 2026-09-30 round was for: every hero's
 * irises are recolourable. On six of them the eyes were painted under the skin
 * bit and never took a colour.
 */
import { describe, it, expect } from "vitest";
import { HAS_MASK_EDITS } from "../pipelineSources";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { AVATAR_EYE_BOX } from "../../web/src/lib/heroAvatarEyes";

const REPO = process.cwd();
const EDITS = resolve(REPO, "tools/blender/mask_edits");
const AVATARS = resolve(REPO, "web/public/heroes/avatars");
const RENDER = readFileSync(resolve(REPO, "tools/blender/render_avatar.py"), "utf8");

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
  if (ct !== 6 && ct !== 2) throw new Error(`${file}: colour type ${ct} is not RGB/RGBA`);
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

/** Every hero whose overlay, source mask and shipped mask all exist. */
const HEROES = readdirSync(EDITS)
  .filter((f) => f.endsWith("_mask_edit.png"))
  .map((f) => f.replace("_mask_edit.png", ""))
  .filter((id) => existsSync(resolve(EDITS, `${id}_source/mask.png`)) && existsSync(resolve(AVATARS, `${id}_mask.png`)));

const ALLOWED = new Set([...RENDER.matchAll(/\((\d+), (\d+), (\d+)\): "/g)].map((m) => `${m[1]},${m[2]},${m[3]}`));
const stepOf = (g: number) => (g / 255 > 0.05 ? Math.floor((g / 255) * 10 + 0.5) : 6);

describe.skipIf(!HAS_MASK_EDITS)("the installed avatar masks", () => {
  it("cover the eleven installed heroes", () => {
    expect(HEROES.length, `found ${HEROES.join(", ")}`).toBeGreaterThanOrEqual(11);
    expect(ALLOWED.size, "render_avatar.py's overlay colour list was not found").toBeGreaterThanOrEqual(9);
  });

  for (const id of HEROES) {
    it(`${id}: the shipped mask is its source mask with its overlay laid on, pixel for pixel`, () => {
      const src = readPng(resolve(EDITS, `${id}_source/mask.png`));
      const ov = readPng(resolve(EDITS, `${id}_mask_edit.png`));
      const shipped = readPng(resolve(AVATARS, `${id}_mask.png`));
      expect([ov.w, ov.h, shipped.w, shipped.h]).toEqual([src.w, src.h, src.w, src.h]);
      let differ = 0;
      for (let i = 0; i < src.w * src.h; i++) {
        const on = ov.px[i * 4 + 3]! > 127;
        for (let c = 0; c < 4; c++) {
          const want = on ? (c === 3 ? 255 : ov.px[i * 4 + c]!) : src.px[i * 4 + c]!;
          if (shipped.px[i * 4 + c] !== want) { differ++; break; }
        }
      }
      expect(differ, `${id}: ${differ} pixels of the shipped mask are neither its source nor its overlay`).toBe(0);
    });

    it(`${id}: the overlay is hard-edged and paints only colours that are a step`, () => {
      const ov = readPng(resolve(EDITS, `${id}_mask_edit.png`));
      let soft = 0;
      const bad = new Set<string>();
      for (let i = 0; i < ov.w * ov.h; i++) {
        const a = ov.px[i * 4 + 3]!;
        if (a > 0 && a < 255) soft++;
        if (a === 255) {
          const k = `${ov.px[i * 4]},${ov.px[i * 4 + 1]},${ov.px[i * 4 + 2]}`;
          if (!ALLOWED.has(k)) bad.add(k);
        }
      }
      expect(soft, `${id}: ${soft} half-transparent pixels`).toBe(0);
      expect([...bad], `${id}: colours that are not a step`).toEqual([]);
    });

    it(`${id}: its irises can take a colour - step 2 in the eye box, not under the skin bit`, () => {
      const box = AVATAR_EYE_BOX[id];
      expect(box, `${id} has an overlay and no eye box`).toBeDefined();
      const { w, px } = readPng(resolve(AVATARS, `${id}_mask.png`));
      let iris = 0;
      for (let y = box![1]; y < box![3]; y++) {
        for (let x = box![0]; x < box![2]; x++) {
          const i = (y * w + x) * 4;
          if (stepOf(px[i + 1]!) === 2 && px[i]! <= 127 && px[i + 3]! > 0) iris++;
        }
      }
      // the smallest real one is mohan's single visible eye, 114 px
      expect(iris, `${id}: ${iris} recolourable eye pixels`).toBeGreaterThanOrEqual(100);
    });
  }
});
