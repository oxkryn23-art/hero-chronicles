/**
 * A production server boots EMPTY: no demo account, no seed bots, no seed
 * guilds - and its reset leaves it empty again. The real world.ts, booted
 * with the production signals a deployment has (NODE_ENV=production, as the
 * Dockerfile sets it).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dataDir = mkdtempSync(join(tmpdir(), "hc-prod-seed-test-"));
process.env.DATA_DIR = dataDir;
process.env.BACKUP_DIR = join(dataDir, "backups");
process.env.NODE_ENV = "production";
process.env.REQUIRE_SESSION = "1";
process.env.SEED_SALT = "ab".repeat(32);
delete process.env.DEV_TOOLS;

const world = await import("../../src/server/world");

afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

describe("a production server", () => {
  it("seeds nothing on its first boot", () => {
    expect(world.SEEDS_DEV_WORLD).toBe(false);
    expect(world.accountsRepo.list()).toEqual([]);
    expect(world.guilds.list()).toEqual([]);
    expect(world.seedBotPlan().bots).toEqual([]);
  });

  it("is empty again after a reset - no bots, no demo, no guilds", () => {
    const out = world.resetAllAccounts();
    expect(out.plan.seedsDevWorld).toBe(false);
    expect(world.accountsRepo.list()).toEqual([]);
    expect(world.guilds.list()).toEqual([]);
  });
});
