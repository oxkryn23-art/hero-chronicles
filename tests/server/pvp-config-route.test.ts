/**
 * GET /api/pvp/config carries the rules a ranked win is PAID by, so the result
 * panel can say why a win paid nothing instead of showing a silent 200 → 200
 *.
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
  dataDir = mkdtempSync(join(tmpdir(), "pvp-config-"));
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

describe("GET /api/pvp/config", () => {
  it("serves the same reward thresholds the settlement is judged by", async () => {
    const res = await app.request("/api/pvp/config", { headers: { "x-session": token } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { minTurnsForReward: number; maxRewardedWinsPerPairPerDay: number };

    // Prove ORIGIN: these are what pvp-live.ts settles against. A client that
    // quotes a different number tells the player a rule that is not enforced.
    expect(body.minTurnsForReward).toBe(DEFAULT_CONFIG.pvp.live.minTurnsForReward);
    expect(body.maxRewardedWinsPerPairPerDay).toBe(DEFAULT_CONFIG.pvp.live.maxRewardedWinsPerPairPerDay);
  });
});
