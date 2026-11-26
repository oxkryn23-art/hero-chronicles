import type { Difficulty } from "./stageGate";
import type { Account, GameConfig } from "./types";

/**
 * The tutorial's own fight costs no energy. Every attempt used to cost 4: a reload, a
 * closed tab or a dropped connection sends the tutorial back to fight 1-1
 * again (GameService.tutorialBattleLost), and ten of them left a new player
 * on 0/40 with START BATTLE locked under the dim for 80 minutes.
 *
 * ONE answer for both sides, like arenaGate.ts: the server charges by it
 * (run.ts startRun) and the client shows the price by it (the region row's
 * bolt, Start Battle's lock), from the account view's `tutorial.fightFree`.
 *
 * Free is narrow on purpose, so nothing outside the tutorial gets a free
 * fight and nothing inside it can be farmed:
 *  - the account has not finished the tutorial;
 *  - it stands on the way into the fight: from `tutorial.battleFrom`
 *    (`pick-stage`, where the row's price is shown) to the step that starts
 *    it (`requires: "run-played"`, `pick-team`) - not on the equipment steps
 *    after the win, where the escape hatch could still let a player into 1-1;
 *  - no run has started since the tutorial last sent it back to fight
 *    (`runCounter` not above `tutorialBattleMark.runs` - the very fact
 *    `run-played` reads): ONE free start per attempt. A second start while
 *    the first is open (another tab), or a start after a win the player never
 *    reported, pays the dungeon's price like any other fight;
 *  - the fight is the tutorial's: Nelychbo's row 1 (`nelychbo-1`), normal,
 *    played by hand.
 */
export const TUTORIAL_FIGHT = { dungeonId: "nelychbo-1", row: 1 } as const;

/** The account half: whether its next start of the tutorial's fight is free. */
export function tutorialFightFree(
  account: Pick<Account, "tutorialDone" | "tutorialStep" | "runCounter" | "tutorialBattleMark">,
  config: Pick<GameConfig, "tutorial">,
): boolean {
  if (account.tutorialDone) return false;
  const steps = config.tutorial.steps;
  const from = steps.findIndex((s) => s.id === config.tutorial.battleFrom);
  const to = steps.findIndex((s) => s.requires === "run-played");
  if (from < 0 || to < from || account.tutorialStep < from || account.tutorialStep > to) return false;
  return account.runCounter <= (account.tutorialBattleMark?.runs ?? 0);
}

export interface FightAsked {
  /** The config dungeon the fight belongs to (a published scene keeps its dungeon's id). */
  dungeonId: string;
  /** The region-menu row it is played as (stageGate.ts); undefined = none named. */
  row?: number | undefined;
  difficulty?: Difficulty;
  auto?: boolean;
}

/** The fight half: whether this is the tutorial's own fight. */
export function isTutorialFight(fight: FightAsked): boolean {
  return fight.dungeonId === TUTORIAL_FIGHT.dungeonId
    && fight.row === TUTORIAL_FIGHT.row
    && (fight.difficulty ?? "normal") === "normal"
    && fight.auto !== true;
}

/** What a start costs: `cost`, or 0 for the tutorial's own fight while it is free. */
export function fightEnergyCost(cost: number, free: boolean, fight: FightAsked): number {
  return free && isTutorialFight(fight) ? 0 : cost;
}
