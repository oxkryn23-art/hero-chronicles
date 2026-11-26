/**
 * GLOWING EYES IN THE MONSTERS' BATTLE SHEETS (2026-10-09).
 *
 * tools/pack_monster_eyes.py puts the eyes in without moving anything else and
 * gives every sheet a mask that keeps them out of the battle recolour. Each
 * monster with eyes has a config in tools/blender/configs/eyes/; these tests read those configs, the manifest
 * and the PNGs that ship - nothing here restates a number.
 *
 * WHAT IS PROVED, AND WHERE EACH VALUE COMES FROM:
 *   - the geometry: the alpha channel of every eyed sheet still hashes to
 *     `alpha_before`, which the tool wrote from the sheets AS THEY WERE before
 *     the eyes, and refuses to overwrite. Eyes are colour; a silhouette that
 *     moved by one pixel (a render in another job order, an eye standing past
 *     the profile) changes the hash.
 *   - the mask: every sheet names one, and the pixels it keeps are the GLOW of
 *     that very sheet - inside the config's own gate (hue window, saturation,
 *     brightness). A mask copied from another sheet, shifted, or made from the
 *     wrong frames lands on bone, cloth or plate instead, and fails.
 *   - nothing else is kept: green and blue are 0, so no step paint, and every
 *     pixel the mask does not mark is drawn exactly as with no mask.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HAS_PACKED_PNG } from "./test/pipelineSources";
import { readPng, type Png } from "./test/readPng";

const REPO = resolve(__dirname, "..", "..", "..");
const PACKED = resolve(REPO, "web", "public", "sprites", "packed");
const EYES = resolve(REPO, "tools", "blender", "configs", "eyes");
const MAN = JSON.parse(readFileSync(resolve(PACKED, "manifest.json"), "utf8")) as Record<string, {
  mask?: string; frameWidth: number; frameHeight: number; cols: number; frames: number; width: number; height: number;
}>;

interface EyeConfig { gate: { hue: [number, number] | null; sat: number; sat_max?: number; val: number }; alpha_before?: Record<string, string> }
const configs: [string, EyeConfig][] = readdirSync(EYES)
  .filter((f) => f.endsWith(".json"))
  .map((f) => [f.replace(/\.json$/, ""), JSON.parse(readFileSync(resolve(EYES, f), "utf8")) as EyeConfig]);
const sheetsOf = (id: string) => Object.keys(MAN).filter((k) => k.startsWith(`${id}_front_`) && !k.endsWith("_mask"));

const cache = new Map<string, Png>();
const png = (name: string) => {
  let p = cache.get(name);
  if (!p) { p = readPng(resolve(PACKED, name)); cache.set(name, p); }
  return p;
};
const alphaSha = (p: Png) => {
  const a = new Uint8Array(p.w * p.h);
  for (let i = 0; i < a.length; i++) a[i] = p.px[i * 4 + 3]!;
  return createHash("sha256").update(a).digest("hex").slice(0, 16);
};
/** The gate of tools/pack_monster_eyes.py (monster_glow_mask.py's recipe), on one RGBA pixel. */
function inGate(px: Uint8Array, i: number, g: EyeConfig["gate"]): boolean {
  const r = px[i]! / 255, gg = px[i + 1]! / 255, b = px[i + 2]! / 255, a = px[i + 3]! / 255;
  const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), d = mx - mn;
  const s = mx > 0 ? d / mx : 0;
  if (a <= 0.5 || mx < g.val || s < g.sat || s > (g.sat_max ?? 1)) return false;
  // a WHITE glow (the banshee's) has no hue: `hue: null`, near-white by sat_max
  if (g.hue === null) return true;
  if (d <= 0) return false;
  let h = mx === r ? ((gg - b) / d) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
  h *= 60; if (h < 0) h += 360;
  const [lo, hi] = g.hue;
  return lo <= hi ? h >= lo && h <= hi : h >= lo || h <= hi;
}

describe.skipIf(!HAS_PACKED_PNG)("glowing eyes in the monsters' battle sheets", () => {
  it("there are eyed monsters, each with sheets", () => {
    expect(configs.map(([id]) => id).sort()).toEqual(expect.arrayContaining(["deathknight", "gargoyle", "skeleton", "zombie"]));
    for (const [id] of configs) expect(sheetsOf(id).length, `${id} has no packed sheets`).toBeGreaterThan(0);
  });

  it("every sheet of an eyed monster names its mask, and the file is there", () => {
    for (const [id] of configs) {
      for (const k of sheetsOf(id)) {
        expect(MAN[k]!.mask, `${k} has eyes but no mask - the ramp repaints them`).toBeTruthy();
        expect(existsSync(resolve(PACKED, MAN[k]!.mask!)), `${k}: ${MAN[k]!.mask} is missing`).toBe(true);
      }
    }
  });

  it("the geometry is what it was before the eyes: every sheet's alpha hashes to alpha_before", () => {
    for (const [id, cfg] of configs) {
      for (const k of sheetsOf(id)) {
        expect(cfg.alpha_before?.[k], `${id}.json records no alpha_before for ${k}`).toMatch(/^[0-9a-f]{16}$/);
        expect(alphaSha(png(`${k}.png`)), `${k}: the silhouette moved`).toBe(cfg.alpha_before![k]);
      }
    }
  }, 240_000);

  it("each mask keeps that sheet's own glow and nothing else", () => {
    for (const [id, cfg] of configs) {
      let framesWithEyes = 0;
      for (const k of sheetsOf(id)) {
        const e = MAN[k]!, colour = png(`${k}.png`), mask = png(e.mask!);
        expect([mask.w, mask.h]).toEqual([colour.w, colour.h]);
        // The mask is the gate's pixels grown by one (a 3x3 max), so EVERY kept
        // pixel has a glow pixel of this sheet within one pixel of it.
        let kept = 0, orphans = 0, stray = 0;
        const glow = new Uint8Array(colour.w * colour.h);
        for (let p = 0; p < glow.length; p++) glow[p] = inGate(colour.px, p * 4, cfg.gate) ? 1 : 0;
        for (let y = 0; y < mask.h; y++) {
          for (let x = 0; x < mask.w; x++) {
            const i = (y * mask.w + x) * 4;
            if (mask.px[i + 1]! !== 0 || mask.px[i + 2]! !== 0) stray++;
            if (mask.px[i]! <= 127) continue;
            kept++;
            let near = false;
            for (let dy = -1; dy <= 1 && !near; dy++) {
              for (let dx = -1; dx <= 1 && !near; dx++) {
                const xx = x + dx, yy = y + dy;
                if (xx >= 0 && yy >= 0 && xx < mask.w && yy < mask.h && glow[yy * mask.w + xx]) near = true;
              }
            }
            if (!near) orphans++;
          }
        }
        expect(stray, `${k}: the mask paints steps (green/blue)`).toBe(0);
        expect(orphans, `${k}: ${orphans} of ${kept} kept pixels are nowhere near this sheet's glow`).toBe(0);
        if (kept) framesWithEyes++;
      }
      expect(framesWithEyes, `${id}: no sheet keeps any eye at all`).toBeGreaterThan(0);
    }
  }, 240_000);
});
