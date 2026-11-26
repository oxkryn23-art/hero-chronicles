/**
 * `--specular`: the head avatar's glint, and nothing else.
 *
 * WHY IT EXISTS. dagerna's body material ships `Specular IOR Level` 1.0, twice
 * Blender's own 0.5, and the pale plates across her cheek and the white blob
 * on her nostril are that glint on the mesh's facets - her unlit albedo is
 * clean there, measured by rendering it at the avatar's own pose.
 *
 * WHAT THIS GUARDS. The option runs inside Blender, which `npm test` does not.
 * It was verified there instead: flena, mesna and dagerna rendered without it
 * came out identical to their installed pairs. This file keeps the shape that
 * made that true - absent means the code path is not entered at all - and
 * that the change stays in the colour render of the avatar.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SRC = readFileSync(resolve(process.cwd(), "tools/blender/render_avatar.py"), "utf8");
const SHEETS = readFileSync(resolve(process.cwd(), "tools/blender/render_character.py"), "utf8");

describe("render_avatar.py --specular", () => {
  it("is absent unless given - no default number that could differ from the file's own", () => {
    // A numeric default (say 0.5) would silently re-light every avatar whose
    // material is not at 0.5, dagerna first.
    expect(SRC).toMatch(/SPECULAR_ARG = opt\("--specular", ""\)/);
    expect(SRC).toMatch(/else:\s*\n\s*SPECULAR, SPECULAR_FROM = None, None/);
  });

  it("comes from the character's config, and an explicit flag wins", () => {
    // Per character, not hard-coded: dagerna 0, flena 0, mesna 0.25 live in
    // their own configs, and every other config leaves the key out.
    expect(SRC).toMatch(/if SPECULAR_ARG != "":\s*\n\s*SPECULAR, SPECULAR_FROM = float\(SPECULAR_ARG\), "--specular"/);
    expect(SRC).toMatch(/elif cfg\.get\("avatar_specular"\) is not None:/);
  });

  it("does nothing at all without the flag", () => {
    expect(SRC).toMatch(/\nif SPECULAR is not None:\s*\n/);
    // one writer of the socket, and it is inside that block
    const writes = SRC.match(/_s\.default_value = SPECULAR/g) ?? [];
    expect(writes).toHaveLength(1);
    const block = SRC.slice(SRC.indexOf("\nif SPECULAR is not None:"));
    expect(block.indexOf("_s.default_value = SPECULAR")).toBeGreaterThan(0);
  });

  it("leaves a texture-driven socket alone and says so", () => {
    expect(SRC).toMatch(/if _s\.links:\s*\n[\s\S]{0,200}left as it is/);
  });

  it("happens before the colour render, and the report records it", () => {
    const set = SRC.indexOf("_s.default_value = SPECULAR");
    const colour = SRC.search(/scn\.render\.filepath = OUT_PNG\s*\n\s*bpy\.ops\.render\.render\(write_still=True\)/);
    expect(set).toBeGreaterThan(-1);
    expect(set).toBeLessThan(colour);
    expect(SRC).toMatch(/"specular": SPECULAR/);
  });

  it("is the avatar's option only - the sheet renderer has no such knob", () => {
    // The sprites are render_character.py's; a shared helper that grew this
    // would move every battle sheet on the next re-render.
    expect(SHEETS).not.toMatch(/--specular/);
    expect(SHEETS).not.toMatch(/Specular IOR Level/);
    expect(SHEETS).not.toMatch(/avatar_specular/);
  });
});
