/**
 * Spending Gold in the shops, the abuse cases (spend.ts, goodsShop.ts,
 * dailyShop.ts): never below zero, the price only the server's, the same
 * request id twice is one spend, and a refresh or a card is charged only when
 * it succeeds. Two requests at once are tests/server/spend-route.test.ts (that
 * needs the real routes, where the requests can interleave).
 *
 * Every amount asserted is one only the server's own table could produce
 * (the config's prices, the shelf the server rolled), never a number the
 * test hands in.
 */
import { describe, it, expect } from "vitest";
import { GoodsShopService } from "../../src/game/goodsShop";
import { DailyShopService, REFRESH_COST_GOLD, REFRESHES_PER_DAY, type DailyOffer } from "../../src/game/dailyShop";
import { debitGold, SPEND_KEEP_MS } from "../../src/game/spend";
import { InMemoryAccountRepository } from "../../src/game/repository";
import type { Clock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { RunError, type Account, type GameConfig } from "../../src/game/types";

const DAY = 24 * 60 * 60 * 1000;
const NOON = Date.UTC(2026, 9, 17, 12, 0, 0);
const CONFIG: GameConfig = { ...DEFAULT_CONFIG, seedSalt: "gold-spend-salt" };
const P = CONFIG.purchases;
const AUTOPLAY = CONFIG.autoplay.unlockCost;

function world() {
  const accounts = new InMemoryAccountRepository();
  let now = NOON;
  const clock: Clock = { now: () => now };
  const shop = new GoodsShopService({ accounts, clock, config: CONFIG });
  const daily = new DailyShopService({ accounts, clock, config: CONFIG, showcase: true });
  const add = (id: string, gold: number, prep?: (a: Account) => void) => {
    const a = createAccount(id, NOON, CONFIG, referenceTeam(), id);
    a.gold = gold;
    prep?.(a);
    accounts.save(a);
    return id;
  };
  return { accounts, shop, daily, add, get: (id: string) => accounts.get(id)!, setNow: (t: number) => { now = t; } };
}

/** An account whose first shelf of the day has a card for sale (every card is Gold). */
function withCard(w: ReturnType<typeof world>, gold: number): { id: string; card: DailyOffer } {
  for (let i = 0; i < 200; i++) {
    const id = w.add(`buyer-${i}`, gold);
    const card = w.daily.shelf(id).offers.find((o) => !o.soldOut);
    if (card) return { id, card };
  }
  throw new Error("no shelf with a card on sale in 200 accounts");
}

const code = (fn: () => unknown): string => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return err instanceof RunError ? err.code : `not a RunError: ${(err as Error).message}`;
  }
};

describe("never below zero", () => {
  it("one Gold short of the premium scroll: refused, nothing taken, nothing given", () => {
    const w = world();
    const id = w.add("p", P.premiumScroll.price - 1);
    expect(code(() => w.shop.buy(id, "premiumScroll", "req-short-1"))).toBe("NOT_ENOUGH_GOLD");
    expect(w.get(id).gold).toBe(P.premiumScroll.price - 1);
    expect(w.get(id).inventory.premiumScrolls).toBe(0);
    expect(w.get(id).goldSpends ?? []).toEqual([]);
  });

  it("exactly enough leaves zero, and the next buy is refused at zero", () => {
    const w = world();
    const id = w.add("p", P.premiumScroll.price);
    w.shop.buy(id, "premiumScroll", "req-exact-1");
    expect(w.get(id).gold).toBe(0);
    expect(code(() => w.shop.buy(id, "premiumScroll", "req-exact-2"))).toBe("NOT_ENOUGH_GOLD");
    expect(w.get(id).gold).toBe(0);
  });

  it("a card one Gold short: refused, the card stays for sale and no piece arrives; exactly enough leaves zero", () => {
    const w = world();
    const probe = withCard(w, 0);
    w.accounts.save({ ...w.get(probe.id), gold: probe.card.price - 1 });
    const gearBefore = w.get(probe.id).gear.length;
    expect(code(() => w.daily.buy(probe.id, probe.card.id, "req-card-short"))).toBe("NOT_ENOUGH_GOLD");
    expect(w.get(probe.id).gold).toBe(probe.card.price - 1);
    expect(w.get(probe.id).gear.length).toBe(gearBefore);
    expect(w.get(probe.id).goldSpends ?? []).toEqual([]);
    expect(w.daily.shelf(probe.id).offers.find((o) => o.id === probe.card.id)!.soldOut).toBe(false);
    w.accounts.save({ ...w.get(probe.id), gold: probe.card.price });
    w.daily.buy(probe.id, probe.card.id, "req-card-exact");
    expect(w.get(probe.id).gold).toBe(0);
  });

  it("debitGold refuses a price that is not a positive whole number", () => {
    const a = createAccount("x", NOON, CONFIG);
    a.gold = 100;
    for (const bad of [0, -5, 1.5, Number.NaN]) {
      expect(() => debitGold(a, bad, "req-bad-price", "test", NOON)).toThrow();
    }
    expect(a.gold).toBe(100);
    expect(a.goldSpends ?? []).toEqual([]);
  });
});

describe("the price is the server's", () => {
  it("each item costs the config's Gold, the energy refill rising per same-day buy", () => {
    const w = world();
    const id = w.add("p", 1_000_000);
    const spent: number[] = [];
    for (let i = 0; i < P.energyRefill.maxPerDay; i++) spent.push(w.shop.buy(id, "energyRefill", `req-energy-${i}`).goldSpent);
    expect(spent).toEqual([0, 1, 2, 3, 4].map((n) => P.energyRefill.basePrice + n * P.energyRefill.priceStep));
    expect(code(() => w.shop.buy(id, "energyRefill", "req-energy-cap"))).toBe("PURCHASE_CAP_REACHED");
    expect(w.shop.buy(id, "premiumScroll", "req-scroll").goldSpent).toBe(P.premiumScroll.price);
    const auto = w.shop.buy(id, "autoplayUnlock", "req-auto");
    expect(auto.goldSpent).toBe(AUTOPLAY);
    const total = spent.reduce((a, b) => a + b, 0) + P.premiumScroll.price + AUTOPLAY;
    expect(w.get(id).gold).toBe(1_000_000 - total);
    expect(auto.gold).toBe(w.get(id).gold);
  });

  it("the catalog shows the same prices the buy takes", () => {
    const w = world();
    const id = w.add("p", 100_000);
    w.shop.buy(id, "energyRefill", "req-energy-a");
    const row = w.shop.catalog(id).items.find((i) => i.item === "energyRefill")!;
    expect(row.price).toBe(P.energyRefill.basePrice + P.energyRefill.priceStep);
    expect(w.shop.buy(id, "energyRefill", "req-energy-b").goldSpent).toBe(row.price);
  });

  it("a card costs the price the server's shelf shows for it and gives the very piece it shows", () => {
    const w = world();
    const { id, card } = withCard(w, 10_000_000);
    const gearBefore = w.get(id).gear.length;
    const r = w.daily.buy(id, card.id, "req-card-1");
    expect(r.replayed).toBe(false);
    expect(r.goldSpent).toBe(card.price);
    expect(w.get(id).gold).toBe(10_000_000 - card.price);
    expect(r.gold).toBe(w.get(id).gold);
    expect(r.gear).toMatchObject({ rarity: card.rarity, slot: card.slot });
    expect(String(r.gear!.itemId)).toBe(card.itemId);
    expect(w.get(id).gear).toHaveLength(gearBefore + 1);
    expect(w.get(id).gear.some((g) => g.id === r.gear!.id)).toBe(true);
    // The receipt names the piece, so a replay can hand the same one back.
    expect(w.get(id).goldSpends!.map((s) => [s.gold, s.ref])).toEqual([[card.price, r.gear!.id]]);
    expect(r.shelf.offers.find((o) => o.id === card.id)!.soldOut).toBe(true);
    expect(w.daily.shelf(id).offers.find((o) => o.id === card.id)!.soldOut).toBe(true);
  });

  it("a refresh costs REFRESH_COST_GOLD, the cost the shelf shows", () => {
    const w = world();
    const id = w.add("p", 10_000);
    expect(w.daily.shelf(id).refreshCost).toBe(REFRESH_COST_GOLD);
    w.daily.refresh(id, "req-refresh-1");
    expect(w.get(id).gold).toBe(10_000 - REFRESH_COST_GOLD);
  });
});

describe("the same request id is one spend", () => {
  it("the goods shop: a second send of the same request takes nothing and grants nothing", () => {
    const w = world();
    const id = w.add("p", 100_000);
    const first = w.shop.buy(id, "premiumScroll", "req-same-1");
    const again = w.shop.buy(id, "premiumScroll", "req-same-1");
    expect(first.replayed).toBe(false);
    expect(again.replayed).toBe(true);
    expect(again.goldSpent).toBe(P.premiumScroll.price);
    expect(w.get(id).gold).toBe(100_000 - P.premiumScroll.price);
    expect(w.get(id).inventory.premiumScrolls).toBe(P.premiumScroll.scrolls);
  });

  it("the same request id for another item is refused, not spent again", () => {
    const w = world();
    const id = w.add("p", 100_000);
    w.shop.buy(id, "premiumScroll", "req-reuse-1");
    expect(code(() => w.shop.buy(id, "energyRefill", "req-reuse-1"))).toBe("SPEND_REQUEST_REUSED");
    expect(code(() => w.daily.refresh(id, "req-reuse-1"))).toBe("SPEND_REQUEST_REUSED");
    expect(w.get(id).gold).toBe(100_000 - P.premiumScroll.price);
    expect(w.daily.shelf(id).refreshesLeft).toBe(REFRESHES_PER_DAY);
  });

  it("a refresh sent twice is one refresh and one charge", () => {
    const w = world();
    const id = w.add("p", 10_000);
    const first = w.daily.refresh(id, "req-refresh-twice");
    const again = w.daily.refresh(id, "req-refresh-twice");
    expect(again.refreshesLeft).toBe(first.refreshesLeft);
    expect(again.offers.map((o) => o.itemId)).toEqual(first.offers.map((o) => o.itemId));
    expect(w.get(id).gold).toBe(10_000 - REFRESH_COST_GOLD);
  });

  it("a card bought twice with one request is one piece and one charge; a new id on it is refused as sold out", () => {
    const w = world();
    const { id, card } = withCard(w, 10_000_000);
    const gearBefore = w.get(id).gear.length;
    const first = w.daily.buy(id, card.id, "req-card-twice");
    const again = w.daily.buy(id, card.id, "req-card-twice");
    expect(again.replayed).toBe(true);
    expect(again.gear!.id).toBe(first.gear!.id);
    expect(again.goldSpent).toBe(card.price);
    expect(w.get(id).gear.length).toBe(gearBefore + 1);
    expect(w.get(id).gold).toBe(10_000_000 - card.price);
    expect(code(() => w.daily.buy(id, card.id, "req-card-third"))).toBe("DAILY_SHOP_SOLD_OUT");
    expect(w.get(id).gold).toBe(10_000_000 - card.price);
  });

  it("a request id spent on one card cannot buy another", () => {
    const w = world();
    const { id, card } = withCard(w, 10_000_000);
    const other = w.daily.shelf(id).offers.find((o) => !o.soldOut && o.id !== card.id);
    if (!other) throw new Error("the shelf has only one card on sale");
    w.daily.buy(id, card.id, "req-card-reuse");
    expect(code(() => w.daily.buy(id, other.id, "req-card-reuse"))).toBe("SPEND_REQUEST_REUSED");
    expect(w.get(id).gold).toBe(10_000_000 - card.price);
  });

  it("a request without an id is refused before anything is read", () => {
    const w = world();
    const { id, card } = withCard(w, 100_000);
    for (const rid of [undefined, "", "short", 12345678, "x".repeat(65), "has spaces in it"]) {
      expect(code(() => w.shop.buy(id, "premiumScroll", rid))).toBe("SPEND_BAD_REQUEST");
      expect(code(() => w.daily.refresh(id, rid))).toBe("SPEND_BAD_REQUEST");
      expect(code(() => w.daily.buy(id, card.id, rid))).toBe("SPEND_BAD_REQUEST");
    }
    expect(w.get(id).gold).toBe(100_000);
  });

  it("a receipt is kept long enough for any retry, and dropped after SPEND_KEEP_MS", () => {
    const w = world();
    const id = w.add("p", 100_000);
    w.shop.buy(id, "premiumScroll", "req-old-1");
    w.setNow(NOON + SPEND_KEEP_MS - 1);
    expect(w.shop.buy(id, "premiumScroll", "req-old-1").replayed).toBe(true);
    w.setNow(NOON + SPEND_KEEP_MS + 1);
    w.shop.buy(id, "premiumScroll", "req-new-1"); // a new spend prunes the old receipt
    expect(w.get(id).goldSpends!.map((s) => s.requestId)).toEqual(["req-new-1"]);
  });
});

describe("charged only when it succeeds", () => {
  it("no refresh left: refused and not charged", () => {
    const w = world();
    const id = w.add("p", 100_000);
    for (let i = 0; i < REFRESHES_PER_DAY; i++) w.daily.refresh(id, `req-refresh-all-${i}`);
    const gold = w.get(id).gold;
    expect(gold).toBe(100_000 - REFRESHES_PER_DAY * REFRESH_COST_GOLD);
    expect(code(() => w.daily.refresh(id, "req-refresh-over"))).toBe("DAILY_SHOP_NO_REFRESHES");
    expect(w.get(id).gold).toBe(gold);
  });

  it("too little Gold for a refresh: the shelf and the day's refreshes stay as they were", () => {
    const w = world();
    const id = w.add("p", REFRESH_COST_GOLD - 1);
    const before = w.daily.shelf(id);
    expect(code(() => w.daily.refresh(id, "req-refresh-poor"))).toBe("NOT_ENOUGH_GOLD");
    const after = w.daily.shelf(id);
    expect(after.refreshesLeft).toBe(before.refreshesLeft);
    expect(after.offers.map((o) => o.itemId)).toEqual(before.offers.map((o) => o.itemId));
    expect(w.get(id).gold).toBe(REFRESH_COST_GOLD - 1);
  });

  it("a sold-out card, a card not on the shelf, a card already bought: refused, not charged", () => {
    const w = world();
    const { id, card } = withCard(w, 10_000_000);
    const soldOut = w.daily.shelf(id).offers.find((o) => o.soldOut);
    if (soldOut) expect(code(() => w.daily.buy(id, soldOut.id, "req-sold-out"))).toBe("DAILY_SHOP_SOLD_OUT");
    expect(code(() => w.daily.buy(id, "daily-99", "req-no-card"))).toBe("DAILY_SHOP_UNKNOWN_OFFER");
    expect(code(() => w.daily.buy(id, 42, "req-not-a-card"))).toBe("DAILY_SHOP_UNKNOWN_OFFER");
    expect(w.get(id).gold).toBe(10_000_000);
    w.daily.buy(id, card.id, "req-card-once");
    expect(code(() => w.daily.buy(id, card.id, "req-card-again"))).toBe("DAILY_SHOP_SOLD_OUT");
    expect(w.get(id).gold).toBe(10_000_000 - card.price);
  });

  it("autoplay already owned: refused before any Gold is taken", () => {
    const w = world();
    const owned = w.add("owned", 1_000_000, (a) => (a.autoplayUnlocked = true));
    expect(code(() => w.shop.buy(owned, "autoplayUnlock", "req-auto-own"))).toBe("PURCHASE_ALREADY_OWNED");
    expect(w.get(owned).gold).toBe(1_000_000);
  });

  it("autoplay for config.autoplay.unlockCost Gold with no level gate: a level-1 account buys it (the designer, 2026-11-12)", () => {
    const w = world();
    const low = w.add("low", AUTOPLAY + 500, (a) => (a.playerLevel = 1));
    const bought = w.shop.buy(low, "autoplayUnlock", "req-auto-low");
    expect(bought.goldSpent).toBe(AUTOPLAY);
    expect(w.get(low).gold).toBe(500);
    expect(w.get(low).autoplayUnlocked).toBe(true);
    const short = w.add("short", AUTOPLAY - 1, (a) => (a.playerLevel = 1));
    expect(code(() => w.shop.buy(short, "autoplayUnlock", "req-auto-short"))).toBe("NOT_ENOUGH_GOLD");
    expect(w.get(short).autoplayUnlocked).toBe(false);
    expect(w.get(short).gold).toBe(AUTOPLAY - 1);
  });

  it("the catalog sells autoplay at its Gold cost to a level-1 account with no Gold, no LEVEL lock; once owned it reads OWNED", () => {
    const w = world();
    const id = w.add("fresh", 0, (a) => (a.playerLevel = 1));
    const cat = w.shop.catalog(id);
    expect(Object.keys(cat)).toEqual(["items"]);
    const auto = cat.items.find((i) => i.item === "autoplayUnlock")!;
    expect([auto.price, auto.available, auto.unavailableLabel]).toEqual([AUTOPLAY, true, undefined]);
    const owner = w.add("owner", 0, (a) => (a.autoplayUnlocked = true));
    const owned = w.shop.catalog(owner).items.find((i) => i.item === "autoplayUnlock")!;
    expect([owned.available, owned.unavailableLabel]).toEqual([false, "OWNED"]);
  });

  it("premium scrolls have no daily limit: an 11th, a 30th in one day sells, and no counter is sent", () => {
    const w = world();
    const id = w.add("scrolls", 30 * P.premiumScroll.price);
    for (let i = 0; i < 30; i++) w.shop.buy(id, "premiumScroll", `req-scroll-${i}`);
    expect(w.get(id).gold).toBe(0);
    expect(w.get(id).inventory.premiumScrolls).toBe(30 * P.premiumScroll.scrolls);
    const scroll = w.shop.catalog(id).items.find((i) => i.item === "premiumScroll")!;
    expect(scroll.available).toBe(true);
    expect(scroll.dailyLimit).toBeUndefined();
    expect(scroll.unavailableLabel).toBeUndefined();
  });

  it("the energy refill keeps its daily limit", () => {
    const w = world();
    const id = w.add("energy", 1_000_000);
    const cap = CONFIG.purchases.energyRefill.maxPerDay;
    expect(cap).toBe(5);
    for (let i = 0; i < cap; i++) w.shop.buy(id, "energyRefill", `req-energy-${i}`);
    const gold = w.get(id).gold;
    expect(code(() => w.shop.buy(id, "energyRefill", "req-energy-over"))).toBe("PURCHASE_CAP_REACHED");
    expect(w.get(id).gold).toBe(gold);
    expect(w.shop.catalog(id).items.find((i) => i.item === "energyRefill")!.dailyLimit).toMatchObject({ left: 0, perDay: 5 });
  });

  it("a bought card is the account's own: another account's shelf and balance are untouched", () => {
    const w = world();
    const { id, card } = withCard(w, 10_000_000);
    const other = w.add("other", 5_000);
    w.daily.buy(id, card.id, "req-mine");
    expect(w.get(other).gold).toBe(5_000);
    expect(w.get(other).goldSpends ?? []).toEqual([]);
    expect(w.daily.shelf(other).refreshesLeft).toBe(REFRESHES_PER_DAY);
  });

  it("the day's bought cards end with the day, and a refresh rolls a shelf with none bought", () => {
    const w = world();
    const { id, card } = withCard(w, 10_000_000);
    w.daily.buy(id, card.id, "req-day-1");
    expect(w.get(id).dailyShop!.bought).toEqual([card.id]);
    w.daily.refresh(id, "req-day-refresh");
    expect(w.get(id).dailyShop!.bought).toEqual([]);
    w.setNow(NOON + DAY);
    expect(w.daily.shelf(id).refreshesLeft).toBe(REFRESHES_PER_DAY);
  });
});

describe("what a spend gives", () => {
  it("an energy refill counts the energy regenerated so far, then adds the refill on top", () => {
    const w = world();
    const id = w.add("p", P.energyRefill.basePrice, (a) => {
      a.energy = 0;
      a.energyUpdatedAt = NOON - 3 * CONFIG.energy.regenMs;
    });
    w.shop.buy(id, "energyRefill", "req-energy-regen");
    expect(w.get(id).energy).toBe(3 + P.energyRefill.energy);
    expect(w.get(id).gold).toBe(0);
  });
});
