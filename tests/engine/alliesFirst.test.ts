/**
 * `BattleInput.alliesFirst` (ENGINE_VERSION 16, the designer 2026-10-18): the
 * first round is every ally, then every enemy, each side by SPD, whatever the
 * gauges say; from the second round the ATB decides as always. Nelychbo 1-1,
 * the tutorial's fight, is the only battle that sets it
 * (tests/game/tutorialFirstTurn.test.ts holds the real one).
 */
import { describe, expect, it } from "vitest";
import { resolveBattle } from "../../src/engine/index";
import { resolveManual } from "../../src/engine/manual";
import { Rng } from "../../src/engine/rng";
import { initState } from "../../src/engine/state";
import { nextActor, peekNextActor } from "../../src/engine/atb";
import type { HeroConfig } from "../../src/types/entities";
import type { BattleInput } from "../../src/types/io";

const basic: HeroConfig["skills"] = [
  { id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 1 },
];
/** Tough and harmless: nobody falls in the first rounds, so the order is all that moves. */
const unit = (name: string, spd: number, hp = 1_000_000): HeroConfig => ({
  name,
  stats: { hp, atk: 10, def: 1000, spd, critRate: 0, critDmg: 0, acc: 0, res: 0 },
  skills: basic,
});

// the slow allies, the fast enemies; ally-1 and enemy-1 the faster of each side
const input = (alliesFirst: boolean): BattleInput => ({
  allies: [unit("Slow", 50), unit("Less slow", 60)],
  enemies: [unit("Fast", 120), unit("Fastest", 200)],
  seed: "allies-first",
  maxTurns: 40,
  ...(alliesFirst ? { alliesFirst: true } : {}),
});
const turnsOf = (i: BattleInput) => resolveBattle(i).log.flatMap((e) => (e.type === "turn-start" ? [String(e.unitId)] : []));

describe("alliesFirst", () => {
  it("round 1: every ally by SPD, then every enemy by SPD - against faster enemies", () => {
    expect(turnsOf(input(true)).slice(0, 4)).toEqual(["ally-1", "ally-0", "enemy-1", "enemy-0"]);
  });

  it("without it the gauges decide from the first turn", () => {
    expect(turnsOf(input(false))[0]).toBe("enemy-1");
  });

  it("round 2 is the ATB's again, from gauges the opening never moved", () => {
    const opened = turnsOf(input(true)).slice(4, 12);
    // the same order a battle without the opening plays from its start
    expect(opened).toEqual(turnsOf(input(false)).slice(0, 8));
  });

  it("passes over a unit that fell before its place in the order", () => {
    const i = input(true);
    // ally-1 kills enemy-1 with its first blow
    i.allies[1] = { ...unit("Killer", 60), stats: { ...unit("Killer", 60).stats, atk: 100_000 } };
    i.enemies[1] = unit("Fastest", 200, 10);
    const turns = turnsOf(i);
    expect(turns.slice(0, 3)).toEqual(["ally-1", "ally-0", "enemy-0"]);
  });

  it("the next actor and the coming turns the manual state shows are the turns then played", () => {
    const out = resolveManual(input(true), []);
    expect(out.status).toBe("awaiting");
    if (out.status !== "awaiting") return;
    expect(out.actorId).toBe("ally-1");
    expect(out.nextActorId).toBe("ally-0");
    // the projection after the pending turn: the rest of the opening, then the ATB
    expect(out.turnOrder.slice(0, 3)).toEqual(turnsOf(input(true)).slice(1, 4));
  });

  it("nextActor and peekNextActor agree inside the opening, and a peek moves nothing", () => {
    const state = initState(input(true).allies, input(true).enemies, new Rng("x"), 99, [], true);
    for (let i = 0; i < 4; i++) {
      const peek = peekNextActor(state)!.id;
      const at = state.openingAt;
      expect(peekNextActor(state)!.id).toBe(peek);
      expect(state.openingAt).toBe(at);
      expect(nextActor(state)!.id).toBe(peek);
    }
  });

  it("replays to the same log", () => {
    expect(JSON.stringify(resolveBattle(input(true)).log)).toBe(JSON.stringify(resolveBattle(input(true)).log));
  });
});
