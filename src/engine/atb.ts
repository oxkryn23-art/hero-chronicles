/**
 * Attack-bar (ATB) turn order, Summoners-War-style.
 *
 * Every "tick" each living unit's ATB gauge grows by its effective SPD. The
 * first unit to reach ATB_THRESHOLD takes a turn. Rather than loop tick-by-tick
 * (could be thousands of ticks), we compute how many ticks the leader needs and
 * jump the whole field forward by that amount — exactly equivalent, far faster,
 * and fully deterministic.
 *
 * Tie-breaks (when several units cross on the same tick): higher resulting ATB,
 * then higher SPD, then stable battle order (unit index). The acting unit keeps
 * its overflow (atb -= THRESHOLD) so fractional speed advantages accumulate.
 */

import { blessedSpd } from "./blessings";
import { effectiveSpd } from "./stats";
import { ATB_THRESHOLD, type BattleState, type Unit } from "./state";

/** A unit's SPD on the gauge: its effects, then its side's haste (blessings.ts). */
function spdOf(state: BattleState, u: Unit): number {
  return blessedSpd(state.blessings, u, effectiveSpd(u));
}

/**
 * The opening's next unit (BattleInput.alliesFirst, state.opening): round 1
 * plays a fixed order - every ally, then every enemy - instead of the gauges.
 * A unit that has fallen is passed over, and so is one that is not in round 1
 * any more (fallen and raised: it waits for round 2, as rounds.ts has it).
 * Null once round 1 is over or the order is through: the ATB, from gauges
 * the opening never moved.
 */
function openingNext(state: BattleState): { unit: Unit; at: number } | null {
  if (state.round > 1) return null;
  for (let i = state.openingAt; i < state.opening.length; i++) {
    const unit = state.units.find((u) => u.id === state.opening[i]);
    if (unit?.alive && (state.round === 0 || state.roundPending.includes(unit.id))) return { unit, at: i };
  }
  return null;
}

/**
 * Ticks until the soonest living unit reaches the threshold, or null if nobody
 * is alive. Extracted so `nextActor` and `peekNextActor` can never drift apart.
 */
function ticksToNext(state: BattleState): number | null {
  const living = state.units.filter((u) => u.alive);
  if (living.length === 0) return null;

  let minTicks = Infinity;
  for (const u of living) {
    const ticks = Math.ceil((ATB_THRESHOLD - u.atb) / spdOf(state, u));
    if (ticks < minTicks) minTicks = ticks;
  }
  if (!Number.isFinite(minTicks)) minTicks = 0;
  return Math.max(0, minTicks);
}

/**
 * Choose among the units at/over the threshold, given each unit's ATB AFTER the
 * advance (`atbOf`). Strict ">" only, so when scores tie the earlier unit in
 * battle order wins (stable index tie-break).
 */
function chooseAtThreshold(state: BattleState, atbOf: (u: Unit) => number): Unit | null {
  let chosen: Unit | null = null;
  for (const u of state.units) {
    if (!u.alive || atbOf(u) < ATB_THRESHOLD) continue;
    if (
      chosen === null ||
      atbOf(u) > atbOf(chosen) ||
      (atbOf(u) === atbOf(chosen) && spdOf(state, u) > spdOf(state, chosen))
    ) {
      chosen = u;
    }
  }
  return chosen;
}

/**
 * Advance the ATB field and return the next unit to act, or null if no living
 * unit exists. Mutates ATB gauges (and resets the chosen unit's overflow).
 */
export function nextActor(state: BattleState): Unit | null {
  const opening = openingNext(state);
  if (opening) {
    state.openingAt = opening.at + 1;
    return opening.unit;
  }
  const minTicks = ticksToNext(state);
  if (minTicks === null) return null;

  for (const u of state.units) {
    if (u.alive) u.atb += spdOf(state, u) * minTicks;
  }

  const chosen = chooseAtThreshold(state, (u) => u.atb);
  if (chosen === null) return null;
  chosen.atb -= ATB_THRESHOLD;
  return chosen;
}

/**
 * Who WOULD act next, without touching the state — same rule as `nextActor`,
 * built from the same two helpers so the two can never disagree.
 *
 * This exists because the CLIENT cannot derive it: a UnitView carries `atb` but
 * not `spd`, and "highest current atb" is a genuinely different rule from "fewest
 * ticks to the threshold" (a slower unit that is further along loses to a faster
 * one that is behind). Measured on 23034 real turns across all four dungeons,
 * the two disagreed on 7.5% of them (up to 8.7% in hellvorge-1) — i.e. the turn-order
 * arrow pointed at a unit that did not then act.
 *
 * It is a PREDICTION, and honest about it: it assumes the current actor's own
 * action changes nothing relevant. A speed buff/debuff or a kill resolved during
 * that turn can still change who actually goes next — the engine re-decides at
 * that point, and this is only ever used to draw an arrow.
 */
export function peekNextActor(state: BattleState): Unit | null {
  const opening = openingNext(state);
  if (opening) return opening.unit;
  const minTicks = ticksToNext(state);
  if (minTicks === null) return null;
  return chooseAtThreshold(state, (u) => u.atb + spdOf(state, u) * minTicks);
}
