/**
 * The PC battle HUD's reading of the Arena's rounds and blessings
 * (pcBattle.ts): held to a battle the ENGINE plays (resolveArena), never to a
 * hand-written log - the rounds against its `turnRounds`, the blessing lines
 * against the blessings its own awaiting state says are in force.
 */
import { describe, expect, it } from "vitest";
import { resolveArena, type ArenaOutcome } from "../../../../src/engine/manual";
import { BLESSING_TURNS, type MinigameRecord } from "../../../../src/engine/blessings";
import { KNIGHT, CLERIC, ROGUE, ORC, OGRE, GOBLIN } from "../../../../src/fixtures/heroes";
import type { Action, BattleInput } from "../../../../src/types/io";
import type { BattleEvent } from "../api";
import { blessingLines, blessingName, blessingsAt, logRounds, minigameMarkerAt, mirrorBlessingEvents, playedAt } from "./pcBattle";

const INPUT: BattleInput = { allies: [KNIGHT, CLERIC, ROGUE], enemies: [ORC, OGRE, GOBLIN], seed: "pc-arena-hud" };
const both = ["ally", "enemy"] as ("ally" | "enemy")[];

/** Every awaiting state of the battle, first skill on the first living foe. */
function play(minigames: MinigameRecord[], turns = 160) {
  const states: ArenaOutcome[] = [];
  let actions: Action[] = [];
  let out = resolveArena(INPUT, actions, { controlled: both, minigames });
  for (let i = 0; i < turns && out.status === "awaiting"; i++) {
    states.push(out);
    const foes = out.actorSide === "ally" ? out.enemies : out.allies;
    actions = [...actions, { skillId: out.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id }];
    out = resolveArena(INPUT, actions, { controlled: both, minigames });
  }
  return { states, last: out };
}

describe("the turn order's minigame marker", () => {
  it("sits before the first turn of round 3, exactly where the engine then stops for it", () => {
    const { states, last } = play([]);
    expect(last.status).toBe("minigame");
    let seenAt: number | null = null;
    for (const s of states) {
      if (s.status !== "awaiting") continue;
      const rounds = [s.round, ...s.turnRounds];
      const at = minigameMarkerAt(rounds);
      if (at === null) continue;
      // the marker's entry is the first turn of round 3 in the engine's projection
      expect(rounds[at]).toBe(3);
      expect(rounds[at - 1]).toBe(2);
      seenAt = at;
    }
    // on the last turn of round 2 the marker is right after the acting unit
    expect(seenAt).toBe(1);
  });

  it("reads the rounds of turns already in the log off the engine's round-starts", () => {
    const { last } = play([{ n: 1, grants: [] }], 60);
    const log = (last.status === "finished" ? last.result.log : last.log) as unknown as BattleEvent[];
    const rounds = logRounds(log);
    const starts = log.filter((e) => e.type === "turn-start").length;
    expect(rounds).toHaveLength(starts);
    expect(rounds[0]).toBe(1);
    expect(Math.max(...rounds)).toBeGreaterThan(4);
    // never down, at most one round a turn
    for (let i = 1; i < rounds.length; i++) expect(rounds[i]! - rounds[i - 1]!).toBeGreaterThanOrEqual(0);
  });
});

describe("the blessing lines", () => {
  it("name the side's blessings and the turns left, as the engine's own state counts them", () => {
    const records: MinigameRecord[] = [{ n: 1, grants: [{ side: "enemy", id: "bulwark" }] }];
    const { states } = play(records, 120);
    let shown = 0;
    for (const s of states) {
      if (s.status !== "awaiting") continue;
      const log = s.log as unknown as BattleEvent[];
      const at = blessingsAt(log, log.length);
      const played = playedAt(log, log.length);
      expect(at.map((b) => `${b.side}:${b.id}:${b.untilTurn}`)).toEqual(s.blessings.map((b) => `${b.side}:${b.id}:${b.untilTurn}`));
      expect(blessingLines(at, "ally", played)).toEqual([]);
      const foe = blessingLines(at, "enemy", played);
      if (s.blessings.length) {
        shown += 1;
        expect(foe).toEqual([`BULWARK -30% DMG TAKEN · ${s.blessings[0]!.untilTurn - (s.turn - 1)}`]);
      }
    }
    expect(shown).toBe(BLESSING_TURNS);
  });

  it("says sixteen right after the minigame, before any turn of the round", () => {
    const { last } = play([], 200);
    if (last.status !== "minigame") throw new Error("expected the minigame stop");
    // the log of the stop plus the blessing the record gives, as the next replay logs them
    const log = [
      ...(last.log as unknown as BattleEvent[]),
      { type: "minigame", turn: last.turn, round: last.round, n: last.n },
      { type: "blessing-applied", turn: last.turn, side: "ally", blessing: "fury", untilTurn: last.turn + BLESSING_TURNS },
    ];
    expect(blessingLines(blessingsAt(log, log.length), "ally", playedAt(log, log.length))).toEqual([`FURY +30% DMG · ${BLESSING_TURNS}`]);
  });

  it("names each blessing from the engine's numbers", () => {
    expect(blessingName("fury")).toBe("FURY +30% DMG");
    expect(blessingName("bulwark")).toBe("BULWARK -30% DMG TAKEN");
    expect(blessingName("haste")).toBe("HASTE +20% SPD");
  });

  it("swaps the sides for the player who plays the engine's enemy side", () => {
    const log: BattleEvent[] = [{ type: "blessing-applied", turn: 3, side: "enemy", blessing: "haste", untilTurn: 19 }];
    expect(blessingsAt(mirrorBlessingEvents(log), 1)).toEqual([{ side: "ally", id: "haste", untilTurn: 19 }]);
  });
});
