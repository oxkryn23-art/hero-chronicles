/**
 * Rounds: every unit alive when a round starts has one turn in it (the
 * designer's rule, 2026-10-17). The ATB still decides who goes when, so a unit
 * twice as fast may act twice inside one round; that does not end it. The
 * round ends once every unit it started with has acted or fallen: a stunned
 * unit's skipped turn and a unit killed by its own DoT both count as its turn.
 * A unit that joins mid-round - a revived one, the next wave - joins the next.
 *
 * Rounds draw no RNG and change nothing in a fight by themselves. They are the
 * Arena's clock: its minigame `n` is played before the first turn of round
 * `n x MINIGAME_EVERY_ROUNDS`, the same moment for both players.
 */

import { grantBlessings, type BlessingGrant } from "./blessings";
import type { BattleState } from "./state";

/** A minigame before the first turn of round 3, 6, 9, ... (a placeholder). */
export const MINIGAME_EVERY_ROUNDS = 3;

/** Is `round` one the Arena plays a minigame before? */
export function isMinigameRound(round: number): boolean {
  return round > 0 && round % MINIGAME_EVERY_ROUNDS === 0;
}

/** The round minigame `n` is played before. */
export function minigameRound(n: number): number {
  return n * MINIGAME_EVERY_ROUNDS;
}

/** The first round after `round` with a minigame before it. */
export function nextMinigameRound(round: number): number {
  return (Math.floor(round / MINIGAME_EVERY_ROUNDS) + 1) * MINIGAME_EVERY_ROUNDS;
}

/**
 * Before a turn is picked: start the next round if the current one is done.
 * Returns the minigame due before the new round's first turn, or null (no
 * new round, or not a minigame round).
 */
export function roundGate(state: BattleState): number | null {
  const alive = new Set(state.units.filter((u) => u.alive).map((u) => u.id));
  state.roundPending = state.roundPending.filter((id) => alive.has(id));
  if (state.roundPending.length > 0) return null;
  state.round += 1;
  state.roundPending = state.units.filter((u) => u.alive).map((u) => u.id);
  if (state.logRounds) state.log.push({ type: "round-start", turn: state.turn, round: state.round });
  return isMinigameRound(state.round) ? state.round / MINIGAME_EVERY_ROUNDS : null;
}

/**
 * After a unit's turn: it has had its turn in this round, and whoever fell in
 * it is out of the round for good - raised later, it waits for the next one.
 * Dropped HERE, at the turn that killed it, not when the round is next asked:
 * by then a revive may have stood it up again and it would hold the round open.
 */
export function markActed(state: BattleState, unitId: string): void {
  const dead = new Set(state.units.filter((u) => !u.alive).map((u) => u.id));
  state.roundPending = state.roundPending.filter((id) => id !== unitId && !dead.has(id));
}

/** Minigame `n` was played: log it and give the winners their blessings. */
export function playMinigame(state: BattleState, n: number, grants: readonly BlessingGrant[]): void {
  state.log.push({ type: "minigame", turn: state.turn, round: state.round, n });
  grantBlessings(state, grants);
}

/**
 * The round of each turn in `order` (preview.ts projectTurns), on a copy of
 * the round's bookkeeping: `actingId` is the unit whose turn is pending now,
 * in `state.round`. The same prediction as the order itself, so a kill or a
 * revive in the coming turns can still move a round's start.
 */
export function projectRounds(state: BattleState, actingId: string | null, order: readonly string[]): number[] {
  const alive = state.units.filter((u) => u.alive).map((u) => u.id);
  let pending = state.roundPending.filter((id) => id !== actingId && alive.includes(id));
  let round = state.round;
  const out: number[] = [];
  for (const id of order) {
    if (pending.length === 0) {
      round += 1;
      pending = [...alive];
    }
    out.push(round);
    pending = pending.filter((p) => p !== id);
  }
  return out;
}
