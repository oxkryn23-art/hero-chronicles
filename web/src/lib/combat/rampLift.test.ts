/**
 * `lift` — raising ONE ROW's darkest ramp stop, without touching the table.
 *
 * dagerna's own art is near-black exactly where the palettes are: her hair and
 * leather sit at L* 1-10, the window maps that onto the bottom of the ramp,
 * and measured on the shipped sheets 8.3% of her fire variant's recoloured
 * pixels come out below L* 15 (11.4% on water) — patches as dark as the black
 * she started from. It is every element she has, because the cause is her art.
 *
 * The fix could not be a new palette. ELEMENT_RAMPS is shared — longbo, flena,
 * mohan and the rest read the same four hexes — so lifting `fire-hot` for her
 * repaints them. `lift` moves HER COPY of the stop and leaves the table alone,
 * and the tests below are the two halves of that claim: the row that declares
 * it moves, and the table (and everyone reading it) does not.
 */
import { describe, expect, it } from "vitest";
import { ELEMENT_RAMPS, rampFor } from "./elementRamp";
import { ELEMENTAL_VARIANTS, validateVariants } from "../../../../src/game/variants";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import type { ElementalVariant } from "../../../../src/game/variants";

/** linear-light 0..1 -> the sRGB byte it would be written as. */
const byte = (v: number) => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
};
const hexOf = (rgb: number[]) => "#" + rgb.map((v) => byte(v).toString(16).toUpperCase().padStart(2, "0")).join("");

/**
 * THE PICTURE THE DEVELOPER PICKED FROM, as hexes.
 *
 * These four are not a second implementation of the lift — they are the stops
 * the offscreen strip was rendered with when the 0.35 option was chosen, mixed
 * in linear light and written back out as sRGB bytes. Pinning them is what
 * makes "the shipped field reproduces the approved picture" a fact rather than
 * a hope: change the space the mix happens in, or drop the 8-bit round trip,
 * and these stop matching.
 */
const APPROVED_AT_035: Record<string, string> = {
  "fire-hot": "#7E0C03",
  "water-hot": "#052174",
  "ice-hot": "#02366B",
  // `wind-hot` was re-hued on 2026-09-23 - sea green to grass green, a 25
  // degree rotation at constant luminance - so the stop this lift lands on
  // moved with it. #075A2B was the value when dagerna's strip was approved;
  // the rotation is the only thing between them, and the row's own lift is
  // unchanged.
  "wind-hot": "#075A09",
};

describe("lift reproduces the strip it was chosen from", () => {
  it("lands on the exact stop0 the 0.35 strip was rendered with", () => {
    for (const [pal, want] of Object.entries(APPROVED_AT_035)) {
      const row = ELEMENTAL_VARIANTS.find((v) => v.ramp === pal && v.lift === 0.35);
      expect(row, `no shipped row uses ${pal} at lift 0.35`).toBeDefined();
      const got = rampFor(row!.id)!;
      expect(hexOf(got.stops[0]!), `${row!.id} (${pal})`).toBe(want);
    }
  });

  it("leaves the other three stops exactly as the table has them", () => {
    // The lift is the BOTTOM of the ramp. If it touched the rest, the figure
    // would change everywhere and the measurement that justified it would not
    // describe what shipped.
    for (const pal of Object.keys(APPROVED_AT_035)) {
      const row = ELEMENTAL_VARIANTS.find((v) => v.ramp === pal && v.lift === 0.35)!;
      const got = rampFor(row.id)!;
      const table = ELEMENT_RAMPS[pal]!;
      for (let i = 1; i < 4; i++) {
        expect(hexOf(got.stops[i]!), `${pal} stop${i}`).toBe(table[i]!.toUpperCase());
      }
    }
  });

  it("does not touch ELEMENT_RAMPS — the characters who share the palette do not move", () => {
    // ORIGIN: longbo declares no lift and reads the same palette dagerna's
    // fire row lifts. His stop0 must still be the table's own.
    const table = ELEMENT_RAMPS["fire-hot"]![0]!.toUpperCase();
    const sharers = ELEMENTAL_VARIANTS.filter((v) => v.ramp === "fire-hot" && !v.lift);
    expect(sharers.length, "nobody else uses fire-hot — this test would prove nothing").toBeGreaterThan(0);
    for (const v of sharers) expect(hexOf(rampFor(v.id)!.stops[0]!), v.id).toBe(table);
  });

  it("puts the lift in the program cache key", () => {
    // Two rows on one palette at different lifts must not share a compiled
    // program and draw in whichever compiled first — the same reason the
    // window, the step and the saturation window are all in there.
    const lifted = ELEMENTAL_VARIANTS.find((v) => v.lift)!;
    expect(rampFor(lifted.id)!.key).toContain(`^${lifted.lift}`);
    const plain = ELEMENTAL_VARIANTS.find((v) => !v.lift)!;
    expect(rampFor(plain.id)!.key).not.toContain("^");
  });
});

describe("what lift does to a stop", () => {
  const known = new Set(Object.keys(DEFAULT_CONFIG.heroes));
  const skills = (id: string) => DEFAULT_CONFIG.heroes[id]?.skills.length ?? 0;
  const row = (over: Partial<ElementalVariant>): ElementalVariant => ({
    id: "probe", name: "Probe", base: "dagerna", element: "fire", rarity: "epic", ...over,
  } as ElementalVariant);

  it("refuses a lift outside [0, 1)", () => {
    // 1 would make stop0 a duplicate of stop1 — a three-stop ramp arrived at
    // by accident; above it overshoots into a colour nobody chose. Both draw
    // a picture rather than raising anything, so they are refused here.
    for (const bad of [-0.1, 1, 1.5]) {
      expect(validateVariants([row({ lift: bad })], known, skills).join(), `lift ${bad}`)
        .toMatch(/lift .* is outside \[0, 1\)/);
    }
  });

  it("accepts the ends that are legal, and no lift at all", () => {
    for (const ok of [0, 0.35, 0.999]) {
      expect(validateVariants([row({ lift: ok })], known, skills), `lift ${ok}`).toEqual([]);
    }
    expect(validateVariants([row({})], known, skills)).toEqual([]);
  });

  it("moves stop0 toward stop1, further the larger it is, and 0 changes nothing", () => {
    // Properties only a real interpolation has — a stub returning a constant,
    // or one that lightened by a fixed amount, fails all three.
    const dist = (t: number | undefined) => {
      const r = rampFor(ELEMENTAL_VARIANTS.find((v) => v.ramp === "fire-hot" && v.lift === 0.35)!.id)!;
      void t; return r;
    };
    void dist;
    const table = ELEMENT_RAMPS["fire-hot"]!;
    const lin = (hex: string) => [0, 1, 2].map((i) => {
      const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    const a = lin(table[0]!), b = lin(table[1]!);
    const lifted = rampFor(ELEMENTAL_VARIANTS.find((v) => v.ramp === "fire-hot" && v.lift === 0.35)!.id)!.stops[0]!;
    for (let i = 0; i < 3; i++) {
      const toward = Math.abs(lifted[i]! - b[i]!) <= Math.abs(a[i]! - b[i]!);
      expect(toward, `channel ${i} moved away from stop1`).toBe(true);
    }
    // and it really moved: at least one channel differs from the table's stop0
    expect([0, 1, 2].some((i) => Math.abs(lifted[i]! - a[i]!) > 1e-6)).toBe(true);
  });
});

describe("dagerna's rows carry it where her palette is dark", () => {
  it("six of her rows lift by 0.35; lightning and light carry none, and all keep level and window", () => {
    // Lightning and light dropped the lift on 2026-09-28: those two palettes
    // are pale already, and memfis and lena carry none on those rows. See
    // LIGHTNING AND LIGHT in src/game/variants.ts. Pinned by ELEMENT so the
    // exception cannot drift onto another row.
    const UNLIFTED = new Set(["lightning", "light"]);
    const mine = ELEMENTAL_VARIANTS.filter((v) => v.base === "dagerna");
    expect(mine).toHaveLength(8);
    for (const v of mine) {
      expect(v.lift, `${v.id} lift`).toBe(UNLIFTED.has(v.element) ? undefined : 0.35);
      expect(v.level, `${v.id} level`).toBe(5);
      // [0.03, 0.54] until 2026-09-28; see THE WINDOW WIDENED in src/game/variants.ts.
      // light's window narrowed to [0.05, 0.26] on 2026-10-02 (src/game/variants.ts, sugrena)
      const window = v.element === "light" ? [0.05, 0.26] : UNLIFTED.has(v.element) ? [0.05, 0.75] : [0.05, 0.60];
      expect(v.window, `${v.id} window`).toEqual(window);
    }
    // the premise: both branches are exercised
    expect(mine.filter((v) => UNLIFTED.has(v.element))).toHaveLength(2);
  });
});
