/**
 * What the tutorial's open bubble holds back in its fight (Battle's
 * `tutorialHold`). The developer, 2026-10-13: the enemies attacked while the
 * knight's text was still running at the bottom - the fight must not start
 * before the opening text is through, and no enemy moves while a bubble is
 * open.
 *
 *  - `"all"`: no turn starts at all. The opening (the bars, the speed) and
 *    "Now defeat your enemies!" are read over a still field.
 *  - `"enemies"`: the step waits for the player's own move (a Skill, a
 *    target), so the player's turn must be able to start - holding it would
 *    leave the skills locked under a pointer at them - but no enemy's does.
 *  - `null`: a step outside the fight, or one that is silent while the fight
 *    plays out (`quiet`: the chest after the last enemy falls).
 *
 * Read off the step the server has current, so the gap between a step's
 * completion and the next one's arrival keeps the hold of the step just done.
 */
import type { TutorialStep } from "../../../../src/game/types";

/** Targets a step can only be completed on by the player's own turn. */
const PLAYER_MOVE_TARGETS = new Set(["battle-skill0", "battle-enemy"]);

export function tutorialBattleHold(step: TutorialStep | null | undefined): "all" | "enemies" | null {
  if (!step?.battle || step.quiet) return null;
  const last = step.targets?.[step.targets.length - 1];
  return last && PLAYER_MOVE_TARGETS.has(last.id) ? "enemies" : "all";
}
