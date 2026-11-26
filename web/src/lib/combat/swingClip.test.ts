/**
 * `swingClipFor` — the derived skill -> sprite-clip mapping.
 *
 * These assert against the REAL roster and the REAL sheet registry, not
 * fixtures: the whole point is that the two stay in agreement, and a fixture
 * would only prove the arithmetic. The values below were measured on
 * 2026-09-04 (see the module's own header for the live battle they came from).
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { swingClipFor, skillSlotOf } from "./swingClip";
import { HERO_SHEETS, specOf, type AnimName } from "../heroAnims";

describe("skillSlotOf", () => {
  it("finds a skill's index in its own template", () => {
    expect(skillSlotOf("flena", "flena.quick-shot")).toBe(0);
    expect(skillSlotOf("flena", "flena.charged-arrow")).toBe(1);
    expect(skillSlotOf("flena", "flena.split-arrow")).toBe(2);
  });

  it("is null for a skill no template has, for an unknown char, and for no skill", () => {
    expect(skillSlotOf("flena", "__dev_instakill__")).toBeNull();
    expect(skillSlotOf("flena", "ryass.glacial-burst")).toBeNull(); // right shape, wrong owner
    expect(skillSlotOf("nosuchhero", "flena.quick-shot")).toBeNull();
    expect(skillSlotOf("flena", null)).toBeNull();
    expect(skillSlotOf("flena", undefined)).toBeNull();
  });
});

describe("swingClipFor", () => {
  it("maps slot i to spell{i+1} — the engine's own convention, not a table", () => {
    expect(swingClipFor("flena", "flena.quick-shot")).toBe("spell1");
    expect(swingClipFor("flena", "flena.charged-arrow")).toBe("spell2");
    expect(swingClipFor("flena", "flena.split-arrow")).toBe("spell3");
  });

  // The regression this whole change exists to fix: three different skills all
  // rendered spell1, because the caller asked for a clip nobody has.
  it("no longer collapses every skill onto one clip", () => {
    const clips = new Set(
      (DEFAULT_CONFIG.heroes.flena?.skills ?? []).map((s) => swingClipFor("flena", s.id)),
    );
    expect(clips.size).toBe(3);
  });

  // memfis has spell2/spell3 but NO spell1, so its slot-1 skill has no
  // sheet of its own. Before this it played nothing at all — the character
  // stood still through its own turn.
  it("falls back to a real clip when the resolved slot has no sheet (memfis)", () => {
    expect(specOf("memfis", "spell1")).toBeUndefined();
    expect(swingClipFor("memfis", "memfis.blade-strike")).toBe("spell2");
    expect(swingClipFor("memfis", "memfis.crushing-slash")).toBe("spell3");
  });

  it("falls back for the dev instakill sentinel, which is in no template", () => {
    expect(swingClipFor("flena", "__dev_instakill__")).toBe("spell1");
  });

  it("falls back with no skill at all — the pre-change behaviour", () => {
    expect(swingClipFor("flena", null)).toBe("spell1");
  });

  it("is null for a character with no swing sheet at all", () => {
    expect(swingClipFor("nosuchhero", "whatever.skill")).toBeNull();
  });

  // Whole-roster sweep: every playable template's every skill must resolve to
  // a clip the character actually has. Catches a NEW hero whose sheets and
  // skill list disagree, without anyone remembering to add a case here.
  it("every skill of every playable template resolves to a sheet that exists", () => {
    const bad: string[] = [];
    for (const [id, tpl] of Object.entries(DEFAULT_CONFIG.heroes)) {
      if (!HERO_SHEETS[id]) continue; // sprite-less template — nothing to play
      for (const skill of tpl.skills) {
        const clip = swingClipFor(id, skill.id);
        if (!clip || !specOf(id, clip as AnimName)) bad.push(`${id}/${skill.id} -> ${clip}`);
      }
    }
    expect(bad, "skills with no playable clip").toEqual([]);
  });
});

describe("swingClipFor on a crit (2026-10-05)", () => {
  // Skill ids by SLOT from the live roster, so a kit rename does not break this.
  const slot = (char: string, i: number) => DEFAULT_CONFIG.heroes[char]!.skills[i]!.id;

  it("plays the crit take where the slot has one", () => {
    expect(swingClipFor("mesna", slot("mesna", 0), true)).toBe("spell1_crit");
    expect(swingClipFor("mesna", slot("mesna", 2), true)).toBe("spell3_crit");
    expect(swingClipFor("mohan", slot("mohan", 0), true)).toBe("spell1_crit");
    expect(swingClipFor("feekin", slot("feekin", 2), true)).toBe("spell3_crit");
  });

  it("plays the normal take for a slot without one, and on a non-crit", () => {
    expect(swingClipFor("mesna", slot("mesna", 1), true)).toBe("spell2");
    expect(swingClipFor("flena", slot("flena", 0), true)).toBe("spell1");
    expect(swingClipFor("mesna", slot("mesna", 0), false)).toBe("spell1");
    expect(swingClipFor("mesna", slot("mesna", 0))).toBe("spell1");
  });

  it("never turns a fallback clip into a crit take (memfis has no spell1)", () => {
    expect(swingClipFor("memfis", slot("memfis", 0), true)).toBe("spell2");
  });
});
