/**
 * Resolves which living units a skill (or one of its effects) actually hits,
 * given the caster and a chosen primary target. Deterministic ordering: units
 * keep their stable battle order (allies first, then enemies, by index).
 */

import type { Skill, TargetType } from "../types/entities";
import type { SkillEffect } from "../types/entities";
import { livingAllies, livingEnemies, type BattleState, type Unit } from "./state";

/** Living units a skill's main payload (damage/heal) hits. */
export function resolveSkillTargets(
  state: BattleState,
  caster: Unit,
  skill: Skill,
  primaryTargetId: string,
): Unit[] {
  return resolveByTargetType(state, caster, skill.targetType, primaryTargetId);
}

/** Living units a single SkillEffect applies to. */
export function resolveEffectTargets(
  state: BattleState,
  caster: Unit,
  effect: SkillEffect,
  primaryTargetId: string,
): Unit[] {
  switch (effect.apply) {
    case "self":
      return caster.alive ? [caster] : [];
    case "all-allies":
      return livingAllies(state, caster.side);
    case "all-enemies":
      return livingEnemies(state, caster.side);
    case "primary-target": {
      const t = state.units.find((u) => u.id === primaryTargetId);
      return t && t.alive ? [t] : [];
    }
  }
}

function resolveByTargetType(
  state: BattleState,
  caster: Unit,
  targetType: TargetType,
  primaryTargetId: string,
): Unit[] {
  switch (targetType) {
    case "self":
      return caster.alive ? [caster] : [];
    case "all-allies":
      return livingAllies(state, caster.side);
    case "all-enemies":
      return livingEnemies(state, caster.side);
    case "ally-single": {
      const t = state.units.find((u) => u.id === primaryTargetId);
      if (t && t.alive && t.side === caster.side) return [t];
      const fallback = livingAllies(state, caster.side)[0];
      return fallback ? [fallback] : [];
    }
    case "enemy-single": {
      const t = state.units.find((u) => u.id === primaryTargetId);
      if (t && t.alive && t.side !== caster.side) return [t];
      const fallback = livingEnemies(state, caster.side)[0];
      return fallback ? [fallback] : [];
    }
  }
}

/** Valid primary-target ids for a skill, used to validate decision-maker input. */
export function validPrimaryTargets(
  state: BattleState,
  caster: Unit,
  skill: Skill,
): string[] {
  switch (skill.targetType) {
    case "self":
      return [caster.id];
    case "ally-single":
    case "all-allies":
      return livingAllies(state, caster.side).map((u) => u.id);
    case "enemy-single":
    case "all-enemies":
      return livingEnemies(state, caster.side).map((u) => u.id);
  }
}
