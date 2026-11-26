/**
 * A multi-hit spell plays every hit (the designer's rule, 2026-10-07): when the
 * target dies before the last hit, the rest still land - logged with their
 * number, marked `overkill` - and the death comes after the last one. The
 * extra damage shows, but it changes nothing: no HP below 0, no spill onto
 * another target, no drain from it, no RNG drawn for it.
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { applyDamageToUnit } from "../../src/engine/apply";
import { Rng } from "../../src/engine/rng";
import { initState, type BattleState } from "../../src/engine/state";
import type { BattleEvent } from "../../src/types/events";
import type { HeroConfig, Skill } from "../../src/types/entities";

function hero(name: string, hp: number): HeroConfig {
  return {
    name,
    // DEF 30 = DEF_CONST halves every hit exactly: 100% of 2000 ATK -> 1000.
    stats: { hp, atk: 2000, def: 30, spd: 100, critRate: 0, critDmg: 50, acc: 0, res: 0 },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 }],
  };
}

const TRIPLE: Skill = { id: "triple", name: "Triple", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100, hits: 3 };

function cast(targetHp: number[], skill: Skill = TRIPLE, casterHp = 100_000): BattleState {
  const state = initState([hero("Knight", 100_000)], targetHp.map((hp, i) => hero(`T${i}`, hp)), new Rng("overkill"), 999);
  state.units[0]!.hp = casterHp;
  resolveSkill(state, state.units[0]!, skill, state.units[1]!.id);
  return state;
}

const line = (e: BattleEvent) =>
  e.type === "damage" ? `damage ${e.targetId} #${e.hitIndex} -${e.amount} hp ${e.remainingHp}${e.overkill ? " overkill" : ""}`
  : e.type === "unit-defeated" ? `defeated ${e.unitId}`
  : e.type;

describe("a multi-hit spell when its target dies before the last hit", () => {
  it("logs every hit, the ones after the kill with their number, and the defeat after the last", () => {
    // 1500 HP: the second hit kills, the third still lands
    expect(cast([1500]).log.map(line)).toEqual([
      "skill-used",
      "damage enemy-0 #0 -1000 hp 500",
      "damage enemy-0 #1 -1000 hp 0",
      "damage enemy-0 #2 -1000 hp 0 overkill",
      "defeated enemy-0",
    ]);
  });

  it("a kill on the first hit plays the other two, and the defeat is logged once", () => {
    const log = cast([300]).log;
    expect(log.filter((e) => e.type === "damage").map((e) => e.type === "damage" && e.hitIndex)).toEqual([0, 1, 2]);
    expect(log.filter((e) => e.type === "unit-defeated")).toHaveLength(1);
    expect(log.at(-1)).toMatchObject({ type: "unit-defeated", unitId: "enemy-0" });
  });

  it("a kill on the last hit is as before: no overkill key anywhere", () => {
    const log = cast([2500]).log;
    expect(log.map(line)).toEqual([
      "skill-used",
      "damage enemy-0 #0 -1000 hp 1500",
      "damage enemy-0 #1 -1000 hp 500",
      "damage enemy-0 #2 -1000 hp 0",
      "defeated enemy-0",
    ]);
    expect(log.some((e) => "overkill" in e)).toBe(false);
  });

  it("the dead stay at 0 HP and dead", () => {
    const t = cast([1500]).units[1]!;
    expect(t.hp).toBe(0);
    expect(t.alive).toBe(false);
  });

  it("the extra hits never spill onto another target of an AoE", () => {
    const AOE: Skill = { ...TRIPLE, targetType: "all-enemies" };
    const killed = cast([1500, 10_000], AOE);
    const lived = cast([10_000, 10_000], AOE);
    expect(killed.units[2]!.hp).toBe(7000);
    expect(killed.units[2]!.hp).toBe(lived.units[2]!.hp);
    // the first target's defeat comes after ITS last hit, before the second target's hits
    expect(killed.log.map(line).slice(1, 5)).toEqual([
      "damage enemy-0 #0 -1000 hp 500",
      "damage enemy-0 #1 -1000 hp 0",
      "damage enemy-0 #2 -1000 hp 0 overkill",
      "defeated enemy-0",
    ]);
  });

  it("a drain heals only from the HP the hits actually removed", () => {
    const DRAIN: Skill = { ...TRIPLE, drainPct: 50 };
    // 1500 removed (not 3000): 750 healed
    expect(cast([1500], DRAIN, 50_000).units[0]!.hp).toBe(50_750);
  });

  it("draws no RNG for the extra hits: the stream after the cast is the same as without a kill", () => {
    const killed = cast([300]);
    const lived = cast([10_000]);
    expect(killed.rng.getState()).toEqual(lived.rng.getState());
  });

  it("a DoT tick on the dead does nothing and logs nothing", () => {
    const state = cast([300]);
    const before = state.log.length;
    expect(applyDamageToUnit(state, state.units[1]!, 100, { kind: "dot", sourceId: "ally-0", effect: "dot-poison" })).toBe(0);
    expect(state.log.length).toBe(before);
  });
});
