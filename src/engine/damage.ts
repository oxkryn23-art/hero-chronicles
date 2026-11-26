/**
 * Damage formula. Deterministic and integer-only — the ONLY randomness is the
 * crit roll, drawn from the battle RNG. No per-hit variance (keeps logs clean
 * and replayable; build depth comes from stats/effects, not damage jitter).
 *
 *   raw        = atk * multiplier / 100
 *   mitigated  = raw * DEF_CONST / (DEF_CONST + def)
 *   onCrit     = mitigated * (100 + critDmg) / 100
 *   blessed    = onCrit x fury x bulwark      (the Arena's blessings, blessings.ts)
 *   final      = max(1, ...)
 *
 * DEF_CONST sets how much DEF matters: at def == DEF_CONST, damage is halved.
 */

import type { Element } from "../types/entities";
import { blessedDamage, type ActiveBlessing } from "./blessings";
import type { Rng } from "./rng";
import type { BattleState, Unit } from "./state";
import { suddenDamage } from "./suddenDeath";
import { effectiveAtk, effectiveDef } from "./stats";

/** DEF value at which incoming damage is reduced by 50%. Sized to the game's
 * small-number stat scale (two-digit lvl-1 DEF, ~low-hundreds endgame). */
export const DEF_CONST = 30;

/** Damage swing (percent) from an elemental advantage/disadvantage. */
export const ELEMENT_BONUS = 30;

/**
 * Who beats whom, ×100. Two independent structures share this one map:
 *  - The six-element ring (Fire > Ice > Wind > Earth > Lightning > Water >
 *    Fire) — a DIRECTED relation: `BEATS[x]` is what `x` has an advantage
 *    over. Two ring elements more than one step apart never appear on either
 *    side of each other's entry, so `elementMultiplier` naturally falls
 *    through to its neutral return for them (e.g. fire vs wind).
 *  - Light/Dark — a SYMMETRIC pair (`light:"dark", dark:"light"`). This
 *    still needs no change to `elementMultiplier` below: its first check
 *    (`BEATS[attacker] === defender`) matches for BOTH light-attacks-dark
 *    AND dark-attacks-light, so either one gets the advantage bonus
 *    whichever side initiates — exactly "they beat each other," with no
 *    directionality and no case where either side is at a disadvantage.
 *    Neither key ever appears as a value for a ring element (and no ring
 *    element ever appears as a value for light/dark), so the pair stays
 *    neutral to all six ring elements in both directions.
 */
const BEATS: Record<Element, Element> = {
  fire: "ice",
  ice: "wind",
  wind: "earth",
  earth: "lightning",
  lightning: "water",
  water: "fire",
  light: "dark",
  dark: "light",
};

/**
 * Element multiplier (×100): +ELEMENT_BONUS% when the attacker beats the
 * defender, −ELEMENT_BONUS% the other way, 100 (neutral) if either is
 * element-less or they're the same element.
 */
export function elementMultiplier(attacker?: Element, defender?: Element): number {
  if (!attacker || !defender || attacker === defender) return 100;
  if (BEATS[attacker] === defender) return 100 + ELEMENT_BONUS; // advantage
  if (BEATS[defender] === attacker) return 100 - ELEMENT_BONUS; // disadvantage
  return 100;
}

export interface DamageRoll {
  amount: number;
  crit: boolean;
}

/**
 * Roll whether a cast (single-target) or one target of a cast (AoE) crits.
 * Rolled BEFORE the hits, not per hit (the designer's rule, 2026-10-05): the
 * crit decides the hit count and the take, so it has to be known up front.
 */
export function rollCrit(
  attacker: Unit,
  rng: Rng,
  /**
   * Dev-only: skip the RNG crit roll and guarantee a crit. Consumes no RNG
   * (unlike a normal roll), so a forced crit never desyncs the rest of the
   * deterministic sequence. See `Action.forceCrit`.
   */
  forceCrit?: boolean,
): boolean {
  return forceCrit ? true : rng.chance(attacker.base.critRate);
}

export function computeDamage(
  attacker: Unit,
  defender: Unit,
  multiplier: number,
  /** Already rolled by `rollCrit` for this cast or this target. */
  crit: boolean,
  /** The blessings in force (blessings.ts) - the Arena's layer over all of the above. */
  blessings: readonly ActiveBlessing[] = [],
  /** The battle, for sudden death (suddenDeath.ts) - every cast and preview passes it. */
  state?: BattleState,
): DamageRoll {
  const atk = effectiveAtk(attacker);
  const def = effectiveDef(defender);

  const raw = Math.floor((atk * multiplier) / 100);
  let amount = Math.floor((raw * DEF_CONST) / (DEF_CONST + def));

  // Elemental triangle (no-op for element-less / same-element units).
  const elem = elementMultiplier(attacker.element, defender.element);
  if (elem !== 100) amount = Math.floor((amount * elem) / 100);

  if (crit) {
    amount = Math.floor((amount * (100 + attacker.base.critDmg)) / 100);
  }

  amount = blessedDamage(blessings, attacker, defender, amount);
  if (state) amount = suddenDamage(state, amount);

  return { amount: Math.max(1, amount), crit };
}
