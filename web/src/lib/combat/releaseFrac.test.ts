import { describe, expect, it } from "vitest";
import { ELEMENTAL_VARIANTS } from "../../../../src/game/variants";
import { artIdOf } from "../heroAnims";
import { RELEASE_FRAC_BY_ID, RELEASE_FRAC_DEFAULT, releaseFracFor } from "./releaseFrac";

describe("releaseFracFor", () => {
  it("an elemental variant releases on its base's frame, not on the default", () => {
    // embergern ("Dagfira") plays dagerna's sheets: dagerna's measured 0.65.
    expect(artIdOf("embergern")).toBe("dagerna");
    expect(releaseFracFor("embergern")).toBe(0.65);
  });

  it("every variant of a measured character gets that character's value", () => {
    const measured = ELEMENTAL_VARIANTS.filter((v) => v.base in RELEASE_FRAC_BY_ID);
    expect(measured.length).toBeGreaterThan(0);
    for (const v of measured) expect(releaseFracFor(v.id), v.id).toBe(RELEASE_FRAC_BY_ID[v.base]);
  });

  it("a measured character keeps its own row; anyone else gets the default", () => {
    expect(releaseFracFor("flena")).toBe(0.85);
    expect(releaseFracFor("mesna")).toBe(RELEASE_FRAC_DEFAULT);
  });
});
