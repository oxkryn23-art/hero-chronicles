/**
 * The guard that says an overlay belongs to a different render.
 *
 * WHAT WENT WRONG WITHOUT IT. A hand-painted overlay is pixels over one
 * camera. flena's drawings were made over a render taken at
 * `--cam-height -0.035`; re-rendering at the otherwise identical
 * `--cam-height 0` moved the face 18 px down, and her two iris circles came
 * out on the brow. `render_avatar.py` applied the overlay, printed "laid over
 * 1330 pixels", and was telling the truth. Every colour was legal, every pixel
 * was inside the square, and nothing could have failed.
 *
 * WHY THE MATHS IS RUN RATHER THAN RESTATED. The offset is computed by
 * `tools/blender/mask_shift.py`, which needs no bpy precisely so it can be
 * proven here. This runs its selftest -- the same arrangement
 * `packMasks.test.ts` uses for `pack_masks_selftest.py` -- so the thing under
 * test is the code the renderer imports, not a transcription of it.
 *
 * THE SECOND HALF is about the recorded pairs on disk, which are what the
 * guard measures against: a `<id>_source/` that has drifted from the overlay
 * beside it is the failure coming back by another route.
 */
import { describe, it, expect } from "vitest";
import { HAS_MASK_EDITS } from "../pipelineSources";
import { execFileSync } from "node:child_process";
import { readdirSync, existsSync, statSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";

const REPO = process.cwd();
const EDITS = resolve(REPO, "tools/blender/mask_edits");

function python(script: string): string {
  // `python` rather than a venv: this is the same interpreter the Blender
  // tools are driven with on this machine, and the selftest imports only
  // numpy, which they all need anyway.
  return execFileSync("python", [script], { cwd: REPO, encoding: "utf8" });
}

describe("mask_shift finds the offset it claims to", () => {
  it.skipIf(!HAS_MASK_EDITS)("passes its own selftest, every case", () => {
    const out = python("tools/blender/mask_shift_selftest.py");
    expect(out, out).toContain("all cases passed");
    // ...and the cases really ran. A selftest that skipped everything would
    // print the same last line.
    expect(out).toContain("the real failure: the face 18 px lower");
    expect(out).toContain("a 18 px shift stops");
    expect((out.match(/^ {2}ok {4}/gm) ?? []).length).toBeGreaterThanOrEqual(10);
    expect(out).not.toContain("FAIL");
  });

  it("demonstrates that the silhouette cannot see the failure", () => {
    // This is the reason the guard reads the skin channel. If the fixture ever
    // stops being a case where the outline is unchanged, the selftest is no
    // longer showing what it says it shows.
    const out = python("tools/blender/mask_shift_selftest.py");
    expect(out).toMatch(/alpha silhouette is identical: True \(IoU 1\.0000\)/);
  });

  it("is wired into the renderer, not just present", () => {
    // An import nobody calls is the shape this failure took the first time:
    // the check existed in a comment and in nobody's code path.
    const src = readFileSync(resolve(REPO, "tools/blender/render_avatar.py"), "utf8");
    expect(src).toContain("import mask_shift");
    expect(src).toMatch(/_mask_shift\.check\(/);
    // and it measures against the recorded pair, by the convention below
    expect(src).toContain("_source");
    expect(src).toContain("MASK_EDIT_TOLERANCE");
  });
});

describe.skipIf(!HAS_MASK_EDITS)("every overlay has the pair it was drawn against", () => {
  const overlays = existsSync(EDITS)
    ? readdirSync(EDITS).filter((f) => f.endsWith("_mask_edit.png"))
    : [];

  it("there is at least one overlay to check", () => {
    // Otherwise the loop below asserts nothing, quietly, forever.
    expect(overlays.length, `no *_mask_edit.png in ${EDITS}`).toBeGreaterThan(0);
  });

  for (const f of overlays) {
    const hero = f.slice(0, -"_mask_edit.png".length);
    it(`${hero} has a ${hero}_source/ to check itself against`, () => {
      // Without the pair the guard cannot run at all, and an overlay with no
      // recorded frame is exactly the state that let the 18 px through.
      const dir = join(EDITS, `${hero}_source`);
      expect(existsSync(dir), `${dir} is missing`).toBe(true);
      for (const part of ["render.png", "mask.png", "overlay_blank.png"]) {
        const p = join(dir, part);
        expect(existsSync(p), `${p} is missing`).toBe(true);
        expect(statSync(p).size, `${p} is empty`).toBeGreaterThan(0);
      }
    });
  }
});
