/**
 * The shop's goods: the energy refill, the premium summon scroll and the
 * autoplay unlock, all priced in Gold. Prices come from the config
 * (`purchases`, `autoplay.unlockCost`) and nowhere else; a buy follows
 * spend.ts (replay, checks, debit + grant on one copy, one save, no await).
 *
 * The energy refill's price rises with each buy in the last 24 hours and is
 * capped per day, so Gold buys a little more play, never unlimited play.
 */
import type { Clock } from "./clock";
import { regenerate } from "./energy";
import { debitGold, earlierSpend, nextBackInMs, spendRequestId, spendsSince } from "./spend";
import { recordQuestProgress } from "./quest";
import type { AccountRepository } from "./repository";
import type { Account, GameConfig } from "./types";
import { RunError } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The goods, by the id the client names. */
export const GOODS = ["energyRefill", "premiumScroll", "autoplayUnlock"] as const;
export type GoodsItem = (typeof GOODS)[number];

export interface CatalogItem {
  item: GoodsItem;
  /** In Gold. */
  price: number;
  available: boolean;
  perDay: number;
  usedToday: number;
  describe: string;
  /**
   * Why this item can't be bought right now, when the reason is something the
   * SERVER knows (daily limit, already owned). Absent whenever `available` is
   * true. Too little Gold is not a reason here: the price is the goal, and the
   * buy refuses with "costs N, you have M".
   */
  unavailableLabel?: string;
  /** A real daily allowance - only the energy refill has one. */
  dailyLimit?: DailyLimit;
}

/**
 * What is left of a daily allowance. "A day" is the last 24 hours, not the UTC
 * day: `nextBackInMs` is when the oldest buy stops counting, null with none
 * counted. The client counts down from it, never from its own clock.
 */
export interface DailyLimit {
  left: number;
  perDay: number;
  nextBackInMs: number | null;
}

export interface CatalogView {
  items: CatalogItem[];
}

export interface GoodsBuy {
  item: GoodsItem;
  goldSpent: number;
  /** The Gold balance after the spend. */
  gold: number;
  /** True when this request id had already bought it: nothing was charged now. */
  replayed: boolean;
}

export class GoodsShopService {
  constructor(
    private readonly deps: {
      accounts: AccountRepository;
      clock: Clock;
      config: GameConfig;
    },
  ) {}

  /** Current price + availability for each item (the energy refill's price rises). */
  catalog(accountId: string): CatalogView {
    // Tolerant on purpose: an unknown account asking for prices is a read, not
    // a purchase - it sees the day unused.
    const account = this.deps.accounts.get(accountId);
    const now = this.deps.clock.now();
    const since = now - DAY_MS;
    const cfg = this.deps.config.purchases;
    const energyUsed = account ? spendsSince(account, "energyRefill", since) : 0;
    const owned = !!account?.autoplayUnlocked;
    return {
      items: [
        {
          item: "energyRefill",
          price: cfg.energyRefill.basePrice + energyUsed * cfg.energyRefill.priceStep,
          available: energyUsed < cfg.energyRefill.maxPerDay,
          perDay: cfg.energyRefill.maxPerDay,
          usedToday: energyUsed,
          describe: `+${cfg.energyRefill.energy} energy`,
          ...(energyUsed < cfg.energyRefill.maxPerDay ? {} : { unavailableLabel: "SOLD OUT TODAY" }),
          dailyLimit: {
            left: Math.max(0, cfg.energyRefill.maxPerDay - energyUsed),
            perDay: cfg.energyRefill.maxPerDay,
            nextBackInMs: account ? nextBackInMs(account, "energyRefill", since, DAY_MS, now) : null,
          },
        },
        {
          // No daily limit: always on sale, no `dailyLimit` for a counter.
          item: "premiumScroll",
          price: cfg.premiumScroll.price,
          available: true,
          perDay: 0,
          usedToday: 0,
          describe: `+${cfg.premiumScroll.scrolls} premium scroll`,
        },
        {
          // Stays VISIBLE once owned - a card that vanishes reads as a bug,
          // "OWNED" reads as a receipt - but is never `available` again.
          item: "autoplayUnlock",
          price: this.deps.config.autoplay.unlockCost,
          available: !owned,
          perDay: 1, // one-time by nature, not a daily allowance
          usedToday: owned ? 1 : 0,
          describe: "auto-battle, unlocked permanently",
          ...(owned ? { unavailableLabel: "OWNED" } : {}),
        },
      ],
    };
  }

  /**
   * Spend Gold on one item. The client names the item and its request id,
   * nothing else - the price is the catalog's. Synchronous from the read to
   * the save (spend.ts).
   */
  buy(accountId: string, rawItem: unknown, rawRequestId: unknown): GoodsBuy {
    const requestId = spendRequestId(rawRequestId);
    if (!GOODS.includes(rawItem as GoodsItem)) {
      throw new RunError("PURCHASE_UNKNOWN_ITEM", `unknown item ${String(rawItem)}`);
    }
    const item = rawItem as GoodsItem;
    const account: Account | undefined = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);

    const before = earlierSpend(account, requestId, item);
    if (before) return { item, goldSpent: before.gold, gold: account.gold, replayed: true };

    const now = this.deps.clock.now();
    const since = now - DAY_MS;
    const cfg = this.deps.config.purchases;
    let price: number;
    if (item === "energyRefill") {
      const used = spendsSince(account, item, since);
      if (used >= cfg.energyRefill.maxPerDay) throw new RunError("PURCHASE_CAP_REACHED", "daily limit reached");
      price = cfg.energyRefill.basePrice + used * cfg.energyRefill.priceStep;
    } else if (item === "premiumScroll") {
      price = cfg.premiumScroll.price;
    } else {
      if (account.autoplayUnlocked) throw new RunError("PURCHASE_ALREADY_OWNED", "autoplay is already unlocked");
      price = this.deps.config.autoplay.unlockCost;
    }

    debitGold(account, price, requestId, item, now);
    if (item === "energyRefill") {
      // Count what regenerated up to now first, then the refill on top (it
      // may sit above the cap and drain down, like the Arena Shop's energy).
      regenerate(account, now, this.deps.config);
      account.energy += cfg.energyRefill.energy;
    } else if (item === "premiumScroll") {
      account.inventory.premiumScrolls += cfg.premiumScroll.scrolls;
    } else {
      account.autoplayUnlocked = true;
    }
    recordQuestProgress(account, { kind: "purchase" }, now, this.deps.config);
    this.deps.accounts.save(account);
    return { item, goldSpent: price, gold: account.gold, replayed: false };
  }
}
