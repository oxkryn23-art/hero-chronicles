/**
 * Auto-battle decision policies. These are the AI that powers auto/skip and
 * quick play — the engine itself is policy-agnostic (it takes any
 * `DecisionMaker`). Both policies here are deterministic: no clock, no RNG, and
 * every tie broken by stable unit id.
 *
 *  - `autoPolicy` (the default): a configurable priority policy. Skills are
 *    tried highest-`auto.priority` first; each may carry `useWhen` gates (don't
 *    heal at full HP, don't re-apply a live debuff, save AoE for crowds) and an
 *    `auto.target` strategy. First eligible skill with a valid target wins.
 *    Skills need NO hints to work — it falls back to focus-fire / heal-the-hurt.
 *
 *  - `firstAvailableSkill`: a trivial baseline (highest skill in list order on a
 *    default target). Used as the engine's last-resort fallback when a custom
 *    decision-maker returns something invalid, so it must never fail.
 */

import type { AutoCondition, AutoTarget, Skill } from "../types/entities";
import type { Action, DecisionContext, DecisionMaker, UnitView } from "../types/io";

// --- trivial baseline / fallback --------------------------------------------

export const firstAvailableSkill: DecisionMaker = (ctx: DecisionContext): Action => {
  const skill = ctx.availableSkills[0]!; // engine guarantees a castable skill (basic = cd 0)

  let targetId: string;
  switch (skill.targetType) {
    case "self":
      targetId = ctx.actor.id;
      break;
    case "ally-single":
    case "all-allies":
      targetId = [...ctx.allies].sort(byHpThenId)[0]!.id;
      break;
    case "enemy-single":
    case "all-enemies":
    default:
      targetId = ctx.enemies[0]!.id;
      break;
  }
  return { skillId: skill.id, targetId };
};

// --- configurable priority policy (default) ---------------------------------

export const autoPolicy: DecisionMaker = (ctx: DecisionContext): Action => {
  // Highest priority first; stable sort keeps list order on ties.
  const ordered = [...ctx.availableSkills].sort(
    (a, b) => (b.auto?.priority ?? 0) - (a.auto?.priority ?? 0),
  );

  for (const skill of ordered) {
    // A revive with nobody to raise is a wasted turn, hint or no hint.
    if (skill.revivePct && ctx.fallenAllies.length === 0) continue;
    const conds = skill.auto?.useWhen ?? [];

    // Context-level gates (independent of the chosen target).
    if (!conds.every((c) => passesContext(c, ctx))) continue;

    const candidates = targetPool(skill, ctx);
    if (candidates.length === 0) continue;

    const target = orderTargets(skill, candidates)[0]!;

    // Target-level gates (need a concrete target).
    if (!conds.every((c) => passesTarget(c, target))) continue;

    return { skillId: skill.id, targetId: target.id };
  }

  // Nothing's conditions were satisfiable — fall back to a plain attack.
  return firstAvailableSkill(ctx);
};

// --- helpers ----------------------------------------------------------------

function hpPct(u: UnitView): number {
  return u.hp / u.maxHp;
}

function byHpThenId(a: UnitView, b: UnitView): number {
  return a.hp - b.hp || a.id.localeCompare(b.id);
}

/** Living units a skill may target, by its targetType. */
function targetPool(skill: Skill, ctx: DecisionContext): UnitView[] {
  switch (skill.targetType) {
    case "self":
      return [ctx.actor];
    case "ally-single":
    case "all-allies":
      return ctx.allies;
    case "enemy-single":
    case "all-enemies":
      return ctx.enemies;
  }
}

/** Order the candidate pool by the skill's targeting strategy (best first). */
function orderTargets(skill: Skill, candidates: UnitView[]): UnitView[] {
  const offensive =
    skill.targetType === "enemy-single" || skill.targetType === "all-enemies";

  let strat = skill.auto?.target ?? "default";
  if (strat === "default") {
    // Focus-fire enemies (secure kills); heal/support the most-hurt ally.
    strat = offensive ? "lowest-hp-enemy" : "most-hurt-ally";
  }

  const sorted = [...candidates];
  switch (strat) {
    case "lowest-hp-enemy":
    case "lowest-hp-ally":
      sorted.sort(byHpThenId);
      break;
    case "highest-hp-enemy":
      sorted.sort((a, b) => b.hp - a.hp || a.id.localeCompare(b.id));
      break;
    case "lowest-hp-pct-enemy":
    case "most-hurt-ally":
      sorted.sort((a, b) => hpPct(a) - hpPct(b) || a.id.localeCompare(b.id));
      break;
  }
  return sorted;
}

function passesContext(cond: AutoCondition, ctx: DecisionContext): boolean {
  switch (cond.kind) {
    case "ally-below-hp-pct":
      return ctx.allies.some((a) => hpPct(a) < cond.pct / 100);
    case "enemy-count-at-least":
      return ctx.enemies.length >= cond.n;
    case "self-missing-effect":
      return !ctx.actor.effects.includes(cond.effect);
    case "target-missing-effect":
      return true; // evaluated later, once a target is chosen
    case "fallen-allies-at-least":
      return ctx.fallenAllies.length >= cond.n;
  }
}

function passesTarget(cond: AutoCondition, target: UnitView): boolean {
  if (cond.kind !== "target-missing-effect") return true;
  return !target.effects.includes(cond.effect);
}
