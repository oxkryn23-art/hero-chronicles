/**
 * Status effect application and per-turn processing.
 *
 * - Buffs apply automatically. Debuffs roll ACC vs RES with a floor.
 * - One instance per effect type per unit, nothing stacks: re-applying an
 *   effect only renews its duration to the full length (value and source
 *   stay). Keeps the state bounded and the log predictable.
 * - Durations are counted in the affected unit's OWN turns.
 * - A boss resists: on a boss-wave unit a debuff lands at BOSS_DEBUFF_FACTOR
 *   of its chance and, when it lands, carries that fraction of its value.
 *
 * Turn processing order (called at the very start of a unit's turn, see
 * turn.ts) is split into `tickDots` (deal DoT damage) and `tickDurations`
 * (decrement + expire) so the caller can interleave death checks correctly.
 */

import { suddenDamage } from "./suddenDeath";
import { DEBUFFS, DOTS, type EffectType, type Skill, type SkillEffect } from "../types/entities";
import type { Rng } from "./rng";
import { applyDamageToUnit } from "./apply";
import { getUnit, type ActiveEffect, type BattleState, type Unit } from "./state";

/** Minimum land chance for a debuff after ACC/RES (SW-style guaranteed floor). */
export const LAND_CHANCE_FLOOR = 15;

/**
 * Boss resistance (the designer's call, 2026-10-05, balance pass): on a boss
 * unit every debuff's land chance — after the ACC/RES clamp, so the floor
 * too, and a stun's as well — and a stat or DoT debuff's value are
 * multiplied by this. Buffs are not touched.
 */
export const BOSS_DEBUFF_FACTOR = 0.5;

function isDebuff(type: EffectType): boolean {
  return DEBUFFS.has(type);
}

/**
 * Attempt to apply one effect from `source` to `target`. Buffs always land;
 * debuffs roll `base + acc - res`, clamped to [floor, 100], times
 * BOSS_DEBUFF_FACTOR on a boss. Returns whether it landed (callers log
 * applied/resisted accordingly).
 */
export function tryApplyEffect(
  state: BattleState,
  source: Unit,
  target: Unit,
  spec: SkillEffect,
): boolean {
  if (!target.alive) return false;

  let value = spec.value ?? 0;
  if (isDebuff(spec.type)) {
    const clamped = Math.min(
      100,
      Math.max(LAND_CHANCE_FLOOR, spec.chance + source.base.acc - target.base.res),
    );
    const landChance = target.boss ? clamped * BOSS_DEBUFF_FACTOR : clamped;
    if (!state.rng.chance(landChance)) return false;
    if (target.boss) value *= BOSS_DEBUFF_FACTOR;
  } else if (spec.chance < 100 && !state.rng.chance(spec.chance)) {
    // Buffs may also carry a sub-100 base chance.
    return false;
  }

  const existing = target.effects.find((e) => e.type === spec.type);
  if (existing) {
    // No stacking (the designer's rule, 2026-10-05): an effect is on a unit at
    // most once, and applying it again only renews its duration to the full
    // length. Its value and its source stay those of the instance already there.
    existing.duration = spec.duration;
  } else {
    const effect: ActiveEffect = {
      type: spec.type,
      duration: spec.duration,
      value,
      sourceId: source.id,
    };
    target.effects.push(effect);
  }
  return true;
}

/**
 * The effect a cast actually applies: for a `oneOf` effect, one candidate
 * drawn now (once per cast — the caller draws before its target loop); any
 * other effect as it is, with no RNG draw.
 */
export function drawEffect(state: BattleState, spec: SkillEffect): SkillEffect {
  if (!spec.oneOf) return spec;
  return { ...spec, type: spec.oneOf[state.rng.int(spec.oneOf.length)]! };
}

/** What is wrong with a skill's effect fields; empty when nothing is. */
export function validateSkillEffects(skill: Skill): string[] {
  const errors: string[] = [];
  for (const e of skill.effects ?? []) {
    if (e.elementDefault && e.oneOf) {
      errors.push(`${skill.id}: oneOf on an element-default effect — the element table decides it`);
    }
    if (!e.oneOf) continue;
    if (e.oneOf.length < 2) errors.push(`${skill.id}: oneOf [${e.oneOf.join(", ")}] needs at least two candidates`);
    if (!e.oneOf.includes(e.type)) errors.push(`${skill.id}: type ${e.type} is not one of oneOf [${e.oneOf.join(", ")}]`);
  }
  return errors;
}

/** True if the unit currently has an active stun. */
export function isStunned(unit: Unit): boolean {
  return unit.effects.some((e) => e.type === "stun");
}

/**
 * Deal damage for every DoT on the unit (start of its turn). Logs ticks and
 * any resulting defeat. Must run before `tickDurations`.
 */
export function tickDots(state: BattleState, unit: Unit): void {
  for (const effect of unit.effects) {
    if (!DOTS.has(effect.type)) continue;
    if (!unit.alive) break;
    const amount = suddenDamage(state, Math.max(1, Math.floor((unit.maxHp * effect.value) / 100)));
    const source = getUnit(state, effect.sourceId);
    applyDamageToUnit(state, unit, amount, {
      kind: "dot",
      effect: effect.type,
      sourceId: source?.id ?? effect.sourceId,
    });
  }
}

/**
 * Decrement all effect durations by 1, expiring those that reach 0. Logs expirations. Runs at the start of the unit's turn, after DoT
 * damage and after the stun check (so a 1-turn stun skips exactly one turn).
 */
export function tickDurations(state: BattleState, unit: Unit): void {
  const survivors: ActiveEffect[] = [];
  for (const effect of unit.effects) {
    effect.duration -= 1;
    if (effect.duration <= 0) {
      state.log.push({
        type: "effect-expired",
        turn: state.turn,
        targetId: unit.id,
        effect: effect.type,
      });
    } else {
      survivors.push(effect);
    }
  }
  unit.effects = survivors;
}

/** Tick down all of a unit's skill cooldowns by 1 (min 0). */
export function tickCooldowns(unit: Unit): void {
  for (const id of Object.keys(unit.cooldowns)) {
    if (unit.cooldowns[id]! > 0) unit.cooldowns[id] = unit.cooldowns[id]! - 1;
  }
}

// re-export for callers that import effect typing from here
export type { Rng };
