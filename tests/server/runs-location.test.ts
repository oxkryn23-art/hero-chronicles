/**
 * The instant run (`POST /api/runs`) hands the row it is told on to the
 * game, as `POST /api/battles` does - on the REAL app (2026-10-18).
 *
 * Both played a dungeon's config waves and took no location at all, while a
 * battle at the same row fielded its published scene. The service's half
 * (GameService.fightAt, one fight for every way in) is held by
 * tests/game/bossOnly.test.ts; this holds the routes: a row the dungeon does
 * not run is refused by the row gate with BAD_STAGE, which a route that drops
 * the field never reaches (the gate then checks the dungeon's first row).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let world: typeof import("../../src/server/world");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "runs-location-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

/** Every Nelychbo row open and every dungeon farmable, so only the row's own fit answers. */
function openEverything(accountId: string) {
  const a = world.accountsRepo.get(accountId)!;
  a.runCounter = 1;
  a.tutorialDone = true;
  a.stageClears = { nightfallen: { normal: 8, hard: 0 } };
  for (const d of ["nelychbo-1", "nelychbo-2", "nelychbo-boss"]) a.dungeonWins[d] = 99;
  world.accountsRepo.save(a);
}

describe("the row reaches the game", () => {
  it("POST /api/runs: a row nelychbo-2 does not run is refused by the row gate", async () => {
    const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
    const { token, accountId } = (await res.json()) as { token: string; accountId: string };
    openEverything(accountId);
    const run = (body: object) => app.request("/api/runs", {
      method: "POST", headers: { "content-type": "application/json", "x-session": token }, body: JSON.stringify(body),
    });
    const bad = await run({ dungeonId: "nelychbo-2", location: 8 });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: "BAD_STAGE" });
    // a location that is no number is not a location: the dungeon's first row, as /api/battles
    const text = await run({ dungeonId: "nelychbo-2", location: "8" });
    expect(((await text.json()) as { code?: string }).code).not.toBe("BAD_STAGE");
  });
});
