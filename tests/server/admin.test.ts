/**
 * Admin HTTP surface is hack-proof by construction: it does not exist unless
 * ADMIN_SECRET is set (→ 404), and when it does, every request must present the
 * exact secret (→ 401 otherwise). Only a correct secret applies a grant.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { Hono } from "hono";
import { createAdminRouter } from "../../src/server/admin";
import { AdminService } from "../../src/game/admin";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";

// Importing the router must not boot the server's world. world.ts builds every
// store and loads the snapshot in its module body; admin.ts used to value-import
// AVATAR_DIR and accountDeleteDeps from it, so each unit test of the router ran
// all of that. If anything on the router's import graph reaches world.ts again,
// this file fails to load.
vi.mock("../../src/server/world", () => {
  throw new Error("admin.ts must not import ./world: it boots the whole server state");
});

const NOW = 1_000_000;
const ORIGINAL = process.env.ADMIN_SECRET;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.ADMIN_SECRET;
  else process.env.ADMIN_SECRET = ORIGINAL;
});

function setup(secret?: string) {
  if (secret === undefined) delete process.env.ADMIN_SECRET;
  else process.env.ADMIN_SECRET = secret;

  const accounts = new InMemoryAccountRepository();
  accounts.save(createAccount("demo", NOW));
  const admin = new AdminService({ accounts, bans: new InMemoryBanStore(), clock: fixedClock(NOW), config: DEFAULT_CONFIG });

  const app = new Hono();
  const router = createAdminRouter(admin);
  if (router) app.route("/api/admin", router);
  return { app, accounts };
}

function grant(app: Hono, secret?: string) {
  return app.request("/api/admin/grant", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(secret ? { "x-admin-secret": secret } : {}),
    },
    body: JSON.stringify({ accountId: "demo", grant: { gold: 500 } }),
  });
}

describe("admin HTTP router", () => {
  it("is not mounted when ADMIN_SECRET is unset (404, no surface)", async () => {
    const { app, accounts } = setup(undefined);
    const res = await grant(app, "anything");
    expect(res.status).toBe(404);
    expect(accounts.get("demo")!.gold).toBe(0);
  });

  it("rejects a wrong or missing secret (401)", async () => {
    const { app, accounts } = setup("right");
    expect((await grant(app, "wrong")).status).toBe(401);
    expect((await grant(app, undefined)).status).toBe(401);
    expect(accounts.get("demo")!.gold).toBe(0);
  });

  it("applies the grant with the correct secret (200)", async () => {
    const { app, accounts } = setup("right");
    const res = await grant(app, "right");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { balances: { gold: number } };
    expect(body.balances.gold).toBe(500);
    expect(accounts.get("demo")!.gold).toBe(500);
  });
});

describe("POST /reset-all-accounts", () => {
  function setupReset(secret: string, resetFn?: () => unknown) {
    process.env.ADMIN_SECRET = secret;
    const accounts = new InMemoryAccountRepository();
    accounts.save(createAccount("demo", NOW));
    const admin = new AdminService({ accounts, bans: new InMemoryBanStore(), clock: fixedClock(NOW), config: DEFAULT_CONFIG });
    const app = new Hono();
    const router = createAdminRouter(admin, undefined, undefined, undefined, undefined, resetFn as never);
    if (router) app.route("/api/admin", router);
    return app;
  }

  function reset(app: Hono, confirm: string | undefined, secret?: string) {
    return app.request("/api/admin/reset-all-accounts", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(secret ? { "x-admin-secret": secret } : {}),
      },
      body: JSON.stringify(confirm === undefined ? {} : { confirm }),
    });
  }

  it("rejects a missing or wrong confirm string (400) without calling the reset", async () => {
    let called = false;
    const app = setupReset("right", () => {
      called = true;
      return { accounts: 0, guilds: 0, sessions: 0, accountBans: 0 };
    });
    expect((await reset(app, undefined, "right")).status).toBe(400);
    expect((await reset(app, "wrong-string", "right")).status).toBe(400);
    expect(called).toBe(false);
  });

  it("rejects a wrong or missing secret even with the right confirm string (401)", async () => {
    let called = false;
    const app = setupReset("right", () => {
      called = true;
      return { accounts: 0, guilds: 0, sessions: 0, accountBans: 0 };
    });
    expect((await reset(app, "RESET-ALL-ACCOUNTS", "wrong")).status).toBe(401);
    expect((await reset(app, "RESET-ALL-ACCOUNTS", undefined)).status).toBe(401);
    expect(called).toBe(false);
  });

  it("calls the reset function and returns its counts with the right secret + confirm (200)", async () => {
    let called = false;
    const app = setupReset("right", () => {
      called = true;
      return { accounts: 5, guilds: 2, sessions: 1, accountBans: 1 };
    });
    const res = await reset(app, "RESET-ALL-ACCOUNTS", "right");
    expect(res.status).toBe(200);
    expect(called).toBe(true);
    expect(await res.json()).toEqual({ accounts: 5, guilds: 2, sessions: 1, accountBans: 1 });
  });
});

describe("admin routes that touch an account's files", () => {
  it("refuse with 500, changing nothing, when index.ts did not pass the avatar directory and delete checks", async () => {
    const { app, accounts } = setup("s3cret");
    const headers = { "x-admin-secret": "s3cret", "content-type": "application/json" };
    const del = await app.request("/api/admin/delete-account", {
      method: "POST", headers, body: JSON.stringify({ accountId: "demo", reason: "ticket 1" }),
    });
    expect(del.status).toBe(500);
    expect(accounts.get("demo")).toBeTruthy();
  });
});
