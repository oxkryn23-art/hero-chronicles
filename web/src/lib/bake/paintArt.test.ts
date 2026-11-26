/**
 * A hero's full body in its own colours. Checked: what is recoloured, from
 * which files, through which row - the one its AVATAR uses, so the body and
 * the head beside it read as one hero - and how ryass's ombre is laid on a
 * body.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { bodyRecolour as platformRecolour, plainBodyArt as plainPlatformArt, bodyOmbre, platformGlow } from "./paintArt";
import { ELEMENT_GLOW, BODY_GLOW_PX, PLATFORM_BODY_GLOW_PX, PLATFORM_BODY_GLOW_PASSES } from "../elementGlow";
import { FRONT_FIGURE, PLATFORM_BODY_PX } from "../heroArt";
import { rampFor } from "../combat/elementRamp";
import { avatarLookFor, AVATAR_OMBRE } from "../heroAvatarLook";

describe("platformRecolour", () => {
  it("a variant: its base's front and the mask from the same render, through the variant's row", () => {
    const r = platformRecolour("feekfire");
    expect(r).not.toBeNull();
    expect(r!.art).toMatch(/^\/heroes\/fronts\/feekin\.png\?v=\d+$/);
    expect(r!.mask).toMatch(/^\/heroes\/fronts\/feekin_mask\.png\?v=\d+$/);
    expect(r!.ramp).toEqual(rampFor("feekfire"));
  });

  it("hanca, mohan and ryass take their AVATAR's row, not the battle's", () => {
    for (const id of ["fanca", "emberhan", "emryass", "hanca"]) {
      const row = avatarLookFor(id).row;
      expect(row, `${id} has an avatar row`).not.toBeNull();
      expect(platformRecolour(id)!.ramp, id).toEqual(rampFor(id, row!));
      expect(platformRecolour(id)!.ramp, `${id} must differ from the battle`).not.toEqual(rampFor(id));
    }
  });

  it("a base nobody recolours stays as it is; a monster keeps its old art", () => {
    expect(platformRecolour("feekin")).toBeNull();
    expect(plainPlatformArt("feekin")).toMatch(/^\/heroes\/fronts\/feekin\.png\?v=\d+$/);
    expect(platformRecolour("skeleton")).toBeNull();
    expect(plainPlatformArt("skeleton")).toBe("/heroes/characters/skeleton.png");
  });
});

describe("bodyOmbre", () => {
  /** A mask with hair (step 1, not skin) on rows 100..299 and nothing else. */
  function hairMask(): ImageData {
    const w = 4, h = 400, data = new Uint8ClampedArray(w * h * 4);
    for (let y = 100; y < 300; y++) {
      const i = y * w * 4;
      data[i] = 0; data[i + 1] = 26; data[i + 2] = 0; data[i + 3] = 255; // #001A00, step 1
    }
    return { width: w, height: h, data, colorSpace: "srgb" } as ImageData;
  }

  it("runs ryass's tips down the HAIR's own span, from 30% of it to its end", () => {
    const o = bodyOmbre("emryass", hairMask(), 0, 400);
    expect(o).not.toBeNull();
    expect(o!.from).toBeCloseTo((100 + 0.3 * 199) / 400, 5);
    expect(o!.to).toBeCloseTo(299 / 400, 5);
    expect(o!.stops).toEqual(AVATAR_OMBRE.emryass!.stops);
  });

  it("is off for a hero whose avatar has no ombre", () => {
    expect(bodyOmbre("fanca", hairMask(), 0, 400)).toBeNull();
  });
});

describe("platformGlow - Heroes' body glow, baked for the platform at its own strength", () => {
  it("is the hero's OWN element's colour: four elements, four colours", () => {
    const want = { lena: "light", walyn: "water", feekfire: "fire", ryass: "ice" } as const;
    const got = Object.entries(want).map(([id, el]) => {
      const g = platformGlow(id)!;
      expect(g.color, id).toBe(ELEMENT_GLOW[el]);
      return g.color;
    });
    expect(new Set(got).size).toBe(4);
  });

  it("is PLATFORM_BODY_GLOW_PX on the platform: scaled up into the front by the body it is shown at", () => {
    const body = (FRONT_FIGURE.feet - FRONT_FIGURE.head) * FRONT_FIGURE.height;
    const g = platformGlow("grayet")!;
    expect(g.blur * PLATFORM_BODY_PX / body).toBeCloseTo(PLATFORM_BODY_GLOW_PX, 9);
    expect(g.passes).toBe(PLATFORM_BODY_GLOW_PASSES);
  });

  it("Heroes keeps its own number, and draws it", () => {
    const heroes = readFileSync(resolve(__dirname, "..", "equipment", "Heroes.svelte"), "utf8");
    expect(heroes).toContain("drop-shadow(0 0 ${BODY_GLOW_PX}px ${ELEMENT_GLOW[");
  });

  it("nothing for a hero the game does not know", () => {
    expect(platformGlow("nobody")).toBeNull();
  });
});
