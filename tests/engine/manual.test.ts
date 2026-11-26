/**
 * Manual stepping: deterministic replay, correct awaiting context, enemies
 * auto-resolved, and driving recorded actions to a finished battle.
 */

import { describe, it, expect } from "vitest";
import { autoActionForManual, INSTAKILL_SKILL, resolveManual, SET_ENEMIES_1HP_SKILL } from "../../src/engine/manual";
import { resolveBattle } from "../../src/engine/index";
import { KNIGHT, CLERIC, ROGUE, GOBLIN } from "../../src/fixtures/heroes";
import type { HeroConfig } from "../../src/types/entities";
import type { Action, BattleInput } from "../../src/types/io";
import type { ManualOutcome } from "../../src/engine/manual";

const PARTY: BattleInput = {
  allies: [KNIGHT, CLERIC, ROGUE],
  enemies: [GOBLIN],
  seed: "manual-seed",
};

/** Drive a manual battle to the end, picking the first skill on the first enemy. */
function playToEnd(input: BattleInput): { outcome: ManualOutcome; steps: number } {
  let actions: Action[] = [];
  let out = resolveManual(input, actions);
  let steps = 0;
  while (out.status === "awaiting" && steps < 1000) {
    const action: Action = { skillId: out.availableSkills[0]!.id, targetId: out.enemies[0]!.id };
    actions = [...actions, action];
    out = resolveManual(input, actions);
    steps++;
  }
  return { outcome: out, steps };
}

describe("resolveManual determinism", () => {
  it("returns an identical outcome for the same input + actions", () => {
    const a = resolveManual(PARTY, []);
    const b = resolveManual(PARTY, []);
    expect(a).toEqual(b);
  });

  it("stays identical after recording an action", () => {
    const first = resolveManual(PARTY, []);
    expect(first.status).toBe("awaiting");
    if (first.status !== "awaiting") return;
    const action: Action = { skillId: first.availableSkills[0]!.id, targetId: first.enemies[0]!.id };
    expect(resolveManual(PARTY, [action])).toEqual(resolveManual(PARTY, [action]));
  });
});

describe("awaiting context", () => {
  it("stops at the first ally turn with usable skills and targets", () => {
    const out = resolveManual(PARTY, []);
    expect(out.status).toBe("awaiting");
    if (out.status !== "awaiting") return;

    expect(out.actorId.startsWith("ally-")).toBe(true);
    expect(out.availableSkills.length).toBeGreaterThan(0);
    expect(out.enemies.length).toBe(1);
    // The log leads up to the current decision.
    expect(out.log[0]!.type).toBe("battle-start");
    expect(out.log.some((e) => e.type === "turn-start" && e.unitId === out.actorId)).toBe(true);
  });

  it("auto-resolves enemy turns before the first ally decision", () => {
    const tank: HeroConfig = {
      name: "Tank",
      stats: { hp: 100000, atk: 100, def: 300, spd: 90, critRate: 0, critDmg: 0, acc: 0, res: 0 },
      skills: [{ id: "hit", name: "Hit", cooldown: 0, targetType: "enemy-single", damageMultiplier: 50 }],
    };
    const speedy: HeroConfig = {
      name: "Speedy",
      stats: { hp: 5000, atk: 100, def: 300, spd: 900, critRate: 0, critDmg: 0, acc: 0, res: 0 },
      skills: [{ id: "poke", name: "Poke", cooldown: 0, targetType: "enemy-single", damageMultiplier: 5 }],
    };
    const out = resolveManual({ allies: [tank], enemies: [speedy], seed: "enemy-first" }, []);

    expect(out.status).toBe("awaiting");
    if (out.status !== "awaiting") return;
    expect(out.actorId).toBe("ally-0"); // only the ally is ever asked
    // The fast enemy already acted (auto) before the ally's turn.
    expect(out.log.some((e) => e.type === "skill-used" && e.sourceId === "enemy-0")).toBe(true);
  });
});

describe("driving to a finish", () => {
  it("reaches a finished result via recorded actions", () => {
    const { outcome, steps } = playToEnd(PARTY);
    expect(outcome.status).toBe("finished");
    if (outcome.status !== "finished") return;
    expect(outcome.result.outcome).toBe("win");
    expect(steps).toBeGreaterThan(0);
    expect(outcome.result.log.at(-1)!.type).toBe("battle-end");
  });

  it("each recorded action advances the battle (no infinite stall)", () => {
    const before = resolveManual(PARTY, []);
    if (before.status !== "awaiting") throw new Error("expected awaiting");
    const action: Action = { skillId: before.availableSkills[0]!.id, targetId: before.enemies[0]!.id };
    const after = resolveManual(PARTY, [action]);
    // Either finished, or awaiting a later point (more log than before).
    if (after.status === "awaiting") {
      expect(after.log.length).toBeGreaterThan(before.log.length);
    } else {
      expect(after.status).toBe("finished");
    }
  });
});

describe("autoActionForManual (in-battle autoplay)", () => {
  it("returns a valid available-skill action + target for the current turn", () => {
    const awaiting = resolveManual(PARTY, []);
    if (awaiting.status !== "awaiting") throw new Error("expected awaiting");
    const action = autoActionForManual(PARTY, []);
    expect(action).not.toBeNull();
    expect(awaiting.availableSkills.some((s) => s.id === action!.skillId)).toBe(true);
    const ids = [...awaiting.allies, ...awaiting.enemies].map((u) => u.id);
    expect(ids).toContain(action!.targetId);
  });

  it("returns null once the battle is finished", () => {
    const { actions } = driveByAuto();
    expect(autoActionForManual(PARTY, actions)).toBeNull();
  });

  it("INVARIANT: auto-stepping is byte-identical to a one-shot autoPolicy resolve", () => {
    const { outcome } = driveByAuto();
    expect(outcome.status).toBe("finished");
    if (outcome.status !== "finished") return;
    // resolveBattle's default decision-maker IS autoPolicy — same seed, same
    // choices each turn, so the whole BattleResult must match exactly.
    expect(outcome.result).toEqual(resolveBattle(PARTY));
  });
});

describe("instakill sentinel (dev) + lastWave flag", () => {
  const KILL: Action = { skillId: INSTAKILL_SKILL, targetId: "*" };
  // 3 waves total (basic → basic → boss-shaped).
  const MULTI: BattleInput = {
    allies: [KNIGHT, CLERIC, ROGUE],
    enemies: [GOBLIN],
    enemyWaves: [[GOBLIN], [GOBLIN]],
    seed: "kill-seed",
  };

  it("lastWave is false while waves remain", () => {
    const first = resolveManual(MULTI, []);
    expect(first.status).toBe("awaiting");
    if (first.status !== "awaiting") return;
    expect(first.wave).toBe(1);
    expect(first.lastWave).toBe(false);
  });

  it("an instakill clears the CURRENT wave + advances; the run wins only after the last", () => {
    let out = resolveManual(MULTI, [KILL]);
    expect(out.status).toBe("awaiting");
    if (out.status === "awaiting") expect([out.wave, out.lastWave]).toEqual([2, false]);

    out = resolveManual(MULTI, [KILL, KILL]);
    expect(out.status).toBe("awaiting");
    if (out.status === "awaiting") expect([out.wave, out.lastWave]).toEqual([3, true]); // boss/final stage

    out = resolveManual(MULTI, [KILL, KILL, KILL]);
    expect(out.status).toBe("finished");
    if (out.status === "finished") expect(out.result.outcome).toBe("win");
  });

  it("is deterministic (consumes no RNG): identical result on re-resolve", () => {
    expect(resolveManual(MULTI, [KILL])).toEqual(resolveManual(MULTI, [KILL]));
  });

  // The client groups a log into beats and only appends to a beat opened by a
  // `skill-used` (Battle.svelte's toBeats). Without this marker every event
  // became its own beat, so a 4-enemy wipe reported ONE victim to the
  // killing-blow hook and held deathWaitMs four times over. Asserted here at
  // the engine boundary because toBeats itself lives in a Svelte component's
  // instance scope and cannot be imported by a test.
  it("logs ONE skill-used naming every victim, before any damage", () => {
    const WIDE: BattleInput = {
      allies: [KNIGHT, CLERIC, ROGUE],
      enemies: [GOBLIN, GOBLIN, GOBLIN, GOBLIN],
      seed: "kill-wide",
    };
    // one wave, so wiping it FINISHES the battle — the finished outcome
    // carries its log on `result`, the awaiting one carries it directly
    const out = resolveManual(WIDE, [KILL]);
    expect(out.status).toBe("finished");
    const log = out.status === "finished" ? out.result.log : out.log;

    const casts = log.filter((e) => e.type === "skill-used");
    expect(casts.length, "exactly one cast marker for the whole wipe").toBe(1);
    const cast = casts[0]! as { skillId: string; sourceId: string; targetIds: string[] };
    expect(cast.skillId).toBe(INSTAKILL_SKILL);

    const defeated = log.filter((e) => e.type === "unit-defeated")
      .map((e) => (e as { unitId: string }).unitId);
    expect(defeated.length, "all four enemies died").toBe(4);
    // every victim is named by the cast — this is what the hook reads
    expect([...cast.targetIds].sort()).toEqual([...defeated].sort());

    // ordering matters: a marker AFTER the damage would open a new beat
    // instead of the one those events need to attach to
    const castAt = log.findIndex((e) => e.type === "skill-used");
    const firstDamageAt = log.findIndex((e) => e.type === "damage");
    expect(castAt).toBeGreaterThanOrEqual(0);
    expect(castAt).toBeLessThan(firstDamageAt);
    // and it belongs to the instakill's own turn, not the previous one
    expect((cast as unknown as { turn: number }).turn)
      .toBe((log[castAt - 1] as { turn: number }).turn);
    expect(log[castAt - 1]!.type, "the turn-start it belongs to").toBe("turn-start");
  });
});

describe("set-1hp sentinel (dev)", () => {
  const SET1HP: Action = { skillId: SET_ENEMIES_1HP_SKILL, targetId: "*" };

  it("sets every living enemy to 1 HP, consumes a turn, kills nobody", () => {
    const before = resolveManual(PARTY, []);
    if (before.status !== "awaiting") throw new Error("expected awaiting");
    expect(before.enemies.every((e) => e.hp > 1)).toBe(true);
    const turnBefore = before.turn;

    const after = resolveManual(PARTY, [SET1HP]);
    expect(after.status).toBe("awaiting"); // nobody died from this
    if (after.status !== "awaiting") return;
    expect(after.enemies.every((e) => e.hp === 1)).toBe(true);
    expect(after.enemies.every((e) => e.alive)).toBe(true);
    expect(after.turn).toBeGreaterThan(turnBefore); // consumed a real turn
    // A "damage" (not "unit-defeated") entry landed for the reduction.
    expect(after.log.some((e) => e.type === "damage" && (e as { remainingHp?: number }).remainingHp === 1)).toBe(true);
    expect(after.log.some((e) => e.type === "unit-defeated")).toBe(false);
  });

  it("the very next real hit is then a killing blow", () => {
    let out = resolveManual(PARTY, [SET1HP]);
    if (out.status !== "awaiting") throw new Error("expected awaiting");
    const finish: Action = { skillId: out.availableSkills[0]!.id, targetId: out.enemies[0]!.id };
    out = resolveManual(PARTY, [SET1HP, finish]);
    // Either the enemy died from that one hit (log shows it), or (if the
    // party has more than one enemy queued) at least the targeted one is dead.
    const targetId = out.status === "awaiting" ? out.enemies[0]!.id : undefined;
    if (out.status === "awaiting") {
      const target = out.enemies.find((e) => e.id === targetId);
      expect(target?.alive).toBe(false);
    } else {
      expect(out.status).toBe("finished");
    }
  });

  it("is deterministic (consumes no RNG): identical result on re-resolve", () => {
    expect(resolveManual(PARTY, [SET1HP])).toEqual(resolveManual(PARTY, [SET1HP]));
  });

  it("the sentinel can't be reached via a normal skill lookup — it isn't in availableSkills", () => {
    const out = resolveManual(PARTY, []);
    if (out.status !== "awaiting") throw new Error("expected awaiting");
    expect(out.availableSkills.some((s) => s.id === SET_ENEMIES_1HP_SKILL)).toBe(false);
  });
});

/** Drive PARTY purely by the AI's chosen action each turn (in-battle autoplay). */
function driveByAuto(): { outcome: ManualOutcome; actions: Action[] } {
  let actions: Action[] = [];
  let out = resolveManual(PARTY, actions);
  let guard = 0;
  while (out.status === "awaiting" && guard++ < 1000) {
    actions = [...actions, autoActionForManual(PARTY, actions)!];
    out = resolveManual(PARTY, actions);
  }
  return { outcome: out, actions };
}
