/**
 * Energy: the master throttle. Regenerates over server time, never from client
 * input. Regen banks only whole energy points and carries the leftover time, so
 * no regen is ever lost to rounding, and the cap is never overshot.
 *
 * Clock-tamper safety: if `now` is earlier than the stored anchor (e.g. a clock
 * moved backwards), we do nothing rather than subtract energy.
 */

import type { Account, GameConfig } from "./types";
import { RunError } from "./types";

/**
 * The most energy regen fills an account to: the base cap plus one permanent
 * slot for every `slotEveryLevels` summoner (player) levels (the designer,
 * 2026-10-11: max 40, +1 per 2 levels, on top of the max). Read it from here,
 * never from `config.energy.cap` alone - that is only the level-1 number.
 */
export function energyCap(account: Pick<Account, "playerLevel">, config: GameConfig): number {
  const { cap, slotEveryLevels } = config.energy;
  return cap + Math.floor(Math.max(0, account.playerLevel) / slotEveryLevels);
}

/**
 * Reconcile an account's energy up to `now`. Mutates the account. Idempotent
 * for a fixed `now` (calling twice changes nothing the second time).
 */
export function regenerate(account: Account, now: number, config: GameConfig): void {
  const { regenMs } = config.energy;
  const cap = energyCap(account, config);

  if (now <= account.energyUpdatedAt) return; // clock skew / no time passed
  if (account.energy >= cap) {
    account.energyUpdatedAt = now; // already full; don't bank overflow time
    return;
  }

  const elapsed = now - account.energyUpdatedAt;
  const gained = Math.floor(elapsed / regenMs);
  if (gained <= 0) return; // keep the anchor so the remainder keeps accruing

  const newEnergy = Math.min(cap, account.energy + gained);
  if (newEnergy >= cap) {
    account.energyUpdatedAt = now;
  } else {
    // Advance the anchor only by the time we actually converted to energy.
    account.energyUpdatedAt += gained * regenMs;
  }
  account.energy = newEnergy;
}

/** Spend energy or throw NOT_ENOUGH_ENERGY. Does not touch the regen anchor. */
export function spendEnergy(account: Account, amount: number): void {
  if (account.energy < amount) {
    throw new RunError(
      "NOT_ENOUGH_ENERGY",
      `need ${amount} energy, have ${account.energy}`,
    );
  }
  account.energy -= amount;
}
