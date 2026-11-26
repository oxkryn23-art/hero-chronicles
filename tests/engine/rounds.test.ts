/**
 * Rounds (src/engine/rounds.ts): every unit alive when a round starts acts
 * once in it, and the Arena's minigame comes before the first turn of round
 * 4, 8, 12, ... The rounds are read off the log the engine writes - the
 * turns between two `round-start`s - never off a copy of the rule.
 */
import { describe, expect, it } from "vitest";
import { resolveBattle } from "../../src/engine/index";
import { resolveArena, resolveManual } from "../../src/engine/manual";
import { MINIGAME_EVERY_ROUNDS, markActed, roundGate } from "../../src/engine/rounds";
import { initState } from "../../src/engine/state";
import { Rng } from "../../src/engine/rng";
import type { HeroConfig } from "../../src/types/entities";
import type { BattleEvent } from "../../src/types/events";
import type { Action, BattleInput } from "../../src/types/io";
import { KNIGHT, CLERIC, ROGUE, ORC, OGRE, GOBLIN } from "../../src/fixtures/heroes";

const stats = { hp: 5000, atk: 40, def: 60, critRate: 0, critDmg: 50, acc: 0, res: 0 };
const poke = { id: "r.poke", name: "Poke", cooldown: 0, targetType: "enemy-single" as const, damageMultiplier: 50 };
const unit = (name: string, spd: number, extra: Partial<HeroConfig> = {}): HeroConfig => ({
  name, stats: { ...stats, spd }, skills: [poke], ...extra,
});

/** The units that had a turn in each round, in order, from a log with rounds. */
function roundsOf(log: readonly BattleEvent[]): string[][] {
  const out: string[][] = [];
  for (const e of log) {
    if (e.type === "round-start") out.push([]);
    else if (e.type === "turn-start") out[out.length - 1]!.push(e.unitId);
  }
  return out;
}

const withRounds = (input: BattleInput) => resolveBattle(input, undefined, { minigame: () => [] }).log;

describe("a round", () => {
  it("ends only once the slowest unit has acted - a unit twice as fast acts twice in it", () => {
    const input: BattleInput = {
      allies: [unit("Swift", 200), unit("Slow", 100)],
      enemies: [unit("Foe", 100)],
      seed: "rounds-spd",
      maxTurns: 30,
    };
    const rounds = roundsOf(withRounds(input));
    expect(rounds.length).toBeGreaterThan(3);
    for (const turns of rounds.slice(0, -1)) {
      // every unit of the round once, the fast one twice
      expect(new Set(turns)).toEqual(new Set(["ally-0", "ally-1", "enemy-0"]));
      expect(turns.filter((id) => id === "ally-0")).toHaveLength(2);
      expect(turns.filter((id) => id === "ally-1")).toHaveLength(1);
    }
  });

  it("does not wait for a unit that fell before its turn", () => {
    const input: BattleInput = {
      allies: [unit("Killer", 150, { stats: { ...stats, atk: 4000, spd: 150 } }), unit("Tank", 90)],
      enemies: [unit("Glass", 100, { stats: { ...stats, hp: 10, spd: 100 } }), unit("Wall", 80)],
      seed: "rounds-death",
      maxTurns: 12,
    };
    const log = withRounds(input);
    const fell = log.findIndex((e) => e.type === "unit-defeated" && e.unitId === "enemy-0");
    expect(fell).toBeGreaterThan(-1);
    const glassActed = log.slice(0, fell).some((e) => e.type === "turn-start" && e.unitId === "enemy-0");
    expect(glassActed).toBe(false);
    // round 2 started without the fallen one ever acting in round 1
    expect(roundsOf(log).length).toBeGreaterThan(1);
  });

  it("counts a stunned unit's skipped turn as its turn", () => {
    const stunner = {
      id: "r.stun", name: "Stun", cooldown: 0, targetType: "enemy-single" as const, damageMultiplier: 10,
      effects: [{ type: "stun" as const, duration: 1, chance: 100, apply: "primary-target" as const }],
    };
    const input: BattleInput = {
      allies: [{ name: "Stunner", stats: { ...stats, spd: 300 }, skills: [stunner] }],
      enemies: [unit("Victim", 100)],
      seed: "rounds-stun",
      maxTurns: 20,
    };
    const log = withRounds(input);
    expect(log.some((e) => e.type === "turn-skipped" && e.unitId === "enemy-0")).toBe(true);
    const rounds = roundsOf(log);
    for (const turns of rounds.slice(0, -1)) expect(turns).toContain("enemy-0");
    expect(rounds.length).toBeGreaterThan(2);
  });

  it("takes a unit raised mid-round into the NEXT round, not the one running", () => {
    const state = initState([unit("A", 100), unit("B", 100)], [unit("C", 100)], new Rng(1), 50);
    roundGate(state);
    expect(state.round).toBe(1);
    // B falls before its turn, A and C act: the round is over without B
    state.units[1]!.alive = false;
    markActed(state, "ally-0");
    markActed(state, "enemy-0");
    // B stands up again before the next pick: round 1 does not wait for it
    state.units[1]!.alive = true;
    roundGate(state);
    expect(state.round).toBe(2);
    expect(state.roundPending).toEqual(["ally-0", "ally-1", "enemy-0"]);
  });

  it("changes nothing in a battle without minigames: no round event, the same log", () => {
    const input: BattleInput = { allies: [KNIGHT, CLERIC, ROGUE], enemies: [ORC, OGRE, GOBLIN], seed: "rounds-off" };
    const plain = resolveBattle(input).log;
    expect(plain.some((e) => e.type === "round-start" || e.type === "minigame")).toBe(false);
    const counted = withRounds(input).filter((e) => e.type !== "round-start" && e.type !== "minigame");
    expect(counted).toEqual(plain);
  });
});

describe("the minigame's moment", () => {
  const INPUT: BattleInput = { allies: [KNIGHT, CLERIC, ROGUE], enemies: [ORC, OGRE, GOBLIN], seed: "rounds-minigame" };

  /** Play every turn with its first skill on the first living foe until the battle stops for something else. */
  function playOn(minigames: { n: number; grants: [] }[]) {
    let actions: Action[] = [];
    let out = resolveArena(INPUT, actions, { controlled: ["ally", "enemy"], minigames });
    for (let i = 0; i < 400 && out.status === "awaiting"; i++) {
      const foes = out.actorSide === "ally" ? out.enemies : out.allies;
      actions = [...actions, { skillId: out.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id }];
      out = resolveArena(INPUT, actions, { controlled: ["ally", "enemy"], minigames });
    }
    return out;
  }

  it("stops the replay before the first turn of round 3, and of round 6 once 1 is played", () => {
    const first = playOn([]);
    expect(first.status).toBe("minigame");
    if (first.status !== "minigame") return;
    expect(first.n).toBe(1);
    expect(first.round).toBe(MINIGAME_EVERY_ROUNDS);
    // nothing of round 3 has been played: the log ends on its round-start
    expect(first.log[first.log.length - 1]).toEqual({ type: "round-start", turn: first.turn, round: 3 });

    const second = playOn([{ n: 1, grants: [] }]);
    expect(second.status).toBe("minigame");
    if (second.status !== "minigame") return;
    expect(second.n).toBe(2);
    expect(second.round).toBe(2 * MINIGAME_EVERY_ROUNDS);
    expect(second.log.some((e) => e.type === "minigame" && e.n === 1 && e.round === 3)).toBe(true);
  });

  it("is where the timeline said: the first projected turn of round 3 is the turn after the stop", () => {
    // the awaiting state's projection, read on the last turn of round 2
    let actions: Action[] = [];
    const opts = { controlled: ["ally", "enemy"] as ("ally" | "enemy")[], minigames: [] };
    let out = resolveArena(INPUT, actions, opts);
    let lastSeen: { order: string[]; rounds: number[] } | null = null;
    while (out.status === "awaiting") {
      lastSeen = { order: out.turnOrder, rounds: out.turnRounds };
      expect(out.nextMinigameRound).toBe(3);
      const foes = out.actorSide === "ally" ? out.enemies : out.allies;
      actions = [...actions, { skillId: out.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id }];
      out = resolveArena(INPUT, actions, opts);
    }
    expect(out.status).toBe("minigame");
    if (out.status !== "minigame" || !lastSeen) return;
    // on the last turn of round 2 the very next projected turn is round 3's first
    expect(lastSeen.rounds[0]).toBe(3);
    expect(out.turnRounds[0]).toBe(3);
    expect(out.turnOrder[0]).toBe(lastSeen.order[0]);
  });

  it("the projected round of every coming turn is the round the engine then plays it in", () => {
    const records = [1, 2, 3, 4, 5].map((n) => ({ n, grants: [] }));
    const opts = { controlled: ["ally", "enemy"] as ("ally" | "enemy")[], minigames: records };
    let actions: Action[] = [];
    let out = resolveArena(INPUT, actions, opts);
    const seen: { turn: number; order: string[]; rounds: number[] }[] = [];
    for (let i = 0; i < 300 && out.status === "awaiting"; i++) {
      seen.push({ turn: out.turn, order: out.turnOrder, rounds: out.turnRounds });
      const foes = out.actorSide === "ally" ? out.enemies : out.allies;
      actions = [...actions, { skillId: out.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id }];
      out = resolveArena(INPUT, actions, opts);
    }
    const log = out.status === "finished" ? out.result.log : out.log;
    // the real actor and round of every turn, from the log
    const actual = new Map<number, { id: string; round: number }>();
    let round = 0;
    for (const e of log) {
      if (e.type === "round-start") round = e.round;
      if (e.type === "turn-start") actual.set(e.turn, { id: e.unitId, round });
    }
    let compared = 0;
    for (const s of seen) {
      // as far as the order came true: a kill or a speed change ends the prediction
      for (let k = 0; k < s.order.length; k++) {
        const real = actual.get(s.turn + 1 + k);
        if (!real || real.id !== s.order[k]) break;
        expect(s.rounds[k], `turn ${s.turn + 1 + k}, projected on turn ${s.turn}`).toBe(real.round);
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(100);
    expect(new Set([...actual.values()].map((a) => a.round)).size).toBeGreaterThan(8);
  });

  it("is never a stop in PvE: resolveManual has no minigames", () => {
    const out = resolveManual(INPUT, []);
    expect(out.status).toBe("awaiting");
    if (out.status === "awaiting") expect(out.nextMinigameRound).toBeNull();
  });
});
