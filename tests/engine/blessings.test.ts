/**
 * The Arena's blessings (src/engine/blessings.ts) in the engine: a layer over
 * every hero effect that multiplies, sixteen unit-turns of the whole field,
 * and a damage preview that counts them. The values are picked so that the
 * multiplicative layer and an additive one would land on different numbers.
 */
import { describe, expect, it } from "vitest";
import { nextActor } from "../../src/engine/atb";
import { BLESSING_TURNS, grantBlessings } from "../../src/engine/blessings";
import { computeDamage } from "../../src/engine/damage";
import { resolveBattle } from "../../src/engine/index";
import { resolveArena, type ArenaOutcome } from "../../src/engine/manual";
import { Rng } from "../../src/engine/rng";
import { initState } from "../../src/engine/state";
import type { HeroConfig } from "../../src/types/entities";
import type { Action, BattleInput } from "../../src/types/io";
import { KNIGHT, CLERIC, ROGUE, ORC, OGRE, GOBLIN } from "../../src/fixtures/heroes";
import type { MinigameRecord } from "../../src/engine/blessings";

const stats = { hp: 100000, atk: 300, def: 30, spd: 100, critRate: 0, critDmg: 50, acc: 0, res: 0 };
const poke = { id: "b.poke", name: "Poke", cooldown: 0, targetType: "enemy-single" as const, damageMultiplier: 100 };
const hero = (name: string, over: Partial<HeroConfig["stats"]> = {}): HeroConfig => ({ name, stats: { ...stats, ...over }, skills: [poke] });

function duel() {
  const state = initState([hero("A")], [hero("B")], new Rng(1), 100);
  return { state, a: state.units[0]!, b: state.units[1]! };
}

describe("the damage layer", () => {
  it("fury multiplies the damage atk-up already raised - never adds to its percent", () => {
    const { state, a, b } = duel();
    a.effects.push({ type: "atk-up", duration: 3, value: 50, sourceId: a.id });
    const plain = computeDamage(a, b, 100, false).amount; // atk 450 -> 225
    grantBlessings(state, [{ side: "ally", id: "fury" }]);
    const blessed = computeDamage(a, b, 100, false, state.blessings).amount;
    expect(plain).toBe(225);
    expect(blessed).toBe(Math.floor((225 * 130) / 100)); // 292
    // additive (atk-up 50 + fury 30 = +80 %) would give 270: not what the layer does
    expect(blessed).not.toBe(Math.floor(((Math.floor((300 * 180) / 100) * 30) / 60)));
  });

  it("bulwark cuts what def-down let through, after it - and only the defender's side's", () => {
    const { state, a, b } = duel();
    b.effects.push({ type: "def-down", duration: 3, value: 50, sourceId: a.id });
    const plain = computeDamage(a, b, 100, false).amount; // def 15 -> 300*30/45 = 200
    grantBlessings(state, [{ side: "enemy", id: "bulwark" }]);
    expect(plain).toBe(200);
    expect(computeDamage(a, b, 100, false, state.blessings).amount).toBe(140);
    // the attacker's own side holding it changes nothing on this hit
    const other = duel();
    grantBlessings(other.state, [{ side: "ally", id: "bulwark" }]);
    other.b.effects.push({ type: "def-down", duration: 3, value: 50, sourceId: other.a.id });
    expect(computeDamage(other.a, other.b, 100, false, other.state.blessings).amount).toBe(200);
  });

  it("fury against bulwark: both apply, each floored, and a hit never drops below 1", () => {
    const { state, a, b } = duel();
    grantBlessings(state, [{ side: "ally", id: "fury" }, { side: "enemy", id: "bulwark" }]);
    expect(computeDamage(a, b, 100, false).amount).toBe(150);
    expect(computeDamage(a, b, 100, false, state.blessings).amount).toBe(Math.floor((Math.floor((150 * 130) / 100) * 70) / 100));
    expect(computeDamage(a, b, 0, false, state.blessings).amount).toBe(1);
  });

  it("haste speeds the side's gauge: the slower unit with it goes first", () => {
    const run = (haste: boolean) => {
      const state = initState([hero("A", { spd: 100 })], [hero("B", { spd: 110 })], new Rng(1), 100);
      if (haste) grantBlessings(state, [{ side: "ally", id: "haste" }]);
      return nextActor(state)!.id;
    };
    expect(run(false)).toBe("enemy-0");
    expect(run(true)).toBe("ally-0"); // 100 x 1.2 = 120 > 110
  });

  it("renews a blessing won again instead of stacking it", () => {
    const { state, a, b } = duel();
    grantBlessings(state, [{ side: "ally", id: "fury" }]);
    state.turn = 5;
    grantBlessings(state, [{ side: "ally", id: "fury" }]);
    expect(state.blessings).toEqual([{ side: "ally", id: "fury", fromTurn: 6, untilTurn: 5 + BLESSING_TURNS }]);
    expect(computeDamage(a, b, 100, false, state.blessings).amount).toBe(195);
  });
});

describe("in a played Arena battle", () => {
  const INPUT: BattleInput = { allies: [KNIGHT, CLERIC, ROGUE], enemies: [ORC, OGRE, GOBLIN], seed: "blessings-played" };
  const opts = (minigames: MinigameRecord[]) => ({ controlled: ["ally", "enemy"] as ("ally" | "enemy")[], minigames });
  const firstSkill = (out: ArenaOutcome): Action | null => {
    if (out.status !== "awaiting") return null;
    const foes = out.actorSide === "ally" ? out.enemies : out.allies;
    return { skillId: out.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id };
  };
  /** Play up to the first minigame, then on with `grants` for it. */
  function playWith(minigames: MinigameRecord[], turns: number) {
    let actions: Action[] = [];
    let out = resolveArena(INPUT, actions, opts(minigames));
    for (let i = 0; i < turns; i++) {
      const next = firstSkill(out);
      if (!next) break;
      actions = [...actions, next];
      out = resolveArena(INPUT, actions, opts(minigames));
    }
    return { out, actions };
  }

  it("holds from the turn after the minigame through exactly sixteen unit-turns, both sides' counted", () => {
    const { out } = playWith([{ n: 1, grants: [{ side: "ally", id: "fury" }] }], 200);
    const log = out.status === "finished" ? out.result.log : out.log;
    const game = log.find((e) => e.type === "minigame")!;
    const applied = log.find((e) => e.type === "blessing-applied")!;
    const expired = log.find((e) => e.type === "blessing-expired")!;
    if (game.type !== "minigame" || applied.type !== "blessing-applied" || expired.type !== "blessing-expired") throw new Error("no blessing");
    expect(applied.untilTurn).toBe(game.turn + BLESSING_TURNS);
    expect(expired.turn).toBe(applied.untilTurn);
    // every turn in between is a unit-turn of either side
    const between = log.filter((e) => e.type === "turn-start" && e.turn > game.turn && e.turn <= expired.turn);
    expect(between).toHaveLength(BLESSING_TURNS);
    expect(new Set(between.map((e) => (e.type === "turn-start" ? e.unitId.split("-")[0] : "")))).toEqual(new Set(["ally", "enemy"]));
  });

  it("an ally's hit on its last blessed turn is blessed, on the next one not", () => {
    const records: MinigameRecord[] = [{ n: 1, grants: [{ side: "ally", id: "fury" }] }];
    const blessed = playWith(records, 200).out;
    const plain = playWith([{ n: 1, grants: [] }], 200).out;
    const logOf = (o: ArenaOutcome) => (o.status === "finished" ? o.result.log : o.log);
    const game = logOf(blessed).find((e) => e.type === "minigame")!;
    const until = game.turn + BLESSING_TURNS;
    const hitsIn = (o: ArenaOutcome, turn: number) =>
      logOf(o).filter((e) => e.type === "damage" && e.turn === turn && e.sourceId.startsWith("ally")).map((e) => (e.type === "damage" ? e.amount : 0));
    // the same battle until the minigame; the first blessed ally hit is bigger
    const firstAllyHit = logOf(blessed).find((e) => e.type === "damage" && e.turn > game.turn && e.sourceId.startsWith("ally"));
    if (firstAllyHit?.type !== "damage") throw new Error("no ally hit after the minigame");
    expect(hitsIn(blessed, firstAllyHit.turn)[0]!).toBeGreaterThan(hitsIn(plain, firstAllyHit.turn)[0]!);
    // and no blessing is in force on any awaiting state after `until`
    let actions: Action[] = [];
    let out = resolveArena(INPUT, actions, opts(records));
    for (let i = 0; i < 200 && out.status === "awaiting"; i++) {
      expect(out.blessings.length > 0).toBe(out.turn > game.turn && out.turn <= until);
      actions = [...actions, firstSkill(out)!];
      out = resolveArena(INPUT, actions, opts(records));
    }
  });

  it("the preview with fury on one side and bulwark on the other is the damage the cast lands", () => {
    const records: MinigameRecord[] = [{ n: 1, grants: [{ side: "ally", id: "fury" }, { side: "enemy", id: "bulwark" }] }];
    let actions: Action[] = [];
    let out = resolveArena(INPUT, actions, opts(records));
    let checked = 0;
    let differs = 0;
    for (let i = 0; i < 200 && out.status === "awaiting"; i++) {
      const next = firstSkill(out)!;
      const est = out.damagePreview[next.skillId]?.[next.targetId]?.[next.targetId];
      const held = out.blessings.length;
      const before = out.log.length;
      actions = [...actions, next];
      out = resolveArena(INPUT, actions, opts(records));
      const log = out.status === "finished" ? out.result.log : out.log;
      if (!est || held === 0) continue;
      const cast = log.slice(before);
      const dealt = cast
        .filter((e) => e.type === "damage" && e.targetId === next.targetId && e.sourceId !== next.targetId)
        .reduce((sum, e) => sum + (e.type === "damage" ? e.amount : 0), 0);
      if (dealt === 0) continue;
      expect([est.min, est.max]).toContain(dealt);
      checked += 1;
      // and the unblessed preview of the same cast would have said otherwise
      const unblessed = resolveArena(INPUT, actions.slice(0, -1), opts([{ n: 1, grants: [] }]));
      if (unblessed.status === "awaiting") {
        const plain = unblessed.damagePreview[next.skillId]?.[next.targetId]?.[next.targetId];
        if (plain && plain.min !== est.min) differs += 1;
      }
    }
    expect(checked).toBeGreaterThan(5);
    expect(differs).toBeGreaterThan(0);
  });

  it("replays exactly: the same input, actions and minigames give the same log", () => {
    const records: MinigameRecord[] = [{ n: 1, grants: [{ side: "enemy", id: "haste" }] }];
    const one = playWith(records, 120);
    const two = resolveArena(INPUT, one.actions, opts(records));
    expect(two).toEqual(one.out);
  });

  it("a guild-war battle rolls its minigames through the callback, the same each time", () => {
    const roll = (n: number) => (n % 2 === 1 ? [{ side: "ally" as const, id: "fury" as const }] : []);
    const a = resolveBattle(INPUT, undefined, { minigame: roll });
    const b = resolveBattle(INPUT, undefined, { minigame: roll });
    expect(a.log).toEqual(b.log);
    expect(a.log.some((e) => e.type === "blessing-applied" && e.side === "ally")).toBe(true);
  });
});
