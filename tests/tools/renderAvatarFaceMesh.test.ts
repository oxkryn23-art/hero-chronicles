/**
 * `--face-mesh-smooth`: a Smooth modifier on the head's mesh, confined to a
 * ball in the Head bone's space.
 *
 * WHY IT EXISTS. ryass's left cheek (the viewer's left) is a handful of huge
 * flat triangles with strands of hair fused into it as thin blades - a clay
 * render at the avatar's pose shows them, so no 2D pass over the finished
 * picture can take them out. His whole character is ONE connected mesh, glasses
 * and hair included, which is why the smoothing is weighted to a ball and not
 * applied to "the face".
 *
 * WHAT THIS GUARDS. The option runs inside Blender, which `npm test` does not;
 * it was verified there (absent renders flena and dagerna as before, pose and
 * camera identical to the number). This file keeps the shape that made that
 * true: absent runs no code, a ball is required, and the sheets never see it.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SRC = readFileSync(resolve(process.cwd(), "tools/blender/render_avatar.py"), "utf8");
const SHEETS = readFileSync(resolve(process.cwd(), "tools/blender/render_character.py"), "utf8");

describe("render_avatar.py --face-mesh-smooth", () => {
  it("is off unless the config or a flag turns it on", () => {
    expect(SRC).toMatch(/FACE_MESH_SMOOTH_ARG = opt\("--face-mesh-smooth", ""\)/);
    expect(SRC).toMatch(/else:\s*\n\s*FACE_MESH_SMOOTH, FACE_MESH_FROM = 0, None/);
  });

  it("comes from the character's config, and an explicit flag wins", () => {
    expect(SRC).toMatch(/if FACE_MESH_SMOOTH_ARG != "":\s*\n\s*FACE_MESH_SMOOTH, FACE_MESH_FROM = int\(float\(FACE_MESH_SMOOTH_ARG\)\), "--face-mesh-smooth"\s*\n\s*elif _fms:/);
    expect(SRC).toMatch(/_fms = cfg\.get\("avatar_face_mesh_smooth"\) or \{\}/);
  });

  it("does nothing at all when off: the modifier is only ever added under the switch", () => {
    expect(SRC.match(/modifiers\.new\("AVATAR_FACE_MESH_SMOOTH", "SMOOTH"\)/g) ?? []).toHaveLength(1);
    const block = SRC.slice(SRC.search(/\nif FACE_MESH_SMOOTH:\s*\n/));
    expect(SRC.search(/\nif FACE_MESH_SMOOTH:\s*\n/)).toBeGreaterThan(-1);
    expect(block.indexOf('modifiers.new("AVATAR_FACE_MESH_SMOOTH"')).toBeGreaterThan(0);
  });

  it("refuses to run without a ball, or with a ball that misses the head", () => {
    // without one it would smooth the glasses and the eyes along with the cheek
    expect(SRC).toMatch(/if FACE_MESH_SMOOTH and \(len\(FACE_MESH_BALL\) != 4 or FACE_MESH_BALL\[3\] <= 0\):\s*\n\s*raise SystemExit/);
    expect(SRC).toMatch(/if not face_mesh_report\["meshes"\]:\s*\n\s*raise SystemExit/);
  });

  it("weights by distance in the Head bone's space, falling to 0 at the ball's edge", () => {
    expect(SRC).toMatch(/_Hi = \(rig\.matrix_world @ rig\.pose\.bones\["mixamorig:Head"\]\.matrix\)\.inverted\(\)/);
    expect(SRC).toMatch(/_w\[_v\.index\] = \(1\.0 - _d \/ _r\) \*\* 2/);
  });

  it("happens after the pose and before the framing probe, and the report records it", () => {
    const smooth = SRC.indexOf('modifiers.new("AVATAR_FACE_MESH_SMOOTH"');
    const roll = SRC.indexOf("AVATAR::head_roll::measured");
    const probe = SRC.indexOf("probe_path = os.path.splitext(OUT_PNG)[0]");
    expect(roll).toBeGreaterThan(-1);
    expect(smooth).toBeGreaterThan(roll);
    expect(smooth).toBeLessThan(probe);
    expect(SRC).toMatch(/"face_mesh_smooth": face_mesh_report/);
  });

  it("is the avatar's option only - the sheet renderer has no such knob", () => {
    expect(SHEETS).not.toMatch(/face-mesh-smooth|avatar_face_mesh_smooth|AVATAR_FACE_MESH_SMOOTH/);
  });
});
