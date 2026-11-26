/**
 * The shop goods' prices and daily limits are the server's: the catalog says
 * what is left and when the oldest buy stops counting, and a buy past the limit is
 * refused whatever the client shows. A limit counts the last 24 hours, not the UTC day.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { GoodsShopService } from "../../src/game/goodsShop";
import { InMemoryAccountRepository } from "../../src/game/repository";
import type { Clock } from "../../src/game/clock";

const HOUR = 60 * 60 * 1000;
const rid = (s: string) => `request-${s}-0123456789`;

function setup() {
  let t = 1_000_000_000_000;
  const clock: Clock = { now: () => t };
  const accounts = new InMemoryAccountRepository();
  const account = createAccount("buyer", t, DEFAULT_CONFIG, referenceTeam(), "buyer");
  account.gold = 10_000_000;
  accounts.save(account);
  const shop = new GoodsShopService({ accounts, clock, config: DEFAULT_CONFIG });
  const row = (item: string) => shop.catalog("buyer").items.find((i) => i.item === item)!;
  return { shop, row, pass: (ms: number) => { t += ms; } };
}

describe("the prices (in Gold)", () => {
  it("the refill's whole ladder and the scroll", () => {
    const { shop, row } = setup();
    expect(row("premiumScroll").price).toBe(4000);
    const paid: number[] = [];
    for (let i = 0; i < 5; i++) {
      expect(row("energyRefill").price).toBe(4000 + i * 2000);
      paid.push(shop.buy("buyer", "energyRefill", rid(`r${i}`)).goldSpent);
    }
    expect(paid).toEqual([4000, 6000, 8000, 10000, 12000]);
    expect(shop.buy("buyer", "premiumScroll", rid("s")).goldSpent).toBe(4000);
  });

  it("autoplay costs config.autoplay.unlockCost (40,000 Gold), the one Gold price it has", () => {
    const { row } = setup();
    expect(DEFAULT_CONFIG.autoplay.unlockCost).toBe(40000);
    expect(row("autoplayUnlock").price).toBe(DEFAULT_CONFIG.autoplay.unlockCost);
  });
});

describe("the daily limit in the catalog", () => {
  it("says what is left and when the oldest buy stops counting", () => {
    const { shop, row, pass } = setup();
    expect(row("energyRefill").dailyLimit).toEqual({ left: 5, perDay: 5, nextBackInMs: null });
    shop.buy("buyer", "energyRefill", rid("a"));
    pass(HOUR);
    shop.buy("buyer", "energyRefill", rid("b"));
    expect(row("energyRefill").dailyLimit).toEqual({ left: 3, perDay: 5, nextBackInMs: 23 * HOUR + 1 });
    pass(23 * HOUR + 1);
    expect(row("energyRefill").dailyLimit).toEqual({ left: 4, perDay: 5, nextBackInMs: HOUR });
  });

  it("counts each item apart: scrolls bought leave the refill's limit alone", () => {
    const { shop, row } = setup();
    for (let i = 0; i < 3; i++) shop.buy("buyer", "premiumScroll", rid(`s${i}`));
    expect(row("energyRefill").dailyLimit).toEqual({ left: 5, perDay: 5, nextBackInMs: null });
  });

  it("the Premium Scroll has no limit: no counter, never sold out (the designer, 2026-11-12)", () => {
    const { shop, row } = setup();
    for (let i = 0; i < 12; i++) shop.buy("buyer", "premiumScroll", rid(`s${i}`));
    expect(row("premiumScroll").dailyLimit).toBeUndefined();
    expect(row("premiumScroll").available).toBe(true);
    expect(row("premiumScroll").unavailableLabel).toBeUndefined();
  });

  it("agrees with the buy: spent means refused, and the wait's end means open", () => {
    const { shop, row, pass } = setup();
    for (let i = 0; i < 5; i++) shop.buy("buyer", "energyRefill", rid(`e${i}`));
    expect(row("energyRefill").dailyLimit?.left).toBe(0);
    expect(row("energyRefill").available).toBe(false);
    expect(row("energyRefill").unavailableLabel).toBe("SOLD OUT TODAY");
    expect(() => shop.buy("buyer", "energyRefill", rid("over"))).toThrow(/daily limit/);
    pass(row("energyRefill").dailyLimit!.nextBackInMs!);
    expect(row("energyRefill").dailyLimit?.left).toBeGreaterThan(0);
    expect(shop.buy("buyer", "energyRefill", rid("after")).replayed).toBe(false);
  });

  it("the autoplay unlock has no daily limit: it is bought once", () => {
    const { row } = setup();
    expect(row("autoplayUnlock").dailyLimit).toBeUndefined();
  });
});
