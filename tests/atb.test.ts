/**
 * Turn order (ATB) + per-own-turn cooldown cadence — both internal mechanics,
 * tested directly against the engine internals.
 */

import { describe, it, expect } from "vitest";
import { Rng } from "../src/engine/rng";
import { initState } from "../src/engine/state";
import { nextActor, peekNextActor } from "../src/engine/atb";
import { resolveBattle } from "../src/index";
import type { HeroConfig } from "../src/types/entities";

function dummy(name: string, spd: number, skills: HeroConfig["skills"]): HeroConfig {
  return {
    name,
    stats: { hp: 100000, atk: 100, def: 300, spd, critRate: 0, critDmg: 0, acc: 0, res: 0 },
    skills,
  };
}

const basic: HeroConfig["skills"] = [
  { id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 },
];

describe("ATB turn order", () => {
  it("lets the faster unit act, and act more often", () => {
    const state = initState(
      [dummy("Fast", 200, basic)],
      [dummy("Slow", 100, basic)],
      new Rng("atb"),
      9999,
    );

    const acts: string[] = [];
    for (let i = 0; i < 30; i++) acts.push(nextActor(state)!.id);

    // Fast (2x speed) should take roughly twice as many turns.
    const fast = acts.filter((id) => id === "ally-0").length;
    const slow = acts.filter((id) => id === "enemy-0").length;
    expect(acts[0]).toBe("ally-0"); // fastest goes first
    expect(fast).toBeGreaterThan(slow);
    expect(fast).toBeGreaterThanOrEqual(slow * 2 - 1);
  });

  it("breaks exact ties by battle order (stable)", () => {
    const state = initState(
      [dummy("A", 100, basic)],
      [dummy("B", 100, basic)],
      new Rng("tie"),
      9999,
    );
    // Equal speed: ally (earlier in battle order) wins the first turn.
    expect(nextActor(state)!.id).toBe("ally-0");
  });
});

describe("peekNextActor — the turn-order arrow", () => {
  it("agrees with nextActor on the same state, without mutating it", () => {
    // The client draws the "who's next" arrow from this. If the two rules can
    // disagree, the arrow points at a unit that does not then act — which is
    // exactly the bug this function was added to fix.
    const make = () =>
      initState(
        [dummy("A", 118, basic), dummy("B", 104, basic)],
        [dummy("C", 82, basic), dummy("D", 96, basic)],
        new Rng("peek"),
        9999,
      );

    for (let turn = 0; turn < 40; turn++) {
      const state = make();
      // Wind the field forward a different amount each iteration so the check
      // covers many different ATB configurations, not just the opening one.
      for (let i = 0; i < turn; i++) nextActor(state);

      const before = state.units.map((u) => u.atb);
      const peeked = peekNextActor(state)!.id;
      expect(state.units.map((u) => u.atb)).toEqual(before); // pure

      expect(nextActor(state)!.id).toBe(peeked);
    }
  });

  it("does NOT pick the highest-ATB unit when a faster one is further back", () => {
    // The rule this replaced. Guards against anyone "simplifying" peekNextActor
    // back into a max-atb reduce: those two are genuinely different rules.
    const state = initState(
      [dummy("Slow-but-ahead", 50, basic)],
      [dummy("Fast-but-behind", 200, basic)],
      new Rng("differs"),
      9999,
    );
    state.units[0]!.atb = 900; // 2 ticks to 1000
    state.units[1]!.atb = 800; // 1 tick  to 1000

    const highestAtb = [...state.units].sort((a, b) => b.atb - a.atb)[0]!.id;
    expect(highestAtb).toBe("ally-0");

    expect(peekNextActor(state)!.id).toBe("enemy-0");
    expect(nextActor(state)!.id).toBe("enemy-0");
  });

  it("returns null when nobody is alive", () => {
    const state = initState([dummy("A", 100, basic)], [dummy("B", 100, basic)], new Rng("dead"), 9999);
    for (const u of state.units) u.alive = false;
    expect(peekNextActor(state)).toBeNull();
  });
});

describe("cooldowns count the caster's own turns", () => {
  it("locks a cd-3 skill for the right cadence", () => {
    // Priority order: nuke first (cd 3), basic second (cd 0). The auto policy
    // takes the nuke whenever it's available.
    const attacker = dummy("Attacker", 120, [
      { id: "nuke", name: "Nuke", cooldown: 3, targetType: "enemy-single", damageMultiplier: 30 },
      { id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 },
    ]);
    const wall = dummy("Wall", 80, basic); // slow + tanky enough to survive

    const result = resolveBattle({ allies: [attacker], enemies: [wall], seed: "cd", maxTurns: 40 });

    const attackerSkills = result.log
      .filter((e) => e.type === "skill-used" && e.sourceId === "ally-0")
      .map((e) => (e as { skillId: string }).skillId);

    // nuke, then 2 turns of basic while it's on cooldown, repeating.
    expect(attackerSkills.slice(0, 6)).toEqual([
      "nuke", "basic", "basic", "nuke", "basic", "basic",
    ]);
  });
});
