/**
 * TEST HELPER - 8-bit RGB/RGBA PNG pixels, as RGBA, in node. No dependency:
 * the same decoder heroFronts.test.ts carries, shared so the baked-art tests
 * read files exactly the way it does.
 */
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

export interface Png { w: number; h: number; px: Uint8Array }

export function readPng(file: string): Png {
  return decodePng(readFileSync(file), file);
}

/** The same, from bytes in memory (the bake compares a fresh paint with the file it would replace). */
export function decodePng(buf: Buffer, name = "png"): Png {
  const file = name;
  let off = 8, w = 0, h = 0, ct = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.subarray(off + 4, off + 8).toString("ascii");
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]!;
      if (data[8] !== 8 || (ct !== 6 && ct !== 2)) throw new Error(`${file}: only 8-bit RGB/RGBA is read here`);
    }
    if (type === "IDAT") idat.push(data);
    off += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(w * h * 4);
  let prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0, p = 0; y < h; y++) {
    const f = raw[p++]!;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp]! : 0, b = prev[x]!, c = x >= bpp ? prev[x - bpp]! : 0, v = raw[p++]!;
      let pred = 0;
      if (f === 1) pred = a; else if (f === 2) pred = b; else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[x] = (v + pred) & 255;
    }
    for (let x = 0, o = y * w * 4; x < w; x++, o += 4) {
      out[o] = cur[x * bpp]!; out[o + 1] = cur[x * bpp + 1]!; out[o + 2] = cur[x * bpp + 2]!;
      out[o + 3] = bpp === 4 ? cur[x * bpp + 3]! : 255;
    }
    [prev, cur] = [cur, prev];
  }
  return { w, h, px: out };
}
