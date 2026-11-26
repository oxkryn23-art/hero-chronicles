/**
 * Does a ranked win pay? One place for the rules against win trading (the PvP
 * audit of 2026-11-10, S1/P2/S6), read by pvp-live.ts's settle().
 *
 * What the audit found: two scripted accounts played the 12 unit-turns the
 * old floor asked for in 2 s, the per-winner cap let a pair trade 10 paid wins
 * a day, a guest could be the losing alt for free, the anti-abuse review saw
 * nothing when the winners swapped - and an honest winner whose opponent left
 * was told "short-match" and got nothing.
 *
 * Two questions, kept apart because they answer different things:
 *
 * - `fightUnrewarded`: was this a FIGHT? It must have left its pick, lasted
 *   `minFightMs` on the server's clock, and either ended on the field with
 *   `minTurnsForReward` unit-turns and `minOwnTurns` real moves from each
 *   player, or been lost by the loser leaving it (a forfeit after the start,
 *   going quiet, turns auto-taken) while the winner was there and moving.
 *   Leaving is the loser's choice, so it never costs the winner his win - but
 *   it is also the one an alt can make for free, which is why the second
 *   question holds for it just the same.
 *
 * - `pairUnrewarded`: may THESE TWO accounts pay each other? Not when they are
 *   linked (one address or device, abuse.ts linkedVia), and not past `maxRewardedWinsPerPairPerDay` paid wins between them today,
 *   both directions counted together.
 *
 * A pair verdict also freezes the LOSER's Elo (`freezesElo`): an alt on the
 * same device must not be a way to sink a rating either. A fight verdict does not - a quick forfeit costs its Elo as any
 * loss does (and counts towards the queue's cooldown, pvp-live.ts).
 *
 * Pure: every fact comes in as an argument, so the tests can make each one.
 */

export type FightUnrewarded = "short-match" | "too-fast";
export type PairUnrewarded = "linked" | "pair-cap";

export interface FightFacts {
  /** The match left its pick (a fight was built). */
  started: boolean;
  /** Fight start to settlement, on the server's clock. */
  fightMs: number;
  /** Unit-turns taken, both sides. */
  unitTurns: number;
  /** Moves the winner / the loser made themselves (act), never one the server took for them. */
  winnerOwnTurns: number;
  loserOwnTurns: number;
  /** The loser left it: forfeit pressed after the start, gone past matchStaleMs, or turns auto-taken. */
  loserLeft: boolean;
}

export interface FightRules {
  minFightMs: number;
  minTurnsForReward: number;
  minOwnTurns: number;
}

/** Why this fight pays its winner nothing, or null when it was one. */
export function fightUnrewarded(f: FightFacts, rules: FightRules): FightUnrewarded | null {
  if (!f.started) return "short-match";
  if (f.fightMs < rules.minFightMs) return "too-fast";
  if (f.loserLeft) return f.winnerOwnTurns >= 1 ? null : "short-match";
  if (f.unitTurns < rules.minTurnsForReward) return "short-match";
  if (f.winnerOwnTurns < rules.minOwnTurns || f.loserOwnTurns < rules.minOwnTurns) return "short-match";
  return null;
}

export interface PairFacts {
  /** One address or device between them (abuse.ts linkedVia). */
  linked: boolean;
  /** Paid wins between these two today, either way, before this one. */
  paidToday: number;
}

/** Why these two accounts pay each other nothing, or null. */
export function pairUnrewarded(p: PairFacts, rules: { maxRewardedWinsPerPairPerDay: number }): PairUnrewarded | null {
  if (p.linked) return "linked";
  if (p.paidToday >= rules.maxRewardedWinsPerPairPerDay) return "pair-cap";
  return null;
}

/** A pair verdict under which nobody's Elo moves - the loser's included. */
export function freezesElo(reason: PairUnrewarded | null): boolean {
  return reason === "linked";
}
