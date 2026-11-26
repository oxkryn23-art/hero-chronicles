/**
 * Auto-battle policy: priority ordering, target selection, and the useWhen
 * gates that make autofarm sensible. Tested directly against DecisionContexts
 * so each rule is isolated; one integration test confirms it drives a real
 * battle deterministically through resolveBattle.
 */

import { describe, it, expect } from "vitest";
import { autoPolicy } from "../src/engine/policy";
import { resolveBattle } from "../src/index";
import { sampleBattleInput } from "../src/fixtures/heroes";
import type { Skill } from "../src/types/entities";
import type { DecisionContext, UnitView } from "../src/types/io";

function view(id: string, side: UnitView["side"], hp: number, maxHp = 1000, effects: UnitView["effects"] = []): UnitView {
  return { id, name: id, side, hp, maxHp, atb: 0, alive: true, effects, element: null };
}

function ctx(over: Partial<DecisionContext> & Pick<DecisionContext, "actor" | "availableSkills">): DecisionContext {
  return {
    turn: 1,
    allies: [over.actor],
    enemies: [view("enemy-0", "enemy", 1000)],
    fallenAllies: [],
    ...over,
  };
}

const basic: Skill = { id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 50 };

describe("autoPolicy priority", () => {
  it("picks the highest-priority eligible skill", () => {
    const nuke: Skill = { id: "nuke", name: "Nuke", cooldown: 3, targetType: "enemy-single", damageMultiplier: 200, auto: { priority: 20 } };
    const actor = view("ally-0", "ally", 1000);
    const action = autoPolicy(ctx({ actor, availableSkills: [basic, nuke] }));
    expect(action.skillId).toBe("nuke");
  });

  it("falls through to a lower-priority skill when the top one is gated out", () => {
    const heal: Skill = {
      id: "heal", name: "Heal", cooldown: 2, targetType: "ally-single", healMultiplier: 25,
      auto: { priority: 30, useWhen: [{ kind: "ally-below-hp-pct", pct: 50 }] },
    };
    const actor = view("ally-0", "ally", 1000); // full HP -> heal gated out
    const action = autoPolicy(ctx({ actor, allies: [actor], availableSkills: [heal, basic] }));
    expect(action.skillId).toBe("basic");
  });
});

describe("useWhen gates", () => {
  it("heals only when an ally is hurt, and aims at the most-hurt ally", () => {
    const heal: Skill = {
      id: "heal", name: "Heal", cooldown: 2, targetType: "ally-single", healMultiplier: 25,
      auto: { priority: 30, target: "most-hurt-ally", useWhen: [{ kind: "ally-below-hp-pct", pct: 60 }] },
    };
    const actor = view("ally-0", "ally", 1000);
    const hurt = view("ally-1", "ally", 200, 1000);
    const moreHurt = view("ally-2", "ally", 100, 1000);

    const full = autoPolicy(ctx({ actor, allies: [actor], availableSkills: [heal, basic] }));
    expect(full.skillId).toBe("basic"); // nobody hurt

    const action = autoPolicy(ctx({ actor, allies: [actor, hurt, moreHurt], availableSkills: [heal, basic] }));
    expect(action.skillId).toBe("heal");
    expect(action.targetId).toBe("ally-2"); // lowest HP%
  });

  it("saves AoE for a crowd (enemy-count-at-least)", () => {
    const aoe: Skill = {
      id: "aoe", name: "Screech", cooldown: 3, targetType: "all-enemies",
      effects: [{ type: "def-down", duration: 2, value: 40, chance: 100, apply: "all-enemies" }],
      auto: { priority: 20, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    };
    const actor = view("ally-0", "ally", 1000);

    const solo = autoPolicy(ctx({ actor, enemies: [view("enemy-0", "enemy", 1000)], availableSkills: [aoe, basic] }));
    expect(solo.skillId).toBe("basic");

    const crowd = autoPolicy(ctx({
      actor,
      enemies: [view("enemy-0", "enemy", 1000), view("enemy-1", "enemy", 1000)],
      availableSkills: [aoe, basic],
    }));
    expect(crowd.skillId).toBe("aoe");
  });

  it("does not re-apply a debuff the target already has", () => {
    const poison: Skill = {
      id: "poison", name: "Poison", cooldown: 2, targetType: "enemy-single", damageMultiplier: 60,
      effects: [{ type: "dot-poison", duration: 3, value: 5, chance: 100, apply: "primary-target" }],
      auto: { priority: 20, target: "lowest-hp-pct-enemy", useWhen: [{ kind: "target-missing-effect", effect: "dot-poison" }] },
    };
    const actor = view("ally-0", "ally", 1000);
    // Only enemy already poisoned -> poison gated out, use basic instead.
    const poisoned = view("enemy-0", "enemy", 1000, 1000, ["dot-poison"]);
    const action = autoPolicy(ctx({ actor, enemies: [poisoned], availableSkills: [poison, basic] }));
    expect(action.skillId).toBe("basic");
  });

  it("does not re-buff itself while the buff is active", () => {
    const guard: Skill = {
      id: "guard", name: "Guard", cooldown: 3, targetType: "self",
      effects: [{ type: "def-up", duration: 2, value: 30, chance: 100, apply: "self" }],
      auto: { priority: 30, useWhen: [{ kind: "self-missing-effect", effect: "def-up" }] },
    };
    const buffed = view("ally-0", "ally", 1000, 1000, ["def-up"]);
    const action = autoPolicy(ctx({ actor: buffed, allies: [buffed], availableSkills: [guard, basic] }));
    expect(action.skillId).toBe("basic");
  });
});

describe("targeting", () => {
  it("focus-fires the lowest-HP enemy by default", () => {
    const actor = view("ally-0", "ally", 1000);
    const enemies = [view("enemy-0", "enemy", 900), view("enemy-1", "enemy", 120), view("enemy-2", "enemy", 500)];
    const action = autoPolicy(ctx({ actor, enemies, availableSkills: [basic] }));
    expect(action.targetId).toBe("enemy-1");
  });

  it("breaks target ties by stable id", () => {
    const actor = view("ally-0", "ally", 1000);
    const enemies = [view("enemy-2", "enemy", 300), view("enemy-1", "enemy", 300)];
    const action = autoPolicy(ctx({ actor, enemies, availableSkills: [basic] }));
    expect(action.targetId).toBe("enemy-1"); // same HP -> lexically smallest id
  });
});

describe("autoPolicy in a real battle", () => {
  it("is deterministic and resolves the sample fight", () => {
    const input = sampleBattleInput("policy-seed");
    const a = resolveBattle(input); // default decisionMaker = autoPolicy
    const b = resolveBattle(input, autoPolicy);
    expect(a.log).toEqual(b.log);
    expect(["win", "lose", "draw"]).toContain(a.outcome);

    // Proof the priority policy does more than spam basics: the fast Rogue opens
    // with its top-priority Knockout (cd 0, no stun on enemies yet).
    const allyPrioritized = a.log.some(
      (e) =>
        e.type === "skill-used" &&
        ["rogue.knockout", "rogue.poison", "knight.smite", "cleric.heal", "cleric.blessing"].includes(
          e.skillId,
        ),
    );
    expect(allyPrioritized).toBe(true);
  });
});
