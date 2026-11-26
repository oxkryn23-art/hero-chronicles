/**
 * `--colour-edit`: a hand-marked retouch of the head avatar's COLOUR render.
 *
 * WHY IT EXISTS. Some of what is wrong on a head is in the render itself -
 * measured on dagerna, a streak baked into the texture at her nose, creases in
 * the mesh across her chin - and the mask only decides what is recoloured. The
 * developer marks the pixels; tools/blender/colour_edit.py recomputes them from
 * the skin around them.
 *
 * WHY THE MATHS IS RUN RATHER THAN RESTATED. colour_edit.py needs no bpy, so
 * its selftest proves the claims on a synthetic face: the plate goes, its edge
 * goes, the brush colour is not used, the grain comes back, a lip beside the
 * mark does not bleed in, and everything else comes back byte for byte.
 *
 * THE SECOND HALF guards the wiring in render_avatar.py: absent is today, the
 * frame check is the mask overlay's, and a named file that is missing stops.
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const REPO = process.cwd();
const SRC = readFileSync(resolve(REPO, "tools/blender/render_avatar.py"), "utf8");
const run = () => execFileSync("python", ["tools/blender/colour_edit_selftest.py"], { cwd: REPO, encoding: "utf8" });

describe("colour_edit.py does what it says", () => {
  it("passes its own selftest, every case", () => {
    const out = run();
    expect(out, out).toContain("all cases passed");
    expect(out).not.toContain("FAIL");
    // the cases really ran - a selftest that skipped them would print the same last line
    expect((out.match(/^ {2}ok {4}/gm) ?? []).length).toBeGreaterThanOrEqual(9);
    expect(out).toContain("an empty layer changes nothing, byte for byte");
    expect(out).toContain("the brush colour is ignored");
    expect(out).toContain("a non-skin neighbour is not averaged in");
  });
});

describe("render_avatar.py wires it in, and only when there is a layer", () => {
  it("imports it and calls it", () => {
    expect(SRC).toMatch(/import colour_edit as _colour_edit/);
    expect(SRC).toMatch(/_colour_edit\.apply\(_col, _edt, _skin\)/);
  });

  it("does nothing at all without a layer", () => {
    // the whole block sits under the existence check, so no file = no read, no write
    expect(SRC).toMatch(/\nif os\.path\.exists\(_cedit\):\s*\n/);
    const block = SRC.slice(SRC.indexOf("\nif os.path.exists(_cedit):"));
    expect(block.indexOf("_colour_edit.apply(")).toBeGreaterThan(0);
    expect(block.indexOf("_ci.save()")).toBeGreaterThan(0);
  });

  it("stops on a named layer that is not there", () => {
    expect(SRC).toMatch(/if COLOUR_EDIT and not os\.path\.exists\(COLOUR_EDIT\):\s*\n\s*raise SystemExit/);
  });

  it("checks the frame against the same source pair as the mask overlay", () => {
    // One function names the pair for both checks - mask_edits/<id>_source/ by
    // default, --frame-source's folder when given - so the two cannot drift
    // apart (tests/tools/renderAvatarFrameSource.test.ts holds the function).
    expect(SRC).toMatch(/_src, _src_label = frame_source_mask\(_hero\)/);
    expect(SRC).toMatch(/_source_mask, _source_label = frame_source_mask\(_hero\)/);
    expect(SRC).toMatch(/_mask_shift\.check\(\s*_msk, _ref, _src_label, tolerance=MASK_EDIT_TOLERANCE\)/);
    expect(SRC).toMatch(/needs the mask pass \(--mask\)/);
  });

  it("learns from skin only, read off the rendered mask", () => {
    expect(SRC).toMatch(/_skin = \(_msk\[\.\.\., 0\] > 127\) & \(_msk\[\.\.\., 3\] > 0\)/);
  });
});
