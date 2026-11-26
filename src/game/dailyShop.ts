/**
 * The Daily Shop's shelf, rolled on the SERVER: one shelf per account and UTC
 * day, from a seed of the account and the date (the designer, 2026-10-11). A
 * reload asks again and gets the same shelf; only a REFRESH - counted here, at
 * most `REFRESHES_PER_DAY` a day, `REFRESH_COST_GOLD` each - rolls the next one.
 *
 * Until then the shelf was rolled in the browser with Math.random: every
 * reload was a free re-roll, and the refresh allowance lived in the page's
 * memory. The roll itself is the one that was there, moved, not redesigned: a
 * card's rarity from the shop's weights, then a real piece from
 * `rollGearPiece` told to produce that rarity, no art twice on one shelf, a
 * Gold price from the drop table - or, for legendary and mythical, from their
 * own premium bands - and the share of cards that start sold out.
 *
 * Everything is paid in Gold through spend.ts: BUY on a card takes its price
 * and gives the account the very piece the card shows, and a refresh takes its
 * cost - each only when it succeeds, each once per request id.
 *
 * Still placeholders: the premium price bands, the refresh's cost and the
 * rarity odds.
 */
import { RunError, type Account, type GameConfig, type GearInstance, type Rarity } from "./types";
import type { AccountRepository } from "./repository";
import type { Clock } from "./clock";
import { grantGear, rollGearPiece, rollItemPrice, type GearDropSpec } from "./gear";
import { debitGold, earlierSpend, spendRequestId } from "./spend";
import { recordQuestProgress } from "./quest";
import { Rng } from "../engine/rng";
import { seedFor } from "./seed";

export const DAILY_OFFER_COUNT = 10;
export const REFRESHES_PER_DAY = 5;
/** What a REFRESH costs, in Gold. A PLACEHOLDER number. */
export const REFRESH_COST_GOLD = 1000;

/**
 * A card's rarity odds, in percent. Legendary and mythical are ultra rare on
 * the shelf (the designer, 2026-10-11): with ten cards a shelf shows a
 * legendary about once in eleven and a mythical about once in a hundred.
 * PLACEHOLDER numbers.
 */
export const DAILY_RARITY_WEIGHTS: Readonly<Record<Rarity, number>> = { common: 56, rare: 30, epic: 13, legendary: 0.9, mythical: 0.1 };
/**
 * The spread of the shop_v3.png reference - every rarity on one shelf, a
 * legendary or mythical on 86 % of them. It was the only table until
 * 2026-10-11, which is why the top cards came up all the time. A dev server
 * rolls it only when asked (DAILY_SHOP_SHOWCASE=1, devTools.ts), to show the
 * top cards without rolling for them; by default it rolls the real odds.
 */
export const SHOWCASE_RARITY_WEIGHTS: Readonly<Record<Rarity, number>> = { common: 30, rare: 30, epic: 22, legendary: 12, mythical: 6 };

/**
 * PLACEHOLDER premium Gold bands for the two top rarities: the shelf's rare
 * finds, priced as a few days of play rather than from the drop table (which
 * would make a level-1 legendary cheaper than a run of good epics).
 */
export const PREMIUM_PRICE_BAND: Partial<Record<Rarity, { min: number; max: number; step: number }>> = {
  legendary: { min: 4400, max: 7200, step: 200 },
  mythical: { min: 10400, max: 15600, step: 400 },
};
/** Share of cards that start sold out - two of ten in the reference render. */
const SOLD_OUT_CHANCE = 0.2;
/** How many times a card re-rolls a piece whose art another card already shows. */
const UNIQUE_ART_TRIES = 12;

export interface DailyOffer {
  id: string;
  itemId: string;
  slot: string;
  rarity: Rarity;
  class: string;
  requiredLevel: number;
  substats: { stat: string; percent: boolean; value: number }[];
  baseDamage?: number;
  /** In Gold. */
  price: number;
  soldOut: boolean;
}

export interface DailyShelfView {
  /** The UTC day this shelf belongs to, "YYYY-MM-DD". */
  day: string;
  offers: DailyOffer[];
  refreshesLeft: number;
  refreshesPerDay: number;
  /** In Gold. */
  refreshCost: number;
  /** Until the next UTC midnight, when a new day's shelf is due. */
  msToReset: number;
}

/** A card bought: the piece, now in the account's gear, and the shelf after. */
export interface DailyBuyResult {
  /** Null only on a replay whose piece has left the account since (sold, listed). */
  gear: GearInstance | null;
  goldSpent: number;
  /** The Gold balance after the spend. */
  gold: number;
  shelf: DailyShelfView;
  /** True when this request id had already bought it: nothing was charged now. */
  replayed: boolean;
}

const RARITIES: readonly Rarity[] = ["common", "rare", "epic", "legendary", "mythical"];

function rollRarity(rng: Rng, weights: Readonly<Record<Rarity, number>>): Rarity {
  const total = RARITIES.reduce((a, r) => a + weights[r], 0);
  let roll = rng.nextFloat() * total;
  for (const r of RARITIES) {
    roll -= weights[r];
    if (roll < 0) return r;
  }
  return "common";
}

/** The shelf with the piece behind each card - what BUY hands over. */
function rollShelf(
  seed: string,
  config: GameConfig,
  { showcase = false, count = DAILY_OFFER_COUNT }: { showcase?: boolean; count?: number } = {},
): { offer: DailyOffer; piece: GearDropSpec }[] {
  const rng = new Rng(seed);
  const weights = showcase ? SHOWCASE_RARITY_WEIGHTS : DAILY_RARITY_WEIGHTS;
  const used = new Set<string>();
  const unique = (rarity: Rarity) => {
    const forced = { ...config.gear, dropRates: { common: 0, rare: 0, epic: 0, legendary: 0, mythical: 0, [rarity]: 100 } };
    let piece = rollGearPiece(rng, forced, 1);
    for (let t = 1; t < UNIQUE_ART_TRIES && used.has(String(piece.itemId)); t++) piece = rollGearPiece(rng, forced, 1);
    return piece;
  };
  const out: { offer: DailyOffer; piece: GearDropSpec }[] = [];
  for (let i = 0; i < count; i++) {
    let piece = unique(rollRarity(rng, weights));
    // Mythical art is scarce - one legendary-and-mythical piece per slot and
    // class, one mythical helmet per class, the rings - so a shelf can run out
    // of it: that card becomes legendary instead of a repeat.
    if (used.has(String(piece.itemId)) && piece.rarity === "mythical") piece = unique("legendary");
    used.add(String(piece.itemId));
    const band = PREMIUM_PRICE_BAND[piece.rarity];
    const price = band
      ? band.min + rng.int(Math.floor((band.max - band.min) / band.step) + 1) * band.step
      : rollItemPrice(piece.rarity, piece.requiredLevel, config, rng);
    out.push({
      piece,
      offer: {
        id: `daily-${i + 1}`,
        itemId: String(piece.itemId),
        slot: piece.slot,
        rarity: piece.rarity,
        class: piece.class,
        requiredLevel: piece.requiredLevel,
        substats: piece.substats.map((s) => ({ stat: s.stat, percent: s.percent, value: s.value })),
        ...(piece.baseDamage ? { baseDamage: piece.baseDamage } : {}),
        price,
        soldOut: rng.nextFloat() < SOLD_OUT_CHANCE,
      },
    });
  }
  return out;
}

/**
 * One shelf, from `seed` alone - the same seed is the same shelf, piece for
 * piece. Exported so a test can roll it with a seed of its own.
 */
export function rollDailyShelf(
  seed: string,
  config: GameConfig,
  opts: { showcase?: boolean; count?: number } = {},
): DailyOffer[] {
  return rollShelf(seed, config, opts).map((r) => r.offer);
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** The UTC day of `now`, "YYYY-MM-DD" - the server's clock, never the client's. */
export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export class DailyShopService {
  constructor(
    private readonly deps: {
      accounts: AccountRepository;
      clock: Clock;
      config: GameConfig;
      /** Roll the showcase spread (SHOWCASE_RARITY_WEIGHTS): a dev server
       *  with DAILY_SHOP_SHOWCASE=1 only (devTools.ts resolveShopShowcase). */
      showcase: boolean;
    },
  ) {}

  /** Today's refreshes and the cards this shelf sold: another day's are none. */
  private today(account: Account | undefined, day: string): { refreshes: number; bought: string[] } {
    const s = account?.dailyShop;
    return s && s.day === day ? { refreshes: s.refreshes, bought: s.bought ?? [] } : { refreshes: 0, bought: [] };
  }

  private rolled(accountId: string, day: string, used: number) {
    const seed = seedFor(this.deps.config.seedSalt, accountId, "dailyshop", day, used);
    return rollShelf(seed, this.deps.config, { showcase: this.deps.showcase });
  }

  private view(accountId: string, day: string, t: { refreshes: number; bought: string[] }): DailyShelfView {
    const now = this.deps.clock.now();
    return {
      day,
      offers: this.rolled(accountId, day, t.refreshes).map(({ offer }) =>
        t.bought.includes(offer.id) ? { ...offer, soldOut: true } : offer,
      ),
      refreshesLeft: REFRESHES_PER_DAY - t.refreshes,
      refreshesPerDay: REFRESHES_PER_DAY,
      refreshCost: REFRESH_COST_GOLD,
      msToReset: DAY_MS - (now % DAY_MS),
    };
  }

  /** Today's shelf - the same on every call until a refresh or midnight UTC. */
  shelf(accountId: string): DailyShelfView {
    const day = utcDay(this.deps.clock.now());
    return this.view(accountId, day, this.today(this.deps.accounts.get(accountId), day));
  }

  /**
   * The next shelf of the day, while the day's refreshes last, for
   * `REFRESH_COST_GOLD`. Refused (and nothing charged) when none is left or
   * the Gold does not cover it; a request id already spent answers with the
   * shelf as it is, without a second refresh.
   */
  refresh(accountId: string, rawRequestId: unknown): DailyShelfView {
    const requestId = spendRequestId(rawRequestId);
    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", "unknown account");
    const now = this.deps.clock.now();
    const day = utcDay(now);
    const t = this.today(account, day);
    if (earlierSpend(account, requestId, "dailyShop.refresh")) return this.view(accountId, day, t);
    if (t.refreshes >= REFRESHES_PER_DAY) {
      throw new RunError("DAILY_SHOP_NO_REFRESHES", `no refreshes left today (${REFRESHES_PER_DAY} a day)`);
    }
    debitGold(account, REFRESH_COST_GOLD, requestId, "dailyShop.refresh", now);
    const next = { refreshes: t.refreshes + 1, bought: [] };
    account.dailyShop = { day, ...next };
    this.deps.accounts.save(account);
    return this.view(accountId, day, next);
  }

  /**
   * BUY on a card of the shelf the account sees now: its price, from the
   * server's own roll, and the piece the card shows into the account's gear,
   * paid in Gold through spend.ts (the receipt on the account, once per
   * request id).
   */
  buy(accountId: string, rawOfferId: unknown, rawRequestId: unknown): DailyBuyResult {
    const requestId = spendRequestId(rawRequestId);
    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", "unknown account");
    const now = this.deps.clock.now();
    const day = utcDay(now);
    const t = this.today(account, day);
    const offerId = typeof rawOfferId === "string" ? rawOfferId : "";
    // The shelf is part of WHAT is bought: the same request id cannot buy the
    // same card id again on the next shelf or the next day.
    const what = `dailyShop.buy:${day}:${t.refreshes}:${offerId}`;
    const before = earlierSpend(account, requestId, what);
    const card = this.rolled(accountId, day, t.refreshes).find((r) => r.offer.id === offerId);
    if (!card) throw new RunError("DAILY_SHOP_UNKNOWN_OFFER", "this offer is not on your shelf");
    if (before) {
      const gear = account.gear.find((g) => g.id === before.ref) ?? null;
      return { ...this.receipt(account, gear, before.gold), shelf: this.view(accountId, day, t), replayed: true };
    }
    if (card.offer.soldOut || t.bought.includes(offerId)) throw new RunError("DAILY_SHOP_SOLD_OUT", "this offer is sold out");

    const price = card.offer.price;
    // Checked before anything is granted: a refused buy changes nothing.
    if (account.gold < price) throw new RunError("NOT_ENOUGH_GOLD", `this costs ${price} gold, you have ${account.gold}`);
    // Granted first so the receipt can name the piece.
    const gear = grantGear(account, card.piece, this.deps.config);
    debitGold(account, price, requestId, what, now, gear.id);
    const next = { refreshes: t.refreshes, bought: [...t.bought, offerId] };
    account.dailyShop = { day, ...next };
    recordQuestProgress(account, { kind: "purchase" }, now, this.deps.config);
    this.deps.accounts.save(account);
    return { ...this.receipt(account, { ...gear }, price), shelf: this.view(accountId, day, next), replayed: false };
  }

  private receipt(account: Account, gear: GearInstance | null, price: number) {
    return { gear, goldSpent: price, gold: account.gold };
  }
}
