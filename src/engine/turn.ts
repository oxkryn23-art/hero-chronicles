/**
 * Executes a single unit's turn in a fixed, documented order. This ordering is
 * part of the determinism contract — do not reorder without updating tests.
 *
 *   1. turn counter++, log turn-start
 *   2. tick this unit's cooldowns (-1)         (so a skill used last turn frees up)
 *   3. apply DoT damage (may defeat the unit -> turn ends)
 *   4. capture stun status (BEFORE durations tick)
 *   5. tick effect durations (-1, expire)
 *   6. if stunned -> skip; else ask decision-maker -> resolve the chosen skill
 *
 * Step 4 before 5 means a freshly applied N-turn stun skips exactly N turns:
 * the unit is seen as stunned, then the stun's duration decrements.
 */

import type { DecisionContext, DecisionMaker } from "../types/io";
import { resolveSkill } from "./actions";
import { isStunned, tickCooldowns, tickDots, tickDurations } from "./effects";
import { firstAvailableSkill } from "./policy";
import { castable, livingAllies, livingEnemies, raisableAllies, toView, type BattleState, type Unit } from "./state";
import { validPrimaryTargets } from "./targeting";

export function runTurn(
  state: BattleState,
  actor: Unit,
  decide: DecisionMaker,
): void {
  state.turn += 1;
  state.log.push({ type: "turn-start", turn: state.turn, unitId: actor.id });

  tickCooldowns(actor);

  tickDots(state, actor);
  if (!actor.alive) return; // killed by its own DoTs

  const stunned = isStunned(actor);
  tickDurations(state, actor);

  if (stunned) {
    state.log.push({
      type: "turn-skipped",
      turn: state.turn,
      unitId: actor.id,
      reason: "stun",
    });
    return;
  }

  // Off cooldown AND castable now: a revive with nobody of this wave to raise
  // is neither offered nor accepted - a decision naming it falls back below.
  const available = actor.skills.filter((s) => (actor.cooldowns[s.id] ?? 0) === 0 && castable(state, actor, s));
  if (available.length === 0) return; // nothing castable; pass

  const ctx: DecisionContext = {
    turn: state.turn,
    actor: toView(actor),
    availableSkills: available,
    allies: livingAllies(state, actor.side).map(toView),
    enemies: livingEnemies(state, actor.side).map(toView),
    // What a revive would raise: this wave's fallen only (raisableAllies).
    fallenAllies: raisableAllies(state, actor.side).map(toView),
  };

  const action = decide(ctx);

  // Validate the decision; fall back to the default policy on anything invalid
  // so a misbehaving decision-maker can never desync or crash the engine.
  let skill = available.find((s) => s.id === action.skillId);
  let targetId = action.targetId;
  // A skill-check bonus belongs to the cast the player actually made; if the
  // decision is rejected and the fallback fires, the bonus is dropped with it.
  let power = action.power;
  let forceCrit = action.forceCrit;
  if (!skill || !validPrimaryTargets(state, actor, skill).includes(targetId)) {
    const fallback = firstAvailableSkill(ctx);
    skill = available.find((s) => s.id === fallback.skillId)!;
    targetId = fallback.targetId;
    power = undefined;
    forceCrit = undefined;
  }

  resolveSkill(state, actor, skill, targetId, power, forceCrit);
}
