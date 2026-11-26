/**
 * tools/make_avatars.py makes no portraits (2026-10-04).
 *
 * Every hero and every monster is drawn by its own head avatar, and the last
 * portrait files were parked; a --all run of this script used to write
 * web/public/heroes/portraits/<id>.jpg for the six monsters and so put them
 * back. Run for real, in --preview, on a monster and a hero: what comes out is
 * the character art (and a hero's mask) and nothing else.
 */
import { describe, it, expect } from "vitest";
import { HAS_PACKED_PNG } from "../pipelineSources";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO = resolve(__dirname, "..", "..");

describe("make_avatars.py writes character art and no portrait", () => {
  it.skipIf(!HAS_PACKED_PNG)("a monster and a hero, cut for real from their packed sheets", () => {
    const out = mkdtempSync(join(tmpdir(), "make-avatars-"));
    try {
      for (const id of ["skeleton", "mesna"]) {
        execFileSync("python", ["tools/make_avatars.py", id, "--preview", out], { cwd: REPO, encoding: "utf8" });
      }
      expect(readdirSync(out).sort()).toEqual(["mesna_character.png", "mesna_character_mask.png", "skeleton_character.png"]);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 120000);
});
