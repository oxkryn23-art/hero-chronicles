/**
 * Low-level mutators that change a unit's HP and emit the matching log event.
 * Centralized so the defeat check happens in exactly one place (skill hits and
 * DoT ticks both route through here).
 */

import { suddenHeal } from "./suddenDeath";
import type { EffectType } from "../types/entities";
import { markFallen, type BattleState, type Unit } from "./state";

type DamageMeta =
  /** `last`: the cast's last hit on this target - its defeat is logged after it. */
  | { kind: "hit"; sourceId: string; hitIndex: number; crit: boolean; last: boolean }
  | { kind: "dot"; sourceId: string; effect: EffectType };

/**
 * Apply `amount` damage to `target`. Returns the HP the target actually lost —
 * no overkill past its last HP (what a drain heals from).
 *
 * A multi-hit spell plays every hit (the designer's rule, 2026-10-07): a hit
 * after the one that killed, in the same cast, still lands - its `damage`
 * event, marked `overkill`, with its number - but takes nothing, and the
 * `unit-defeated` waits for the cast's last hit on that target. A DoT tick on
 * the dead does nothing.
 */
export function applyDamageToUnit(
  state: BattleState,
  target: Unit,
  amount: number,
  meta: DamageMeta,
): number {
  const overkill = !target.alive;
  if (overkill && meta.kind !== "hit") return 0;
  const hpBefore = target.hp;

  target.hp = Math.max(0, target.hp - amount);

  if (meta.kind === "hit") {
    state.log.push({
      type: "damage",
      turn: state.turn,
      sourceId: meta.sourceId,
      targetId: target.id,
      hitIndex: meta.hitIndex,
      amount,
      crit: meta.crit,
      remainingHp: target.hp,
      ...(overkill ? { overkill: true as const } : {}),
    });
  } else {
    state.log.push({
      type: "effect-tick",
      turn: state.turn,
      targetId: target.id,
      effect: meta.effect,
      amount,
      remainingHp: target.hp,
    });
  }

  if (target.hp <= 0) {
    markFallen(state, target);
    if (meta.kind === "dot" || meta.last) state.log.push({ type: "unit-defeated", turn: state.turn, unitId: target.id });
  }
  return hpBefore - target.hp;
}

/**
 * Stand a fallen `target` up again with `pct` % of its max HP (at least 1):
 * its effects are gone and its gauge is empty; its cooldowns stay as they
 * were when it fell. A living target is left alone.
 */
export function reviveUnit(state: BattleState, source: Unit, target: Unit, pct: number): void {
  if (target.alive) return;
  target.alive = true;
  target.hp = Math.min(target.maxHp, Math.max(1, Math.floor((target.maxHp * pct) / 100)));
  target.effects = [];
  target.atb = 0;
  state.log.push({
    type: "unit-revived",
    turn: state.turn,
    sourceId: source.id,
    unitId: target.id,
    hp: target.hp,
    maxHp: target.maxHp,
  });
}

/** Heal `target` by `amount`, clamped to max HP. */
export function applyHealToUnit(
  state: BattleState,
  source: Unit,
  target: Unit,
  amount: number,
): void {
  if (!target.alive || amount <= 0) return;
  const healed = Math.min(suddenHeal(state, amount), target.maxHp - target.hp);
  target.hp += healed;
  state.log.push({
    type: "heal",
    turn: state.turn,
    sourceId: source.id,
    targetId: target.id,
    amount: healed,
    remainingHp: target.hp,
  });
}
