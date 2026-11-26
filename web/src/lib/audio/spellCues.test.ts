/**
 * The spell sound table (spellCues.ts) against the game it sounds for: every
 * spell of every hero and monster has its sounds, every sound has its file,
 * and every file the build tool makes has a row - so a renamed spell, a new
 * character or a dropped file fails here instead of falling silent in battle.
 */
import { describe, it, expect } from "vitest";
import { HAS_AUDIO } from "../test/pipelineSources";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { DOTS } from "../../../../src/types/entities";
import { SPELL_SFX, SPELL_SOUNDS, TICK_SOUNDS, spellSoundOf } from "./spellCues";
import { VOICE_SFX_ROWS } from "./voiceCues";

const ROSTER = ["mesna", "hanca", "longbo", "flena", "memfis", "grayet", "ryass", "mohan", "dagerna", "feekin", "lena",
  "skeleton", "gargoyle", "witch", "deathknight", "gravedigger", "zombie", "banshee", "bonegolem", "lich"];
const AUDIO = resolve(__dirname, "../../../public/audio");
const BUILD = JSON.parse(readFileSync(resolve(__dirname, "../../../../tools/audio/battle_sfx.json"), "utf8")) as { files: { file: string; preview_only?: boolean }[] };

describe("spell sounds", () => {
  it("every spell of all 20 characters has its sounds - 60 rows, no more", () => {
    const want = ROSTER.flatMap((id) => DEFAULT_CONFIG.heroes[id]!.skills.map((_, i) => `${id}:${i + 1}`));
    expect(want).toHaveLength(60);
    expect(Object.keys(SPELL_SOUNDS).sort()).toEqual([...want].sort());
  });

  it("a spell that deals damage has an impact, one that does not has a cast and no impact", () => {
    for (const id of ROSTER) {
      DEFAULT_CONFIG.heroes[id]!.skills.forEach((skill, i) => {
        const s = spellSoundOf(id, i)!;
        if (skill.damageMultiplier) expect(s.impact, `${skill.id} impact`).toBeDefined();
        else {
          expect(s.impact, `${skill.id} has no hit to sound`).toBeUndefined();
          expect(s.cast, `${skill.id} cast`).toBeDefined();
        }
      });
    }
  });

  it.skipIf(!HAS_AUDIO)("every sound it names is a row, and every row's file is in web/public/audio", () => {
    for (const s of Object.values(SPELL_SOUNDS)) {
      for (const cue of [s.cast, s.impact, s.critImpact]) if (cue) expect(SPELL_SFX[cue], cue).toBeDefined();
    }
    for (const [id, row] of Object.entries(SPELL_SFX)) expect(existsSync(resolve(AUDIO, row.file!)), `${id}: ${row.file}`).toBe(true);
  });

  it("the build tool makes exactly the files the rows name - the spells' and the voices' (a preview-only candidate is not one)", () => {
    const rows = [...Object.values(SPELL_SFX), ...Object.values(VOICE_SFX_ROWS)].map((r) => r.file);
    expect(BUILD.files.filter((f) => !f.preview_only).map((f) => f.file).sort()).toEqual(rows.sort());
  });

  it("every DoT has a tick sound", () => {
    expect(Object.keys(TICK_SOUNDS).sort()).toEqual([...DOTS].sort());
  });

  it("a spell outside the table, or an unknown slot, has none", () => {
    expect(spellSoundOf("mesna", null)).toBeUndefined();
    expect(spellSoundOf("knight", 0)).toBeUndefined();
  });
});
