/**
 * What the Shop's tabs put on their cards.
 *
 * Lifted from ShopScene.js's own `buildDailyItems` / `buildPremiumItems` with
 * one change: a card carries an icon URL rather than a Phaser texture key,
 * because a DOM window loads images by path. Everything else — which cards
 * exist, in what order, what each is called, what it costs and when it reads as
 * sold out — is the scene's own logic, unchanged.
 */
import { RARITY_COLOR, TEXT_SECONDARY } from "../equipment/shared.js";
import { itemIconUrl } from "../itemIcons";
import { uiPicture } from "../sheetFormat";

/** An offer's `currency` is a DATA word, mapped to its /hud/ picture
 *  (the icon pack of 2026-10-28). Everything the Shop sells for money is Gold. */
const CURRENCY_ICON: Record<string, string> = {
  gold: "gold",
  energy: "energy",
};

export function currencyIcon(currency: string | null | undefined): string {
  if (!currency) return "gold";
  return CURRENCY_ICON[currency] || currency;
}

export const hudIconUrl = (key: string): string => `/hud/${key}.png`;

/** Display name + icon per goods item id (src/game/goodsShop.ts). */
const OFFER_NAME: Record<string, string> = {
  energyRefill: "Energy Refill",
  premiumScroll: "Premium Scroll",
  autoplayUnlock: "Auto-play",
};
/** The card's picture, a full path. The Premium Scroll is the summon screen's
 *  own scroll (it showed the event's gift box until 2026-10-11); Auto-play is
 *  a generated hourglass (a placeholder). */
const OFFER_ICON: Record<string, string> = {
  energyRefill: "/hud/energy.png",
  premiumScroll: uiPicture("/summon/scroll-premium.png"),
  autoplayUnlock: "/shop/autoplay.png?v=2",
};
/** The line under a card's name, in place of the server's `describe`. */
const OFFER_SUB: Record<string, string> = {
  premiumScroll: "Rarer heroes heed its call",
  autoplayUnlock: "Unlocked permanently",
};

/**
 * What the PREMIUM tab sells, all for Gold (GET /api/shop/goods): the Energy
 * Refill, the Premium Scroll and Auto-play.
 */
export const PREMIUM_SHELF: ReadonlySet<string> = new Set(["energyRefill", "premiumScroll", "autoplayUnlock"]);

export type OfferKind = "gear" | "catalog" | "dev" | "tutorial" | "arena";

/** A daily allowance, the server's (`dailyLimit`, src/game/goodsShop.ts). */
export interface ShopCardLimit {
  left: number;
  perDay: number;
  nextBackInMs: number | null;
}

export interface ShopCard {
  /** Only goods the server limits per day have one. */
  limit?: ShopCardLimit;
  kind: OfferKind;
  id: string;
  name: string;
  iconUrl: string;
  sub: string | null;
  subColor: string;
  /** The rarity glow behind the icon; anything without a rarity is neutral. */
  tileRarity: string;
  currency: string | null;
  price: number | null;
  soldOut: boolean;
  soldOutLabel?: string | null;
  freeLabel?: string | null;
  /** The source row, for the detail panel. */
  raw: Record<string, unknown> | null;
}

export function dailyCards(offers: readonly Record<string, unknown>[]): ShopCard[] {
  return offers.map((o) => {
    const rarity = String(o.rarity ?? "common");
    return {
      kind: "gear" as const,
      id: String(o.id),
      name: String(o.name),
      iconUrl: itemIconUrl(String(o.itemId)),
      sub: rarity.toUpperCase(),
      subColor: (RARITY_COLOR as Record<string, string>)[rarity] || RARITY_COLOR.common,
      tileRarity: rarity,
      // Every Daily Shop card is priced in Gold (src/game/dailyShop.ts).
      currency: "gold",
      price: Number(o.price),
      soldOut: !!o.soldOut,
      raw: o,
    };
  });
}

export interface PremiumSource {
  catalog: {
    items?: readonly Record<string, unknown>[];
  } | null;
  devTools: boolean;
}

/** The PREMIUM tab, in the shelf's order. The Gold is spent on the server. */
export function premiumCards({ catalog, devTools }: PremiumSource): ShopCard[] {
  const cards: ShopCard[] = [];
  const order = [...PREMIUM_SHELF];
  const items = [...(catalog?.items ?? [])].sort((a, b) => order.indexOf(String(a.item)) - order.indexOf(String(b.item)));
  for (const it of items) {
    const id = String(it.item);
    if (!PREMIUM_SHELF.has(id)) continue;
    cards.push({
      kind: "catalog",
      id,
      name: OFFER_NAME[id] || id,
      iconUrl: OFFER_ICON[id] || hudIconUrl("gold"),
      sub: OFFER_SUB[id] ?? (it.describe as string) ?? null,
      subColor: TEXT_SECONDARY,
      tileRarity: "neutral",
      currency: "gold",
      price: Number(it.price),
      soldOut: !it.available,
      // The server's own reason (SOLD OUT TODAY / OWNED / LEVEL n).
      soldOutLabel: (it.unavailableLabel as string) || "SOLD OUT",
      ...(it.dailyLimit ? { limit: it.dailyLimit as ShopCardLimit } : {}),
      raw: it,
    });
  }
  if (devTools) {
    cards.push({
      kind: "dev", id: "dev-currency", name: "Test Currency", iconUrl: hudIconUrl("gold"),
      sub: "+1,000,000 gold, 500 scrolls", subColor: TEXT_SECONDARY, tileRarity: "neutral",
      currency: null, price: null, soldOut: false, freeLabel: "GRANT", raw: null,
    });
    cards.push({
      kind: "dev", id: "dev-gear", name: "Test Gear", iconUrl: hudIconUrl("character"),
      sub: "5x real gear of every slot", subColor: TEXT_SECONDARY, tileRarity: "neutral",
      currency: null, price: null, soldOut: false, freeLabel: "GRANT", raw: null,
    });
  }
  return cards;
}

/**
 * The tutorial's own first shelf slot: the scrolls a new account no longer
 * starts with, free, once. It is a SCRIPTED card, not a rolled offer — the
 * tutorial teaches "this is where things come from" and cannot do that with a
 * slot whose contents are a dice roll. The server is what actually hands the
 * scrolls over (the step's `grant.scrolls`); this card is the place to press.
 */
export function tutorialScrollCard(count: number): ShopCard {
  return {
    kind: "tutorial",
    id: "tutorial-scrolls",
    name: `Basic Scroll x${count}`,
    iconUrl: "/summon/scroll-basic.png?v=2",
    sub: "A GIFT TO GET YOU STARTED",
    subColor: TEXT_SECONDARY,
    tileRarity: "neutral",
    currency: null,
    price: null,
    soldOut: false,
    freeLabel: "FREE",
    raw: null,
  };
}

/** What an Arena Shop row shows, and the item panel's description of it. */
const ARENA_ICON: Record<string, string> = {
  energy: "/hud/energy.png",
  scroll: "/summon/scroll-basic.png?v=2",
};
const ARENA_DESCRIBES: Record<string, string> = { energy: "energy", scroll: "scrolls" };

/** The item panel's id (itemDescriptions.ts) for an Arena Shop card, or null. */
export function arenaDescribes(card: ShopCard): string | null {
  return card.kind === "arena" ? (ARENA_DESCRIBES[card.id] ?? null) : null;
}

/**
 * The ARENA SHOP tab (the developer, 2026-10-12: out of the Arena, into the
 * Shop). The same rows the Arena's own shop window listed - the server's
 * `pvp.arenaShop`, paid in Arena Points - and the same rule for a row the
 * player cannot buy: fewer points than it costs.
 */
export function arenaCards(items: readonly { item: string; cost: number; describe: string }[], points: number): ShopCard[] {
  return items.map((it) => ({
    kind: "arena" as const,
    id: it.item,
    name: it.describe,
    iconUrl: ARENA_ICON[it.item] || hudIconUrl("energy"),
    sub: null,
    subColor: TEXT_SECONDARY,
    tileRarity: "neutral",
    currency: "arena",
    price: it.cost,
    soldOut: points < it.cost,
    soldOutLabel: `${it.cost} PTS`,
    raw: it as unknown as Record<string, unknown>,
  }));
}

/** HH : MM : SS until the next daily reset, the scene's own formatting. */
/** A card's allowance as the card says it: what is left of it, "2/3 today". */
export function limitLine(limit: ShopCardLimit): string {
  return `${limit.left}/${limit.perDay} today`;
}

/**
 * The same allowance in words, with when it gives one back. `elapsedMs`: how long
 * ago the server's answer arrived, so the wait is the server's, never the device's.
 */
export function limitTip(limit: ShopCardLimit, elapsedMs: number): string {
  const used = limit.perDay - limit.left;
  if (used <= 0) return `${limit.left} of ${limit.perDay} left. The limit counts the last 24 hours.`;
  const back = countdownText((limit.nextBackInMs ?? 0) - elapsedMs);
  return limit.left <= 0
    ? `Daily limit reached (0/${limit.perDay}). One more in ${back}.`
    : `${limit.left} of ${limit.perDay} left. One more in ${back}.`;
}

export function countdownText(remainingMs: number): string {
  const totalSec = Math.floor(Math.max(0, remainingMs) / 1000);
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, "0");
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
  const ss = String(totalSec % 60).padStart(2, "0");
  return `${hh} : ${mm} : ${ss}`;
}
