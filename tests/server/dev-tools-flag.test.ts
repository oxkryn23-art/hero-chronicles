/**
 * DEV_TOOLS in production.
 *
 * The dev routes grant the CALLER 1M gold and 500+500
 * scrolls per request, hand out sessions and rewrite the battles everyone
 * fights. They were switched on by the mere presence of the variable
 * (`!!process.env.DEV_TOOLS`), so `DEV_TOOLS=0` or `DEV_TOOLS=false` turned
 * them ON, and nothing stopped a real deployment from starting with them.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DevToolsInProductionError, resolveDevTools } from "../../src/server/devTools";

// Importing the server starts a listener; not in a test.
vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), "dev-tools-flag-"));
  process.env.DATA_DIR = dataDir;
});
afterAll(() => {
  delete process.env.DATA_DIR;
  delete process.env.DEV_TOOLS;
  rmSync(dataDir, { recursive: true, force: true });
});

describe("a DEV_TOOLS value that says off is off", () => {
  it.each(["0", "false"])("DEV_TOOLS=%s: /api/dev/grant does not exist", async (value) => {
    vi.resetModules();
    process.env.DEV_TOOLS = value;
    const { app } = await import("../../src/server/index");
    const { token } = (await (await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })).json()) as { token: string };
    const res = await app.request("/api/dev/grant", { method: "POST", headers: { "x-session": token } });
    expect(res.status).toBe(404);
  });
});

describe("resolveDevTools", () => {
  const quiet = () => {};
  const env = (vars: Record<string, string>) => vars as NodeJS.ProcessEnv;

  it("only 1 or true switch it on", () => {
    expect(resolveDevTools(env({}), quiet)).toBe(false);
    for (const value of ["", "0", "false", "no", "off", "yes"]) {
      expect(resolveDevTools(env({ DEV_TOOLS: value }), quiet), `DEV_TOOLS=${value}`).toBe(false);
    }
    for (const value of ["1", "true", "TRUE", " 1 "]) {
      expect(resolveDevTools(env({ DEV_TOOLS: value }), quiet), `DEV_TOOLS=${value}`).toBe(true);
    }
  });

  it("warns when a set value is not one it understands, instead of guessing", () => {
    const warn = vi.fn();
    resolveDevTools(env({ DEV_TOOLS: "0" }), warn);
    expect(warn).toHaveBeenCalledOnce();
  });

  it.each([
    ["NODE_ENV=production", { NODE_ENV: "production" }],
    ["REQUIRE_SESSION", { REQUIRE_SESSION: "1" }],
  ])("refuses to start with DEV_TOOLS on next to %s, naming the signal", (label, vars) => {
    let err: unknown;
    try {
      resolveDevTools(env({ DEV_TOOLS: "1", ...vars }), quiet);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(DevToolsInProductionError);
    expect((err as Error).message).toContain(label);
  });

  it("a production signal with DEV_TOOLS off starts normally", () => {
    expect(resolveDevTools(env({ NODE_ENV: "production", DEV_TOOLS: "0" }), quiet)).toBe(false);
  });
});
