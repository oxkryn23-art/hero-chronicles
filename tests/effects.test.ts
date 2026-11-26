/**
 * Status effects: stat buffs/debuffs, DoT ticks, stun skipping a turn and the
 * ACC-vs-RES land floor. Tested at the unit level
 * against engine internals for precision.
 */

import { describe, it, expect } from "vitest";
import { Rng } from "../src/engine/rng";
import { initState, type Unit } from "../src/engine/state";
import { effectiveAtk } from "../src/engine/stats";
import { isStunned, tickDots, tickDurations, tryApplyEffect } from "../src/engine/effects";
import { resolveSkill } from "../src/engine/actions";
import { runTurn } from "../src/engine/turn";
import { firstAvailableSkill } from "../src/engine/policy";
import type { HeroConfig, Skill, SkillEffect } from "../src/types/entities";

function blank(name: string, over: Partial<HeroConfig["stats"]> = {}): HeroConfig {
  return {
    name,
    stats: { hp: 10000, atk: 1000, def: 300, spd: 100, critRate: 0, critDmg: 0, acc: 0, res: 0, ...over },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 50 }],
  };
}

function twoUnitState(srcOver = {}, tgtOver = {}) {
  const state = initState([blank("Src", srcOver)], [blank("Tgt", tgtOver)], new Rng("fx"), 999);
  const source = state.units[0]!;
  const target = state.units[1]!;
  return { state, source, target };
}

describe("stat modifiers", () => {
  it("applies +50% atk buff to effective ATK", () => {
    const { source } = twoUnitState();
    expect(effectiveAtk(source)).toBe(1000);
    source.effects.push({ type: "atk-up", duration: 2, value: 50, sourceId: source.id });
    expect(effectiveAtk(source)).toBe(1500);
    source.effects.push({ type: "atk-down", duration: 2, value: 30, sourceId: "x" });
    // up 50 - down 30 = +20%
    expect(effectiveAtk(source)).toBe(1200);
  });
});

describe("damage over time", () => {
  it("deals percent-of-max-HP each tick and logs it", () => {
    const { state, source, target } = twoUnitState();
    const spec: SkillEffect = { type: "dot-poison", duration: 3, value: 5, chance: 100, apply: "primary-target" };
    expect(tryApplyEffect(state, source, target, spec)).toBe(true);

    const before = target.hp;
    tickDots(state, target);
    expect(target.hp).toBe(before - 500); // 5% of 10000
    expect(state.log.some((e) => e.type === "effect-tick" && e.effect === "dot-poison")).toBe(true);
  });
});

describe("re-applying an effect (no stacking, the designer 2026-10-05)", () => {
  it("renews only the duration: one instance, its value and source stay", () => {
    const { state, source, target } = twoUnitState();
    tryApplyEffect(state, source, target, { type: "dot-poison", duration: 3, value: 5, chance: 100, apply: "primary-target" });
    tickDurations(state, target); // 2 turns left
    tryApplyEffect(state, target, target, { type: "dot-poison", duration: 3, value: 10, chance: 100, apply: "primary-target" });

    const poison = target.effects.filter((e) => e.type === "dot-poison");
    expect(poison).toHaveLength(1);
    expect(poison[0]).toMatchObject({ duration: 3, value: 5, sourceId: source.id });
  });

  it("renews to the re-applied effect's full length, even when that is shorter than what is left", () => {
    const { state, source, target } = twoUnitState();
    tryApplyEffect(state, source, target, { type: "atk-up", duration: 3, value: 30, chance: 100, apply: "primary-target" });
    tryApplyEffect(state, source, target, { type: "atk-up", duration: 2, value: 30, chance: 100, apply: "primary-target" });
    expect(target.effects.filter((e) => e.type === "atk-up")).toEqual([
      { type: "atk-up", duration: 2, value: 30, sourceId: source.id },
    ]);
  });

  it("logs what the unit actually carries after a re-application", () => {
    const { state, source, target } = twoUnitState();
    tryApplyEffect(state, source, target, { type: "dot-poison", duration: 3, value: 5, chance: 100, apply: "primary-target" });
    const skill: Skill = {
      id: "venom", name: "Venom", cooldown: 0, targetType: "enemy-single",
      effects: [{ type: "dot-poison", duration: 3, value: 10, chance: 100, apply: "primary-target" }],
    };
    resolveSkill(state, source, skill, target.id);
    const applied = state.log.filter((e) => e.type === "effect-applied");
    expect(applied.at(-1)).toMatchObject({ effect: "dot-poison", value: 5, duration: 3 });
  });
});

describe("stun", () => {
  it("skips the stunned unit's turn", () => {
    const { state, source, target } = twoUnitState();
    tryApplyEffect(state, source, target, { type: "stun", duration: 1, chance: 100, apply: "primary-target" });
    expect(isStunned(target)).toBe(true);

    runTurn(state, target, firstAvailableSkill);
    const skipped = state.log.find((e) => e.type === "turn-skipped");
    expect(skipped).toMatchObject({ unitId: target.id, reason: "stun" });
    // 1-turn stun is consumed by that skipped turn.
    expect(isStunned(target)).toBe(false);
  });
});

describe("ACC vs RES", () => {
  it("never drops below the 15% land floor", () => {
    // base chance 0, attacker ACC 0, target RES 1000 -> clamped to 15%.
    const { state, source, target } = twoUnitState({ acc: 0 }, { res: 1000 });
    const spec: SkillEffect = { type: "def-down", duration: 2, value: 50, chance: 0, apply: "primary-target" };

    let landed = 0;
    const n = 8000;
    for (let i = 0; i < n; i++) {
      target.effects = []; // reset so each attempt is independent
      if (tryApplyEffect(state, source, target, spec)) landed++;
    }
    const rate = landed / n;
    expect(rate).toBeGreaterThan(0.12);
    expect(rate).toBeLessThan(0.18);
  });

  it("a buff with 100% chance always lands", () => {
    const { state, source, target } = twoUnitState();
    const ok = tryApplyEffect(state, source, target, {
      type: "atk-up", duration: 2, value: 50, chance: 100, apply: "self",
    });
    expect(ok).toBe(true);
  });
});
