/**
 * Effective stat computation: base stat modified by active buffs/debuffs.
 *
 * v1 rule: at most the strongest "up" and the strongest "down" of each kind
 * apply (they don't stack additively across instances). Effects are stored
 * single-instance per type (see effects.ts), so in practice this is just
 * base * (1 + up% - down%). All integer, floored, min 1.
 */

import type { EffectType } from "../types/entities";
import type { Unit } from "./state";

function modPercent(unit: Unit, up: EffectType, down: EffectType): number {
  let upPct = 0;
  let downPct = 0;
  for (const e of unit.effects) {
    if (e.type === up) upPct = Math.max(upPct, e.value);
    else if (e.type === down) downPct = Math.max(downPct, e.value);
  }
  return upPct - downPct;
}

function applyMod(base: number, pct: number): number {
  return Math.max(1, Math.floor((base * (100 + pct)) / 100));
}

export function effectiveAtk(unit: Unit): number {
  return applyMod(unit.base.atk, modPercent(unit, "atk-up", "atk-down"));
}

export function effectiveDef(unit: Unit): number {
  return applyMod(unit.base.def, modPercent(unit, "def-up", "def-down"));
}

export function effectiveSpd(unit: Unit): number {
  return applyMod(unit.base.spd, modPercent(unit, "spd-up", "spd-down"));
}
