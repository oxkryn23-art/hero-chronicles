/**
 * Energy paid for a manual battle that the server then lost.
 *
 * THE PROBLEM. A manual battle costs energy at START (so abandoning or losing
 * still costs) and pays out at FINISH. The battle itself lives in two in-memory
 * maps — `BattleSessions.sessions` and `ManualBattles.meta` — so a restart takes
 * every battle in progress with it: the player gets a 404, the loot never
 * happens, and the 2-9 energy is simply gone. At 10 minutes a point that is 20
 * to 90 minutes of regeneration for nothing, and a deploy at a busy moment does
 * it to everyone mid-battle at once.
 *
 * WHY IT LIVES ON THE ACCOUNT and not in a store of its own. The refund needs
 * one number — what was spent — and that number was in the map that got lost.
 * Putting it on the account instead costs ~60 bytes, rides the save that
 * `startRun` already performs, and needs no new persistence: the account row is
 * the one thing that reliably survives. Persisting the whole battle so it could
 * be RESUMED is a different, much more expensive change, deferred for now.
 *
 * THE THREE WAYS A REFUND GOES WRONG, and what stops each:
 *
 *   - paying twice. The entry is removed in the same account write that adds
 *     the energy, and the accounts file is written atomically, so a crash
 *     leaves either both or neither. A second boot then sees nothing to refund.
 *   - paying for a battle that finished. `settleManualBattle` forgets the entry
 *     as part of the settlement, so anything still listed is by definition
 *     unsettled.
 *   - paying into a full bar. Regen is reconciled first and the result is
 *     clamped to the cap: a player who sat at full and regenerated the spend
 *     back has already been made whole, and topping them up again would be a
 *     net gain rather than compensation. This is deliberately unlike quest and
 *     shop grants, which may exceed the cap on purpose.
 */

import { energyCap, regenerate } from "./energy";
import type { AccountRepository } from "./repository";
import type { Account, GameConfig, OpenBattle } from "./types";

/**
 * Remember that a battle is open and what it cost.
 *
 * The cap is not there to bound honest play — the client holds one battle at a
 * time, and energy bounds the rest (at 2 energy a run, a full 120 bar buys 60
 * starts). It is there so a scripted client cannot grow one account row without
 * limit. When it is reached the OLDEST claim is dropped rather than the start
 * refused: a refusal invents a failure real players would eventually hit, while
 * the oldest claim belongs to the battle most likely already abandoned — and
 * the energy for it was spent on a battle that is still playable.
 */
export function rememberOpenBattle(account: Account, battleId: string, energySpent: number, config: GameConfig): void {
  if (energySpent <= 0) return; // nothing to give back
  const open = account.openBattles ?? [];
  open.push({ battleId, energySpent });
  const cap = config.account.maxOpenBattles;
  account.openBattles = open.length > cap ? open.slice(open.length - cap) : open;
}

/** Drop a battle's claim. Called by the settlement, so a paid-out battle is never refunded. */
export function forgetOpenBattle(account: Account, battleId: string): void {
  const open = account.openBattles;
  if (!open || open.length === 0) return;
  account.openBattles = open.filter((b) => b.battleId !== battleId);
}

/**
 * Give back the energy for every battle still listed, and clear the list.
 *
 * Called once at boot, after the snapshot has loaded and before the server
 * takes traffic: anything still listed at that point belongs to a battle this
 * process cannot possibly hold, because the maps that held them do not survive
 * a restart. Returns what it did, so the boot can say it out loud.
 */
export function refundAbandonedBattles(
  accounts: AccountRepository,
  now: number,
  config: GameConfig,
): { accounts: number; battles: number; energy: number } {
  const result = { accounts: 0, battles: 0, energy: 0 };
  for (const stored of accounts.list()) {
    const open = stored.openBattles;
    if (!open || open.length === 0) continue;

    const owed = open.reduce((sum, b) => sum + Math.max(0, b.energySpent), 0);
    // Reconcile regen BEFORE deciding what fits: the bar has been filling since
    // the spend, and how much of the refund is owed depends on where it is now.
    regenerate(stored, now, config);
    const before = stored.energy;
    // Up to the cap, and never DOWN to it: an account a quest bonus or a
    // refill put above the cap keeps what it has.
    stored.energy = Math.max(stored.energy, Math.min(energyCap(stored, config), stored.energy + owed));
    // Cleared in the SAME write that credits the energy — that is what makes a
    // crash mid-refund unable to pay twice.
    stored.openBattles = [];
    accounts.save(stored);

    result.accounts += 1;
    result.battles += open.length;
    result.energy += stored.energy - before;
  }
  return result;
}

export type { OpenBattle };
