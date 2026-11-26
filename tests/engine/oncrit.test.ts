/**
 * An effect that lands only on a crit (mohan 1: bleed always, stun only when
 * the cast crits — the designer's rule, 2026-10-05). The crit is the one
 * already rolled before the hits: the cast's for a single-target spell, that
 * target's for an AoE. Without a crit the effect is not attempted at all — no
 * RNG draw and no `effect-resisted`, because nothing was tried.
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { validateSkillHits } from "../../src/engine/hits";
import { Rng } from "../../src/engine/rng";
import { initState, type BattleState } from "../../src/engine/state";
import type { HeroConfig, Skill } from "../../src/types/entities";

function hero(name: string, critRate: number): HeroConfig {
  return {
    name,
    stats: { hp: 1_000_000, atk: 100, def: 30, spd: 100, critRate, critDmg: 50, acc: 0, res: 0 },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 }],
  };
}

const MOON_SLASH: Skill = {
  id: "slash", name: "Slash", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
  effects: [
    { type: "dot-bleed", duration: 3, value: 7.5, chance: 100, apply: "primary-target" },
    { type: "stun", duration: 1, chance: 100, apply: "primary-target", onCrit: true },
  ],
};

const SHOCKWAVE: Skill = {
  id: "wave", name: "Wave", cooldown: 0, targetType: "all-enemies", damageMultiplier: 50,
  effects: [{ type: "stun", duration: 1, chance: 100, apply: "all-enemies", onCrit: true }],
};

function cast(skill: Skill, critRate: number, seed: string): BattleState {
  const state = initState([hero("Caster", critRate)], [hero("A", 0), hero("B", 0), hero("C", 0)], new Rng(seed), 999);
  resolveSkill(state, state.units[0]!, skill, state.units[1]!.id);
  return state;
}

const effectsOn = (state: BattleState, id: string) => state.units.find((u) => u.id === id)!.effects.map((e) => e.type).sort();

describe("effect only on a crit", () => {
  it("single-target crit cast: both the plain effect and the on-crit one land", () => {
    expect(effectsOn(cast(MOON_SLASH, 100, "c"), "enemy-0")).toEqual(["dot-bleed", "stun"]);
  });

  it("single-target non-crit cast: the plain effect lands, the on-crit one is not even attempted", () => {
    const state = cast(MOON_SLASH, 0, "n");
    expect(effectsOn(state, "enemy-0")).toEqual(["dot-bleed"]);
    expect(state.log.some((e) => e.type === "effect-resisted")).toBe(false);
  });

  it("AoE: the effect lands exactly on the targets whose own roll crit", () => {
    let mixed = 0;
    for (let s = 0; s < 100; s++) {
      const state = cast(SHOCKWAVE, 50, `aoe-${s}`);
      const crits = new Map<string, boolean>();
      for (const e of state.log) if (e.type === "damage") crits.set(e.targetId, e.crit);
      for (const [id, crit] of crits) expect(effectsOn(state, id).includes("stun"), `${id} crit=${crit}`).toBe(crit);
      if (new Set(crits.values()).size > 1) mixed++;
    }
    expect(mixed).toBeGreaterThan(0);
  });

  it("is rejected on a skill that deals no damage (it rolls no crit, so it could never land)", () => {
    const skill: Skill = {
      id: "cry", name: "Cry", cooldown: 0, targetType: "all-allies",
      effects: [{ type: "atk-up", duration: 2, value: 30, chance: 100, apply: "all-allies", onCrit: true }],
    };
    expect(validateSkillHits(skill)).toHaveLength(1);
  });
});
