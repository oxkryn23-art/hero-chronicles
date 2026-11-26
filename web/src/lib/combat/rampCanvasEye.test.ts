/**
 * The avatar binding's OWN uniforms, and the one that darkens an iris.
 *
 * WHY A SECOND FILE beside rampUniforms.test.ts. That one reads the uniforms
 * out of RAMP_GLSL and requires the two scene renderers to write them, and it
 * deliberately ignores each renderer's own prefix — how a mask reaches the
 * shader genuinely differs between Phaser and Three. `uEyeDark` lives in
 * rampCanvas's prefix on purpose (an iris is only ever bigger than a pixel on
 * a face, so the battle has no use for it), which puts it in exactly the gap
 * that test leaves open. The failure it would have is the same one: GLSL
 * leaves an unwritten uniform at 0, and uEyeDark at 0 multiplies every step-2
 * pixel by nothing and paints both eyes black.
 *
 * THE IDENTITY IS NOT ASSERTED HERE, because a string cannot show a picture.
 * It was measured instead: squares painted before this parameter existed and
 * squares painted with it left out came out byte for byte the same, max
 * |dRGBA| 0 across five head/element combinations. What this file guards is
 * that the default STAYS the identity and the uniform stays wired.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RAMP_GLSL } from "./elementRamp";
import { EYE_DARK_OFF } from "./rampCanvas";

const SRC = readFileSync(resolve(process.cwd(), "src/lib/combat/rampCanvas.ts"), "utf8");
const AURA = readFileSync(resolve(process.cwd(), "src/lib/heroAvatarAura.ts"), "utf8");

/** Every `uniform <type> <name>;` in the file, minus the ones RAMP_GLSL owns. */
const shared = new Set([...RAMP_GLSL.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]!));
const own = [...new Set([...SRC.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]!))]
  .filter((u) => !shared.has(u));

describe("rampCanvas writes the uniforms it declares for itself", () => {
  it("declares some of its own, and they are not RAMP_GLSL's", () => {
    // The premise, so nothing below passes over an empty list.
    expect(own, "rampCanvas declares no uniforms of its own — the regex is wrong").not.toEqual([]);
    expect(own).toContain("uEyeDark");
    expect(own).toContain("uHead");
    expect(own).not.toContain("uLevel");
  });

  it("sets every one of them", () => {
    // The samplers go through uniform1i with the unit number; the rest through
    // uniform1f/2f/3fv. Either way the NAME has to appear in a getUniformLocation.
    const missing = own.filter((u) => !new RegExp(`u\\(\\s*["'\`]${u}["'\`]|getUniformLocation\\([^)]*["'\`]${u}["'\`]`).test(SRC));
    expect(missing, `rampCanvas.ts never writes: ${missing.join(", ")} — GLSL leaves those at 0`).toEqual([]);
  });
});

describe("the eye darkening defaults to doing nothing", () => {
  it("EYE_DARK_OFF is exactly one", () => {
    // Not "about one". `src.rgb * 1.0` is exact in floating point and that is
    // the whole claim: a caller who leaves it out gets the pixel it drew
    // before this existed. 0.999 would be a different picture on every avatar
    // in the game, and nothing would say so.
    expect(EYE_DARK_OFF).toBe(1);
  });

  it("is the default of the parameter, not just a constant sitting there", () => {
    expect(SRC).toMatch(/eyeDark:\s*number\s*=\s*EYE_DARK_OFF/);
  });

  it("the avatar painter passes it through, and falls back to the identity", () => {
    // A painter that dropped the field would make the whole parameter
    // unreachable from the UI while every test here still passed.
    expect(AURA).toMatch(/eyeDark\?:\s*number/);
    expect(AURA).toMatch(/o\.eyeDark\s*\?\?\s*EYE_DARK_OFF/);
  });
});

describe("it darkens step 2 and nothing else", () => {
  it("selects a BAND around step 2, not an equality on a float", () => {
    // `step_ == 2.0` is an equality on a value that came out of a texture and
    // a floor(); the band is what rampStepOf's own rounding already assumes.
    // A `step(1.5, step_)` on its own would take every step from 2 upward with
    // it — the costume, the trims, and step 6, which is most of the figure.
    expect(SRC).toMatch(/step\(1\.5,\s*step_\)\s*\*\s*step\(step_,\s*2\.5\)/);
  });

  it("scales what goes INTO the ramp, not what comes out", () => {
    // Multiplying the finished colour darkens towards black and takes the
    // saturation with it; multiplying the input moves the pixel to a darker
    // stop of the same palette and leaves `sat` — (max-min)/max — untouched,
    // because that is invariant under a uniform scale.
    expect(SRC).toMatch(/src\.rgb\s*\*\s*mix\(1\.0,\s*uEyeDark,\s*eye\)/);
    expect(SRC).toMatch(/applyElementRamp\(lit,/);
  });

  it("leaves RAMP_GLSL alone, so the battle cannot be reached from here", () => {
    // The whole reason it lives in this binding. A uniform added to the shared
    // chunk is one the Phaser and Three renderers must also write, and neither
    // has any use for it.
    expect(RAMP_GLSL).not.toContain("uEyeDark");
  });
});
