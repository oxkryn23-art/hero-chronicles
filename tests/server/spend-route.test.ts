/**
 * Spending Gold through the real routes: requests sent together, a price the
 * client makes up, a replayed request id. The service tests
 * (tests/game/spend.test.ts) cannot show the first one - there the calls run
 * one after another by construction; here every request awaits its body
 * before it reaches the service, so they really interleave.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Importing the server module calls serve() at the top level (see
// env-gates.test.ts, same reason).
vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let world: typeof import("../../src/server/world");

const headers = (token: string) => ({ "x-session": token, "content-type": "application/json" });

async function guestWithGold(gold: number): Promise<{ token: string; id: string }> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  const { token, accountId } = (await res.json()) as { token: string; accountId: string };
  const a = world.accountsRepo.get(accountId)!;
  a.gold = gold;
  world.accountsRepo.save(a);
  return { token, id: accountId };
}

const post = (path: string, token: string, body: unknown) =>
  app.request(path, { method: "POST", headers: headers(token), body: JSON.stringify(body) });

const goldOf = (id: string) => world.accountsRepo.get(id)!.gold;

/** The refresh's cost as the server's own shelf states it. */
async function refreshCost(token: string): Promise<number> {
  const shelf = (await (await app.request("/api/shop/daily", { headers: headers(token) })).json()) as { refreshCost: number };
  return shelf.refreshCost;
}

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "goldspend-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  app = (await import("../../src/server/index")).app;
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

describe("Gold spends through the routes", () => {
  it("ten scroll buys sent at once with Gold for three: three succeed, the balance ends at zero", async () => {
    const price = world.config.purchases.premiumScroll.price;
    const { token, id } = await guestWithGold(price * 3);
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => post("/api/shop/goods/buy", token, { item: "premiumScroll", requestId: `race-scroll-${i}` })),
    );
    const ok = results.filter((r) => r.status === 200).length;
    expect(ok).toBe(3);
    expect(goldOf(id)).toBe(0);
    expect(world.accountsRepo.get(id)!.inventory.premiumScrolls).toBe(3 * world.config.purchases.premiumScroll.scrolls);
    const refused = await Promise.all(results.filter((r) => r.status !== 200).map((r) => r.json() as Promise<{ code: string }>));
    expect(new Set(refused.map((r) => r.code))).toEqual(new Set(["NOT_ENOUGH_GOLD"]));
  });

  it("refreshes and scroll buys at once cannot overdraw one balance between them", async () => {
    const { purchases } = world.config;
    const probe = await guestWithGold(0);
    const cost = await refreshCost(probe.token);
    // Enough for one scroll and one refresh, short of anything more.
    const budget = purchases.premiumScroll.price + cost;
    const { token, id } = await guestWithGold(budget);
    const sends = [
      ...Array.from({ length: 4 }, (_, i) => post("/api/shop/daily/refresh", token, { requestId: `race-refresh-${i}` })),
      ...Array.from({ length: 4 }, (_, i) => post("/api/shop/goods/buy", token, { item: "premiumScroll", requestId: `race-mixed-${i}` })),
    ];
    const results = await Promise.all(sends);
    const refreshes = results.slice(0, 4).filter((r) => r.status === 200).length;
    const scrolls = results.slice(4).filter((r) => r.status === 200).length;
    const spent = refreshes * cost + scrolls * purchases.premiumScroll.price;
    expect(refreshes + scrolls).toBeGreaterThan(0);
    expect(spent).toBeLessThanOrEqual(budget);
    expect(goldOf(id)).toBe(budget - spent);
    expect(goldOf(id)).toBeGreaterThanOrEqual(0);
    expect(world.accountsRepo.get(id)!.inventory.premiumScrolls).toBe(scrolls * purchases.premiumScroll.scrolls);
  });

  it("the same request sent five times at once is one spend", async () => {
    const { token, id } = await guestWithGold(100_000);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => post("/api/shop/goods/buy", token, { item: "premiumScroll", requestId: "race-same-request" })),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    const bodies = (await Promise.all(results.map((r) => r.json()))) as { replayed: boolean; goldSpent: number }[];
    expect(bodies.filter((b) => !b.replayed)).toHaveLength(1);
    expect(bodies.every((b) => b.goldSpent === world.config.purchases.premiumScroll.price)).toBe(true);
    expect(goldOf(id)).toBe(100_000 - world.config.purchases.premiumScroll.price);
    expect(world.accountsRepo.get(id)!.inventory.premiumScrolls).toBe(world.config.purchases.premiumScroll.scrolls);
  });

  it("five energy refills and more sent at once stop at the daily limit, each at the server's rising price", async () => {
    const { energyRefill } = world.config.purchases;
    const { token, id } = await guestWithGold(10_000_000);
    const results = await Promise.all(
      Array.from({ length: energyRefill.maxPerDay + 3 }, (_, i) => post("/api/shop/goods/buy", token, { item: "energyRefill", requestId: `race-energy-${i}` })),
    );
    const ok = results.filter((r) => r.status === 200);
    expect(ok).toHaveLength(energyRefill.maxPerDay);
    const refused = await Promise.all(results.filter((r) => r.status !== 200).map((r) => r.json() as Promise<{ code: string }>));
    expect(new Set(refused.map((r) => r.code))).toEqual(new Set(["PURCHASE_CAP_REACHED"]));
    const ladder = Array.from({ length: energyRefill.maxPerDay }, (_, n) => energyRefill.basePrice + n * energyRefill.priceStep);
    expect(goldOf(id)).toBe(10_000_000 - ladder.reduce((a, b) => a + b, 0));
  });

  it("a price, a Gold count or a cost the client sends is not read", async () => {
    const { token, id } = await guestWithGold(100_000);
    const cost = await refreshCost(token);
    const res = await post("/api/shop/goods/buy", token, {
      item: "premiumScroll", requestId: "client-price-1", price: 1, gold: 1, goldSpent: 1, cost: 1, amount: 1,
    });
    expect(res.status).toBe(200);
    expect(goldOf(id)).toBe(100_000 - world.config.purchases.premiumScroll.price);
    const r2 = await post("/api/shop/daily/refresh", token, { requestId: "client-price-2", refreshCost: 1, price: 1 });
    expect(r2.status).toBe(200);
    expect(goldOf(id)).toBe(100_000 - world.config.purchases.premiumScroll.price - cost);
  });

  it("a Daily Shop card: the shelf's price in Gold, not one the client sends, and once per request id", async () => {
    type Offer = { id: string; price: number; soldOut: boolean };
    let guest: { token: string; id: string } | undefined;
    let card: Offer | undefined;
    for (let i = 0; !card && i < 20; i++) {
      guest = await guestWithGold(0);
      const shelf = (await (await app.request("/api/shop/daily", { headers: headers(guest.token) })).json()) as { offers: Offer[] };
      card = shelf.offers.find((o) => !o.soldOut);
    }
    if (!card || !guest) throw new Error("no card on sale on 20 guests' shelves");
    const { token, id } = guest;
    world.accountsRepo.save(Object.assign(world.accountsRepo.get(id)!, { gold: 10_000_000 }));
    const gearBefore = world.accountsRepo.get(id)!.gear.length;
    const results = await Promise.all(
      Array.from({ length: 3 }, () => post("/api/shop/daily/buy", token, { offerId: card.id, requestId: "gold-card-1", price: 1, goldSpent: 1 })),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(goldOf(id)).toBe(10_000_000 - card.price);
    expect(world.accountsRepo.get(id)!.gear).toHaveLength(gearBefore + 1);
    const again = await post("/api/shop/daily/buy", token, { offerId: card.id, requestId: "gold-card-2" });
    expect(((await again.json()) as { code: string }).code).toBe("DAILY_SHOP_SOLD_OUT");
    expect(goldOf(id)).toBe(10_000_000 - card.price);
  });

  it("a refresh the server refuses takes nothing", async () => {
    const probe = await guestWithGold(0);
    const cost = await refreshCost(probe.token);
    const { token, id } = await guestWithGold(cost - 1);
    const res = await post("/api/shop/daily/refresh", token, { requestId: "poor-refresh-1" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("NOT_ENOUGH_GOLD");
    expect(goldOf(id)).toBe(cost - 1);
    const shelf = (await (await app.request("/api/shop/daily", { headers: headers(token) })).json()) as { refreshesLeft: number; refreshesPerDay: number };
    expect(shelf.refreshesLeft).toBe(shelf.refreshesPerDay);
  });
});
