/**
 * Revive (lich 3, 2026-10-09; ENGINE_VERSION 13, narrowed in 15): the units of
 * the caster's side that fell in the CURRENT wave stand up again with
 * `revivePct` % of their max HP (at least 1), their effects gone, their gauge
 * empty. Never a unit of an earlier wave: the designer found the lich raising
 * the monsters cut down two waves before into a fight they were never in
 * (2026-10-17, nelychbo-8, recorded with tools/dungeon_walk).
 *
 * Three guards, each with its own test below, each fails alone when taken out:
 *   - what is raised: this wave's fallen only (`raisableAllies`, actions.ts);
 *   - the engine: a revive with nobody to raise is not offered and a
 *     decision naming it is refused (`castable`, turn.ts);
 *   - the AI: it never picks such a revive, whatever the kit's hints say
 *     (policy.ts), and what it is told lies dead is this wave's fallen.
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { validateSkillHits } from "../../src/engine/hits";
import { resolveBattle } from "../../src/engine/index";
import { autoActionForManual, resolveManual } from "../../src/engine/manual";
import { autoPolicy } from "../../src/engine/policy";
import { Rng } from "../../src/engine/rng";
import { initState, markFallen, spawnNextWave, toView, type BattleState, type Unit } from "../../src/engine/state";
import { runTurn } from "../../src/engine/turn";
import { BONEGOLEM, LICH, SKELETON, WITCH, ZOMBIE } from "../../src/fixtures/heroes";
import type { HeroConfig, Skill } from "../../src/types/entities";
import type { DecisionContext, DecisionMaker } from "../../src/types/io";

const RAISE: Skill = {
  id: "raise", name: "Raise", cooldown: 6, targetType: "self", revivePct: 30,
  auto: { priority: 30, useWhen: [{ kind: "fallen-allies-at-least", n: 1 }] },
};
const BASIC: Skill = { id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100 };

function unit(name: string, hp: number, skills: Skill[] = [BASIC]): HeroConfig {
  return { name, stats: { hp, atk: 100, def: 30, spd: 100, critRate: 0, critDmg: 50, acc: 0, res: 0 }, skills };
}

/** Kill as the engine does (markFallen), with the leftovers a death leaves. */
function fell(state: BattleState, u: Unit): void {
  u.hp = 0;
  markFallen(state, u);
  u.effects = [{ type: "dot-poison", duration: 2, value: 7.5, sourceId: "ally-0" }];
  u.atb = 640;
}

/**
 * One hero; a first wave of two that the hero cut down; then the reviver's
 * wave with a Guard beside him (`guardDown`: the Guard has fallen too).
 */
function twoWaves(guardDown: boolean) {
  const state = initState([unit("Hero", 5000)], [unit("Ghoul", 1000), unit("Wight", 777)], new Rng("revive"), 999,
    [[unit("Lich", 3000, [BASIC, RAISE]), unit("Guard", 900)]]);
  for (const u of state.units.filter((x) => x.side === "enemy")) fell(state, u);
  spawnNextWave(state);
  const lich = state.units.find((u) => u.name === "Lich")!;
  const guard = state.units.find((u) => u.name === "Guard")!;
  if (guardDown) fell(state, guard);
  return { state, lich, guard };
}

const revived = (state: Pick<BattleState, "log">) =>
  state.log.filter((e) => e.type === "unit-revived").map((e) => (e as { unitId: string }).unitId);

describe("revive: what it raises", () => {
  it("raises the units of its side that fell in THIS wave, never an earlier wave's", () => {
    const { state, lich, guard } = twoWaves(true);
    resolveSkill(state, lich, RAISE, lich.id);
    expect(revived(state)).toEqual([guard.id]);
    expect([guard.alive, guard.hp, guard.effects.length, guard.atb]).toEqual([true, 270, 0, 0]);
    // the first wave's two stay where they fell
    expect(state.units.filter((u) => u.name === "Ghoul" || u.name === "Wight").map((u) => u.alive)).toEqual([false, false]);
  });

  it("never raises the other side's dead, and leaves the living alone", () => {
    const { state, lich, guard } = twoWaves(true);
    const hero = state.units[0]!;
    fell(state, hero);
    resolveSkill(state, lich, RAISE, lich.id);
    expect(hero.alive).toBe(false);
    expect(lich.hp).toBe(3000);
    expect(revived(state)).toEqual([guard.id]);
  });

  it("a unit raised and cut down again in the same wave may be raised again", () => {
    const { state, lich, guard } = twoWaves(true);
    resolveSkill(state, lich, RAISE, lich.id);
    fell(state, guard);
    resolveSkill(state, lich, RAISE, lich.id);
    expect(revived(state)).toEqual([guard.id, guard.id]);
  });

  it("brings a unit back with at least 1 HP", () => {
    const { state, lich, guard } = twoWaves(true);
    resolveSkill(state, lich, { ...RAISE, revivePct: 0.01 }, lich.id);
    expect(guard.hp).toBe(1);
  });

  it("draws no RNG", () => {
    const { state } = twoWaves(true);
    const before = state.rng.nextFloat();
    const again = twoWaves(true);
    resolveSkill(again.state, again.lich, RAISE, again.lich.id);
    expect(again.state.rng.nextFloat()).toBe(before);
  });

  it("is refused on a skill aimed at enemies", () => {
    expect(validateSkillHits({ ...RAISE, targetType: "all-enemies" })).toHaveLength(1);
    expect(validateSkillHits(RAISE)).toEqual([]);
  });
});

describe("revive: the engine offers and accepts it only with someone of this wave to raise", () => {
  /** The lich's turn, decided by `decide`; what it was offered and what it cast. */
  function lichTurn(guardDown: boolean, decide: DecisionMaker) {
    const { state, lich, guard } = twoWaves(guardDown);
    let offered: string[] = [];
    let told: string[] = [];
    runTurn(state, lich, (ctx) => {
      offered = ctx.availableSkills.map((s) => s.id);
      told = ctx.fallenAllies.map((u) => u.id);
      return decide(ctx);
    });
    const cast = state.log.filter((e) => e.type === "skill-used").map((e) => (e as { skillId: string }).skillId);
    return { offered, told, cast, raised: revived(state), guard };
  }
  const alwaysRaise: DecisionMaker = (ctx) => ({ skillId: "raise", targetId: ctx.actor.id });

  it("an earlier wave's dead are not someone to raise: not offered, and a decision naming it falls back", () => {
    const t = lichTurn(false, alwaysRaise);
    expect(t.offered).toEqual(["basic"]);
    expect(t.cast).toEqual(["basic"]);
    expect(t.raised).toEqual([]);
  });

  it("with an ally of this wave down it is offered and cast", () => {
    const t = lichTurn(true, alwaysRaise);
    expect(t.offered).toEqual(["basic", "raise"]);
    expect(t.cast).toEqual(["raise"]);
    expect(t.raised).toEqual([t.guard.id]);
  });

  it("the decision-maker is told only this wave's fallen", () => {
    expect(lichTurn(false, autoPolicy).told).toEqual([]);
    const t = lichTurn(true, autoPolicy);
    expect(t.told).toEqual([t.guard.id]);
  });

  it("a manual fight's awaiting state names the same fallen, and the auto step raises them", () => {
    // both sides controlled, so the lich's own turn awaits a decision
    const input = {
      allies: [{ ...unit("Hero", 40_000), stats: { ...unit("Hero", 40_000).stats, atk: 400, spd: 300 } }],
      enemies: [unit("Ghoul", 300)],
      enemyWaves: [[unit("Lich", 8000, [BASIC, RAISE]), unit("Guard", 300)]],
      seed: "revive-manual",
    };
    const opts = { controlled: ["ally", "enemy"] as ("ally" | "enemy")[] };
    // the hero kills the Ghoul, then (wave 2) the Guard; the lich only answers with his basic
    const actions: { skillId: string; targetId: string }[] = [];
    let s = resolveManual(input, actions, opts);
    for (let i = 0; i < 40 && s.status === "awaiting"; i++) {
      const guardDown = s.enemies.some((u) => u.name === "Guard" && !u.alive);
      if (s.actorSide === "enemy" && guardDown) break;
      const target = s.actorSide === "ally"
        ? (s.enemies.find((u) => u.alive && u.name !== "Lich") ?? s.enemies.find((u) => u.alive)!)
        : s.allies[0]!;
      actions.push({ skillId: "basic", targetId: target.id });
      s = resolveManual(input, actions, opts);
    }
    expect(s.status).toBe("awaiting");
    if (s.status !== "awaiting") return;
    expect([s.wave, s.actorSide]).toEqual([2, "enemy"]);
    const guard = s.enemies.find((u) => u.name === "Guard")!;
    const ghoul = s.enemies.find((u) => u.name === "Ghoul")!;
    expect([guard.alive, ghoul.alive]).toEqual([false, false]);
    expect(s.raisableIds).toEqual([guard.id]); // not the Ghoul of wave 1
    expect(autoActionForManual(input, actions, opts)?.skillId).toBe("raise");
    // a raising that waits for two of the fallen: one of THIS wave is not two, the Ghoul does not count
    const two: Skill = { ...RAISE, auto: { priority: 30, useWhen: [{ kind: "fallen-allies-at-least", n: 2 }] } };
    const input2 = { ...input, enemyWaves: [[unit("Lich", 8000, [BASIC, two]), unit("Guard", 300)]] };
    expect(autoActionForManual(input2, actions, opts)?.skillId).toBe("basic");
  });
});

describe("revive in the auto policy", () => {
  const ctx = (fallen: number, skills: Skill[]): DecisionContext => {
    const { state, lich, guard } = twoWaves(true);
    return {
      turn: 1, actor: toView(lich), availableSkills: skills,
      allies: [toView(lich)], enemies: [toView(state.units[0]!)],
      fallenAllies: [guard].slice(0, fallen).map(toView),
    };
  };

  it("casts it only when an ally lies dead", () => {
    expect(autoPolicy(ctx(0, [BASIC, RAISE])).skillId).toBe("basic");
    expect(autoPolicy(ctx(1, [BASIC, RAISE])).skillId).toBe("raise");
  });

  it("never picks a revive with nobody to raise, even one with no hint to say so", () => {
    const bare: Skill = { ...RAISE, auto: { priority: 99 } };
    expect(autoPolicy(ctx(0, [BASIC, bare])).skillId).toBe("basic");
    expect(autoPolicy(ctx(1, [BASIC, bare])).skillId).toBe("raise");
  });
});

describe("revive in a battle", () => {
  it("the raised fight on in the reviver's wave, and the log replays byte for byte", () => {
    const input = {
      allies: [{ ...unit("Hero", 40_000), stats: { ...unit("Hero", 40_000).stats, atk: 400, spd: 140 } }],
      enemies: [unit("Ghoul", 600), unit("Wight", 600)],
      enemyWaves: [[unit("Lich", 8000, [BASIC, RAISE]), unit("Guard", 600), unit("Guard", 600)]],
      seed: "revive-battle",
    };
    const log = resolveBattle(input).log;
    const raisedAt = log.findIndex((e) => e.type === "unit-revived");
    expect(raisedAt).toBeGreaterThan(log.findIndex((e) => e.type === "wave-start"));
    const raised = revived({ log });
    // only the Guards (enemy-3, enemy-4) - never the Ghoul or the Wight of wave 1
    expect(raised.length).toBeGreaterThan(0);
    expect(raised.every((id) => id === "enemy-3" || id === "enemy-4")).toBe(true);
    expect(log.slice(raisedAt).some((e) => e.type === "turn-start" && raised.includes(e.unitId))).toBe(true);
    expect(JSON.stringify(resolveBattle(input).log)).toBe(JSON.stringify(log));
  });

  /** The real kits, Nelychbo row 8 as its published scenes field it: two waves of four, then the lich and two golems. */
  // the kits at their base stats; a team that clears two waves and outlasts the third
  const team = (atk: number) => [0, 1, 2, 3].map((i) => ({ ...unit(`Hero${i}`, 80_000), stats: { ...unit("x", 80_000).stats, atk, spd: 120 + i } }));
  // the lich far the tankiest, so the team's focus fire takes his golems first
  const tankyLich: HeroConfig = { ...LICH, stats: { ...LICH.stats, hp: 60_000 } };

  it("the real lich raises only his own wave's fallen, over many seeds", () => {
    let raisedAny = 0;
    for (let s = 0; s < 40; s++) {
      const log = resolveBattle({
        allies: team(600),
        enemies: [WITCH, ZOMBIE, ZOMBIE, WITCH],
        enemyWaves: [[WITCH, SKELETON, SKELETON, WITCH], [tankyLich, BONEGOLEM, BONEGOLEM]],
        seed: `row8-${s}`,
      }).log;
      const third = log.find((e) => e.type === "wave-start" && (e as { wave: number }).wave === 3) as { units: { id: string }[] } | undefined;
      if (!third) continue;
      const own = new Set(third.units.map((u) => u.id));
      for (const id of revived({ log })) {
        expect(own.has(id), `seed ${s}: raised ${id}`).toBe(true);
        raisedAny++;
      }
    }
    expect(raisedAny, "the lich raised a golem in at least one fight").toBeGreaterThan(0);
  });

  it("the lich alone in his wave never casts his raising", () => {
    for (let s = 0; s < 20; s++) {
      const log = resolveBattle({
        allies: team(600),
        enemies: [WITCH, ZOMBIE, ZOMBIE, WITCH],
        enemyWaves: [[tankyLich]],
        seed: `alone-${s}`,
      }).log;
      const lichCasts = log.filter((e) => e.type === "skill-used" && (e as { skillId: string }).skillId.startsWith("lich."));
      expect(lichCasts.length, `seed ${s}: the lich acts`).toBeGreaterThan(6); // past his raising's cooldown
      expect(lichCasts.some((e) => (e as { skillId: string }).skillId === "lich.raise-the-fallen"), `seed ${s}`).toBe(false);
      expect(revived({ log })).toEqual([]);
    }
  });
});
