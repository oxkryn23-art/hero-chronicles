/**
 * The founding price reaches the client.
 *
 * It only ever existed in the refusal ("founding a guild costs 2000 gold"), so
 * a player found it out by failing. GET /api/guilds/config now serves it — and
 * it has to be registered ABOVE /api/guilds/:id, or the param route swallows
 * "config" and answers with a guild lookup instead.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../../src/game/config";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let app: (typeof import("../../src/server/index"))["app"];
let dataDir: string;
let token: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "guild-config-"));
  process.env.DATA_DIR = dataDir;
  delete process.env.DEV_TOOLS;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  ({ token } = (await (
    await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })
  ).json()) as { token: string });
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

const get = (path: string) => app.request(path, { headers: { "x-session": token } });

describe("GET /api/guilds/config", () => {
  it("serves the price the server actually charges", async () => {
    const res = await get("/api/guilds/config");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { createCostGold: number; memberCap: number; minRunsForSocial: number; descriptionMaxLen: number };

    // Prove ORIGIN: the same number `create` deducts. A copy that drifted from
    // the config would pass an equality check against a literal 2000.
    expect(body.createCostGold).toBe(DEFAULT_CONFIG.guild.createCostGold);
    expect(body.memberCap).toBe(DEFAULT_CONFIG.guild.memberCap);
    expect(body.minRunsForSocial).toBe(DEFAULT_CONFIG.account.minRunsForSocial);
    expect(body.descriptionMaxLen).toBe(DEFAULT_CONFIG.guild.descriptionMaxLen);
  });

  it("is not read as a guild id by the /api/guilds/:id route", async () => {
    // The failure this catches is silent: :id registered first answers 404
    // GUILD_NOT_FOUND (or worse, a guild that happens to be called config).
    const body = (await (await get("/api/guilds/config")).json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["createCostGold", "descriptionMaxLen", "memberCap", "minRunsForSocial"]);
    expect(body).not.toHaveProperty("members");
    expect(body).not.toHaveProperty("error");
  });
});
