/**
 * Why a Shop control cannot be pressed right now, from what the client
 * already holds - or null. The server still refuses the same presses
 * (spend.ts, dailyShop.ts, goodsShop.ts, service.ts); these only stop a
 * press that could not succeed, so it never becomes a red error toast
 * (lib/ui/lockHint.ts).
 */
import type { ShopCard } from "./shopOffers";

/** What the player can pay with: the account's Gold. */
export interface ShopBalance {
  gold: number;
}

const fmt = (n: number) => n.toLocaleString("en-US");

/** "Needs 1,000 Gold (you have 120)". */
export function needs(amount: number, what: string, have: number): string {
  return `Needs ${fmt(amount)} ${what} (you have ${fmt(have)})`;
}

/** The Daily Shop's REFRESH: a Gold spend the player cannot pay for. */
export function refreshLock(cost: number, refreshesLeft: number, balance: ShopBalance): string | null {
  if (refreshesLeft <= 0) return null; // drawn as exhausted, not as a lock
  return balance.gold < cost ? needs(cost, "Gold", balance.gold) : null;
}

/**
 * A card's own price button. A sold-out card is drawn as SOLD OUT and has no
 * button, so it has no lock either.
 *
 * A Gold-priced card - a Daily Shop card or a PREMIUM card - with too little
 * Gold is locked: greyed, its reason on hover, no press. The card itself
 * stays on the shelf at its price.
 */
export function cardLock(card: ShopCard, balance: ShopBalance): string | null {
  if (card.soldOut || card.price === null) return null;
  switch (card.kind) {
    case "catalog":
    case "gear":
      return balance.gold < card.price ? needs(card.price, "Gold", balance.gold) : null;
    default:
      return null;
  }
}

/** An Arena Shop row: paid in Arena Points. */
export function arenaLock(cost: number, points: number): string | null {
  return points < cost ? needs(cost, "Arena Points", points) : null;
}
