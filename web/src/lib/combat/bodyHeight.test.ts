/**
 * EVERY CHARACTER IS DRAWN THE SAME HEIGHT, AND EVERY NAME FINDS ITS ART.
 *
 * Two bugs, one table. `heightFrac` was per character and recorded how much of
 * the old 170x204 HeroArt box each character's old STATIC PNG filled — nothing
 * to do with the sheet the battle draws. That gave a 2.26x spread in drawn
 * body height across characters the pipeline had already normalised to one
 * size. And `offsetOf` mapped display name to id with `name.toLowerCase()`,
 * which is not an id for the one character whose name has a space.
 *
 * What is asserted is ORIGIN, not value:
 *
 *   - the height test runs the REAL positionFor() — the one function the
 *     battle sizes every sprite with — over the REAL manifest for every
 *     sheeted character, and compares what comes out. Reading the constant
 *     back would pass against a per-character table that happened to hold the
 *     same number, which is the state being fixed. It also proves the premise
 *     the single constant rests on: that `charFrac x frameHeight` is already
 *     uniform, because positionFor divides by exactly that product.
 *   - the name test walks the display names in the REAL config, not a list
 *     typed here, so a character added later is covered without an edit.
 */
import { describe, expect, it } from "vitest";
import { BOX_H, positionFor } from "./spriteLayout";
import { BODY_HEIGHT_FRAC, HERO_TARGET_PX, idOfDisplayName, offsetOf } from "./contentOffset";
import { HERO_SHEETS, charFracOf, defaultViewFor, hasSheet, specOf } from "../heroAnims";
import { DEFAULT_CONFIG } from "../../../../src/game/config";

const SHEETED = Object.keys(HERO_SHEETS).sort();
const nameOf = (id: string) => (DEFAULT_CONFIG.heroes as Record<string, { name?: string }>)[id]?.name ?? id;
/** Only the ones the game can actually field — a name in the config. */
const FIELDABLE = SHEETED.filter((id) => (DEFAULT_CONFIG.heroes as Record<string, unknown>)[id]);

describe("there is something to test", () => {
  it("has sheeted characters, and most of them are in the config", () => {
    expect(SHEETED.length).toBeGreaterThan(20);
    expect(FIELDABLE.length).toBeGreaterThan(10);
  });
});

describe("the premise: the sheet already says one height", () => {
  it("charFrac x frameHeight is HERO_TARGET_PX for every character", () => {
    // The packer scales each character so its standing idle height lands on
    // 310px (tools/repack_sheets.py). positionFor divides by this exact
    // product, so if it were NOT uniform a single constant could not work.
    const off: string[] = [];
    for (const id of SHEETED) {
      const spec = specOf(id, "idle");
      if (!spec) continue;
      const view = defaultViewFor(id, "enemy");
      const product = (charFracOf(id, view) || 1) * (spec as { frameHeight: number }).frameHeight;
      // 4dp rounding on charFrac, and per-view measurement, give a few px
      if (Math.abs(product - HERO_TARGET_PX) > 25) off.push(`${id}: ${product.toFixed(1)}`);
    }
    expect(off).toEqual([]);
  });
});

describe("what positionFor actually draws", () => {
  // bodyH = displayHeight x charFrac, which is what the aura, the spell VFX
  // (k = bodyH / FIG_H_REF) and the HP bar all hang off.
  const bodyHeightOf = (id: string, side: "ally" | "enemy", scale = 1) => {
    const spec = specOf(id, "idle");
    if (!spec) return null;
    const view = defaultViewFor(id, side);
    const cf = charFracOf(id, view) || 1;
    const frameHeight = (spec as { frameHeight: number }).frameHeight;
    const u = { leftPct: 50, topPct: 50, scale, official: false, ...offsetOf(nameOf(id), side) };
    const { scale: spriteScale } = positionFor(u, frameHeight, cf, 1000, 600);
    return frameHeight * spriteScale * cf; // displayHeight x charFrac
  };

  it("is the same height for every sheeted character", () => {
    const heights = new Map<string, number>();
    for (const id of SHEETED) {
      const h = bodyHeightOf(id, "enemy");
      if (h !== null) heights.set(id, h);
    }
    expect(heights.size).toBeGreaterThan(20);
    const values = [...heights.values()];
    const min = Math.min(...values);
    const max = Math.max(...values);
    const worst = [...heights.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    // Rounding only: charFrac is stored to 4dp, so the product wobbles by a
    // fraction of a pixel. Anything real shows up as whole pixels.
    expect(max - min, `spread across ${values.length}: ${worst.map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", ")}`).toBeLessThan(1);
  });

  it("and that height is the constant times the box", () => {
    const h = bodyHeightOf("skeleton", "enemy");
    expect(h).toBeCloseTo(BODY_HEIGHT_FRAC * BOX_H, 6);
  });

  it("scales with the slot, and with nothing else", () => {
    const at = (scale: number) => bodyHeightOf("skeleton", "enemy", scale)!;
    expect(at(0.9) / at(1)).toBeCloseTo(0.9, 10);
    expect(at(1.2) / at(1)).toBeCloseTo(1.2, 10);
  });

  it("gives an ally and an enemy of the SAME character the same body", () => {
    // The two differ only by view; neither may carry a size of its own.
    for (const id of SHEETED) {
      const a = bodyHeightOf(id, "ally");
      const e = bodyHeightOf(id, "enemy");
      if (a === null || e === null) continue;
      expect(Math.abs(a - e), id).toBeLessThan(1);
    }
  });
});

describe("every display name finds its art", () => {
  it("resolves to an id that has a sheet", () => {
    const broken: string[] = [];
    for (const id of FIELDABLE) {
      const name = nameOf(id);
      const resolved = idOfDisplayName(name);
      if (!hasSheet(resolved)) broken.push(`"${name}" -> "${resolved}" (id is "${id}")`);
    }
    expect(broken).toEqual([]);
  });

  it("round-trips back to the id itself", () => {
    // Stronger than hasSheet: the id it finds must be the character's OWN.
    const wrong: string[] = [];
    for (const id of FIELDABLE) {
      const resolved = idOfDisplayName(nameOf(id));
      if (resolved !== id) wrong.push(`"${nameOf(id)}" -> "${resolved}", expected "${id}"`);
    }
    expect(wrong).toEqual([]);
  });

  it("handles the shapes a display name comes in", () => {
    expect(idOfDisplayName("Grave Digger")).toBe("gravedigger");
    expect(idOfDisplayName("Skeleton")).toBe("skeleton");
    expect(idOfDisplayName("Death-Knight")).toBe("deathknight");
    expect(idOfDisplayName("O'Hara")).toBe("ohara");
  });

  it("and the battle asks the same question the offsets do", () => {
    // spriteUnits drops a unit whose id has no sheet, so these two disagreeing
    // is how a character becomes invisible rather than merely mis-placed.
    const battle = readFileSyncSafe("Battle.svelte");
    expect(battle).toContain("const idOf = idOfDisplayName;");
    expect(battle).not.toMatch(/const idOf = \(name: string\) => name\.toLowerCase\(\)/);
  });
});

function readFileSyncSafe(rel: string): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { readFileSync } = require("node:fs") as typeof import("node:fs");
  const { resolve } = require("node:path") as typeof import("node:path");
  return readFileSync(resolve(process.cwd(), "src", "lib", rel), "utf8");
}
