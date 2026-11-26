/**
 * When a crit is rolled (the designer's rule, 2026-10-05):
 *  - a single-target spell rolls ONE crit per cast, before its hits — every hit
 *    of the cast crits or none does (the crit later decides the hit count and
 *    the take, so it has to be known before the first hit);
 *  - an AoE spell rolls per target — each target's hits share that target's
 *    roll, and targets crit independently of one another.
 * It used to be one roll per hit.
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { Rng } from "../../src/engine/rng";
import { initState } from "../../src/engine/state";
import type { HeroConfig, Skill } from "../../src/types/entities";
import type { BattleEvent } from "../../src/types/events";

function hero(name: string, critRate: number): HeroConfig {
  return {
    name,
    stats: { hp: 1_000_000, atk: 100, def: 0, spd: 100, critRate, critDmg: 50, acc: 0, res: 0 },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 }],
  };
}

const FLURRY: Skill = { id: "flurry", name: "Flurry", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10, hits: 3 };
const STORM: Skill = { id: "storm", name: "Storm", cooldown: 0, targetType: "all-enemies", damageMultiplier: 10, hits: 2 };

/** Cast `skill` once per seed; return each cast's damage events. */
function casts(skill: Skill, seeds: number): BattleEvent[][] {
  const out: BattleEvent[][] = [];
  for (let s = 0; s < seeds; s++) {
    const state = initState([hero("Caster", 50)], [hero("A", 0), hero("B", 0), hero("C", 0)], new Rng(`crit-${s}`), 999);
    const caster = state.units[0]!;
    resolveSkill(state, caster, skill, state.units[1]!.id);
    out.push(state.log.filter((e) => e.type === "damage"));
  }
  return out;
}

const critOf = (e: BattleEvent) => (e.type === "damage" ? e.crit : null);
const targetOf = (e: BattleEvent) => (e.type === "damage" ? e.targetId : null);

describe("crit roll", () => {
  it("single-target: every hit of one cast shares one crit roll", () => {
    const all = casts(FLURRY, 200);
    for (const hits of all) {
      expect(hits).toHaveLength(3);
      expect(new Set(hits.map(critOf)).size, "one cast mixed crit and non-crit hits").toBe(1);
    }
    // ... and the roll is still a roll: both outcomes occur across casts.
    const outcomes = new Set(all.map((h) => critOf(h[0]!)));
    expect(outcomes).toEqual(new Set([true, false]));
  });

  it("AoE: each target's hits share that target's roll, and targets roll independently", () => {
    const all = casts(STORM, 200);
    let mixedAcrossTargets = 0;
    for (const hits of all) {
      expect(hits).toHaveLength(6); // 3 targets x 2 hits
      const byTarget = new Map<string, Set<boolean | null>>();
      for (const h of hits) {
        const t = String(targetOf(h));
        if (!byTarget.has(t)) byTarget.set(t, new Set());
        byTarget.get(t)!.add(critOf(h));
      }
      for (const [t, crits] of byTarget) expect(crits.size, `target ${t} mixed crit and non-crit hits`).toBe(1);
      const perTarget = [...byTarget.values()].map((s) => [...s][0]);
      if (new Set(perTarget).size > 1) mixedAcrossTargets++;
    }
    // One roll for the whole AoE would never produce a cast where some
    // targets crit and others do not.
    expect(mixedAcrossTargets).toBeGreaterThan(0);
  });
});
