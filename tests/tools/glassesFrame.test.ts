/**
 * Glasses frames in a head avatar's mask: #00B300, drawn on their own stops.
 *
 * WHY A NEW MASK VALUE. ryass wears glasses and his whole character is one
 * mesh, so the frames were painted as skin - they could never take a colour.
 * A hand-drawn overlay marks them instead, and rampCanvas.ts draws a marked
 * pixel on four stops of its own (or the element's ramp) when the avatar is
 * painted with a `glasses` style.
 *
 * WHY THIS VALUE. Every other byte is taken: steps 1-5 and the default 6 are
 * the parts, red is skin, BLUE is the packer's snap flag, white and yellow are
 * protected props. Steps 7-9 do turn up in real masks - on the faded edge of a
 * white or yellow prop - but always with red in them, so the frame test demands
 * red and blue at ~0 and cannot mistake one.
 *
 * WHAT THIS GUARDS. (1) no shipped avatar mask holds the value, which is what
 * makes "absent is today" true for every hero - the pixels were also compared,
 * 180 squares before and after, all identical; (2) the overlay colour list and
 * the shader agree on the value; (3) the style comes from the hero's own entry
 * in heroAvatarLook.ts and the branch is gated on it.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";

const REPO = process.cwd();
const CANVAS = readFileSync(resolve(REPO, "web/src/lib/combat/rampCanvas.ts"), "utf8");
const AURA = readFileSync(resolve(REPO, "web/src/lib/heroAvatarAura.ts"), "utf8");
const RENDER = readFileSync(resolve(REPO, "tools/blender/render_avatar.py"), "utf8");
const AVATARS = resolve(REPO, "web/public/heroes/avatars");

/** 8-bit RGB/RGBA PNG pixels, as RGBA. */
function readPng(buf: Buffer): { w: number; h: number; px: Uint8Array } {
  let off = 8, w = 0, h = 0, depth = 0, ct = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.subarray(off + 4, off + 8).toString("ascii");
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]!; ct = data[9]!; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  expect(depth, "expected 8-bit").toBe(8);
  expect([2, 6], "expected RGB or RGBA").toContain(ct);
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(w * h * bpp);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p++]!;
    for (let x = 0; x < stride; x++) {
      const cur = raw[p + x]!, a = x >= bpp ? out[y * stride + x - bpp]! : 0;
      const b = y > 0 ? out[(y - 1) * stride + x]! : 0, c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp]! : 0;
      const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
      const v = f === 0 ? cur : f === 1 ? cur + a : f === 2 ? cur + b : f === 3 ? cur + ((a + b) >> 1)
        : cur + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      out[y * stride + x] = v & 0xff;
    }
    p += stride;
  }
  if (bpp === 4) return { w, h, px: out };
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { rgba.set(out.subarray(i * 3, i * 3 + 3), i * 4); rgba[i * 4 + 3] = 255; }
  return { w, h, px: rgba };
}

/** The shader's own frame test, in numbers: step 7 in green, red and blue ~0, opaque. */
const stepOf = (g: number) => (g / 255 > 0.05 ? Math.floor((g / 255) * 10 + 0.5) : 6);
const isFrame = (r: number, g: number, b: number, a: number) =>
  stepOf(g) === 7 && r / 255 <= 0.05 && b / 255 <= 0.05 && a / 255 >= 0.5;

describe("the glasses-frame mask value", () => {
  it("is #00B300, step 7, in the shader, the overlay list and the overlay test alike", () => {
    expect(CANVAS).toMatch(/export const FRAME_MASK = \[0, 179, 0\] as const;/);
    expect(stepOf(179)).toBe(7);
    expect(isFrame(0, 179, 0, 255)).toBe(true);
    expect(RENDER).toMatch(/\(0, 179, 0\): "glasses frames/);
    // the shader tests exactly that: step 7, red and blue at most 0.05, opaque
    expect(CANVAS).toMatch(/return step\(abs\(rampStepOf\(q\.g\) - 7\.0\), 0\.5\) \* step\(q\.r, 0\.05\) \* step\(q\.b, 0\.05\) \* step\(0\.5, q\.a\);/);
  });

  it("is none of the values an overlay already paints", () => {
    const others = [...RENDER.matchAll(/\((\d+), (\d+), (\d+)\): "/g)]
      .map((m) => [Number(m[1]), Number(m[2]), Number(m[3])] as const)
      .filter(([r, g, b]) => !(r === 0 && g === 179 && b === 0));
    expect(others.length, "the overlay colour list was not found").toBeGreaterThanOrEqual(8);
    for (const [r, g, b] of others) expect(isFrame(r, g, b, 255), `${r},${g},${b} reads as a frame`).toBe(false);
  });

  it("is held by ryass's avatar mask and by no other - which is what keeps every other hero as it was", () => {
    // ryass is the one hero with glasses; his mask got its frames on 2026-09-30.
    const masks = readdirSync(AVATARS).filter((f) => f.endsWith("_mask.png"));
    expect(masks.length, "no avatar masks found").toBeGreaterThanOrEqual(11);
    for (const f of masks) {
      const { w, h, px } = readPng(readFileSync(resolve(AVATARS, f)));
      let n = 0;
      for (let i = 0; i < w * h; i++) if (isFrame(px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!, px[i * 4 + 3]!)) n++;
      if (f === "ryass_mask.png") expect(n, "ryass's mask holds no frames - his glasses would keep their render colour").toBeGreaterThan(500);
      else expect(n, `${f} holds ${n} glasses-frame pixels`).toBe(0);
    }
  });
});

describe("rampCanvas draws frames only when asked", () => {
  it("defaults to no style, and writes the mode as 0 then", () => {
    expect(CANVAS).toMatch(/frame: FrameStyle \| null = null,\s*\n\s*frameOnly = false,/);
    expect(CANVAS).toMatch(/gl\.uniform1f\(u\("uFrameMode"\), frame === null \? 0 : frame\.kind === "stops" \? 1 : 2\);/);
  });

  it("enters the frame branch only in a frame mode", () => {
    expect(CANVAS).toMatch(/if \(uFrameMode > 0\.5\) \{/);
    // and the ordinary path below it is untouched: the mask sample and step
    const branch = CANVAS.indexOf("if (uFrameMode > 0.5) {");
    const normal = CANVAS.indexOf("vec4 m = texture2D(uMaskSampler, vUv);");
    expect(branch).toBeGreaterThan(-1);
    expect(normal).toBeGreaterThan(branch);
  });

  it("looks for the flag across the output pixel's footprint, not at one point", () => {
    // a 1-2 px frame at the 110 tile is missed by half the pixels a single
    // sample takes (measured: 0-64% of a line survived; with the footprint 98-100%)
    expect(CANVAS).toMatch(/float d = 0\.375 \* uPix;/);
    expect(CANVAS).toMatch(/gl\.uniform1f\(u\("uPix"\), 1 \/ size\);/);
  });
});

describe("heroAvatarAura draws the frames the hero wears", () => {
  it("takes the style from heroAvatarLook.ts, and a caller's own overrides it", () => {
    expect(AURA).toMatch(/glasses\?: FrameStyle;/);
    expect(AURA).toMatch(/const own = avatarLookFor\(o\.seedId\);/);
    expect(AURA).toMatch(/o\.glasses \?\? own\.glasses, false, o\.look \?\? own\.look\);/);
  });

  it("draws a BASE hero's frames as a layer over the head it always drew", () => {
    expect(AURA).toMatch(/const glasses = o\.glasses \?\? avatarLookFor\(o\.seedId\)\.glasses;\s*\n\s*if \(!o\.mask \|\| glasses\?\.kind !== "stops"\) return null;/);
    expect(AURA).toMatch(/const glasses = recoloured \? null : glassesLayer\(o, S\);\s*\n\s*if \(glasses\) ctx\.drawImage\(glasses, 0, 0, S, S\);/);
    expect(AURA).toMatch(/ctx\.drawImage\(recoloured \?\? o\.head, 0, 0, S, S\);/);
  });
});
