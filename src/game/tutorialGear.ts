/**
 * The gear the tutorial is waiting for cannot be sold (the designer,
 * 2026-10-19). From the moment the chest hands over the ring until the
 * player has worn it (`equip-ring`, its `gear-equipped` fact), a piece sold
 * from the bag - the ring itself, through the item panel's SELL that the
 * coach did not cover - could leave the step with nothing to equip. So every
 * gear sale is refused while the account stands on or before that step.
 *
 * ONE function: the server refuses with it (GameService.sellGear) and the
 * client locks its SELL with it (Equipment, PcHeroes), so the two cannot
 * disagree about when.
 */
/** The step whose fact needs a piece of gear worn. */
export const TUTORIAL_GEAR_STEP = "equip-ring";

/** The SELL lock's reason (UI copy, a placeholder). */
export const TUTORIAL_SELL_REASON = "You can sell items once your ring is equipped.";

/**
 * Is selling gear refused now? `done`: the tutorial is finished; `step`: the
 * index of the step the account stands on; `steps`: config.tutorial.steps.
 */
export function gearSaleLockedByTutorial(done: boolean, step: number, steps: readonly { id: string }[]): boolean {
  if (done) return false;
  const at = steps.findIndex((s) => s.id === TUTORIAL_GEAR_STEP);
  return at >= 0 && step <= at;
}
