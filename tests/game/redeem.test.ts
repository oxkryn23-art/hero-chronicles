import { describe, expect, it } from "vitest";

import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { InMemoryAccountRepository } from "../../src/game/repository";
import { RedeemCodeStore, RedeemService, normalizeCode } from "../../src/game/redeem";
import { RunError } from "../../src/game/types";

function setup() {
  const config = DEFAULT_CONFIG;
  const accounts = new InMemoryAccountRepository();
  const store = new RedeemCodeStore();
  let now = 1_000_000;
  const clock = { now: () => now };

  const acc = createAccount("p1", now, config);
  accounts.save(acc);

  const redeem = new RedeemService({ accounts, store, clock, config });
  return { redeem, store, accounts, config, setNow: (t: number) => (now = t), nowRef: () => now };
}

describe("normalizeCode", () => {
  it("trims and uppercases", () => {
    expect(normalizeCode("  launch2026 ")).toBe("LAUNCH2026");
  });
});

describe("RedeemService", () => {
  it("applies a gold reward and marks the account as redeemed", () => {
    const { redeem, accounts } = setup();
    redeem.addCode("WELCOME", { gold: 500 });
    const res = redeem.redeem({ accountId: "p1", code: "welcome" }); // case-insensitive
    expect(res).toEqual({ reward: { gold: 500 }, code: "WELCOME" });
    const acc = accounts.get("p1")!;
    expect(acc.gold).toBe(500);
    expect(acc.redeemedCodes).toEqual(["WELCOME"]);
  });

  it("applies scrolls/premiumScrolls/energy/items together", () => {
    const { redeem, accounts } = setup();
    redeem.addCode("BUNDLE", {
      scrolls: 3,
      premiumScrolls: 1,
      energy: 20,
      items: { "upgradeq1": 2 },
    });
    redeem.redeem({ accountId: "p1", code: "BUNDLE" });
    const acc = accounts.get("p1")!;
    expect(acc.inventory.scrolls).toBeGreaterThanOrEqual(3);
    expect(acc.inventory.premiumScrolls).toBeGreaterThanOrEqual(1);
    expect(acc.inventory.items["upgradeq1"]).toBe(2);
  });

  it("rejects an unknown code", () => {
    const { redeem } = setup();
    expect(() => redeem.redeem({ accountId: "p1", code: "NOPE" }))
      .toThrowError(expect.objectContaining({ code: "REDEEM_NOT_FOUND" }) as unknown as RunError);
  });

  it("rejects an empty code", () => {
    const { redeem } = setup();
    expect(() => redeem.redeem({ accountId: "p1", code: "   " }))
      .toThrowError(expect.objectContaining({ code: "REDEEM_INVALID" }) as unknown as RunError);
  });

  it("rejects a second redemption of the same code by the same account", () => {
    const { redeem } = setup();
    redeem.addCode("ONE", { gold: 10 });
    redeem.redeem({ accountId: "p1", code: "ONE" });
    expect(() => redeem.redeem({ accountId: "p1", code: "ONE" }))
      .toThrowError(expect.objectContaining({ code: "REDEEM_ALREADY_USED" }) as unknown as RunError);
  });

  it("lets a DIFFERENT account redeem the same code", () => {
    const { redeem, accounts, config } = setup();
    accounts.save(createAccount("p2", 0, config));
    redeem.addCode("SHARED", { gold: 5 });
    redeem.redeem({ accountId: "p1", code: "SHARED" });
    expect(() => redeem.redeem({ accountId: "p2", code: "SHARED" })).not.toThrow();
  });

  it("enforces an expiry", () => {
    const { redeem, setNow, nowRef } = setup();
    redeem.addCode("EXPIRING", { gold: 1 }, { expiresAt: nowRef() + 1000 });
    setNow(nowRef() + 2000);
    expect(() => redeem.redeem({ accountId: "p1", code: "EXPIRING" }))
      .toThrowError(expect.objectContaining({ code: "REDEEM_EXPIRED" }) as unknown as RunError);
  });

  it("says ALREADY_USED, not EXPIRED, for a code this account redeemed before it expired", () => {
    const { redeem, setNow, nowRef } = setup();
    redeem.addCode("MINE", { gold: 1 }, { expiresAt: nowRef() + 1000 });
    redeem.redeem({ accountId: "p1", code: "MINE" });
    setNow(nowRef() + 2000);
    expect(() => redeem.redeem({ accountId: "p1", code: "MINE" }))
      .toThrowError(expect.objectContaining({ code: "REDEEM_ALREADY_USED" }) as unknown as RunError);
  });

  it("says ALREADY_USED, not EXHAUSTED, to the account that took the last use", () => {
    const { redeem } = setup();
    redeem.addCode("LAST", { gold: 1 }, { maxUses: 1 });
    redeem.redeem({ accountId: "p1", code: "LAST" });
    expect(() => redeem.redeem({ accountId: "p1", code: "LAST" }))
      .toThrowError(expect.objectContaining({ code: "REDEEM_ALREADY_USED" }) as unknown as RunError);
  });

  it("enforces a maxUses cap across accounts", () => {
    const { redeem, accounts, config } = setup();
    accounts.save(createAccount("p2", 0, config));
    redeem.addCode("LIMITED", { gold: 1 }, { maxUses: 1 });
    redeem.redeem({ accountId: "p1", code: "LIMITED" });
    expect(() => redeem.redeem({ accountId: "p2", code: "LIMITED" }))
      .toThrowError(expect.objectContaining({ code: "REDEEM_EXHAUSTED" }) as unknown as RunError);
  });

  it("rejects redeeming for an unknown account", () => {
    const { redeem } = setup();
    redeem.addCode("X", { gold: 1 });
    expect(() => redeem.redeem({ accountId: "ghost", code: "X" }))
      .toThrowError(expect.objectContaining({ code: "UNKNOWN_ACCOUNT" }) as unknown as RunError);
  });

  it("removeCode deletes a code; a later redeem attempt 404s as not-found", () => {
    const { redeem } = setup();
    redeem.addCode("GONE", { gold: 1 });
    expect(redeem.removeCode("gone")).toBe(true);
    expect(() => redeem.redeem({ accountId: "p1", code: "GONE" }))
      .toThrowError(expect.objectContaining({ code: "REDEEM_NOT_FOUND" }) as unknown as RunError);
  });

  it("list() returns every defined code, newest first", () => {
    const { redeem, setNow, nowRef } = setup();
    redeem.addCode("FIRST", { gold: 1 });
    setNow(nowRef() + 1000);
    redeem.addCode("SECOND", { gold: 2 });
    expect(redeem.list().map((c) => c.code)).toEqual(["SECOND", "FIRST"]);
  });

  it("survives a serialize/hydrate round trip (uses + defs intact)", () => {
    const { redeem, store } = setup();
    redeem.addCode("PERSIST", { gold: 42 }, { maxUses: 5 });
    redeem.redeem({ accountId: "p1", code: "PERSIST" });

    const fresh = new RedeemCodeStore();
    fresh.hydrate(store.serialize());
    const def = fresh.get("PERSIST");
    expect(def?.uses).toBe(1);
    expect(def?.reward).toEqual({ gold: 42 });
    expect(def?.maxUses).toBe(5);
  });
});
