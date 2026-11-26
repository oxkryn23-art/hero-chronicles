/**
 * A UNIFORM DECLARED IN RAMP_GLSL MUST BE SET BY EVERY RENDERER THAT USES IT.
 *
 * RAMP_GLSL is shared source: the Phaser pipeline (rampPipeline.js, the
 * battle) and the Three material patch (threeRamp.ts, Sprite Lab and the
 * Variants tab) both paste it in and both supply its uniforms themselves.
 * GLSL does not complain about a uniform nobody writes — it is silently 0 —
 * so a renderer that forgets one produces a picture, just the wrong one, and
 * the shader source looks correct in every file you open.
 *
 * WHAT HAPPENED. cf9dd5d (2026-09-20, "Let a variant stop partway through the
 * costume") added `uniform float uLevel` and the gate that ends the function:
 *
 *     w *= step(step_, uLevel);
 *
 * rampPipeline.js set it. threeRamp.ts did not. `step(step_, 0.0)` is 1 only
 * when step_ <= 0, and rampStepOf never returns less than 1, so w collapsed to
 * zero on every pixel: for one day Sprite Lab AND the Variants tab drew every
 * elemental variant with no recolour at all — not "at the wrong level", not
 * "without its mask", simply untouched. Nothing failed, nothing logged, and
 * the open TODO for it said the lab "ignores level and draws every one at 6",
 * which was written by reading the code rather than by looking at a render.
 *
 * So this test is not about `uLevel`. It is about the CLASS: read the uniform
 * names out of RAMP_GLSL itself and require both renderers to write all of
 * them. Add a tenth uniform tomorrow and whichever renderer forgets it fails
 * here instead of shipping a quietly wrong picture.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RAMP_GLSL } from "./elementRamp";

const read = (...p: string[]) => readFileSync(resolve(process.cwd(), "src", "lib", "combat", ...p), "utf8");

/**
 * The uniforms RAMP_GLSL declares FOR ITSELF, read from the shipped string.
 *
 * Deliberately not a list typed here: a list would have to be remembered, and
 * remembering is the thing that failed. `uMask`, `uHasMask` and the samplers
 * are NOT in here — each renderer declares those in its own prefix, because
 * how a mask reaches the shader is the one part that genuinely differs
 * (Phaser binds a texture unit, Three hands over a THREE.Texture).
 */
const DECLARED = [...new Set(
  [...RAMP_GLSL.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]!),
)].sort();

describe("RAMP_GLSL's own uniforms", () => {
  it("really declares some, and they are the ramp's own", () => {
    // The premise. A regex that matched nothing would make every test below
    // pass over an empty list.
    expect(DECLARED.length, "RAMP_GLSL declares no uniforms — the regex is wrong").toBeGreaterThanOrEqual(8);
    expect(DECLARED).toContain("uLevel");
    expect(DECLARED).toContain("uFloor");
    expect(DECLARED).toContain("uStop0");
    // and NOT the per-renderer ones, which each renderer declares itself
    expect(DECLARED, "uHasMask belongs to each renderer's own prefix").not.toContain("uHasMask");
  });

  it("the Phaser pipeline sets every one of them", () => {
    const src = read("rampPipeline.js");
    // set1f/set2f/set3fv/... — the name is what matters, not which setter.
    const missing = DECLARED.filter((u) => !new RegExp(`set\\w+\\(\\s*["'\`]${u}["'\`]`).test(src));
    expect(missing, `rampPipeline.js never writes: ${missing.join(", ")}`).toEqual([]);
  });

  it("the Three material patch sets every one of them", () => {
    // This is the one that was false for a day.
    const src = read("threeRamp.ts");
    const missing = DECLARED.filter((u) => !new RegExp(`shader\\.uniforms\\.${u}\\s*=`).test(src));
    expect(missing, `threeRamp.ts never writes: ${missing.join(", ")} — GLSL leaves those at 0`).toEqual([]);
  });

  it("both renderers read the step out of the mask the same way", () => {
    // The uniform being SET is half of it; the other half is that the masked
    // branch actually computes a step rather than handing over the constant.
    // A threeRamp that set uLevel and still called the two-argument overload
    // would pass the test above and draw every variant at the last step.
    const three = read("threeRamp.ts");
    const phaser = read("rampPipeline.js");
    for (const [name, src] of [["threeRamp.ts", three], ["rampPipeline.js", phaser]] as const) {
      expect(src, `${name} does not derive a step from the mask's green`).toMatch(/rampStepOf\(\s*\w+\.g\s*\)/);
      expect(src, `${name} does not fall back to the last step without a mask`).toContain("RAMP_LEVEL_LAST");
    }
  });
});
