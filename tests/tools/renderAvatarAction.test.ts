/**
 * Which Mixamo take a head avatar is posed from.
 *
 * WHAT WENT WRONG. render_avatar.py defaulted `--action` to the literal
 * "mixamo.com", which is the FIRST take a Mixamo import creates, not the idle.
 * The configs already say which take is the idle - the `src` of the job whose
 * `out` is "idle", the one render_character.py draws the idle sheet from - and
 * on four of the eleven avatar characters it is not "mixamo.com": longbo
 * `.003`, mohan `.003`, lena `.001`, grayet `.001`. longbo's avatar was posed
 * from a take whose chest yaw runs 50..97 degrees while his own idle holds
 * 0.7..1.3 over all 306 frames; mohan's and grayet's automatic frame choice
 * produced a camera behind the head and a head pitched 87 degrees up, both from
 * the wrong take, and both come out clean from their own.
 *
 * WHY THIS READS SOURCE. The choice is made inside Blender, which `npm test`
 * does not run. It was verified there instead - flena and mesna, whose idle IS
 * "mixamo.com", render byte-identical masks to the installed ones, and the four
 * above log their own take - and this file guards the shape that made that
 * true, so a later edit restoring the constant fails here rather than in a
 * portrait nobody looks at closely.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SRC = readFileSync(resolve(process.cwd(), "tools/blender/render_avatar.py"), "utf8");

describe("render_avatar.py takes the pose from the character's own idle", () => {
  it("does not default --action to a take name", () => {
    // The bug, stated as the line that caused it.
    expect(SRC).not.toMatch(/opt\(\s*"--action"\s*,\s*"mixamo\.com[^"]*"\s*\)/);
    expect(SRC).toMatch(/opt\(\s*"--action"\s*,\s*""\s*\)/);
  });

  it("reads the idle job out of the config", () => {
    expect(SRC).toMatch(/\.get\("jobs"\)/);
    expect(SRC).toMatch(/j\.get\("out"\)\s*==\s*"idle"/);
    expect(SRC).toMatch(/\["src"\]/);
  });

  it("keeps mixamo.com only as the fallback for a config with no idle job", () => {
    // Behaviour for such a config must be exactly what it was.
    expect(SRC).toMatch(/ACTION, ACTION_FROM = "mixamo\.com", "default/);
  });

  it("an explicit --action still wins", () => {
    expect(SRC).toMatch(/if ACTION_ARG:\s*\n\s*ACTION, ACTION_FROM = ACTION_ARG/);
  });

  it("stops on a take the .blend does not have, instead of a KeyError", () => {
    // A config can name a take that exists in the sprite .blend but not in the
    // copy an avatar is rendered from; that has to say which takes there ARE.
    expect(SRC).toMatch(/if ACTION not in bpy\.data\.actions:\s*\n\s*raise SystemExit/);
  });

  it("says which take it used and why, on every run", () => {
    expect(SRC).toContain('print(f"AVATAR::action::{ACTION} ({ACTION_FROM})")');
  });
});

describe("render_avatar.py's head roll is off unless asked for", () => {
  // Verified in Blender: with neither flag, flena's mask came out byte-identical
  // to the installed one. This keeps the shape that made that true.
  it("defaults --head-roll to 0 and --auto-head-roll to off", () => {
    expect(SRC).toMatch(/HEAD_ROLL = opt\("--head-roll", 0\.0, cast=float\)/);
    expect(SRC).toMatch(/AUTO_HEAD_ROLL = "--auto-head-roll" in argv/);
  });

  it("runs no rotation at all when neither is given", () => {
    // The else branch only measures and prints; a turn there would move every
    // head avatar ever rendered by the measured lean.
    expect(SRC).toMatch(/else:\s*\n\s*print\(f"AVATAR::head_roll::measured \{roll_before:\+\.1f\}, not corrected"\)/);
  });
});
