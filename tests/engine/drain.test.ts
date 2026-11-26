/**
 * Healing from the damage dealt (deathknight 3 — the designer's rule,
 * 2026-10-05): the caster heals `drainPct` % of the HP its hits ACTUALLY
 * removed — after buffs and stats, and never the overkill past a target's
 * last HP — summed over every target, capped at its max HP.
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { validateSkillHits } from "../../src/engine/hits";
import { Rng } from "../../src/engine/rng";
import { initState, type BattleState } from "../../src/engine/state";
import type { HeroConfig, Skill } from "../../src/types/entities";

function hero(name: string, hp: number): HeroConfig {
  return {
    name,
    // DEF 30 = DEF_CONST halves every hit exactly: 100% of 2000 ATK -> 1000.
    stats: { hp, atk: 2000, def: 30, spd: 100, critRate: 0, critDmg: 50, acc: 0, res: 0 },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 }],
  };
}

const HARVEST: Skill = { id: "harvest", name: "Harvest", cooldown: 0, targetType: "all-enemies", damageMultiplier: 100, drainPct: 50 };

/** The caster at `casterHp` of 100 000 hits three targets with `targetHp` each. */
function harvest(casterHp: number, targetHp: number[], skill: Skill = HARVEST): { state: BattleState; casterHp: number } {
  const state = initState([hero("Knight", 100_000)], targetHp.map((hp, i) => hero(`T${i}`, hp)), new Rng("drain"), 999);
  const caster = state.units[0]!;
  caster.hp = casterHp;
  resolveSkill(state, caster, skill, state.units[1]!.id);
  return { state, casterHp: caster.hp };
}

const heals = (state: BattleState) => state.log.filter((e) => e.type === "heal");

describe("drain", () => {
  it("heals half of the HP removed, summed over every target", () => {
    // 1000 per target, three targets: 3000 removed -> 1500 healed.
    const { state, casterHp } = harvest(50_000, [10_000, 10_000, 10_000]);
    expect(casterHp).toBe(51_500);
    expect(heals(state)).toEqual([expect.objectContaining({ sourceId: "ally-0", targetId: "ally-0", amount: 1500 })]);
  });

  it("counts only the HP a target actually had: no overkill", () => {
    // 1000 + 1000 + only 40 left on the third: 2040 removed -> 1020 healed.
    const { casterHp } = harvest(50_000, [10_000, 10_000, 40]);
    expect(casterHp).toBe(51_020);
  });

  it("never heals past max HP", () => {
    const { casterHp } = harvest(99_990, [10_000, 10_000, 10_000]);
    expect(casterHp).toBe(100_000);
  });

  it("logs no heal at full HP", () => {
    expect(heals(harvest(100_000, [10_000, 10_000, 10_000]).state)).toEqual([]);
  });

  it("a skill without drainPct heals nothing", () => {
    const { drainPct: _drain, ...plain } = HARVEST;
    const { casterHp } = harvest(50_000, [10_000, 10_000, 10_000], plain);
    expect(casterHp).toBe(50_000);
  });

  it("is rejected on a skill that deals no damage", () => {
    expect(validateSkillHits({ id: "x", name: "X", cooldown: 0, targetType: "self", drainPct: 50 })).toHaveLength(1);
    expect(validateSkillHits(HARVEST)).toEqual([]);
  });
});
