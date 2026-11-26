/**
 * The spell window's lines come from the kit (skillCard.ts), and every live
 * spell has a lore line (skillLore.ts).
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { skillView } from "../../../src/server/skillView";
import { skillReach, skillCooldown, skillEffectLine } from "./skillCard";
import { skillLore } from "./skillLore";
import type { SkillRef } from "./api";

/** A kit's spells exactly as the server hands them to the client. */
const viewOf = (heroId: string) => {
  const t = DEFAULT_CONFIG.heroes[heroId]!;
  return skillView(t, t.skills.length) as SkillRef[];
};

describe("the spell window's lines", () => {
  it("reads the gravedigger's real kit: single target, no cooldown, a small chance to poison", () => {
    const [swing, , slam] = viewOf("gravedigger");
    expect(skillReach(swing!)).toBe("Single target");
    expect(skillCooldown(swing!)).toBe("No cooldown");
    expect(skillEffectLine(swing!)).toBe("Small chance to poison");
    // 75 % poison and 50 % stun: both big (50 and over is big)
    expect(skillEffectLine(slam!)).toBe("Big chance to poison and stun");
    expect(skillCooldown(slam!)).toBe("Cooldown 3 turns");
  });

  it("names buffs without a chance and splits small from big", () => {
    const blessing = viewOf("lena")[2]!;
    expect(skillReach(blessing)).toBe("AoE");
    // Lena is light: her bare debuff is drawn from three (elementEffects.ts)
    expect(skillEffectLine(blessing)).toBe("Attack, Defense buff; big chance to lower Attack, Speed or Defense");
    expect(skillEffectLine(viewOf("bonegolem")[1]!)).toBe("Defense buff");
  });

  it("folds stat drops into one phrase", () => {
    expect(skillEffectLine(viewOf("witch")[2]!)).toBe("Big chance to poison, lower Defense and Speed");
  });

  it("leaves the line out for a spell with no effect", () => {
    expect(skillEffectLine(viewOf("deathknight")[0]!)).toBeNull();
  });

  it("follows the kit: a changed chance changes the line", () => {
    const s: SkillRef = { ...viewOf("gravedigger")[0]!, effects: [{ ...viewOf("gravedigger")[0]!.effects![0]!, chance: 50 }] };
    expect(skillEffectLine(s)).toBe("Big chance to poison");
    expect(skillEffectLine({ ...s, effects: [{ ...s.effects![0]!, chance: 49 }] })).toBe("Small chance to poison");
  });

  it("calls the revive AoE and an on-crit debuff by its name", () => {
    expect(skillReach(viewOf("lich")[2]!)).toBe("AoE");
    const s: SkillRef = { id: "x.y", name: "Y", effects: [{ type: "stun", duration: 1, chance: 25, value: null, apply: "primary-target", onCrit: true }] };
    expect(skillEffectLine(s)).toBe("Small chance to stun on a crit");
  });
});

describe("lore lines", () => {
  it("exist for every spell in the game, variants included", () => {
    const missing: string[] = [];
    for (const t of Object.values(DEFAULT_CONFIG.heroes)) {
      for (const s of t.skills) if (!skillLore(s.id)) missing.push(s.id);
    }
    expect(missing).toEqual([]);
  });

  it("are one sentence each", () => {
    for (const t of Object.values(DEFAULT_CONFIG.heroes)) {
      for (const s of t.skills) {
        const l = skillLore(s.id)!;
        expect(l.match(/[.!?]/g)?.length, l).toBe(1);
        expect(l.endsWith("."), l).toBe(true);
      }
    }
  });
});
