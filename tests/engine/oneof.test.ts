/**
 * An effect drawn from a set, once per cast (light/dark's "one of atk down,
 * spd down, def down" — the designer's rule, 2026-10-05). `oneOf` lists the
 * candidates; every cast draws one of them, and that one type goes to every
 * target of the cast.
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { validateSkillEffects } from "../../src/engine/effects";
import { Rng } from "../../src/engine/rng";
import { initState, type BattleState } from "../../src/engine/state";
import type { EffectType, HeroConfig, Skill } from "../../src/types/entities";

function hero(name: string): HeroConfig {
  return {
    name,
    stats: { hp: 1_000_000, atk: 100, def: 30, spd: 100, critRate: 0, critDmg: 50, acc: 0, res: 0 },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 }],
  };
}

const DOWNS: EffectType[] = ["atk-down", "spd-down", "def-down"];

const ECLIPSE: Skill = {
  id: "eclipse", name: "Eclipse", cooldown: 0, targetType: "all-enemies", damageMultiplier: 50,
  effects: [{ type: "atk-down", oneOf: DOWNS, duration: 2, value: 30, chance: 100, apply: "all-enemies" }],
};

function cast(seed: string): BattleState {
  const state = initState([hero("Caster")], [hero("A"), hero("B"), hero("C")], new Rng(seed), 999);
  resolveSkill(state, state.units[0]!, ECLIPSE, state.units[1]!.id);
  return state;
}

const appliedTypes = (state: BattleState) =>
  state.log.flatMap((e) => (e.type === "effect-applied" ? [e.effect] : []));

describe("one-of effect", () => {
  it("gives every target of one cast the same drawn type, from the set", () => {
    for (let s = 0; s < 100; s++) {
      const types = appliedTypes(cast(`one-${s}`));
      expect(types).toHaveLength(3);
      expect(new Set(types).size, "one cast drew more than one type").toBe(1);
      expect(DOWNS).toContain(types[0]);
    }
  });

  it("draws anew on every cast: all three types come up across casts", () => {
    const seen = new Set<string>();
    for (let s = 0; s < 100; s++) seen.add(appliedTypes(cast(`one-${s}`))[0]!);
    expect(seen).toEqual(new Set(DOWNS));
  });

  it("is deterministic: the same seed draws the same type", () => {
    expect(appliedTypes(cast("same"))).toEqual(appliedTypes(cast("same")));
  });
});

describe("validateSkillEffects", () => {
  it("accepts a one-of whose type is among its candidates", () => {
    expect(validateSkillEffects(ECLIPSE)).toEqual([]);
  });

  it("rejects a type outside the candidates, and a set of fewer than two", () => {
    const bad = (oneOf: EffectType[], type: EffectType = "atk-down"): Skill => ({
      ...ECLIPSE, effects: [{ ...ECLIPSE.effects![0]!, type, oneOf }],
    });
    expect(validateSkillEffects(bad(DOWNS, "stun"))).toHaveLength(1);
    expect(validateSkillEffects(bad(["atk-down"]))).toHaveLength(1);
  });
});
