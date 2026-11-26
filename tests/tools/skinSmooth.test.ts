/**
 * Skin smooth: the light on a head avatar's SKIN smoothed, its texture kept.
 *
 * WHY IT EXISTS. dagerna's mesh is faceted: her unlit albedo, rendered at the
 * avatar's own pose, is clean, and the render lays hard-edged planes of light
 * across her cheeks and forehead. tools/blender/skin_smooth.py splits every
 * skin pixel into albedo x shading, smooths only the shading, and multiplies
 * it back; render_avatar.py renders the albedo and wires it in.
 *
 * WHY THE MATHS IS RUN RATHER THAN RESTATED. skin_smooth.py needs no bpy, so
 * its selftest proves the claims on a synthetic face - above all that NOT ONE
 * PIXEL OFF THE SKIN MOVES. The first version blurred its weight past the
 * mask's edge and moved 183 hair pixels on dagerna; skin is the one thing a
 * variant never recolours, so a change that leaks off it reaches an element's
 * colour.
 *
 * THE SECOND HALF guards the wiring: absent is today (no albedo pass, nothing
 * read or written), it comes from the character's config with an explicit
 * flag winning, it needs the mask, and it runs before the retouch.
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const REPO = process.cwd();
const SRC = readFileSync(resolve(REPO, "tools/blender/render_avatar.py"), "utf8");
const MOD = readFileSync(resolve(REPO, "tools/blender/skin_smooth.py"), "utf8");
const SHEETS = readFileSync(resolve(REPO, "tools/blender/render_character.py"), "utf8");
const run = () => execFileSync("python", ["tools/blender/skin_smooth_selftest.py"], { cwd: REPO, encoding: "utf8" });

describe("skin_smooth.py does what it says", () => {
  it("passes its own selftest, every case", () => {
    const out = run();
    expect(out, out).toContain("all cases passed");
    expect(out).not.toContain("FAIL");
    // the cases really ran - a selftest that skipped them would print the same last line
    expect((out.match(/^ {2}ok {4}/gm) ?? []).length).toBeGreaterThanOrEqual(10);
    expect(out).toContain("off (sigma 0, no tone) changes nothing, byte for byte");
    expect(out).toContain("not one pixel off the skin changes");
    expect(out).toContain("tone alone: nothing off the skin moves");
    expect(out).toContain("the texture's own detail is kept");
    expect(out).toContain("a dark hair shadow beside the skin is not averaged into it");
    expect(out).toContain("tone alone: fades in at the skin's edge");
  });

  it("confines its weight to the skin by multiplying by it", () => {
    // The fix for the 183-pixel leak. The selftest catches its absence too;
    // this names the line so a refactor that drops it is read as what it is.
    expect(MOD).toMatch(/return np\.clip\(w \* 1\.2, 0\.0, 1\.0\) \* skin/);
  });
});

describe("render_avatar.py wires it in, and only when asked", () => {
  it("is off unless the config or a flag turns it on", () => {
    expect(SRC).toMatch(/SKIN_SMOOTH_ARG = opt\("--skin-smooth", ""\)/);
    expect(SRC).toMatch(/SKIN_TONE_ARG = opt\("--skin-tone", ""\)/);
    expect(SRC).toMatch(/else:\s*\n\s*SKIN_SMOOTH, SKIN_SMOOTH_FROM = 0\.0, None/);
    expect(SRC).toMatch(/else:\s*\n\s*SKIN_TONE, SKIN_TONE_FROM = \{"brightness": 1\.0, "warmth": 0\.0\}, None/);
  });

  it("comes from the character's config, and an explicit flag wins", () => {
    expect(SRC).toMatch(/if SKIN_SMOOTH_ARG != "":\s*\n\s*SKIN_SMOOTH, SKIN_SMOOTH_FROM = float\(SKIN_SMOOTH_ARG\), "--skin-smooth"\s*\n\s*elif cfg\.get\("avatar_skin_smooth"\) is not None:/);
    expect(SRC).toMatch(/if SKIN_TONE_ARG != "":[\s\S]{0,200}elif cfg\.get\("avatar_skin_tone"\) is not None:/);
  });

  it("does nothing at all when off: no albedo pass, no pixel read", () => {
    // the albedo render and the apply both sit under SKIN_ON, and nowhere else
    expect(SRC.match(/render_albedo\(ALBEDO_PNG\)/g) ?? []).toHaveLength(1);
    expect(SRC).toMatch(/\nif SKIN_ON:\s*\n\s*render_albedo\(ALBEDO_PNG\)/);
    expect(SRC.match(/_skin_smooth\.apply\(/g) ?? []).toHaveLength(1);
    const block = SRC.slice(SRC.indexOf("\nskin_report = None\nif SKIN_ON:".replace(/\n/g, SRC.includes("\r\n") ? "\r\n" : "\n")));
    expect(block.indexOf("_skin_smooth.apply(")).toBeGreaterThan(0);
    expect(block.indexOf("_skin_smooth.apply(")).toBeLessThan(block.indexOf("\nif FIX_SEAMS:"));
  });

  it("needs the mask, and reads the skin off it", () => {
    expect(SRC).toMatch(/if SKIN_ON and not MASK_OUT:\s*\n\s*raise SystemExit/);
    const at = SRC.indexOf("_skin_smooth.apply(");
    expect(SRC.slice(at - 400, at)).toMatch(/_skin = \(_msk\[\.\.\., 0\] > 127\) & \(_msk\[\.\.\., 3\] > 0\)/);
  });

  it("refuses to write a result that moved anything off the skin", () => {
    expect(SRC).toMatch(/if skin_report\["off_skin_changed"\]:\s*\n\s*raise SystemExit/);
  });

  it("runs after the mask pass and before the colour retouch", () => {
    const mask = SRC.indexOf('mask_report = {"out": os.path.abspath(MASK_OUT)');
    const smooth = SRC.indexOf("_skin_smooth.apply(");
    const retouch = SRC.indexOf("_colour_edit.apply(");
    expect(mask).toBeGreaterThan(-1);
    expect(smooth).toBeGreaterThan(mask);
    expect(retouch).toBeGreaterThan(smooth);
  });

  it("renders the albedo from the colour render's camera, before the mask replaces the materials", () => {
    const colour = SRC.search(/scn\.render\.filepath = OUT_PNG\s*\n\s*bpy\.ops\.render\.render\(write_still=True\)/);
    const albedo = SRC.indexOf("render_albedo(ALBEDO_PNG)");
    const maskMode = SRC.indexOf("mask_mode.enter_mask_mode(");
    expect(colour).toBeGreaterThan(-1);
    expect(albedo).toBeGreaterThan(colour);
    expect(albedo).toBeLessThan(maskMode);
    // and puts every material back
    expect(SRC).toMatch(/finally:\s*\n\s*for o in meshes:\s*\n\s*for s, mat in zip\(o\.material_slots, saved\[o\.name\]\):/);
  });

  it("is recorded in the report", () => {
    expect(SRC).toMatch(/"skin_smooth": skin_report/);
  });

  it("is the avatar's option only - the sheet renderer has no such knob", () => {
    expect(SHEETS).not.toMatch(/skin_smooth|avatar_skin_/);
  });
});
