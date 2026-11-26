/**
 * The hand-painted mask overlays in tools/blender/mask_edits.
 *
 * A mask byte IS a step: the shader reads the green channel as
 * `g > 0.05 ? floor(g * 10 + 0.5) : 6`. So a colour that is nearly right is a
 * different part of the costume, and it would render that way in silence - no
 * error, no artefact anyone would look twice at, just a strand of hair
 * recoloured as a trim. That is the failure this file is for.
 *
 * It reads the PNGs themselves rather than a manifest: an overlay is added by
 * dropping a file in that directory, and a test that had to be told about it
 * would pass on the day someone forgot.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";

const DIR = resolve(__dirname, "../../tools/blender/mask_edits");
const SIZE = 512;
const FRONTS = resolve(__dirname, "../../web/public/heroes/fronts");
/** A head overlay is the avatar's 512 square; a body overlay (`<id>_front_mask_edit.png`, 2026-10-11) is the size of
 *  the body mask it is laid on, read off that mask itself. */
function sizeFor(name: string): { w: number; h: number } {
  const m = /^(.+)_front_mask_edit\.png$/.exec(name);
  if (!m) return { w: SIZE, h: SIZE };
  const ihdr = readFileSync(resolve(FRONTS, `${m[1]}_mask.png`)).subarray(16, 24);
  return { w: ihdr.readUInt32BE(0), h: ihdr.readUInt32BE(4) };
}

/** The bytes a mask may hold, as `r,g,b`, and what each one means. */
const ALLOWED = new Map<string, string>([
  ["0,26,0", "step 1 - hair"],
  ["0,51,0", "step 2 - eyes"],
  ["0,77,0", "step 3 - beard"],
  ["0,102,0", "step 4 - ornaments"],
  ["0,128,0", "step 5 - trims"],
  ["0,0,0", "step 6 - the costume proper"],
  ["255,0,0", "skin - never recolour"],
  ["255,255,0", "a protected prop"],
  ["0,179,0", "glasses frames - step 7, drawn on their own stops by rampCanvas.ts"],
]);

/** A minimal PNG reader: enough for 8-bit RGBA, which is what these are. */
function readPng(buf: Buffer): { w: number; h: number; px: Buffer } {
  expect(buf.subarray(0, 8).toString("hex"), "not a PNG").toBe("89504e470d0a1a0a");
  let off = 8, w = 0, h = 0, bitDepth = 0, colourType = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString("ascii");
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]!; colourType = data[9]!;
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  expect(bitDepth, "expected 8-bit").toBe(8);
  expect(colourType, "expected RGBA").toBe(6);
  const raw = inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(w * h * 4);
  const bpp = 4, stride = w * bpp;
  let p = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[p++]!;
    for (let x = 0; x < stride; x++) {
      const cur = raw[p + x]!;
      const a = x >= bpp ? px[y * stride + x - bpp]! : 0;
      const b = y > 0 ? px[(y - 1) * stride + x]! : 0;
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp]! : 0;
      let v: number;
      switch (filter) {
        case 0: v = cur; break;
        case 1: v = cur + a; break;
        case 2: v = cur + b; break;
        case 3: v = cur + ((a + b) >> 1); break;
        case 4: {
          const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
          v = cur + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break;
        }
        default: throw new Error(`unknown PNG filter ${filter}`);
      }
      px[y * stride + x] = v & 0xff;
    }
    p += stride;
  }
  return { w, h, px };
}

describe("hand-painted mask overlays", () => {
  const files = existsSync(DIR)
    ? readdirSync(DIR).filter((f) => f.endsWith("_mask_edit.png"))
    : [];

  it("the directory is there for whoever paints the next one", () => {
    expect(existsSync(DIR), `${DIR} is missing`).toBe(true);
  });

  it.each(files.length ? files : [null])("%s is a mask, not a picture", (name) => {
    if (!name) return; // none painted yet - the guard above still ran
    const { w, h, px } = readPng(readFileSync(resolve(DIR, name)));
    const want = sizeFor(name);
    expect(w, `${name} is ${w}x${h}`).toBe(want.w);
    expect(h, `${name} is ${w}x${h}`).toBe(want.h);
    const bad = new Map<string, number>();
    let opaque = 0;
    for (let i = 0; i < w * h; i++) {
      if (px[i * 4 + 3]! <= 127) continue;
      opaque++;
      const key = `${px[i * 4]},${px[i * 4 + 1]},${px[i * 4 + 2]}`;
      if (!ALLOWED.has(key)) bad.set(key, (bad.get(key) ?? 0) + 1);
    }
    expect(opaque, `${name} paints nothing - an empty overlay is a file nobody meant to add`)
      .toBeGreaterThan(0);
    const listed = [...bad.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([k, n]) => `${k} (${n}px)`).join(", ");
    expect(bad.size,
      `${name} paints colours that are not a step: ${listed}. `
      + `A mask byte IS the step, so nearly-right is a different part of the costume. `
      + `Allowed: ${[...ALLOWED.keys()].join(" | ")}. Turn off anti-aliasing.`).toBe(0);
  });
});
