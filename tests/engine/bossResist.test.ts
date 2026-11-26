/**
 * Boss resistance (the designer's call, 2026-10-05, balance pass): on a unit
 * of a dungeon's boss wave, every debuff lands half as often — its land
 * chance after the ACC/RES clamp, the 15% floor included, stun included —
 * and a stat or DoT debuff that lands carries half its value. Buffs are not
 * touched. The game layer flags the boss - the wave entry marked `boss`
 * (`DungeonEnemy.boss`, buildEnemyTeam), never a whole wave; the engine reads
 * `HeroConfig.boss`.
 */

import { describe, expect, it } from "vitest";
import { BOSS_DEBUFF_FACTOR, tickDots, tryApplyEffect } from "../../src/engine/effects";
import { Rng } from "../../src/engine/rng";
import { initState } from "../../src/engine/state";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { buildEnemyTeam } from "../../src/game/heroes";
import type { HeroConfig, SkillEffect } from "../../src/types/entities";

function hero(name: string, over: Partial<HeroConfig> = {}, res = 0): HeroConfig {
  return {
    name,
    stats: { hp: 10_000, atk: 1000, def: 300, spd: 100, critRate: 0, critDmg: 0, acc: 0, res },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 50 }],
    ...over,
  };
}

/** A caster and one target, the target a boss or not. */
function duel(boss: boolean, res = 0) {
  const state = initState([hero("Src")], [hero("Tgt", boss ? { boss: true } : {}, res)], new Rng("boss-resist"), 999);
  return { state, source: state.units[0]!, target: state.units[1]! };
}

/** How often `spec` lands on the target over `n` independent attempts. */
function landRate(boss: boolean, spec: SkillEffect, res = 0, n = 8000): number {
  const { state, source, target } = duel(boss, res);
  let landed = 0;
  for (let i = 0; i < n; i++) {
    target.effects = [];
    if (tryApplyEffect(state, source, target, spec)) landed++;
  }
  return landed / n;
}

const STUN: SkillEffect = { type: "stun", duration: 1, chance: 100, apply: "primary-target" };
const POISON: SkillEffect = { type: "dot-poison", duration: 3, value: 7.5, chance: 100, apply: "primary-target" };
const DEF_DOWN: SkillEffect = { type: "def-down", duration: 2, value: 30, chance: 100, apply: "primary-target" };

describe("boss resistance", () => {
  it("is a half", () => {
    expect(BOSS_DEBUFF_FACTOR).toBe(0.5);
  });

  it("a boss-flagged config makes a boss unit, and only that one", () => {
    const { source, target } = duel(true);
    expect(target.boss).toBe(true);
    expect(source.boss).toBeUndefined();
  });

  it("halves a debuff's land chance — a sure stun lands on a boss about half the time", () => {
    expect(landRate(false, STUN)).toBe(1);
    const rate = landRate(true, STUN);
    expect(rate).toBeGreaterThan(0.47);
    expect(rate).toBeLessThan(0.53);
  });

  it("halves the 15% floor too", () => {
    // RES 1000 clamps every debuff to the floor: 15% on anyone, 7.5% on a boss.
    const plain = landRate(false, DEF_DOWN, 1000);
    const boss = landRate(true, DEF_DOWN, 1000);
    expect(plain).toBeGreaterThan(0.13);
    expect(plain).toBeLessThan(0.17);
    expect(boss).toBeGreaterThan(0.06);
    expect(boss).toBeLessThan(0.09);
  });

  it("a DoT that lands on a boss carries half its value and ticks for it", () => {
    const { state, source, target } = duel(true);
    while (!tryApplyEffect(state, source, target, POISON));
    expect(target.effects).toEqual([{ type: "dot-poison", duration: 3, value: 3.75, sourceId: source.id }]);
    tickDots(state, target);
    expect(target.hp).toBe(10_000 - 375); // 3.75% of 10 000
  });

  it("a stat debuff that lands on a boss carries half its value", () => {
    const { state, source, target } = duel(true);
    while (!tryApplyEffect(state, source, target, DEF_DOWN));
    expect(target.effects[0]).toMatchObject({ type: "def-down", value: 15 });
  });

  it("leaves a buff on a boss alone", () => {
    const { state, target } = duel(true);
    const buff: SkillEffect = { type: "atk-up", duration: 2, value: 30, chance: 100, apply: "self" };
    expect(landRate(true, buff)).toBe(1);
    tryApplyEffect(state, target, target, buff);
    expect(target.effects[0]).toMatchObject({ type: "atk-up", value: 30 });
  });

  it("buildEnemyTeam flags the entry marked boss, and only it", () => {
    const wave = [{ heroId: "deathknight", level: 19 }, { heroId: "lich", level: 22, boss: true }, { heroId: "skeleton", level: 15 }];
    expect(buildEnemyTeam(wave, DEFAULT_CONFIG, "nelychbo-boss").map((h) => h.boss)).toEqual([undefined, true, undefined]);
    const unmarked = wave.map(({ heroId, level }) => ({ heroId, level }));
    expect(buildEnemyTeam(unmarked, DEFAULT_CONFIG, "nelychbo-boss").map((h) => h.boss)).toEqual([undefined, undefined, undefined]);
  });
});
