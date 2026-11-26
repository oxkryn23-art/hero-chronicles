/**
 * Sudden death (ENGINE_VERSION 17; the designer, 2026-10-28: "PvP draws: a
 * limit of 300 unit-turns and then sudden death, so that a match always ends
 * with a result").
 *
 * Measured before it (tools/draw_sim): two mirrored teams with two healers
 * drew 200 of 200 at the 150 unit-turn cap, and 81 still at 2000 - healing
 * outlasted damage. From `afterTurns` unit-turns into the wave every hit and
 * every DoT tick lands `damageStepPct` % harder for each unit-turn past it,
 * compounding (x1.1, x1.21, x1.33, ...), and every heal lands at `healPct` %.
 * A revive is no heal and is untouched. Compounding, not +10 % a turn added
 * up: added up, two healers left one against one stood 273 unit-turns into
 * it (the mirror, seed 126, 573 in all); compounding, 51 at most.
 *
 * The cap (`BattleInput.maxTurns`) stays the last word; a fight with sudden
 * death that still reaches it is decided by the share of max HP each side has
 * left (capOutcome) - a draw only on an exact tie. Without `suddenDeath` in
 * the input nothing here applies, and the battle plays as under 16.
 */
import type { Outcome } from "./outcome";
import type { BattleState } from "./state";

export interface SuddenDeath {
  /** Unit-turns into the wave before it starts. */
  afterTurns: number;
  /** Extra damage per unit-turn past `afterTurns`, in percent, compounding. */
  damageStepPct: number;
  /** What a heal is worth once it has started, in percent. */
  healPct: number;
}

/** How many unit-turns past its start the current one is (1 = the first), 0 before it or without it. */
export function suddenDeathDepth(state: BattleState): number {
  const sd = state.suddenDeath;
  if (!sd) return 0;
  return Math.max(0, state.turn - state.waveStartTurn - sd.afterTurns);
}

/** A hit's or a DoT tick's damage under sudden death (unchanged before it). */
export function suddenDamage(state: BattleState, amount: number): number {
  const depth = suddenDeathDepth(state);
  if (depth === 0) return amount;
  return Math.max(1, Math.floor(amount * Math.pow(1 + state.suddenDeath!.damageStepPct / 100, depth)));
}

/** A heal's amount under sudden death (unchanged before it). */
export function suddenHeal(state: BattleState, amount: number): number {
  if (suddenDeathDepth(state) === 0) return amount;
  return Math.floor((amount * state.suddenDeath!.healPct) / 100);
}

/** The outcome when the cap is reached: a draw, or with sudden death the side with more of its HP left. */
export function capOutcome(state: BattleState): Outcome {
  if (!state.suddenDeath) return "draw";
  const share = (side: "ally" | "enemy") => {
    // one wave: sudden death is the Arena's, whose fights have no others
    const units = state.units.filter((u) => u.side === side);
    const max = units.reduce((s, u) => s + u.maxHp, 0);
    return max > 0 ? units.reduce((s, u) => s + (u.alive ? u.hp : 0), 0) / max : 0;
  };
  const a = share("ally"), e = share("enemy");
  return a > e ? "win" : e > a ? "lose" : "draw";
}
