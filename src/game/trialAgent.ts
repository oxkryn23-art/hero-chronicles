/**
 * The Agent: the launch event's server-side opponent (trial.ts). It plays a
 * side of a live match through the same door a player does - one skill and
 * one target on its own turn, checked by `act`'s rules - and it decides from
 * the same thing a player's screen is drawn from: the awaiting state the
 * server hands out (the units, their HP and effects, the log so far, the turn
 * order, the damage preview of its own spells). It never sees the seed, the
 * RNG, the other side's coming moves or anything a player could not.
 * `tests/game/trialAgent.test.ts` holds that: the policy takes the view and
 * nothing else, and the battle's RNG is untouched by it.
 *
 * What it weighs, every legal move scored and the best taken:
 *  - damage: the preview's middle, capped at the HP the target has, weighted
 *    by how dangerous the target has been (its damage and healing in the log,
 *    more with an ATK buff on it) - and a kill it is sure of counts extra;
 *  - healing when it matters: what a heal would restore of what is missing,
 *    worth more the lower the ally stands;
 *  - effects only where they do something: a buff not already up, a debuff
 *    the target lacks, ATK down first on the enemy whose ATK is up (the
 *    counter to a buff), a stun on the most dangerous;
 *  - every effect in the same unit as damage: what one ordinary turn of the
 *    actor deals (its plain attack's preview), times how much and how long
 *    the effect changes it.
 *
 * Its levels differ in how often it plays a worse move than its best
 * (`mistakePct`), drawn from a seed of its own (the match id and the turn),
 * so the same match always plays the same way and the battle's own rolls
 * are never touched. Pure and deterministic.
 */
import type { ManualAwaiting } from "../engine/manual";
import { validTargetsFor } from "../engine/manual";
import { Rng } from "../engine/rng";
import type { Skill } from "../types/entities";
import type { Action, UnitView } from "../types/io";

export interface AgentLevel {
  /** Percent of its turns the Agent plays another legal move than its best. */
  mistakePct: number;
}

interface Scored {
  action: Action;
  score: number;
}

/** How much each unit has done so far, from the log every player sees. */
function threatOf(state: ManualAwaiting): Map<string, number> {
  const done = new Map<string, number>();
  for (const e of state.log) {
    if (e.type === "damage" && !e.overkill) done.set(e.sourceId, (done.get(e.sourceId) ?? 0) + e.amount);
    if (e.type === "heal") done.set(e.sourceId, (done.get(e.sourceId) ?? 0) + e.amount * 1.5);
  }
  const units = [...state.allies, ...state.enemies];
  const out = new Map<string, number>();
  for (const u of units) {
    // Nothing done yet reads as an average unit: the opening is not blind.
    let t = 1 + (done.get(u.id) ?? 0) / Math.max(1, u.maxHp);
    if (u.effects.includes("atk-up")) t *= 1.3;
    out.set(u.id, t);
  }
  return out;
}

function mineOf(state: ManualAwaiting): UnitView[] {
  return (state.actorSide === "ally" ? state.allies : state.enemies).filter((u) => u.alive);
}
function theirsOf(state: ManualAwaiting): UnitView[] {
  return (state.actorSide === "ally" ? state.enemies : state.allies).filter((u) => u.alive);
}

/**
 * What one ordinary turn of the actor is worth: its plain attack's middle
 * damage, as a share of the enemy team's HP, averaged over the enemies. The
 * yardstick every effect is measured in, so a buff and a hit compare.
 */
function turnWorth(state: ManualAwaiting, theirs: UnitView[], theirMax: number): number {
  const basic = state.availableSkills.find((s) => s.cooldown === 0 && state.damagePreview[s.id]);
  const per = basic ? state.damagePreview[basic.id]! : null;
  if (!per || theirs.length === 0) return 0.03;
  let sum = 0;
  for (const u of theirs) {
    const est = per[u.id]?.[u.id];
    if (est) sum += Math.min(u.hp, (est.min + est.max) / 2);
  }
  return Math.max(0.01, sum / theirs.length / theirMax);
}

/** One legal move's worth, in shares of a team's HP. */
function scoreMove(state: ManualAwaiting, skill: Skill, targetId: string, threat: Map<string, number>): number {
  const mine = mineOf(state);
  const theirs = theirsOf(state);
  const byId = new Map([...state.allies, ...state.enemies].map((u) => [u.id, u]));
  const actor = byId.get(state.actorId)!;
  const theirMax = theirs.reduce((s, u) => s + u.maxHp, 0) || 1;
  const myMax = mine.reduce((s, u) => s + u.maxHp, 0) || 1;
  const worth = turnWorth(state, theirs, theirMax);
  let score = 0;

  // Damage, from the preview the player's own screen draws.
  const hits = state.damagePreview[skill.id]?.[targetId];
  if (hits) {
    for (const [id, est] of Object.entries(hits)) {
      const u = byId.get(id);
      if (!u || !u.alive) continue;
      const w = threat.get(id) ?? 1;
      const dealt = Math.min(u.hp, (est.min + est.max) / 2);
      score += (dealt / theirMax) * w;
      // A kill takes every turn that unit had left: a few of them, at its weight.
      if (est.kills) score += 3 * worth * w;
    }
  }

  // Healing: what the heal restores of what is missing, more for the lowest.
  if (skill.healMultiplier) {
    const amount = (actor.maxHp * skill.healMultiplier) / 100;
    const healed = skill.targetType === "all-allies" ? mine : skill.targetType === "self" ? [actor] : mine.filter((u) => u.id === targetId);
    for (const u of healed) {
      const restored = Math.min(u.maxHp - u.hp, amount);
      const pct = u.hp / u.maxHp;
      const urgency = pct < 0.35 ? 1.6 : pct < 0.7 ? 1.15 : 0.8;
      score += (restored / myMax) * urgency * (threat.get(u.id) ?? 1);
    }
  }

  // A revive with someone to raise: their turns come back.
  if (skill.revivePct) score += state.raisableIds.length * 4 * worth;

  // Effects that do something, in turns of damage they add or take away.
  for (const fx of skill.effects ?? []) {
    const chance = Math.min(1, Math.max(0, fx.chance / 100));
    const receivers: UnitView[] =
      fx.apply === "self" ? [actor]
      : fx.apply === "all-allies" ? mine
      : fx.apply === "all-enemies" ? theirs
      : [byId.get(targetId)!].filter(Boolean);
    const pct = (fx.value ?? 30) / 100;
    const turns = Math.max(1, fx.duration);
    for (const u of receivers) {
      if (!u.alive) continue;
      const type = fx.type;
      if (u.effects.includes(type)) continue; // already on: a repeat buys nothing
      const w = threat.get(u.id) ?? 1;
      let v: number;
      switch (type) {
        case "atk-up": v = pct * turns * worth; break;
        case "spd-up": v = 0.7 * pct * turns * worth; break;
        case "def-up": v = pct * turns * worth * (1.5 - u.hp / u.maxHp); break;
        case "stun": v = worth * w; break;
        // The counter to a buff: ATK down where ATK is up counts double.
        case "atk-down": v = pct * turns * worth * w * (u.effects.includes("atk-up") ? 2 : 1); break;
        case "def-down": v = pct * turns * worth * Math.max(1, mine.length - 1) * 0.5; break;
        case "spd-down": v = 0.7 * pct * turns * worth * w; break;
        default: v = ((fx.value ?? 5) / 100) * turns * (u.maxHp / theirMax); // a damage over time, % of max HP a tick
      }
      score += v * chance;
    }
  }

  // A spell with a cooldown is the stronger one: on an even score it goes first.
  score += 0.0001 * skill.cooldown;
  return score;
}

/** Every legal move, scored, best first (ties by skill then target id - stable). */
export function rankMoves(state: ManualAwaiting): Scored[] {
  const threat = threatOf(state);
  const out: Scored[] = [];
  for (const skill of state.availableSkills) {
    if (skill.revivePct && state.raisableIds.length === 0) continue;
    for (const targetId of validTargetsFor(state, skill)) {
      out.push({ action: { skillId: skill.id, targetId }, score: scoreMove(state, skill, targetId, threat) });
    }
  }
  out.sort((a, b) => b.score - a.score || a.action.skillId.localeCompare(b.action.skillId) || a.action.targetId.localeCompare(b.action.targetId));
  return out;
}

/**
 * The Agent's move on its own turn. `seed` is its own per-turn seed (never
 * the battle's): it decides only whether this turn is one of its mistakes,
 * and which worse move that is.
 */
export function agentMove(state: ManualAwaiting, level: AgentLevel, seed: string): Action | null {
  const ranked = rankMoves(state);
  if (ranked.length === 0) return null;
  const rng = new Rng(seed);
  if (ranked.length > 1 && rng.int(100) < level.mistakePct) {
    return ranked[1 + rng.int(ranked.length - 1)]!.action;
  }
  return ranked[0]!.action;
}
