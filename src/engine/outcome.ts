/**
 * Shared battle-resolution helpers used by both the all-at-once driver
 * (index.ts) and the manual stepper (manual.ts): the intro snapshot, the
 * win/lose/draw check, and the final result assembly.
 */

import type { UnitIntro } from "../types/events";
import type { BattleResult } from "../types/io";
import { toSnapshot, type BattleState } from "./state";

export type Outcome = "win" | "lose" | "draw";

/** Per-unit intro snapshot for the battle-start log event. */
export function introUnits(state: BattleState): UnitIntro[] {
  return state.units.map((u) => ({
    id: u.id,
    name: u.name,
    side: u.side,
    maxHp: u.maxHp,
    spd: u.base.spd,
  }));
}

/** Outcome from the ally perspective, or null if the battle continues. */
export function checkOutcome(state: BattleState): Outcome | null {
  const allyAlive = state.units.some((u) => u.alive && u.side === "ally");
  const enemyAlive = state.units.some((u) => u.alive && u.side === "enemy");
  if (!allyAlive && !enemyAlive) return "draw";
  if (!allyAlive) return "lose";
  if (!enemyAlive) return "win";
  return null;
}

/** Assemble the final BattleResult from a finished state. */
export function finalizeResult(
  seed: string | number,
  state: BattleState,
  outcome: Outcome,
): BattleResult {
  return {
    seed,
    outcome,
    turns: state.turn,
    log: state.log,
    survivors: {
      allies: state.units.filter((u) => u.alive && u.side === "ally").map((u) => u.id),
      enemies: state.units.filter((u) => u.alive && u.side === "enemy").map((u) => u.id),
    },
    finalState: state.units.map(toSnapshot),
  };
}
