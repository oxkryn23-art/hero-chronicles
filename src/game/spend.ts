/**
 * Spending Gold on the shop's goods - the one place a shop purchase takes Gold.
 *
 * The goods shop (goodsShop.ts: the energy refill, the premium scroll, the
 * autoplay unlock) and the Daily Shop (dailyShop.ts: its cards and its
 * refresh) both spend through here. Every spend follows the same order, and
 * every caller keeps it:
 *
 *  1. `earlierSpend` - the request id was spent already: answer it again,
 *     charge nothing. A client retrying a request it never saw answered (a
 *     dropped connection, a double press) pays once.
 *  2. Every check the purchase has (the offer exists, a refresh is left, the
 *     daily cap) - before anything is taken.
 *  3. `debitGold` and the grant, on the SAME copy of the account, saved once.
 *     No `await` anywhere from the read to the save: Node runs it to the end,
 *     so two requests at once read the balance one after the other and the
 *     second sees what the first left. A failed check throws before the debit,
 *     and a throw after it leaves the saved account as it was, because the
 *     copy is never saved.
 *
 * The price is always the server's own number (config, the shelf it rolled);
 * a client never sends one, and one it sends is not read.
 */
import type { Account } from "./types";
import { RunError } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long a spend's receipt stays on the account: replays are seconds old, daily caps look back a day. */
export const SPEND_KEEP_MS = 7 * DAY_MS;

export interface GoldSpend {
  /** The client's id for this one press: the same id twice is one spend. */
  requestId: string;
  /** What was bought ("energyRefill", "dailyShop.refresh", ...): daily caps count these. */
  what: string;
  gold: number;
  at: number;
  /** What it handed over, when a replay must name it again (a Daily Shop piece's gear id). */
  ref?: string;
}

/** The request id a purchase must carry: 8-64 characters of [A-Za-z0-9_-]. */
export function spendRequestId(raw: unknown): string {
  if (typeof raw !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(raw)) {
    throw new RunError("SPEND_BAD_REQUEST", "a purchase needs a request id");
  }
  return raw;
}

/**
 * The receipt of an earlier spend with this request id, if there is one. The
 * same id for a DIFFERENT purchase is refused: an id names one press.
 */
export function earlierSpend(account: Account, requestId: string, what: string): GoldSpend | undefined {
  const s = (account.goldSpends ?? []).find((r) => r.requestId === requestId);
  if (s && s.what !== what) {
    throw new RunError("SPEND_REQUEST_REUSED", "this request was already used for another purchase");
  }
  return s ? { ...s } : undefined;
}

/** How many `what` purchases the account made since `since`. */
export function spendsSince(account: Account, what: string, since: number): number {
  return (account.goldSpends ?? []).filter((s) => s.what === what && s.at >= since).length;
}

/** When the oldest `what` purchase counted since `since` stops counting, or null with none counted. */
export function nextBackInMs(account: Account, what: string, since: number, windowMs: number, now: number): number | null {
  const times = (account.goldSpends ?? []).filter((s) => s.what === what && s.at >= since).map((s) => s.at);
  return times.length ? Math.max(0, Math.min(...times) + windowMs + 1 - now) : null;
}

/** Take `gold` and keep the receipt, on the same account copy. Refuses (and changes nothing) when it does not cover it. */
export function debitGold(account: Account, gold: number, requestId: string, what: string, now: number, ref?: string): void {
  if (!Number.isSafeInteger(gold) || gold <= 0) throw new Error(`a Gold price must be a positive whole number (got ${gold})`);
  if (account.gold < gold) throw new RunError("NOT_ENOUGH_GOLD", `this costs ${gold} gold, you have ${account.gold}`);
  account.gold -= gold;
  const kept = (account.goldSpends ?? []).filter((s) => s.at > now - SPEND_KEEP_MS);
  account.goldSpends = [...kept, { requestId, what, gold, at: now, ...(ref ? { ref } : {}) }];
}
