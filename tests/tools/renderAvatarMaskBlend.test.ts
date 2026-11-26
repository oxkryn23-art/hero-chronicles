/**
 * Where a head avatar's MASK is painted, when that is not the file its colour
 * comes from.
 *
 * WHAT WENT WRONG. A config can name a `mask_blend` beside its `base_blend`:
 * the file the designer painted `skin` and `elem_step` in. render_character.py
 * reads it for the sprite sheets. render_avatar.py did not, so dagerna's head
 * mask came out of dagernaNew.blend - no `elem_step` anywhere - and no element
 * recoloured her. Nothing failed: an unpainted character is a legal character.
 *
 * WHAT IT DOES NOW. The colour is still rendered from `base_blend`. Before the
 * mask pass, the two paint attributes are read out of `mask_blend` onto the
 * meshes of the scene that was just rendered, guarded per mesh by vertex count
 * and a sha1 over every coordinate. A config without `mask_blend` takes none
 * of that path.
 *
 * WHY THIS READS SOURCE. It runs inside Blender, which `npm test` does not. It
 * was verified there: flena and mesna (no `mask_blend`) render masks
 * byte-identical to the installed ones, and dagerna's mask through this path is
 * byte-identical to the one made by copying the attributes across by hand
 * (colour: 2 px differ by 1, EEVEE's noise). This file guards the shape that
 * made both true.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SRC = readFileSync(resolve(process.cwd(), "tools/blender/render_avatar.py"), "utf8");

/** The body of `read_mask_paint`, up to the next top-level statement. */
const FN = (() => {
  const at = SRC.indexOf("def read_mask_paint(");
  expect(at, "read_mask_paint is gone from render_avatar.py").toBeGreaterThan(-1);
  const rest = SRC.slice(at);
  const end = rest.search(/\n(?=\S)/);
  return end > 0 ? rest.slice(0, end) : rest;
})();

describe("render_avatar.py reads the config's mask_blend", () => {
  it("takes it from the config, empty when the config has none", () => {
    expect(SRC).toMatch(/MASK_BLEND = cfg\.get\("mask_blend"\) or ""/);
  });

  it("reads the paint only when the config names one, and only for a mask", () => {
    // The whole of "no mask_blend = unchanged byte for byte": without the key,
    // nothing below runs.
    expect(SRC).toMatch(/if MASK_OUT:\s*\n\s*if MASK_BLEND:\s*\n\s*read_mask_paint\(MASK_BLEND\)/);
    expect(SRC.match(/read_mask_paint\(MASK_BLEND\)/g)).toHaveLength(1);
  });

  it("after the colour render and before the mask pass", () => {
    // Before the colour render it would be harmless today, and a material that
    // reads a colour attribute would make it not harmless; after the mask pass
    // it would do nothing at all.
    const call = SRC.indexOf("read_mask_paint(MASK_BLEND)");
    const colour = SRC.search(/scn\.render\.filepath = OUT_PNG\s*\n\s*bpy\.ops\.render\.render\(write_still=True\)/);
    const mask = SRC.indexOf("mask_mode.enter_mask_mode(");
    expect(colour).toBeGreaterThan(-1);
    expect(call).toBeGreaterThan(colour);
    expect(call).toBeLessThan(mask);
  });

  it("never opens it - the colour stays base_blend's", () => {
    expect(SRC.match(/open_mainfile\(/g)).toHaveLength(1);
    expect(SRC).toMatch(/open_mainfile\(filepath=cfg\["base_blend"\]\)/);
  });
});

describe("read_mask_paint takes the paint and nothing else", () => {
  it("copies exactly `skin` and `elem_step`", () => {
    expect(FN).toMatch(/for attr in \("skin", "elem_step"\):/);
  });

  it("stops on a different mesh rather than painting it", () => {
    // A per-vertex attribute on a different vertex order does not look broken;
    // it looks like a face painted onto a leg.
    expect(FN).toMatch(/if len\(smesh\.vertices\) != len\(tmesh\.vertices\):\s*\n\s*raise SystemExit\(f"STOP/);
    expect(FN).toMatch(/if co_sha\(smesh\) != co_sha\(tmesh\):\s*\n\s*raise SystemExit\(f"STOP/);
    expect(FN).toMatch(/struct\.pack\("<3f", \*v\.co\)/);
  });

  it("stops when the file holds no paint for this render, and when it is missing", () => {
    expect(FN).toMatch(/if not moved:\s*\n\s*raise SystemExit\(f"STOP/);
    expect(FN).toMatch(/if not os\.path\.exists\(path\):\s*\n\s*raise SystemExit\(f"STOP/);
  });

  it("pairs objects by the names read BEFORE the append, as strings", () => {
    // Blender fills `dst.objects` in place when the `with` block exits. Handing
    // it the same list the names were kept in turned every name into an Object
    // and the pairing into a KeyError - on the first real run.
    expect(FN).toMatch(/names = \[str\(n\) for n in src\.objects\]/);
    expect(FN).toMatch(/dst\.objects = list\(names\)/);
    expect(FN).not.toMatch(/dst\.objects = names\b/);
  });

  it("paints the scene's own object, not the appended copy", () => {
    expect(FN).toMatch(/tob not in before/);
  });

  it("removes what it appended, even when it stops", () => {
    // Left behind, the appended copies are meshes in the mask pass: a second
    // body drawn over the first.
    expect(FN).toMatch(/finally:\s*\n\s*for o in set\(bpy\.data\.objects\) - before:\s*\n\s*bpy\.data\.objects\.remove/);
    expect(FN).toMatch(/for m in set\(bpy\.data\.meshes\) - before_me:\s*\n\s*bpy\.data\.meshes\.remove/);
  });

  it("says what it moved, and the report records the file", () => {
    expect(FN).toContain('print(f"AVATAR::mask_blend::');
    expect(SRC).toMatch(/"mask_blend": MASK_BLEND or None/);
  });
});
