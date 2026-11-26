/**
 * Gold through the operator's two levers - an admin grant and a redeem code -
 * and the record each one leaves in the admin audit log.
 *
 * The numbers here are chosen to be ones only the grant could have produced:
 * the account starts with an odd balance, never 0, so "it equals the grant"
 * cannot pass by the balance having been overwritten instead of added to.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminService, adminGrant } from "../../src/game/admin";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { RedeemCodeStore, RedeemService } from "../../src/game/redeem";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { RunError } from "../../src/game/types";
import { AdminAuditLog } from "../../src/server/audit";
import { createAdminRouter } from "../../src/server/admin";

vi.mock("../../src/server/world", () => {
  throw new Error("admin.ts must not import ./world");
});

const NOW = 1_000_000;
const cfg = DEFAULT_CONFIG;

describe("adminGrant: Gold", () => {
  it("adds Gold to what the account holds and reports the balance", () => {
    const a = createAccount("p1", NOW, cfg);
    a.gold = 37;
    const res = adminGrant(a, { gold: 250 }, NOW, cfg);
    expect(a.gold).toBe(287);
    expect(res.balances.gold).toBe(287);
  });

  it("takes Gold away with a negative grant, down to 0 and never below", () => {
    const a = createAccount("p1", NOW, cfg);
    a.gold = 37;
    adminGrant(a, { gold: -10 }, NOW, cfg);
    expect(a.gold).toBe(27);
    adminGrant(a, { gold: -1000 }, NOW, cfg);
    expect(a.gold).toBe(0);
  });

  it("is not a spend: no goldSpends receipt, so no daily cap counts it", () => {
    const a = createAccount("p1", NOW, cfg);
    a.gold = 37;
    adminGrant(a, { gold: -5 }, NOW, cfg);
    adminGrant(a, { gold: 5 }, NOW, cfg);
    expect(a.goldSpends ?? []).toEqual([]);
  });

  it("a refused grant (an unknown hero) moves nothing on the saved account, Gold included", () => {
    const accounts = new InMemoryAccountRepository();
    const acc = createAccount("p1", NOW, cfg);
    acc.gold = 37;
    accounts.save(acc);
    const admin = new AdminService({ accounts, bans: new InMemoryBanStore(), clock: fixedClock(NOW), config: cfg });
    expect(() => admin.grant("p1", { gold: 100, addHero: { heroId: "no-such-hero" } })).toThrow(RunError);
    expect(accounts.get("p1")!.gold).toBe(37);
  });
});

describe("RedeemService: Gold", () => {
  function setup() {
    const accounts = new InMemoryAccountRepository();
    const acc = createAccount("p1", NOW, cfg);
    acc.gold = 37;
    accounts.save(acc);
    const redeem = new RedeemService({ accounts, store: new RedeemCodeStore(), clock: fixedClock(NOW), config: cfg });
    return { accounts, redeem };
  }

  it("a code with Gold adds it once", () => {
    const { accounts, redeem } = setup();
    redeem.addCode("GOLD50", { gold: 50 });
    const res = redeem.redeem({ accountId: "p1", code: "gold50" });
    expect(res.reward.gold).toBe(50);
    expect(accounts.get("p1")!.gold).toBe(87);
    expect(() => redeem.redeem({ accountId: "p1", code: "GOLD50" })).toThrow(/already/);
    expect(accounts.get("p1")!.gold).toBe(87);
    expect(accounts.get("p1")!.goldSpends ?? []).toEqual([]);
  });
});

describe("admin routes: Gold is written in the audit log", () => {
  const ORIGINAL = process.env.ADMIN_SECRET;
  const dirs: string[] = [];
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.ADMIN_SECRET;
    else process.env.ADMIN_SECRET = ORIGINAL;
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function setup() {
    process.env.ADMIN_SECRET = "a-long-enough-test-secret-0123456789";
    const dir = mkdtempSync(join(tmpdir(), "hc-admin-gold-"));
    dirs.push(dir);
    const accounts = new InMemoryAccountRepository();
    const acc = createAccount("demo", NOW, cfg);
    acc.gold = 37;
    accounts.save(acc);
    const admin = new AdminService({ accounts, bans: new InMemoryBanStore(), clock: fixedClock(NOW), config: cfg });
    const redeem = new RedeemService({ accounts, store: new RedeemCodeStore(), clock: fixedClock(NOW), config: cfg });
    const audit = new AdminAuditLog({ dir });
    const router = createAdminRouter(admin, undefined, undefined, redeem, undefined, undefined, undefined, audit);
    const app = new Hono();
    if (router) app.route("/api/admin", router);
    const post = (path: string, body: unknown) =>
      app.request(`/api/admin${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-admin-secret": process.env.ADMIN_SECRET! },
        body: JSON.stringify(body),
      });
    const lines = () =>
      readFileSync(audit.path, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as { phase: string; action: string; target: string; ok?: boolean; detail: unknown });
    return { accounts, redeem, post, lines };
  }

  it("a Gold grant and a Gold removal each leave an attempt and a result naming the Gold", async () => {
    const { accounts, post, lines } = setup();
    expect((await post("/grant", { accountId: "demo", grant: { gold: 463 } })).status).toBe(200);
    expect((await post("/grant", { accountId: "demo", grant: { gold: -100 } })).status).toBe(200);
    expect(accounts.get("demo")!.gold).toBe(400);

    const grants = lines().filter((l) => l.action === "grant");
    expect(grants.map((l) => l.phase)).toEqual(["attempt", "result", "attempt", "result"]);
    expect(grants.every((l) => l.target === "demo")).toBe(true);
    expect((grants[0]!.detail as { grant: { gold: number } }).grant.gold).toBe(463);
    expect((grants[1]!.detail as { balances: { gold: number } }).balances.gold).toBe(500);
    expect((grants[2]!.detail as { grant: { gold: number } }).grant.gold).toBe(-100);
    expect((grants[3]!.detail as { balances: { gold: number } }).balances.gold).toBe(400);
  });

  it("a refused grant is answered 400, audited as failed, and moves no Gold", async () => {
    const { accounts, post, lines } = setup();
    const res = await post("/grant", { accountId: "demo", grant: { gold: 100, addHero: { heroId: "no-such-hero" } } });
    expect(res.status).toBe(400);
    expect(accounts.get("demo")!.gold).toBe(37);
    const result = lines().find((l) => l.action === "grant" && l.phase === "result");
    expect(result?.ok).toBe(false);
  });

  it("a redeem code with Gold is audited with its reward, and pays out once", async () => {
    const { accounts, redeem, post, lines } = setup();
    expect((await post("/redeem-codes", { code: "LAUNCH", reward: { gold: 25 } })).status).toBe(200);
    const attempt = lines().find((l) => l.phase === "attempt" && l.target === "LAUNCH");
    expect((attempt?.detail as { reward: { gold: number } }).reward.gold).toBe(25);
    redeem.redeem({ accountId: "demo", code: "launch" });
    expect(() => redeem.redeem({ accountId: "demo", code: "LAUNCH" })).toThrow(/already/);
    expect(accounts.get("demo")!.gold).toBe(62);
  });
});
