/**
 * The idles that carry a pack-time sway correction still carry it.
 *
 * `--fix-idle-sway` shifts a character's packed idle frames in place; a FULL
 * repack rebuilds the idle from source and drops the shift. That is how the
 * witch's front idle came back sliding 0 -> 7px -> 0 (fixed 2026-09-04,
 * dropped by the roster repack of 2026-09-08, reported in Nelychbo II on
 * 2026-10-03). The manifest records every correction under
 * `_meta_<char>.idleSwayFix`, so a repack that loses one fails here instead of
 * on screen. After a full repack of one of these, re-run
 *     python tools/repack_sheets.py --char <name> --fix-idle-sway
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HAS_PACKED_PNG } from "./test/pipelineSources";
import manifest from "../../public/sprites/packed/manifest.json";
import { readPng } from "./test/readPng";

type SwayFix = Record<string, { chosen: string; shiftRange?: [number, number] }>;
const MAN = manifest as unknown as Record<string, { idleSwayFix?: SwayFix } | undefined>;

// The characters whose shipped idle is a CORRECTED one, and the view.
const CORRECTED: Array<[string, string]> = [
  ["witch", "front"],
  ["gravedigger", "front"],
  ["gargoyle", "front"],
  // 2026-10-03, the roster's whole-figure drift measured with the fixed
  // chooser: mesna front 5px -> 1px, back 3px -> 2px, her skin masks shifted
  // with them (fix_idle_sway's _shift_mask_sheet).
  ["mesna", "front"],
  ["mesna", "back"],
];

describe("idle sway corrections in the shipped sheets", () => {
  it.each(CORRECTED)("%s %s keeps its --fix-idle-sway shift", (char, view) => {
    const fix = MAN[`_meta_${char}`]?.idleSwayFix?.[view];
    expect(fix, `${char} ${view}: no idleSwayFix - a full repack dropped it; re-run --fix-idle-sway`).toBeTruthy();
    expect(fix!.chosen).not.toBe("none");
  });
});

// A corrected idle's skin MASK must have moved with it: shifting the colour
// sheet alone puts every recoloured part a few px off its own body. The mask
// is the colour sheet's twin, so its lit pixels lie on the figure - measured
// at about 1% off the body (the soft edge) on a sheet that is right.
describe("a corrected idle's skin mask still lies on its body", () => {
  const PACKED = resolve(process.cwd(), "public/sprites/packed");
  const withMask = CORRECTED.filter(([char, view]) => existsSync(`${PACKED}/${char}_${view}_idle_mask.png`));

  it.skipIf(!HAS_PACKED_PNG)("there is at least one to check", () => {
    expect(withMask.length).toBeGreaterThan(0);
  });

  it.each(withMask)("%s %s", (char, view) => {
    const colour = readPng(`${PACKED}/${char}_${view}_idle.png`);
    const mask = readPng(`${PACKED}/${char}_${view}_idle_mask.png`);
    expect([mask.w, mask.h]).toEqual([colour.w, colour.h]);
    let lit = 0, off = 0;
    for (let i = 0; i < colour.w * colour.h; i++) {
      const m = Math.max(mask.px[i * 4]!, mask.px[i * 4 + 1]!, mask.px[i * 4 + 2]!);
      if (m <= 40) continue;
      lit++;
      if (colour.px[i * 4 + 3]! < 16) off++;
    }
    expect(lit).toBeGreaterThan(0);
    expect(off / lit, `${char} ${view}: ${off} of ${lit} mask px off the body`).toBeLessThan(0.02);
  }, 60000);
});
