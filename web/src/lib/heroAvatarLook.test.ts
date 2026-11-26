/**
 * The avatar's own look: eyes, hair tips, glasses, ombre.
 *
 * WHAT THIS GUARDS. (1) The battle cannot see any of it - the switches live in
 * rampCanvas.ts's own shader and in no shared chunk or other binding; that was
 * also settled in pixels (the battle's 200 renders byte-identical before and
 * after), and this keeps the wiring that made it true. (2) The look is resolved
 * from the hero's own entry, by BASE for a variant, and a hero with no entry is
 * drawn as the row says. (3) An eye box belongs to a hero that has an avatar
 * mask, sits inside the square, and holds no step-2 pixel that is not an eye.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";
import { HEAD_MASK_ART } from "./heroArt";
import { ELEMENT_RAMPS, RAMP_GLSL, rampFor } from "./combat/elementRamp";
import { AVATAR_LOOK_OFF } from "./combat/rampCanvas";
import {
  avatarLookFor, AVATAR_EYE_BOX, AVATAR_EYE_GAIN, AVATAR_EYE_SOFT, AVATAR_GLASSES, AVATAR_HAIR_EVEN, AVATAR_OMBRE, AVATAR_ROW,
} from "./heroAvatarLook";

const WEB = resolve(__dirname, "..", "..");
const read = (p: string) => readFileSync(resolve(WEB, p), "utf8").replace(/\r\n/g, "\n");
const CANVAS = read("src/lib/combat/rampCanvas.ts");
const AURA = read("src/lib/heroAvatarAura.ts");
const SWITCHES = ["uEyesFull", "uEyeBox", "uEyeSoft", "uHairEven", "uHairRef", "uOmbre", "uOmb0", "uMaskPx"];

/** 8-bit RGBA PNG pixels. */
function readPng(buf: Buffer): { w: number; h: number; px: Uint8Array } {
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

describe("the battle cannot see the avatar's look", () => {
  it("none of the switches is in the chunk the three renderers share", () => {
    for (const u of SWITCHES) expect(RAMP_GLSL, `${u} leaked into RAMP_GLSL`).not.toContain(u);
  });

  it("none of them is in the battle's or the lab's binding", () => {
    for (const f of ["src/lib/combat/rampPipeline.js", "src/lib/combat/threeRamp.ts"]) {
      const src = read(f);
      for (const u of SWITCHES) expect(src, `${u} in ${f}`).not.toContain(u);
      expect(src, `${f} imports the avatar binding`).not.toMatch(/rampCanvas|heroAvatarLook/);
    }
  });

  it("the painter's default is the look that runs no code", () => {
    expect(AVATAR_LOOK_OFF).toEqual({ eyes: null, hairEven: null, ombre: null });
    expect(CANVAS).toMatch(/look: AvatarLook = AVATAR_LOOK_OFF,\n\): HTMLCanvasElement \| null \{/);
  });

  it("every switch is declared and written on every call", () => {
    for (const u of SWITCHES) {
      expect(CANVAS, `${u} is not declared`).toMatch(new RegExp(`uniform (float|vec2|vec3|vec4) ${u};`));
      expect(CANVAS, `${u} is never written`).toMatch(new RegExp(`u\\("${u}"\\)`));
    }
  });

  it("each rule is gated on its own switch in the shader", () => {
    expect(CANVAS).toMatch(/if \(uHairEven > 0\.0 && hair > 0\.5\) \{/);
    expect(CANVAS).toMatch(/if \(uEyeSoft > 0\.0 && iris > 0\.5\) \{/);
    expect(CANVAS).toMatch(/if \(uOmbre\.y > uOmbre\.x && hair > 0\.5\) \{/);
    // an eye is step 2, inside the hero's box, and not painted as skin
    expect(CANVAS).toMatch(/float iris = eye \* uEyesFull \* step\(uEyeBox\.x, vUv\.x\) \* step\(vUv\.x, uEyeBox\.z\)\n\s*\* step\(uEyeBox\.y, vUv\.y\) \* step\(vUv\.y, uEyeBox\.w\)\n\s*\* step\(m\.r, 0\.5\);/);
  });

  it("the avatar painter is the only caller that asks, and it asks by hero id", () => {
    expect(AURA).toMatch(/const own = avatarLookFor\(o\.seedId\);/);
    expect(AURA).toMatch(/o\.glasses \?\? own\.glasses, false, o\.look \?\? own\.look\);/);
  });
});

describe("avatarLookFor", () => {
  it("resolves a variant's eyes and hair by its BASE, and its ombre and glasses by its own id", () => {
    const v = ELEMENTAL_VARIANTS.find((x) => x.base === "dagerna")!;
    const box = AVATAR_EYE_BOX.dagerna!;
    expect(avatarLookFor(v.id).look.eyes).toEqual({ box: box.map((n) => n / 512), soft: AVATAR_EYE_SOFT });
    expect(avatarLookFor(v.id).look.eyes).toEqual(avatarLookFor("dagerna").look.eyes);
    expect(avatarLookFor(v.id).look.ombre).toBe(AVATAR_OMBRE[v.id] ?? null);
    expect(avatarLookFor(v.id).glasses).toBe(AVATAR_GLASSES[v.id] ?? null);
    expect(avatarLookFor(v.id).look.hairEven).toBe(AVATAR_HAIR_EVEN.dagerna ?? null);
  });

  it("gives a hero it has never heard of the look that draws nothing extra", () => {
    expect(avatarLookFor("no-such-hero")).toEqual({ look: AVATAR_LOOK_OFF, glasses: null, row: null });
  });
});

describe("the eye boxes", () => {
  const stepOf = (g: number) => (g / 255 > 0.05 ? Math.floor((g / 255) * 10 + 0.5) : 6);

  it("belong to heroes that have an avatar mask, and sit inside the square", () => {
    for (const [id, [x0, y0, x1, y1]] of Object.entries(AVATAR_EYE_BOX)) {
      expect(HEAD_MASK_ART.has(id), `${id} has an eye box and no avatar mask`).toBe(true);
      expect(x0 >= 0 && y0 >= 0 && x1 <= 512 && y1 <= 512 && x1 > x0 && y1 > y0, `${id} box`).toBe(true);
    }
  });

  it("every hero with an avatar mask has one - a new avatar has to say where its eyes are", () => {
    for (const id of HEAD_MASK_ART) expect(AVATAR_EYE_BOX[id], `${id} has an avatar mask and no eye box`).toBeDefined();
  });

  it("hold no recolourable step 2 that reaches the box's edge - a seam passing through, not an eye", () => {
    for (const [id, [x0, y0, x1, y1]] of Object.entries(AVATAR_EYE_BOX)) {
      const { w, px } = readPng(readFileSync(resolve(WEB, `public/heroes/avatars/${id}_mask.png`)));
      const eye = (x: number, y: number) => {
        const i = (y * w + x) * 4;
        return stepOf(px[i + 1]!) === 2 && px[i]! <= 127 && px[i + 3]! > 0;
      };
      let onEdge = 0;
      for (let x = x0; x < x1; x++) { if (eye(x, y0)) onEdge++; if (eye(x, y1 - 1)) onEdge++; }
      for (let y = y0; y < y1; y++) { if (eye(x0, y)) onEdge++; if (eye(x1 - 1, y)) onEdge++; }
      expect(onEdge, `${id}: ${onEdge} step-2 pixels on the edge of its eye box`).toBe(0);
    }
  });
});

describe("the avatar's own row", () => {
  // hanca and mohan, 2026-09-30: the look picked on the face is one their
  // battle sprites must not take, so it is laid over the row for the avatar
  // and the row in src/game/variants.ts is not touched.
  const of = (base: string) => ELEMENTAL_VARIANTS.filter((v) => v.base === base);

  it("the battle still gets the row as written - hanca 0.70 through [0.05, 0.60], mohan 0.40", () => {
    for (const v of of("hanca")) {
      const r = rampFor(v.id)!;
      expect([r.floor, r.win], v.id).toEqual([0.70, [0.05, 0.60]]);
    }
    for (const v of of("mohan")) expect(rampFor(v.id)!.floor, v.id).toBe(0.40);
  });

  it("the avatar gets floor 1.00 on all sixteen, and hanca's window opened to the top", () => {
    const FULL = new Set(["fire", "water", "lightning", "dark"]);
    for (const v of [...of("hanca"), ...of("mohan")]) {
      const row = avatarLookFor(v.id).row;
      expect(row, `${v.id} has no avatar row`).not.toBeNull();
      const r = rampFor(v.id, row!)!;
      expect(r.floor, v.id).toBe(1.00);
      if (v.base === "hanca") expect(r.win, v.id).toEqual([0.05, FULL.has(v.element) ? 1.0 : 0.9]);
      else expect(r.win, v.id).toEqual(rampFor(v.id)!.win);
    }
  });

  it("takes the soft palette where one was picked, and the row's own where it was not", () => {
    const SOFT: Record<string, string[]> = {
      hanca: ["wind", "ice", "light"],
      mohan: ["fire", "water", "wind", "ice", "lightning", "light", "dark"],
    };
    for (const v of [...of("hanca"), ...of("mohan")]) {
      const battle = rampFor(v.id)!, avatar = rampFor(v.id, avatarLookFor(v.id).row!)!;
      if (SOFT[v.base]!.includes(v.element)) {
        expect(AVATAR_ROW[v.id]!.ramp, v.id).toBe(`${v.element}-soft`);
        // the stops are the soft palette's and not the row's: only the named
        // palette could have produced them (the lift moves stop 0 alone)
        expect(avatar.stops.slice(1), v.id).toEqual(rampFor(v.id, { ramp: `${v.element}-soft` })!.stops.slice(1));
        expect(avatar.stops.slice(1), v.id).not.toEqual(battle.stops.slice(1));
      } else {
        expect(AVATAR_ROW[v.id]!.ramp, v.id).toBeUndefined();
        expect(avatar.stops, v.id).toEqual(battle.stops);
      }
    }
  });

  it("names only heroes the avatar recolours, of a base with an avatar mask, and only palettes that exist", () => {
    const byId = new Map(ELEMENTAL_VARIANTS.map((v) => [v.id, v]));
    const baseOf = (id: string) => byId.get(id)?.base ?? id;
    for (const [id, row] of Object.entries(AVATAR_ROW)) {
      // a row laid over nothing would be silently ignored: rampFor answers null
      expect(rampFor(id), `${id} has no row to lay anything over`).not.toBeNull();
      expect(HEAD_MASK_ART.has(baseOf(id)), `${id}'s base has no avatar mask`).toBe(true);
      if (row.ramp) expect(ELEMENT_RAMPS[row.ramp], `${id} names ${row.ramp}`).toBeDefined();
    }
    expect(new Set(Object.keys(AVATAR_ROW).map(baseOf))).toEqual(new Set(["hanca", "mohan", "ryass"]));
  });

  it("base hanca: the avatar opens her window and the battle keeps BASE_RAMPS", () => {
    // 2026-09-30: the right half of her hair came out whitish on the avatar -
    // lit hair above the 0.60 top of a window measured for her sprite.
    const battle = rampFor("hanca")!, avatar = rampFor("hanca", avatarLookFor("hanca").row!)!;
    expect([battle.floor, battle.win]).toEqual([0.70, [0.05, 0.60]]);
    expect([avatar.floor, avatar.win]).toEqual([1.00, [0.05, 1.0]]);
    expect(avatar.stops).toEqual(battle.stops);
    // the only base in the table: no other base with an avatar is recoloured
    expect(Object.keys(AVATAR_ROW).filter((id) => HEAD_MASK_ART.has(id))).toEqual(["hanca"]);
  });

  it("a hero with no entry is drawn with its row, to the value", () => {
    expect(avatarLookFor("feekwind").row).toBeNull();
    expect(rampFor("feekwind", undefined)).toEqual(rampFor("feekwind"));
  });

  it("only the avatar painter lays anything over a row", () => {
    expect(AURA).toMatch(/rampFor\(o\.seedId, own\.row \?\? undefined\)/);
    for (const f of ["src/lib/combat/BattleSpriteScene.js", "src/lib/combat/threeRamp.ts", "src/lib/combat/rampPipeline.js"]) {
      const src = read(f);
      expect(src, `${f} reads the avatar's look`).not.toMatch(/heroAvatarLook|AVATAR_ROW/);
      for (const call of src.match(/rampFor\([^)]*\)/g) ?? []) expect(call, `${f}: ${call}`).not.toContain(",");
    }
  });
});

describe("ryass's avatar", () => {
  // 2026-09-30: dark roots into bright tips on all eight, frames in a dark
  // shade of the element, the pale strands of his fringe pulled down. All of it
  // on the avatar; his rows and his sprites are what they were.
  const mine = ELEMENTAL_VARIANTS.filter((v) => v.base === "ryass");

  it("has eight variants, each with its own ombre, frames and roots palette", () => {
    expect(mine).toHaveLength(8);
    for (const v of mine) {
      const own = avatarLookFor(v.id);
      expect(own.look.ombre, `${v.id} ombre`).toEqual(AVATAR_OMBRE[v.id]);
      expect([own.look.ombre!.from, own.look.ombre!.to], v.id).toEqual([0.38, 0.85]);
      expect(own.glasses, `${v.id} frames`).toEqual(AVATAR_GLASSES[v.id]);
      expect(own.glasses!.kind).toBe("stops");
      expect(own.look.hairEven, v.id).toEqual({ ratio: 0.7, ref: 0.1886 });
      expect(own.row, v.id).toEqual({ floor: 1.00, ramp: `${v.element}-roots`, lift: 0.15 });
    }
  });

  it("no two variants share an ombre or a pair of frames - eight designs, not one copied", () => {
    expect(new Set(mine.map((v) => JSON.stringify(AVATAR_OMBRE[v.id]))).size).toBe(8);
    expect(new Set(mine.map((v) => JSON.stringify(AVATAR_GLASSES[v.id]))).size).toBe(8);
  });

  it("the base has frames and nothing else - he is not recoloured", () => {
    const own = avatarLookFor("ryass");
    expect(own.glasses).toEqual(AVATAR_GLASSES["ryass"]);
    expect(own.look.ombre).toBeNull();
    expect(own.row).toBeNull();
    expect(rampFor("ryass")).toBeNull();
  });

  it("the ombre runs dark to light: the tips' top stop is lighter than the roots' top stop", () => {
    const luma = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    for (const v of mine) {
      const roots = ELEMENT_RAMPS[`${v.element}-roots`]!;
      expect(luma(AVATAR_OMBRE[v.id]!.stops[3]), v.id).toBeGreaterThan(luma(hex(roots[3])));
    }
  });

  it("the battle never sees the roots: no row names one, and his rows resolve as written", () => {
    for (const v of ELEMENTAL_VARIANTS) expect(v.ramp ?? "", v.id).not.toMatch(/-roots$/);
    for (const v of mine) {
      const battle = rampFor(v.id)!, avatar = rampFor(v.id, avatarLookFor(v.id).row!)!;
      expect(battle.floor, v.id).toBeLessThan(1);
      expect(avatar.floor, v.id).toBe(1.00);
      expect(avatar.stops, v.id).not.toEqual(battle.stops);
      expect(avatar.stops.slice(1), v.id).toEqual(rampFor(v.id, { ramp: `${v.element}-roots` })!.stops.slice(1));
    }
  });
});

describe("the two eyes lit alike (AVATAR_EYE_GAIN)", () => {
  // ORIGIN: each gain is measured again here, from the shipped head and mask -
  // the iris paint (step 2, not skin) inside the eye box, split at its middle -
  // so a head or mask that changes without the table failing here cannot.
  const AV = resolve(__dirname, "..", "..", "public", "heroes", "avatars");
  it.each(Object.entries(AVATAR_EYE_GAIN))("%s: the gains bring both irises to their mean", (base, gain) => {
    const box = AVATAR_EYE_BOX[base]!;
    const head = readPng(readFileSync(resolve(AV, `${base}.png`))), mask = readPng(readFileSync(resolve(AV, `${base}_mask.png`)));
    const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const step = (g: number) => (g / 255 > 0.05 ? Math.floor((g / 255) * 10 + 0.5) : 6);
    const sum = [0, 0], n = [0, 0], mid = (box[0] + box[2]) / 2;
    for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) {
      const i = (y * mask.w + x) * 4;
      if (step(mask.px[i + 1]!) !== 2 || mask.px[i]! > 127 || mask.px[i + 3]! === 0) continue;
      const Y = 0.2126 * lin(head.px[i]!) + 0.7152 * lin(head.px[i + 1]!) + 0.0722 * lin(head.px[i + 2]!);
      const s = x < mid ? 0 : 1; sum[s] += Y; n[s]++;
    }
    const left = sum[0]! / n[0]!, right = sum[1]! / n[1]!, mean = (left + right) / 2;
    expect(gain[0]).toBeCloseTo(mean / left, 2);
    expect(gain[1]).toBeCloseTo(mean / right, 2);
  });

  it("reaches the avatar's look, for the base and every variant of it", () => {
    expect(avatarLookFor("feekin").look.eyes?.gain).toEqual(AVATAR_EYE_GAIN.feekin);
    expect(avatarLookFor("feeklite").look.eyes?.gain).toEqual(AVATAR_EYE_GAIN.feekin);
    expect(avatarLookFor("walyn").look.eyes?.gain).toBeUndefined();
  });
});
