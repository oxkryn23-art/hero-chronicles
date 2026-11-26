/**
 * Blessings: what the Arena's minigames win (docs/GAME-DESIGN.md, PvP). A side that passes a minigame gets one for its whole team.
 *
 * A layer of its own, not an `EffectType`: a blessing sits on no unit, so no
 * skill can strip, resist or dispel it, no policy gate (`self-missing-effect`
 * and the like) sees it, and it is drawn as text under the player's name, never
 * as a badge on a hero. It applies AFTER every hero effect and multiplies:
 *
 *   damage = (the formula, atk-up / def-down, element and crit included)
 *              x (1 + the attacker side's fury) x (1 - the defender side's bulwark)
 *   spd    = (base x (100 + spd-up - spd-down) / 100) x (1 + the side's haste)
 *
 * It lasts BLESSING_TURNS unit-turns of the whole field (both sides' turns count
 * it down), from the turn after the minigame through `untilTurn`. Winning the
 * same blessing again while it holds renews it; two different ones hold side
 * by side. Values and length are fixed per ENGINE_VERSION (a replay must apply
 * the numbers it was played with), and they are placeholders the designer tunes.
 */

import type { BlessingId, Side } from "../types/entities";
import type { BattleState, Unit } from "./state";

/** What each blessing changes, in percent. */
export const BLESSINGS: Record<BlessingId, { dealtPct: number; takenPct: number; spdPct: number }> = {
  /** +30 % damage dealt by the side. */
  fury: { dealtPct: 30, takenPct: 0, spdPct: 0 },
  /** -30 % damage taken by the side. */
  bulwark: { dealtPct: 0, takenPct: 30, spdPct: 0 },
  /** +20 % effective SPD for the side. */
  haste: { dealtPct: 0, takenPct: 0, spdPct: 20 },
};

/** Every blessing, in a fixed order (the seeded reward draw indexes it). */
export const BLESSING_IDS: readonly BlessingId[] = ["fury", "bulwark", "haste"];

/** How many unit-turns of the whole field a blessing holds. */
export const BLESSING_TURNS = 16;

export function isBlessingId(id: unknown): id is BlessingId {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(BLESSINGS, id);
}

/** A blessing in force. */
export interface ActiveBlessing {
  side: Side;
  id: BlessingId;
  /** The first unit-turn it holds for. */
  fromTurn: number;
  /** The last unit-turn it holds for. */
  untilTurn: number;
}

/** A blessing a minigame gave a side. */
export interface BlessingGrant {
  side: Side;
  id: BlessingId;
}

/**
 * One minigame's result, as the battle's input records it: what each side
 * that passed won. Minigame `n` is played before the first turn of round
 * `n x MINIGAME_EVERY_ROUNDS` (rounds.ts). A side that failed has no grant.
 */
export interface MinigameRecord {
  n: number;
  grants: BlessingGrant[];
}

/** Give the sides their blessings, from the next turn on. Logs `blessing-applied`. */
export function grantBlessings(state: BattleState, grants: readonly BlessingGrant[]): void {
  for (const grant of grants) {
    if (!isBlessingId(grant.id) || (grant.side !== "ally" && grant.side !== "enemy")) continue;
    const fromTurn = state.turn + 1;
    const untilTurn = state.turn + BLESSING_TURNS;
    const held = state.blessings.find((b) => b.side === grant.side && b.id === grant.id);
    if (held) {
      // No stacking: winning it again renews it.
      held.fromTurn = fromTurn;
      held.untilTurn = untilTurn;
    } else {
      state.blessings.push({ side: grant.side, id: grant.id, fromTurn, untilTurn });
    }
    state.log.push({ type: "blessing-applied", turn: state.turn, side: grant.side, blessing: grant.id, untilTurn });
  }
}

/** After a turn: drop the blessings whose last turn it was. Logs `blessing-expired`. */
export function expireBlessings(state: BattleState): void {
  if (state.blessings.length === 0) return;
  const kept: ActiveBlessing[] = [];
  for (const b of state.blessings) {
    if (b.untilTurn > state.turn) {
      kept.push(b);
    } else {
      state.log.push({ type: "blessing-expired", turn: state.turn, side: b.side, blessing: b.id });
    }
  }
  state.blessings = kept;
}

function pctOf(blessings: readonly ActiveBlessing[], side: Side, key: "dealtPct" | "takenPct" | "spdPct"): number {
  let pct = 0;
  for (const b of blessings) if (b.side === side) pct += BLESSINGS[b.id][key];
  return pct;
}

/**
 * A hit's damage after the blessings: the attacker side's fury, then the
 * defender side's bulwark, each floored, and never below 1 (damage.ts's own
 * floor). With no blessing in force, `amount` comes back as it went in.
 */
export function blessedDamage(
  blessings: readonly ActiveBlessing[],
  attacker: Unit,
  defender: Unit,
  amount: number,
): number {
  if (blessings.length === 0) return amount;
  const dealt = pctOf(blessings, attacker.side, "dealtPct");
  const taken = pctOf(blessings, defender.side, "takenPct");
  let out = amount;
  if (dealt !== 0) out = Math.floor((out * (100 + dealt)) / 100);
  if (taken !== 0) out = Math.floor((out * (100 - taken)) / 100);
  return Math.max(1, out);
}

/** A unit's SPD after its side's haste, never below 1. */
export function blessedSpd(blessings: readonly ActiveBlessing[], unit: Unit, spd: number): number {
  if (blessings.length === 0) return spd;
  const pct = pctOf(blessings, unit.side, "spdPct");
  return pct === 0 ? spd : Math.max(1, Math.floor((spd * (100 + pct)) / 100));
}
