/**
 * How a damaging spell's damage is spread over its hits.
 *
 * Multi-hit spells are real hits, each with its own damage, but the spell's
 * total stays what it says: `damageMultiplier` is split unevenly over the hits
 * by `hitSplit` (the designer's rule, 2026-10-05). The crit, rolled before the
 * hits, can pick a different split — and so a different hit count — via
 * `critHitSplit` (mesna 1: 1 hit, crit 2; mesna 3: 2 hits, crit 3; feekin 3:
 * 4 punches, crit 1 kick).
 *
 * A skill without either field keeps the old meaning: `hits` hits of the full
 * `damageMultiplier` each.
 */

import type { Skill } from "../types/entities";

/** The ATK multiplier of each hit, in order, for a cast that did or did not crit. */
export function hitMultipliers(skill: Skill, total: number, crit: boolean): number[] {
  const split = crit && skill.critHitSplit ? skill.critHitSplit : skill.hitSplit;
  if (split) return split.map((pct) => (total * pct) / 100);
  return Array.from({ length: skill.hits ?? 1 }, () => total);
}

/** What is wrong with a skill's damage, hit and crit fields; empty when nothing is. */
export function validateSkillHits(skill: Skill): string[] {
  const errors: string[] = [];
  const splits: Array<[string, number[] | undefined]> = [
    ["hitSplit", skill.hitSplit],
    ["critHitSplit", skill.critHitSplit],
  ];
  for (const [name, split] of splits) {
    if (!split) continue;
    if (!skill.damageMultiplier) errors.push(`${skill.id}: ${name} on a skill that deals no damage`);
    const sum = split.reduce((a, b) => a + b, 0);
    if (split.length === 0 || split.some((p) => !(p > 0)) || Math.abs(sum - 100) > 1e-9) {
      errors.push(`${skill.id}: ${name} [${split.join(", ")}] must be positive shares adding up to 100`);
    }
  }
  if (skill.hits !== undefined && skill.hitSplit) {
    errors.push(`${skill.id}: hits beside hitSplit — the split's length is the hit count`);
  }
  // A skill that deals no damage rolls no crit, so an on-crit effect on it
  // could never land.
  if (!skill.damageMultiplier && skill.effects?.some((e) => e.onCrit)) {
    errors.push(`${skill.id}: an onCrit effect on a skill that deals no damage (it never crits)`);
  }
  // A drain heals from the damage dealt; with none it heals nothing.
  if (!skill.damageMultiplier && skill.drainPct) {
    errors.push(`${skill.id}: drainPct on a skill that deals no damage`);
  }
  // A revive raises the caster's own side; aimed at enemies it would read as
  // an attack that raises nobody it hits.
  if (skill.revivePct && (skill.targetType === "enemy-single" || skill.targetType === "all-enemies")) {
    errors.push(`${skill.id}: revivePct on a skill aimed at enemies`);
  }
  return errors;
}
