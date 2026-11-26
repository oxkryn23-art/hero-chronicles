/**
 * The tutorial's ring, handed over again to an account that lost it.
 *
 * The chest step hands over a ring and `equip-ring` waits for a piece to be
 * worn (`gear-equipped`). Since 2026-10-19 a sale is refused until then
 * (tutorialGear.ts), but an account that sold its ring before that - through
 * the item panel's SELL that lay above the coach - stands on `equip-ring` with
 * nothing to wear, and no press of any kind gets it past the step. Such an
 * account is handed a new ring when the server loads it (`hydrate`), once:
 * the piece is then in the bag.
 *
 * Server-only (the client's half of the tutorial's gear is tutorialGear.ts).
 */
import { Rng } from "../engine/rng";
import { grantGear, rollGearPiece } from "./gear";
import { seedFor } from "./seed";
import { gearFitsClass, gearFitsLevel } from "./types";
import type { Account, GameConfig, GearInstance, GearSlot } from "./types";

/**
 * A real gear piece of `slot`, rolled and granted like any drop.
 *
 * Seeded off the account's own `gearCounter` (never Math.random), as every
 * other grant is - the seed of what was the first of up to eight attempts
 * while a mythical was always a helmet and a forced slot could miss; since
 * 2026-10-12 `rollGearPiece` always honours the slot, so one roll does.
 *
 * The piece is pinned to `requiredLevel` 1 through the drop band, because every
 * hero in the tutorial is level 1 and `equipGear` refuses a piece above the
 * hero's level: a rare ring rolls at level 5 by `requiredLevelByRarity`, and
 * the player would reach "click EQUIP" holding something the server will not
 * let them equip — with the step's `gear-equipped` fact unreachable, and no way
 * forward. The band is the designed way to do it (it bounds the level BEFORE
 * the substats scale to it), not a level corrected after the roll.
 */
export function grantTutorialGear(account: Account, slot: GearSlot, config: GameConfig): GearInstance {
  const rng = new Rng(seedFor(config.seedSalt, account.id, "tutorial-gear", account.gearCounter, 0));
  return grantGear(account, rollGearPiece(rng, config.gear, 1, slot, { min: 1, max: 1 }), config);
}

/**
 * An account on a step that waits for a worn piece, wearing none and holding
 * nothing any of its heroes can wear, gets a new piece of the slot the
 * tutorial handed over. Returns it, or null when nothing was missing.
 */
export function repairTutorialGear(account: Account, config: GameConfig): GearInstance | null {
  if (account.tutorialDone || account.heroes.length === 0) return null;
  const steps = config.tutorial.steps;
  if (steps[account.tutorialStep]?.requires !== "gear-equipped") return null;
  if (account.heroes.some((h) => Object.keys(h.equipped ?? {}).length > 0)) return null;
  const wearable = account.gear.some((g) => account.heroes.some((h) =>
    gearFitsClass(g.slot, g.class, config.heroes[h.heroId]?.class) && gearFitsLevel(g.requiredLevel, h.level)));
  if (wearable) return null;
  const slot = steps.slice(0, account.tutorialStep).reverse().find((s) => s.grant?.gear)?.grant?.gear ?? "ring";
  return grantTutorialGear(account, slot, config);
}
