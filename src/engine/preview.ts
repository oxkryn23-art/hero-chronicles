/**
 * What the PC layout's battle HUD shows ahead of a decision: who acts in the
 * next turns, and what each damaging skill would do to each target. Both are
 * PREDICTIONS, made on the server by the engine's own rules and handed out
 * with the awaiting state (manual.ts). They never touch the battle: the turn
 * order runs `nextActor` on a copy of the gauges, the damage runs
 * `computeDamage` with the crit given rather than rolled - no RNG is drawn,
 * so the log and every replay stay byte for byte what they were.
 *
 * Honest about what they cannot know: a speed change, a kill, an effect that
 * ends, a stun or a skill check's power during the coming turns can change
 * either. Combat stays the server's (docs/ARCHITECTURE.md); these only draw numbers.
 */
import type { Skill } from "../types/entities";
import { nextActor } from "./atb";
import { computeDamage } from "./damage";
import { hitMultipliers } from "./hits";
import { resolveSkillTargets } from "./targeting";
import type { BattleState, Unit } from "./state";

/** How many turns ahead the order is projected. */
export const TURN_PROJECTION = 10;

/**
 * The next `count` actors after the pending one, by the engine's own ATB rule
 * (`nextActor`), on a copy of every unit's gauge: the state is not touched.
 */
export function projectTurns(state: BattleState, count: number = TURN_PROJECTION): string[] {
  const units = state.units.map((u) => ({ ...u }));
  const sim = { ...state, units } as BattleState;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const a = nextActor(sim);
    if (!a) break;
    out.push(a.id);
  }
  return out;
}

/**
 * One target's damage from one cast, over the only random factor the formula
 * has - the crit (damage.ts: no per-hit variance). `min` is the cast without a
 * crit and `max` with one, each summed over the cast's own hits, whichever
 * split the crit picks. A caster who cannot crit (`critRate` <= 0) has
 * `max === min`, one who always crits (>= 100) `min === max` at the crit's
 * number: the range is what the roll CAN do, never what the seed WILL do.
 */
export interface DamageEstimate {
  min: number;
  max: number;
  /** The smallest the cast can do already takes the target's whole HP. */
  kills: boolean;
}

/** The damage a cast would deal to one target, all its hits summed - the same hits `resolveSkill` lands. */
function castDamage(state: BattleState, caster: Unit, target: Unit, skill: Skill, crit: boolean): number {
  const mults = hitMultipliers(skill, skill.damageMultiplier!, crit);
  return mults.reduce((sum, m) => sum + computeDamage(caster, target, m, crit, state.blessings, state).amount, 0);
}

/**
 * For every damaging skill the actor can use now, and every unit it could be
 * aimed at, the damage each unit that cast hits would take. Keyed skill id ->
 * aimed-at id -> hit unit id, so an area spell answers for every unit it
 * reaches, whichever one the pointer is on.
 *
 * A skill `unranged` names has NO entry: the mode scales its cast after the
 * decision (a PvP skill check's `Action.power`), so no range the engine can
 * draw holds the hit. Left out rather than flagged, a client cannot draw a
 * number it was never sent (`unrangedSkills` in manual.ts names them).
 */
export function damagePreview(
  state: BattleState,
  caster: Unit,
  skills: readonly Skill[],
  unranged?: (skillId: string) => boolean,
): Record<string, Record<string, Record<string, DamageEstimate>>> {
  const out: Record<string, Record<string, Record<string, DamageEstimate>>> = {};
  for (const skill of skills) {
    if (!skill.damageMultiplier || skill.damageMultiplier <= 0) continue;
    if (unranged?.(skill.id)) continue;
    const bySkill: Record<string, Record<string, DamageEstimate>> = {};
    for (const aimed of state.units) {
      if (!aimed.alive || aimed.side === caster.side) continue;
      const hits: Record<string, DamageEstimate> = {};
      for (const t of resolveSkillTargets(state, caster, skill, aimed.id)) {
        if (t.side === caster.side) continue;
        // the same edges `rollCrit` -> `Rng.chance` has: <= 0 never, >= 100 always
        const rate = caster.base.critRate;
        const plain = castDamage(state, caster, t, skill, false);
        const crit = castDamage(state, caster, t, skill, true);
        const min = rate >= 100 ? crit : plain;
        const max = rate <= 0 ? plain : crit;
        hits[t.id] = { min, max, kills: min >= t.hp };
      }
      if (Object.keys(hits).length) bySkill[aimed.id] = hits;
    }
    if (Object.keys(bySkill).length) out[skill.id] = bySkill;
  }
  return out;
}

/**
 * The names of the skills the log has already used, by skill id: what the
 * PC battle's combat log needs to name an enemy's cast. Only casts that have
 * happened - an enemy's other spells are not handed out ahead of their use.
 */
export function usedSkillNames(state: BattleState): Record<string, string> {
  const byId = new Map(state.units.map((u) => [u.id, u]));
  const out: Record<string, string> = {};
  for (const e of state.log) {
    if (e.type !== "skill-used") continue;
    const skill = byId.get(e.sourceId)?.skills.find((s) => s.id === e.skillId);
    if (skill) out[e.skillId] = skill.name;
  }
  return out;
}
