/**
 * The Daily Shop's shelf is the SERVER's: one per account and UTC day, from a
 * seed of the account and the date, so a reload cannot change it; a refresh is
 * counted on the account and capped per day (src/game/dailyShop.ts). What a
 * refresh and a card cost is tests/game/spend.test.ts.
 */
import { describe, it, expect } from "vitest";
import {
  DailyShopService, rollDailyShelf, utcDay, REFRESHES_PER_DAY, DAILY_OFFER_COUNT, PREMIUM_PRICE_BAND } from "../../src/game/dailyShop";
import { InMemoryAccountRepository } from "../../src/game/repository";
import type { Clock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { RunError, type GameConfig } from "../../src/game/types";
import { seedFor } from "../../src/game/seed";
import { ITEM_CATALOG } from "../../src/game/itemCatalog";

const DAY = 24 * 60 * 60 * 1000;
const NOON = Date.UTC(2026, 9, 11, 12, 0, 0);
const CONFIG: GameConfig = { ...DEFAULT_CONFIG, seedSalt: "test-salt" };

function world(showcase = false) {
  const accounts = new InMemoryAccountRepository();
  for (const id of ["p1", "p2"]) {
    const a = createAccount(id, NOON, undefined, referenceTeam());
    a.gold = 1_000_000; // a refresh costs Gold; this file is about the shelf
    accounts.save(a);
  }
  let now = NOON;
  const clock: Clock = { now: () => now };
  const make = () => new DailyShopService({ accounts, clock, config: CONFIG, showcase });
  return { accounts, shop: make(), make, setNow: (t: number) => { now = t; } };
}
const ids = (v: { offers: { itemId: string; rarity: string; price: number }[] }) =>
  v.offers.map((o) => `${o.itemId}:${o.rarity}:${o.price}`).join(",");

describe("the daily shelf", () => {
  it("is the same on every ask of the day - a reload, a new service, a later hour", () => {
    const w = world();
    const first = w.shop.shelf("p1");
    expect(first.offers).toHaveLength(DAILY_OFFER_COUNT);
    expect(ids(w.shop.shelf("p1"))).toBe(ids(first));
    expect(ids(w.make().shelf("p1"))).toBe(ids(first)); // a restarted server
    w.setNow(NOON + 11 * 60 * 60 * 1000); // 23:00 the same UTC day
    expect(ids(w.shop.shelf("p1"))).toBe(ids(first));
  });

  it("is rolled from the account, the UTC day and the server's salt", () => {
    const w = world();
    const p1 = w.shop.shelf("p1");
    // A value only the true seed produces: the shelf rolled by hand from it.
    const bySeed = rollDailyShelf(seedFor("test-salt", "p1", "dailyshop", utcDay(NOON), 0), CONFIG);
    expect(ids({ offers: bySeed })).toBe(ids(p1));
    expect(ids(w.shop.shelf("p2"))).not.toBe(ids(p1));
    w.setNow(NOON + DAY);
    expect(w.shop.shelf("p1").day).toBe("2026-10-12");
    expect(ids(w.shop.shelf("p1"))).not.toBe(ids(p1));
  });

  it("rolls the next shelf on a refresh, keeps it across a reload, and stops at the day's allowance", () => {
    const w = world();
    const before = w.shop.shelf("p1");
    const after = w.shop.refresh("p1", "refresh-0001");
    expect(ids(after)).not.toBe(ids(before));
    expect(after.refreshesLeft).toBe(REFRESHES_PER_DAY - 1);
    expect(ids(w.make().shelf("p1"))).toBe(ids(after)); // the count lives on the account
    for (let i = 1; i < REFRESHES_PER_DAY; i++) w.shop.refresh("p1", `refresh-000${i + 1}`);
    expect(w.shop.shelf("p1").refreshesLeft).toBe(0);
    expect(() => w.shop.refresh("p1", "refresh-0099")).toThrowError(RunError);
    // Another account's allowance is its own, and a new day starts over.
    expect(w.shop.shelf("p2").refreshesLeft).toBe(REFRESHES_PER_DAY);
    w.setNow(NOON + DAY);
    expect(w.shop.shelf("p1").refreshesLeft).toBe(REFRESHES_PER_DAY);
  });

  it("counts down to the next UTC midnight on the server's clock", () => {
    const w = world();
    expect(w.shop.shelf("p1").msToReset).toBe(12 * 60 * 60 * 1000);
  });

  it("keeps legendary and mythical ultra rare, and the dev tools roll the showcase spread", () => {
    const share = (showcase: boolean) => {
      let top = 0, all = 0;
      for (let i = 0; i < 300; i++) {
        for (const o of rollDailyShelf(`s${i}`, CONFIG, { showcase })) {
          all++;
          if (o.rarity === "legendary" || o.rarity === "mythical") top++;
        }
      }
      return top / all;
    };
    expect(share(false)).toBeLessThan(0.03); // 1 % expected
    expect(share(true)).toBeGreaterThan(0.12); // 18 % expected
  });

  it("prices every card in Gold: legendary and mythical from their premium bands, the rest from the drop table", () => {
    const L = PREMIUM_PRICE_BAND.legendary!, M = PREMIUM_PRICE_BAND.mythical!;
    const seen = { legendary: 0, mythical: 0, other: 0 };
    for (let i = 0; i < 200; i++) {
      for (const o of rollDailyShelf(`g${i}`, CONFIG, { showcase: true })) {
        expect(Number.isSafeInteger(o.price) && o.price > 0).toBe(true);
        expect(o).not.toHaveProperty("currency");
        if (o.rarity === "legendary") {
          seen.legendary++;
          expect(o.price).toBeGreaterThanOrEqual(L.min);
          expect(o.price).toBeLessThanOrEqual(L.max);
          expect((o.price - L.min) % L.step).toBe(0);
        } else if (o.rarity === "mythical") {
          seen.mythical++;
          expect(o.price).toBeGreaterThanOrEqual(M.min);
          expect(o.price).toBeLessThanOrEqual(M.max);
          expect((o.price - M.min) % M.step).toBe(0);
        } else seen.other++;
      }
    }
    expect(Object.values(seen).every((n) => n > 0)).toBe(true);
  });

  it("never shows one piece's art twice on a shelf", () => {
    for (let i = 0; i < 100; i++) {
      const shelf = rollDailyShelf(`u${i}`, CONFIG, { showcase: true });
      expect(new Set(shelf.map((o) => o.itemId)).size).toBe(shelf.length);
    }
  });

  // Art is drawn for a range of rarities (itemArt.ts, 2026-10-12): a premium card's
  // sword is never a common's sword, and a mythical card is not always a helmet.
  it("shows every card with art drawn for its rarity, and mythical cards in more than the helmet slot", () => {
    const mythicalSlots = new Set<string>();
    for (let i = 0; i < 300; i++) {
      for (const o of rollDailyShelf(`t${i}`, CONFIG, { showcase: true })) {
        const art = ITEM_CATALOG.find((a) => a.id === o.itemId)!;
        expect(art.slot).toBe(o.slot);
        // The rule spelled out here, not asked of itemArt.ts: a test that used
        // the code's own check passed with that check broken.
        const top = o.rarity === "legendary" || o.rarity === "mythical";
        const expected = o.slot === "ring" ? "all"
          : o.slot === "helmet" ? (o.rarity === "mythical" ? "mythical" : "common-legendary")
          : top ? "legendary-mythical" : "common-epic";
        expect(art.tier, `${o.itemId} as ${o.rarity}`).toBe(expected);
        if (o.rarity === "mythical") mythicalSlots.add(o.slot);
      }
    }
    expect(mythicalSlots.size).toBeGreaterThan(1);
  });
});
