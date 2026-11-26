/**
 * `--face-tex-blur`: the base-colour texture blurred on the faces inside the
 * face-mesh-smooth ball, for one render, in memory.
 *
 * WHY IT EXISTS. `--face-mesh-smooth` takes the blades of hair out of ryass's
 * cheek as SHAPE, and the texture still carries faint streaks along the same
 * blades - they show as soon as the cheek is flat. His approved head (the +25
 * view, "FIX 2") is the mesh smoothed AND the texture blurred at sigma 12. Until
 * this option existed the blur lived in a scratch script, so the approved
 * picture could not be rendered from the repo at all.
 *
 * WHAT THIS GUARDS. The option runs inside Blender, which `npm test` does not;
 * it was verified there (the approved render and its mask come out byte for
 * byte from render_avatar.py alone, 2026-09-30). This file keeps the shape that
 * made that true: absent runs no code, it cannot run without the ball, it never
 * writes the image or the .blend, and the sheets never see it.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SRC = readFileSync(resolve(process.cwd(), "tools/blender/render_avatar.py"), "utf8").replace(/\r\n/g, "\n");
const SHEETS = readFileSync(resolve(process.cwd(), "tools/blender/render_character.py"), "utf8");

describe("render_avatar.py --face-tex-blur", () => {
  it("is off unless the config or a flag turns it on", () => {
    expect(SRC).toMatch(/FACE_TEX_BLUR_ARG = opt\("--face-tex-blur", ""\)/);
    expect(SRC).toMatch(/else:\n\s*FACE_TEX_BLUR, FACE_TEX_MIN, FACE_TEX_FROM = 0\.0, 0\.15, None/);
  });

  it("comes from the character's config, and an explicit flag wins", () => {
    expect(SRC).toMatch(/_ftb = cfg\.get\("avatar_face_tex_blur"\) or \{\}/);
    expect(SRC).toMatch(/if FACE_TEX_BLUR_ARG != "":[\s\S]{0,260}"--face-tex-blur"\nelif _ftb:/);
  });

  it("refuses to run without the ball that says where", () => {
    expect(SRC).toMatch(/if FACE_TEX_BLUR and not FACE_MESH_SMOOTH:\n\s*raise SystemExit/);
  });

  it("does nothing at all when off: the texture is only ever rewritten under the switch", () => {
    const at = SRC.search(/\nif FACE_TEX_BLUR:\n/);
    const end = SRC.indexOf("scn.render.filepath = OUT_PNG\nbpy.ops.render.render(write_still=True)");
    expect(at).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(at);
    // the one place a TEXTURE's pixels are replaced from a blurred copy
    const writes = [...SRC.matchAll(/_img\.pixels = _px\.reshape\(-1\)\.tolist\(\)/g)].map((m) => m.index ?? -1);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toBeGreaterThan(at);
    expect(writes[0]).toBeLessThan(end);
  });

  it("weights a face by its distance from the ball's centre, on the posed and smoothed mesh", () => {
    const block = SRC.slice(SRC.search(/\nif FACE_TEX_BLUR:\n/));
    expect(block).toMatch(/_ob\.evaluated_get\(_dg\)\.to_mesh\(\)/);
    expect(block).toMatch(/max\(0\.0, 1 - \(\(_Hi @ \(_ob\.matrix_world @ _v\.co\)\) - _c\)\.length \/ _r\) \*\* 2/);
    expect(block).toMatch(/if max\(_ws\) < FACE_TEX_MIN:\n\s*continue/);
  });

  it("only touches the meshes the ball smoothed, and stops when it finds nothing to blur", () => {
    expect(SRC).toMatch(/and o\.name in face_mesh_report\["meshes"\]\]/);
    expect(SRC).toMatch(/if not face_tex_report\["images"\]:\n\s*raise SystemExit/);
    expect(SRC).toMatch(/has no image texture or no UV map to blur/);
  });

  it("happens right before the colour render, so the mask pass and the report see the same head", () => {
    const blur = SRC.search(/\nif FACE_TEX_BLUR:\n/);
    const smooth = SRC.indexOf('modifiers.new("AVATAR_FACE_MESH_SMOOTH"');
    const colour = SRC.indexOf("scn.render.filepath = OUT_PNG\nbpy.ops.render.render(write_still=True)");
    expect(blur).toBeGreaterThan(smooth);
    expect(blur).toBeLessThan(colour);
    expect(SRC).toMatch(/"face_tex_blur": face_tex_report/);
  });

  it("never saves the texture or the .blend", () => {
    const at = SRC.search(/\nif FACE_TEX_BLUR:\n/);
    const block = SRC.slice(at, SRC.indexOf("scn.render.filepath = OUT_PNG\nbpy.ops.render.render(write_still=True)"));
    expect(block).not.toMatch(/\.save\(|save_render|filepath_raw/);
    expect(SRC).not.toMatch(/save_mainfile|save_as_mainfile/);
  });

  it("stays out of the sprite sheets", () => {
    expect(SHEETS).not.toMatch(/face-tex-blur|avatar_face_tex_blur|FACE_TEX_BLUR/);
  });
});

describe("render_avatar.py has no --light-yaw", () => {
  // Tried for ryass's +25 view on 2026-09-29 and not used by the approved head
  // (its report says light_yaw 0). Removed rather than left as an option nobody
  // renders with: an avatar recipe is a list of flags, and a flag that exists
  // is a flag somebody will reach for.
  it("the option, its code and its report key are gone", () => {
    expect(SRC).not.toMatch(/light[-_]yaw|LIGHT_YAW/i);
  });
});
