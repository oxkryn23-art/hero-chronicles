/**
 * The lighter copies tools/sprite_webp/make_light.py writes (2026-11-10): a fight's map at half size, the Arena
 * pick's avatars as lossless WebP and at their CSS size. These check that every copy the lists name is on disk, is
 * made from the original on disk today, has exactly the shape it must have - and that the game asks for it only
 * where it should.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { resolve } from "node:path";
import MAPS_INDEX from "../../public/bg/official/index.json";
import { _setWebpDecodes } from "./sheetFormat";
import { _HALF, backdropAspect, backdropFile } from "./backdropFile";
import BAKED_WEBP from "./bakedWebp.json";
import { bakedAvatarUrl } from "./bakedArt";
import { BAKED_REV } from "./bakedRev";

const PUBLIC = resolve(__dirname, "../../public");
const RERUN = "python tools/sprite_webp/make_light.py writes them again";

function head(path: string, n = 64 * 1024): Buffer {
  const size = statSync(path).size;
  const b = Buffer.alloc(Math.min(n, size));
  const fd = openSync(path, "r");
  try { readSync(fd, b, 0, b.length, 0); } finally { closeSync(fd); }
  return b;
}

/** make_light.py fingerprint: sha256(size + first and last 128 KiB)[:16]. */
function fingerprint(path: string): string {
  const size = statSync(path).size;
  const n = Math.min(128 * 1024, size);
  const h = Buffer.alloc(n), t = Buffer.alloc(n);
  const fd = openSync(path, "r");
  try { readSync(fd, h, 0, n, 0); readSync(fd, t, 0, n, size - n); } finally { closeSync(fd); }
  return createHash("sha256").update(String(size)).update(h).update(t).digest("hex").slice(0, 16);
}

function jpegSize(path: string): [number, number] {
  const b = head(path, 256 * 1024);
  let i = 2;
  while (i < b.length - 9) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(`${path}: no SOF`);
}

const pngSize = (path: string): [number, number] => { const b = head(path, 32); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

/** A WebP's size and whether it is lossless (VP8L), from its header. */
function webpInfo(path: string): { w: number; h: number; lossless: boolean } {
  const b = head(path, 64);
  expect(b.toString("ascii", 0, 4) + b.toString("ascii", 8, 12), path).toBe("RIFFWEBP");
  let at = 12;
  let canvas: [number, number] | null = null;
  if (b.toString("ascii", 12, 16) === "VP8X") {
    canvas = [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    at = 30;
  }
  const kind = b.toString("ascii", at, at + 4);
  if (kind === "VP8L") {
    const bits = b.readUInt32LE(at + 9);
    return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1, lossless: true };
  }
  if (kind === "VP8 ") return { w: b.readUInt16LE(at + 14) & 0x3fff, h: b.readUInt16LE(at + 16) & 0x3fff, lossless: false };
  if (kind === "ALPH" && canvas) return { w: canvas[0], h: canvas[1], lossless: false };
  throw new Error(`${path}: chunk ${kind}`);
}

afterEach(() => _setWebpDecodes(false));

describe("a fight's map at half size", () => {
  const listed = Object.entries(_HALF);
  const halved = listed.filter(([, e]) => e.file);

  it("every map of the index at least 3000 px wide is listed - halved, or left full with its reason", () => {
    const big = (MAPS_INDEX as { url: string }[])
      .map((e) => decodeURI(e.url))
      .filter((u, i, a) => a.indexOf(u) === i && existsSync(resolve(PUBLIC, u.slice(1))) && jpegSize(resolve(PUBLIC, u.slice(1)))[0] >= 3000);
    expect(big.length).toBeGreaterThan(10);
    expect(big.filter((u) => !(u in _HALF)), RERUN).toEqual([]);
    for (const [u, e] of listed) if (!e.file) expect(e.skip, u).toMatch(/PSNR/);
    expect(halved.length).toBeGreaterThan(0);
  });

  it("each copy is made from the JPEG on disk today and is exactly half its width and height: the same shape", () => {
    for (const [u, e] of listed) {
      const jpg = resolve(PUBLIC, u.slice(1));
      expect(fingerprint(jpg), `${u}: the JPEG changed since - ${RERUN}`).toBe(e.sha);
      if (!e.file) continue;
      const [w, h] = jpegSize(jpg);
      const info = webpInfo(resolve(PUBLIC, e.file.slice(1)));
      expect([info.w, info.h, e.w, e.h], u).toEqual([w / 2, h / 2, w / 2, h / 2]);
      expect(backdropAspect(u)).toBe(w / h);
      expect(statSync(resolve(PUBLIC, e.file.slice(1))).size).toBeLessThan(statSync(jpg).size / 2);
    }
  });

  it("the copy where WebP decodes and the picture is drawn no wider than it, the JPEG otherwise; a JPEG once fetched is kept", () => {
    const [u, e] = halved[0]!;
    const raw = encodeURI(u);
    expect(backdropFile(raw, 1900)).toBe(raw); // no WebP here yet
    _setWebpDecodes(true);
    expect(backdropFile(raw, e.w!)).toBe(encodeURI(e.file!));
    expect(backdropFile(u, 1200)).toBe(encodeURI(e.file!));
    expect(backdropFile(raw, e.w! + 1)).toBe(raw);
    expect(backdropFile(raw, 1200, raw)).toBe(raw);
    expect(backdropFile(raw, 1200, encodeURI(e.file!))).toBe(encodeURI(e.file!));
    expect(backdropFile("/bg/official/not-listed.jpg", 800)).toBe("/bg/official/not-listed.jpg");
    const skipped = listed.find(([, x]) => !x.file);
    if (skipped) expect(backdropFile(skipped[0], 800)).toBe(skipped[0]);
    expect(backdropAspect("/bg/official/not-listed.jpg")).toBe(0);
  });
});

describe("the pick's avatars as lossless WebP", () => {
  const made = BAKED_WEBP as Record<string, string>;
  const dir = resolve(PUBLIC, "heroes/baked/avatars");

  it("every hero's 128-slot and 120-slot avatar has both, made from the PNG on disk today", () => {
    const pngs = readdirSync(dir).flatMap((id) => ["128-slot", "120-slot"].map((k) => `/heroes/baked/avatars/${id}/${k}.png`))
      .filter((p) => existsSync(resolve(PUBLIC, p.slice(1))));
    expect(pngs.length).toBeGreaterThan(150);
    expect(pngs.filter((p) => !(p in made)), RERUN).toEqual([]);
    for (const [p, sha] of Object.entries(made)) {
      const png = resolve(PUBLIC, p.slice(1));
      expect(fingerprint(png), `${p}: re-baked since - ${RERUN}`).toBe(sha);
      const [w, h] = pngSize(png);
      const full = webpInfo(png.replace(/\.png$/, ".webp"));
      const one = webpInfo(png.replace(/\.png$/, "@1x.webp"));
      expect([full.lossless, full.w, full.h], p).toEqual([true, w, h]);
      expect([one.lossless, one.w, one.h], p).toEqual([true, w / 2, h / 2]);
    }
  });

  it("asked for where WebP decodes: the 1x file only at resolution 1, never for a kind not listed", () => {
    const kind = { size: 128, framed: true };
    const png = `/heroes/baked/avatars/mesna/128-slot.png?v=${BAKED_REV}`;
    expect(`/heroes/baked/avatars/mesna/128-slot.png` in made).toBe(true);
    expect(bakedAvatarUrl("mesna", kind, 1)).toBe(png);
    _setWebpDecodes(true);
    expect(bakedAvatarUrl("mesna", kind)).toBe(`/heroes/baked/avatars/mesna/128-slot.webp?v=${BAKED_REV}`);
    expect(bakedAvatarUrl("mesna", kind, 1)).toBe(`/heroes/baked/avatars/mesna/128-slot@1x.webp?v=${BAKED_REV}`);
    expect(bakedAvatarUrl("mesna", kind, 1.5)).toBe(`/heroes/baked/avatars/mesna/128-slot.webp?v=${BAKED_REV}`);
    expect(bakedAvatarUrl("mesna", { size: 176, framed: false }, 1)).toBe(`/heroes/baked/avatars/mesna/176.png?v=${BAKED_REV}`);
  });
});

describe("the files' own LFS rule", () => {
  it("both copies go to LFS like their originals", () => {
    const attrs = readFileSync(resolve(__dirname, "../../../.gitattributes"), "utf8");
    expect(attrs).toMatch(/^web\/public\/bg\/official-half\/\*\.webp filter=lfs/m);
    expect(attrs).toMatch(/^web\/public\/heroes\/baked\/\*\*\/\*\.webp filter=lfs/m);
  });
});
