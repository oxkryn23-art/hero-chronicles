/**
 * The PC layout's Shop toolbar (pcLayout.ts): search, a slot filter, a rarity
 * filter and a sort over the cards a tab already has. It only chooses which
 * cards show and in what order - a card itself, its price and its currency
 * are exactly what shopOffers.ts built.
 *
 * Off the PC layout the Shop never calls this, and its shelf is the server's
 * order as it always was.
 */
import type { ShopCard } from "./shopOffers";
import type { GearSlot } from "../../../../src/game/types";

export type ShopSort = "default" | "price-asc" | "price-desc" | "rarity" | "name";

export interface ShopFilter {
  query: string;
  /** One gear slot, or null for every card. */
  slot: GearSlot | null;
  /** One rarity, or null for every card. */
  rarity: string | null;
  sort: ShopSort;
}

export const NO_FILTER: ShopFilter = { query: "", slot: null, rarity: null, sort: "default" };

/** Lowest first; anything outside the list (a catalog card's "neutral") sorts below common. */
export const RARITY_ORDER = ["common", "rare", "epic", "legendary", "mythical"] as const;

export const SORT_LABELS: Readonly<Record<ShopSort, string>> = {
  default: "Shelf order",
  "price-asc": "Price: low first",
  "price-desc": "Price: high first",
  rarity: "Rarity: best first",
  name: "Name: A to Z",
};

const slotOf = (c: ShopCard): string | null => (c.kind === "gear" ? String(c.raw?.slot ?? "") || null : null);
const rank = (c: ShopCard): number => RARITY_ORDER.indexOf(c.tileRarity as (typeof RARITY_ORDER)[number]);

/** Is anything narrowing the shelf? (The toolbar shows "n of m" then.) */
export function narrows(f: ShopFilter): boolean {
  return f.query.trim() !== "" || f.slot !== null || f.rarity !== null;
}

/**
 * The cards to show, in order. The tutorial's free-scroll card is never
 * filtered away and always stays first: the tutorial's pointer sends the
 * player to the top-left card.
 *
 * Prices are compared within a currency only - 450 Arena Points is not cheaper than
 * 610 gold - so a price sort groups by currency first, in the order the
 * shelf names them, and sorts inside each group.
 */
export function filterCards(cards: readonly ShopCard[], f: ShopFilter): ShopCard[] {
  const pinned = cards.filter((c) => c.kind === "tutorial");
  const q = f.query.trim().toLowerCase();
  const rest = cards.filter((c) => {
    if (c.kind === "tutorial") return false;
    if (q && !c.name.toLowerCase().includes(q)) return false;
    if (f.slot && slotOf(c) !== f.slot) return false;
    if (f.rarity && c.tileRarity !== f.rarity) return false;
    return true;
  });
  const currencies = [...new Set(cards.map((c) => c.currency ?? ""))];
  const byPrice = (dir: 1 | -1) => (a: ShopCard, b: ShopCard) => {
    const ca = currencies.indexOf(a.currency ?? ""), cb = currencies.indexOf(b.currency ?? "");
    if (ca !== cb) return ca - cb;
    // a card without a price (a grant, a sold-out reason) goes last in its group
    if (a.price === null || b.price === null) return a.price === null ? (b.price === null ? 0 : 1) : -1;
    return dir * (a.price - b.price);
  };
  const order: Record<ShopSort, ((a: ShopCard, b: ShopCard) => number) | null> = {
    default: null,
    "price-asc": byPrice(1),
    "price-desc": byPrice(-1),
    rarity: (a, b) => rank(b) - rank(a),
    name: (a, b) => a.name.localeCompare(b.name, "en"),
  };
  const cmp = order[f.sort];
  // Array.prototype.sort is stable, so equal cards keep the shelf's order.
  return [...pinned, ...(cmp ? [...rest].sort(cmp) : rest)];
}
