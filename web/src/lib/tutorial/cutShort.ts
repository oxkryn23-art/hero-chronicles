/**
 * The knight's word when the tutorial's fight was left before it was won - a
 * reload, a closed tab, a dropped connection - and the server sent the
 * tutorial back to fight 1-1 again (GameService.tutorialBattleLost). Before
 * it, the player landed in the village with "Select “Adventure”." and not a
 * word about the fight they had just been in (tutorial step 20).
 *
 * The fight costs nothing while the tutorial waits on it
 * (src/game/tutorialFight.ts), so there is no energy to speak of. The line is
 * the developer's approved copy (2026-11-10, tutorial-audit PROPOSALS B1 17).
 */
import type { TutorialLine } from "../../../../src/game/types";

export const CUT_SHORT_LINES: readonly TutorialLine[] = [
  { speaker: "Knight", portrait: "/ui/portraits/knight.webp?v=2", text: "The battle was cut short. Let's try that again." },
];

/** Whether a `battle-lost` answer sent the tutorial BACK (the fight was not won): only then the word is due. */
export function sentBack(stepBefore: number | undefined, stepAfter: number): boolean {
  return stepBefore !== undefined && stepAfter < stepBefore;
}
