/**
 * Resolves a chosen skill into concrete effects on the battle state, in a
 * fixed deterministic order: set cooldown -> damage (per target, per hit) ->
 * heal -> revive -> status effects. The RNG is consumed in this exact order,
 * so the log is stable for a given seed.
 */

import type { Skill } from "../types/entities";
import type { SkillUsedEvent } from "../types/events";
import { applyDamageToUnit, applyHealToUnit, reviveUnit } from "./apply";
import { computeDamage, rollCrit } from "./damage";
import { drawEffect, tryApplyEffect } from "./effects";
import { resolveElementDefault } from "./elementEffects";
import { hitMultipliers } from "./hits";
import { resolveEffectTargets, resolveSkillTargets } from "./targeting";
import { raisableAllies, type BattleState, type Unit } from "./state";

export function resolveSkill(
  state: BattleState,
  caster: Unit,
  skill: Skill,
  primaryTargetId: string,
  /**
   * PvP skill-check damage multiplier (see `Action.power`). Scales ONLY the
   * damage step — a missed skill check never weakens a heal or the
   * landing chance of a status effect, so a support skill can't be griefed by
   * a bad reaction and the effect RNG stream stays independent of it.
   */
  power?: number,
  /** Dev-only: force every damage hit this cast lands as a crit (see `Action.forceCrit`). */
  forceCrit?: boolean,
): void {
  // Cooldown is set now; it ticks down on the caster's subsequent turns.
  caster.cooldowns[skill.id] = skill.cooldown;

  const targets = resolveSkillTargets(state, caster, skill, primaryTargetId);

  const used: SkillUsedEvent = {
    type: "skill-used",
    turn: state.turn,
    sourceId: caster.id,
    skillId: skill.id,
    targetIds: targets.map((t) => t.id),
  };
  // Only set the key when a check actually ran — an absent key keeps PvE logs
  // byte-identical to the pre-skill-check ones.
  if (power !== undefined) used.power = power;
  state.log.push(used);

  // 1) Damage — per target, per hit. The crit is rolled BEFORE the hits: once
  //    per cast for a single-target spell, once per target for an AoE (the
  //    designer's rule, 2026-10-05); every hit on a target shares its roll.
  //    `critOn` keeps each target's roll for the on-crit effects below.
  const critOn = new Map<string, boolean>();
  if (skill.damageMultiplier && skill.damageMultiplier > 0) {
    const total = power === undefined ? skill.damageMultiplier : skill.damageMultiplier * power;
    const aoe = skill.targetType === "all-enemies" || skill.targetType === "all-allies";
    const castCrit = aoe ? null : rollCrit(caster, state.rng, forceCrit);
    let removed = 0; // HP the hits actually took, for a drain
    for (const target of targets) {
      const crit = castCrit ?? rollCrit(caster, state.rng, forceCrit);
      critOn.set(target.id, crit);
      // The crit picks the split, and so the hit count (src/engine/hits.ts).
      const mults = hitMultipliers(skill, total, crit);
      // Every hit is played, the ones after a kill too: they show their
      // number and take nothing (no RNG is drawn here), and the defeat comes
      // with the last (applyDamageToUnit). They never spill onto another target.
      if (!target.alive) continue;
      for (let hitIndex = 0; hitIndex < mults.length; hitIndex++) {
        const roll = computeDamage(caster, target, mults[hitIndex]!, crit, state.blessings, state);
        removed += applyDamageToUnit(state, target, roll.amount, {
          kind: "hit",
          sourceId: caster.id,
          hitIndex,
          crit: roll.crit,
          last: hitIndex === mults.length - 1,
        });
      }
    }
    // Drain (deathknight 3): heal `drainPct` % of the HP actually removed, over
    // every target, capped at max HP; nothing to log at full HP.
    if (skill.drainPct && skill.drainPct > 0 && caster.hp < caster.maxHp) {
      const amount = Math.floor((removed * skill.drainPct) / 100);
      applyHealToUnit(state, caster, caster, amount);
    }
  }

  // 2) Heal — percent of caster's max HP.
  if (skill.healMultiplier && skill.healMultiplier > 0) {
    const amount = Math.max(1, Math.floor((caster.maxHp * skill.healMultiplier) / 100));
    for (const target of targets) applyHealToUnit(state, caster, target, amount);
  }

  // 2b) Revive (lich 3) - the units of the caster's side that fell in THIS
  //     wave, in battle order; never an earlier wave's (raisableAllies).
  //     Before the effects, so a buff on "all-allies" reaches the raised too.
  //     Draws no RNG.
  if (skill.revivePct && skill.revivePct > 0) {
    for (const fallen of raisableAllies(state, caster.side)) {
      if (fallen.id !== caster.id) reviveUnit(state, caster, fallen, skill.revivePct);
    }
  }

  // 3) Status effects. An on-crit effect is attempted only where the crit came
  //    up: on a damaged target, that target's roll; on anyone else (self,
  //    allies), whether any target of the cast crit. Not attempted means no
  //    RNG draw and no log line. A `oneOf` effect draws its type here, once
  //    per cast, before the targets — every target gets the same one.
  if (skill.effects) {
    const anyCrit = [...critOn.values()].some(Boolean);
    for (const listed of skill.effects) {
      // A bare "debuff" first becomes the caster's element's own, which for
      // light and dark is itself a draw.
      const spec = drawEffect(state, resolveElementDefault(caster, listed));
      const effectTargets = resolveEffectTargets(state, caster, spec, primaryTargetId);
      for (const target of effectTargets) {
        if (spec.onCrit && !(critOn.get(target.id) ?? anyCrit)) continue;
        const landed = tryApplyEffect(state, caster, target, spec);
        if (landed) {
          // What the unit carries now: a re-application only renews the
          // duration, so the value can be the earlier instance's, not this spec's.
          const carried = target.effects.find((e) => e.type === spec.type)!;
          state.log.push({
            type: "effect-applied",
            turn: state.turn,
            sourceId: caster.id,
            targetId: target.id,
            effect: spec.type,
            duration: carried.duration,
            value: carried.value,
          });
        } else {
          state.log.push({
            type: "effect-resisted",
            turn: state.turn,
            sourceId: caster.id,
            targetId: target.id,
            effect: spec.type,
          });
        }
      }
    }
  }
}
