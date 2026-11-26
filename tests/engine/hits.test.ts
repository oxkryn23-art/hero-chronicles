/**
 * Uneven multi-hit and the crit-dependent hit count (the designer's rules,
 * 2026-10-05). With `hitSplit` the spell's `damageMultiplier` is its WHOLE
 * damage, split over the hits in those percentages; `critHitSplit` is the
 * split - and so the hit count - when the cast crits (mesna 1: 1 hit, crit 2;
 * mesna 3: 2 hits, crit 3; feekin 3: 4 punches, crit 1 kick).
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { validateSkillHits } from "../../src/engine/hits";
import { Rng } from "../../src/engine/rng";
import { initState } from "../../src/engine/state";
import type { HeroConfig, Skill } from "../../src/types/entities";
import { RYASS } from "../../src/fixtures/heroes";

function hero(name: string, critRate: number): HeroConfig {
  return {
    name,
    // DEF 30 = DEF_CONST halves every hit exactly (stats floor at 1, so DEF 0
    // does not exist): a hit deals floor(floor(2000 x share / 100) / 2).
    stats: { hp: 1_000_000, atk: 2000, def: 30, spd: 100, critRate, critDmg: 50, acc: 0, res: 0 },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 }],
  };
}

/** One cast of `skill` by a caster with `critRate`; the damage amounts in order. */
function hitAmounts(skill: Skill, critRate: number): number[] {
  const state = initState([hero("Caster", critRate)], [hero("Target", 0)], new Rng("hits"), 999);
  resolveSkill(state, state.units[0]!, skill, state.units[1]!.id);
  return state.log.flatMap((e) => (e.type === "damage" ? [e.amount] : []));
}

const base = { id: "s", name: "S", cooldown: 0, targetType: "enemy-single" as const };

describe("hit split", () => {
  it("splits the whole spell's damage 40/60 over two hits", () => {
    expect(hitAmounts({ ...base, damageMultiplier: 155, hitSplit: [40, 60] }, 0)).toEqual([620, 930]);
  });

  it("4 punches 20/20/25/35 add up to the spell's total", () => {
    const hits = hitAmounts({ ...base, damageMultiplier: 170, hitSplit: [20, 20, 25, 35] }, 0);
    expect(hits).toEqual([340, 340, 425, 595]);
    expect(hits.reduce((a, b) => a + b, 0)).toBe(1700);
  });

  it("a crit cast uses critHitSplit: its own hit count, the total x crit damage", () => {
    const skill: Skill = { ...base, damageMultiplier: 155, hitSplit: [40, 60], critHitSplit: [25, 30, 45] };
    expect(hitAmounts(skill, 0)).toEqual([620, 930]);
    // critDmg 50, per hit: 775/2=387 -> 580, 930/2=465 -> 697, 1395/2=697 -> 1045
    expect(hitAmounts(skill, 100)).toEqual([580, 697, 1045]);
  });

  it("critHitSplit alone: one hit normally, the crit split on a crit (mesna 1)", () => {
    const skill: Skill = { ...base, damageMultiplier: 100, critHitSplit: [40, 60] };
    expect(hitAmounts(skill, 0)).toEqual([1000]);
    expect(hitAmounts(skill, 100)).toEqual([600, 900]);
  });

  it("a crit can also cut the hits down (feekin 3: 4 punches, crit 1 kick)", () => {
    const skill: Skill = { ...base, damageMultiplier: 170, hitSplit: [20, 20, 25, 35], critHitSplit: [100] };
    expect(hitAmounts(skill, 0)).toEqual([340, 340, 425, 595]);
    expect(hitAmounts(skill, 100)).toEqual([2550]);
  });

  it("a skill without a split keeps the old meaning: damageMultiplier per hit", () => {
    expect(hitAmounts({ ...base, damageMultiplier: 55, hits: 2 }, 0)).toEqual([550, 550]);
  });
});

// 2026-10-08, round 5, the designer: Ryass 3 two hits - the wave in about 30 %, the wave out the rest, the
// whole damage as it was. From his kit itself, on every enemy of the AoE.
describe("Ryass 3, from his kit", () => {
  it("two hits on each enemy, 30 % then 70 %, adding up to the one hit it was", () => {
    const burst = RYASS.skills.find((s) => s.id === "ryass.glacial-burst")!;
    expect(burst.hitSplit).toEqual([30, 70]);
    const state = initState([{ ...hero("Ryass", 0), skills: [burst] }], [hero("A", 0), hero("B", 0)], new Rng("hits"), 999);
    resolveSkill(state, state.units[0]!, burst, state.units[1]!.id);
    const dmg = state.log.flatMap((e) => (e.type === "damage" ? [{ t: e.targetId, i: e.hitIndex, a: e.amount }] : []));
    for (const t of [state.units[1]!.id, state.units[2]!.id]) {
      const mine = dmg.filter((d) => d.t === t);
      expect(mine.map((d) => d.i)).toEqual([0, 1]);
      // 2000 ATK x 130 % = 2600, halved by DEF 30: 30 % -> 390, 70 % -> 910, together the 1300 of one hit
      expect(mine.map((d) => d.a)).toEqual([390, 910]);
      expect(mine[0]!.a + mine[1]!.a).toBe(hitAmounts({ ...base, damageMultiplier: 130 }, 0)[0]);
    }
  });
});

describe("validateSkillHits", () => {
  it("accepts a well-formed split", () => {
    expect(validateSkillHits({ ...base, damageMultiplier: 155, hitSplit: [40, 60], critHitSplit: [25, 30, 45] })).toEqual([]);
  });

  it("rejects a split that does not add up to 100", () => {
    expect(validateSkillHits({ ...base, damageMultiplier: 100, hitSplit: [40, 50] })).toHaveLength(1);
    expect(validateSkillHits({ ...base, damageMultiplier: 100, critHitSplit: [40, 70] })).toHaveLength(1);
  });

  it("rejects `hits` beside a split (the split's length is the hit count)", () => {
    expect(validateSkillHits({ ...base, damageMultiplier: 100, hits: 2, hitSplit: [40, 60] })).toHaveLength(1);
  });

  it("rejects a split on a skill that deals no damage", () => {
    expect(validateSkillHits({ ...base, hitSplit: [100] })).toHaveLength(1);
  });
});
