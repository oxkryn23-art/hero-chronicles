/**
 * The rules a ranked win is paid by (src/game/pvpRewardGate.ts), each fact on
 * its own - pvp-modes.test.ts plays them through real matches.
 */
import { describe, expect, it } from "vitest";
import { fightUnrewarded, freezesElo, pairUnrewarded, type FightFacts, type PairFacts } from "../../src/game/pvpRewardGate";
import { DEFAULT_CONFIG } from "../../src/game/config";

const LIVE = DEFAULT_CONFIG.pvp.live;
const fight = (over: Partial<FightFacts> = {}): FightFacts => ({
  started: true, fightMs: 120_000, unitTurns: 40, winnerOwnTurns: 20, loserOwnTurns: 20, loserLeft: false, ...over,
});
const pair = (over: Partial<PairFacts> = {}): PairFacts => ({ linked: false, paidToday: 0, ...over });

describe("was it a fight?", () => {
  it("a fight that ended on the field, long enough, both players moving: paid", () => {
    expect(fightUnrewarded(fight(), LIVE)).toBeNull();
  });

  it("no fight at all (it never left the pick) pays nothing", () => {
    expect(fightUnrewarded(fight({ started: false, fightMs: 0, unitTurns: 0 }), LIVE)).toBe("short-match");
  });

  it("under minFightMs of the server's clock is too fast, whatever else it had", () => {
    expect(fightUnrewarded(fight({ fightMs: LIVE.minFightMs - 1 }), LIVE)).toBe("too-fast");
    expect(fightUnrewarded(fight({ fightMs: LIVE.minFightMs }), LIVE)).toBeNull();
    expect(fightUnrewarded(fight({ fightMs: LIVE.minFightMs - 1, loserLeft: true }), LIVE)).toBe("too-fast");
  });

  it("ended on the field: minTurnsForReward unit-turns and minOwnTurns of each player's own", () => {
    expect(fightUnrewarded(fight({ unitTurns: LIVE.minTurnsForReward - 1 }), LIVE)).toBe("short-match");
    expect(fightUnrewarded(fight({ unitTurns: LIVE.minTurnsForReward }), LIVE)).toBeNull();
    expect(fightUnrewarded(fight({ loserOwnTurns: LIVE.minOwnTurns - 1 }), LIVE)).toBe("short-match");
    expect(fightUnrewarded(fight({ winnerOwnTurns: LIVE.minOwnTurns - 1 }), LIVE)).toBe("short-match");
    expect(fightUnrewarded(fight({ loserOwnTurns: LIVE.minOwnTurns, winnerOwnTurns: LIVE.minOwnTurns }), LIVE)).toBeNull();
  });

  it("the loser left: a winner who moved is paid, however few turns there were", () => {
    expect(fightUnrewarded(fight({ loserLeft: true, unitTurns: 3, loserOwnTurns: 0, winnerOwnTurns: 1 }), LIVE)).toBeNull();
    expect(fightUnrewarded(fight({ loserLeft: true, unitTurns: 3, loserOwnTurns: 0, winnerOwnTurns: 0 }), LIVE)).toBe("short-match");
  });
});

describe("may these two pay each other?", () => {
  const rules = { maxRewardedWinsPerPairPerDay: LIVE.maxRewardedWinsPerPairPerDay };
  it("two strangers under the cap: yes", () => {
    expect(pairUnrewarded(pair(), rules)).toBeNull();
    expect(pairUnrewarded(pair({ paidToday: rules.maxRewardedWinsPerPairPerDay - 1 }), rules)).toBeNull();
  });
  it("past the pair's cap: no, and the Elo of the loser still moves", () => {
    const r = pairUnrewarded(pair({ paidToday: rules.maxRewardedWinsPerPairPerDay }), rules);
    expect(r).toBe("pair-cap");
    expect(freezesElo(r)).toBe(false);
  });
  it("linked: no - and nobody's Elo moves", () => {
    const r = pairUnrewarded(pair({ linked: true }), rules);
    expect(r).toBe("linked");
    expect(freezesElo(r)).toBe(true);
  });
});
