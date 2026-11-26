/**
 * resetAllAccounts() (src/server/world.ts) is the admin's
 * "throw away all test data" button — it lives right next to seedFreshWorld()
 * and is closed over the module's own singleton stores, so this test imports
 * the real world.ts module rather than constructing a fresh harness (there's
 * nothing to inject: the function IS the module-level wiring).
 *
 * DATA_DIR is pointed at a throwaway temp dir BEFORE the import, so
 * persistence.flush() (called at the end of resetAllAccounts) never touches
 * the developer's real .data/state.json. world.ts is only ever imported once
 * per Vitest worker (module caching) — this file gets its own isolated
 * module registry (Vitest's default pool isolation), so this env var can't
 * leak into or be raced by another test file.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dataDir = mkdtempSync(join(tmpdir(), "hc-reset-test-"));
process.env.DATA_DIR = dataDir;
process.env.BACKUP_DIR = join(dataDir, "backups");

const world = await import("../../src/server/world");

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe("resetAllAccounts", () => {
  beforeAll(() => {
    // Pollute state well beyond the initial seed, across every dimension the
    // reset is supposed to touch, so a no-op reset would fail every assertion.
    const demo = world.accountsRepo.get(world.DEMO_ACCOUNT_ID)!;
    world.accountsRepo.save({ ...demo, gold: 999_999 });
    world.sessions.create(world.DEMO_ACCOUNT_ID);
    world.bans.banAccount("bot:aria");
    world.redeem.addCode("SURVIVES-RESET", { gold: 100 }, {});
  });

  it("wipes accounts back to exactly the fresh seed (demo + 4 bots)", () => {
    const before = world.accountsRepo.list().length;
    expect(before).toBeGreaterThanOrEqual(5); // sanity: the seed is already loaded

    world.resetAllAccounts();

    const after = world.accountsRepo.list();
    expect(after.length).toBe(5); // demo + aria + borin + cleo + dax, nothing extra
    expect(world.accountsRepo.get(world.DEMO_ACCOUNT_ID)).toBeDefined();
    expect(world.accountsRepo.get("bot:aria")).toBeDefined();
    expect(world.accountsRepo.get("bot:borin")).toBeDefined();
    expect(world.accountsRepo.get("bot:cleo")).toBeDefined();
    expect(world.accountsRepo.get("bot:dax")).toBeDefined();
    // re-seeded fresh, not carrying over the pre-reset pollution
    expect(world.accountsRepo.get(world.DEMO_ACCOUNT_ID)!.gold).toBe(5000);
  });

  it("preserves redeem codes across a reset", () => {
    world.redeem.addCode("SURVIVES-RESET-2", { gold: 50 }, {});
    world.resetAllAccounts();
    const codes = world.redeem.list().map((c) => c.code);
    expect(codes).toContain("SURVIVES-RESET");
    expect(codes).toContain("SURVIVES-RESET-2");
  });

  it("drops every session (mandatory — a stale session on a deleted account would crash)", () => {
    const token = world.sessions.create(world.DEMO_ACCOUNT_ID);
    expect(world.sessions.resolve(token)).toBe(world.DEMO_ACCOUNT_ID);

    world.resetAllAccounts();

    expect(world.sessions.resolve(token)).toBeUndefined();
    expect(world.sessions.count()).toBe(0);
  });

  it("drops account-level bans (they name deleted accounts)", () => {
    world.bans.banAccount("some-test-account");

    world.resetAllAccounts();

    expect(world.bans.list().accounts).toEqual([]);
  });

  it("re-seeds the guilds too (seedFreshWorld ran, not just an account wipe)", () => {
    world.resetAllAccounts();
    expect(world.guilds.list().length).toBe(2); // Iron Vanguard + Dawn Wardens
  });

  it("returns pre-reset counts", () => {
    world.sessions.create(world.DEMO_ACCOUNT_ID);
    world.bans.banAccount("counted-before-wipe");

    const counts = world.resetAllAccounts();

    expect(counts.accounts).toBe(5); // the fresh seed from the previous test
    expect(counts.guilds).toBe(2);
    expect(counts.sessions).toBe(1);
    expect(counts.accountBans).toBe(1);
  });
});

describe("resetAllAccounts: what a reset needs from it", () => {
  it("backs up first and archives the event's ladder before it wipes", () => {
    world.resetAllAccounts();
    expect(world.resetPlan().blockers).toEqual([]);

    const out = world.resetAllAccounts();

    expect(existsSync(out.archive)).toBe(true);
    const archived = JSON.parse(readFileSync(out.archive, "utf8")) as Record<string, unknown>;
    expect(Object.keys(archived)).toEqual(expect.arrayContaining(["trial", "redeemCodes"]));
    expect(readdirSync(process.env.BACKUP_DIR!).some((f) => f.startsWith("state-"))).toBe(true);
  });

  it("empties the event's ladder, the activity log and the abuse traces", () => {
    const trial = world.SNAPSHOT_STORES.trial;
    trial.entries.set("guest:x", { accountId: "guest:x" } as never);
    world.activity.record("guest:x", { kind: "battle", what: "a fight" } as never);
    world.SNAPSHOT_STORES.abuse.trace("guest:x");
    world.resetAllAccounts();
    expect(trial.entries.size).toBe(0);
    expect(JSON.stringify(world.activity.serialize())).not.toContain("guest:x");
    expect(JSON.stringify(world.SNAPSHOT_STORES.abuse.serialize())).not.toContain("guest:x");
  });

  it("deletes every uploaded photo from disk", () => {
    mkdirSync(world.AVATAR_DIR, { recursive: true });
    writeFileSync(join(world.AVATAR_DIR, "someone.webp"), "x");
    expect(world.resetPlan().wiped.avatarFiles).toBe(1);
    world.resetAllAccounts();
    expect(readdirSync(world.AVATAR_DIR)).toEqual([]);
  });

  it("keeps redeem codes, with their use counters back at 0", () => {
    world.resetAllAccounts();
    world.redeem.addCode("CAPPED", { gold: 1 }, { maxUses: 1 });
    world.redeem.redeem({ accountId: world.DEMO_ACCOUNT_ID, code: "CAPPED" });
    expect(world.redeem.list().find((c) => c.code === "CAPPED")!.uses).toBe(1);
    world.resetAllAccounts();
    expect(world.redeem.list().find((c) => c.code === "CAPPED")!.uses).toBe(0);
    // and the code works again for the fresh account
    world.redeem.redeem({ accountId: world.DEMO_ACCOUNT_ID, code: "CAPPED" });
  });
});
