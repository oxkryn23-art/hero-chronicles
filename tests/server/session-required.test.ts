/**
 * A request without a session must never act on an account.
 *
 * The server used to fall back to the shared `demo` account for every request
 * without an `x-session` header unless REQUIRE_SESSION was set - so a
 * production server started without that flag let anyone spend demo's gold. The fallback is now a dev
 * convenience only (DEV_TOOLS), and the default is closed.
 *
 * The admin router sends no session - it authenticates on its own - so it is
 * checked here too: closing the default must not lock it out.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Importing the server starts a listener; not in a test.
vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

type App = (typeof import("../../src/server/index"))["app"];
const ADMIN = "session-required-admin-secret";
let dataDir: string;

async function loadApp(env: { DEV_TOOLS?: string; REQUIRE_SESSION?: string }): Promise<App> {
  vi.resetModules();
  for (const key of ["DEV_TOOLS", "REQUIRE_SESSION"] as const) {
    if (env[key]) process.env[key] = env[key];
    else delete process.env[key];
  }
  return (await import("../../src/server/index")).app;
}

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), "session-required-"));
  process.env.DATA_DIR = dataDir;
  process.env.ADMIN_SECRET = ADMIN;
});

afterAll(() => {
  for (const key of ["DATA_DIR", "ADMIN_SECRET", "DEV_TOOLS", "REQUIRE_SESSION"]) delete process.env[key];
  rmSync(dataDir, { recursive: true, force: true });
});

describe("no session, no DEV_TOOLS, no REQUIRE_SESSION", () => {
  let app: App;
  beforeAll(async () => {
    app = await loadApp({});
  });

  it("state-changing and account routes answer 401 SESSION_REQUIRED instead of using the demo account", async () => {
    const calls: Array<[string, string]> = [
      ["GET", "/api/account"],
      ["POST", "/api/summon"],
      ["POST", "/api/battles"],
      ["POST", "/api/shop/goods/buy"],
      ["GET", "/api/shop/goods"],
      ["POST", "/api/shop/daily/refresh"],
      ["POST", "/api/account/name"],
      ["GET", "/api/shop/daily"],
    ];
    for (const [method, path] of calls) {
      const init: RequestInit = method === "POST"
        ? { method, headers: { "content-type": "application/json" }, body: "{}" }
        : { method };
      const res = await app.request(path, init);
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(await res.json(), `${method} ${path}`).toMatchObject({ code: "SESSION_REQUIRED" });
    }
  });

  it("the public routes a signed-out visitor needs stay open", async () => {
    expect((await app.request("/api/health")).status).toBe(200);
    expect((await app.request("/api/stats")).status).toBe(200);
    expect((await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })).status).toBe(200);
  });

  it("a guest session still works", async () => {
    const { token } = (await (await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })).json()) as { token: string };
    const res = await app.request("/api/account", { headers: { "x-session": token } });
    expect(res.status).toBe(200);
  });

  it("the admin router still answers to its secret, without a session", async () => {
    const res = await app.request("/api/admin/redeem-codes", { headers: { "x-admin-secret": ADMIN } });
    expect(res.status).toBe(200);
  });

});

describe("the demo fallback is a dev-server convenience only", () => {
  it("DEV_TOOLS without REQUIRE_SESSION: a session-less request is the demo account", async () => {
    const app = await loadApp({ DEV_TOOLS: "1" });
    expect((await app.request("/api/account")).status).toBe(200);
  });

  it("DEV_TOOLS with REQUIRE_SESSION: rejected", async () => {
    const app = await loadApp({ DEV_TOOLS: "1", REQUIRE_SESSION: "1" });
    const res = await app.request("/api/account");
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: "SESSION_REQUIRED" });
  });
});
