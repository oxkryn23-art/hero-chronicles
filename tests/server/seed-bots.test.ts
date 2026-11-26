/**
 * Removing the four seed bots (src/server/seedBots.ts) from LIVE data, on the
 * real world.ts wiring - the same stores and the same purge an account
 * deletion runs. Two snapshots: one with only the bots, and one where real
 * players have joined the bots' guilds, befriended them and talked to them.
 * The real players must come out of it whole.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createAccount } from "../../src/game/config";
import { SEED_BOT_IDS, SEED_BOTS, shouldSeedBots } from "../../src/server/seedBots";

const dataDir = mkdtempSync(join(tmpdir(), "hc-seedbots-test-"));
process.env.DATA_DIR = dataDir;
process.env.BACKUP_DIR = join(dataDir, "backups");

const world = await import("../../src/server/world");

afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

function player(id: string, name: string) {
  const a = createAccount(id, world.clock.now(), world.config, undefined, name);
  a.nameSet = true;
  a.runCounter = 50; // past the social gate
  a.playerLevel = 20;
  a.gold = 1_000_000;
  world.accountsRepo.save(a);
  return a;
}

describe("shouldSeedBots", () => {
  it("seeds on a dev stack and under test, never with a production signal", () => {
    expect(shouldSeedBots({})).toBe(true);
    expect(shouldSeedBots({ NODE_ENV: "development" })).toBe(true);
    expect(shouldSeedBots({ NODE_ENV: "production" })).toBe(false);
    expect(shouldSeedBots({ REQUIRE_SESSION: "1" })).toBe(false);
  });
});

describe("removeSeedBots on a world with only the seed", () => {
  beforeEach(() => {
    world.resetAllAccounts();
  });

  it("the dry run names the four bots and both guilds, disbanded, and changes nothing", () => {
    const plan = world.seedBotPlan();
    expect(plan.bots.map((b) => b.id).sort()).toEqual([...SEED_BOT_IDS].sort());
    expect(plan.guilds.map((g) => g.name).sort()).toEqual(["Dawn Wardens", "Iron Vanguard"]);
    expect(plan.guilds.every((g) => g.outcome === "disband")).toBe(true);
    expect(world.accountsRepo.get("bot:aria")).toBeDefined();
    expect(world.guilds.list().length).toBe(2);
  });

  it("removes the bots, their guilds and the demo's pending request from Dax", () => {
    expect(world.accountsRepo.get(world.DEMO_ACCOUNT_ID)!.friendRequestsIn.map((r) => r.id)).toContain("bot:dax");
    const res = world.removeSeedBots();
    expect(res.removed.length).toBe(4);
    for (const b of SEED_BOTS) expect(world.accountsRepo.get(b.id)).toBeUndefined();
    expect(world.guilds.list()).toEqual([]);
    expect(world.accountsRepo.get(world.DEMO_ACCOUNT_ID)!.friendRequestsIn).toEqual([]);
    // the leaderboard reads accounts: no bot left on it
    expect(world.leaderboard.players().some((r) => SEED_BOT_IDS.has(r.id))).toBe(false);
  });

  it("a second run finds nothing and changes nothing", () => {
    world.removeSeedBots();
    const before = world.accountsRepo.list().length;
    const again = world.removeSeedBots();
    expect(again.removed).toEqual([]);
    expect(world.accountsRepo.list().length).toBe(before);
  });

  it("never touches an account with a bot's id that is not kind bot", () => {
    const fake = createAccount("bot:aria", world.clock.now(), world.config, undefined, "Aria");
    fake.kind = "player";
    world.accountsRepo.save(fake);
    const plan = world.seedBotPlan();
    expect(plan.skipped).toEqual([{ id: "bot:aria", reason: 'kind is "player", not "bot"' }]);
    world.removeSeedBots();
    expect(world.accountsRepo.get("bot:aria")?.name).toBe("Aria");
  });
});

describe("removeSeedBots with real players in the bots' guilds", () => {
  beforeEach(() => {
    world.resetAllAccounts();
  });

  it("keeps the guild for the real members, hands it to one of them, and cleans every link to a bot", () => {
    const ann = player("guest:ann", "Annika");
    const bea = player("guest:bea", "Beatrix");
    const iron = world.guilds.list().find((g) => g.name === "Iron Vanguard")!;
    const dawn = world.guilds.list().find((g) => g.name === "Dawn Wardens")!;
    world.guilds.join({ accountId: ann.id, guildId: iron.id });
    world.guilds.join({ accountId: bea.id, guildId: iron.id });
    // friendship both ways with a bot, and a request pending from another
    world.friends.sendRequest({ accountId: ann.id, toId: "bot:cleo" });
    world.friends.accept({ accountId: "bot:cleo", fromId: ann.id });
    world.friends.sendRequest({ accountId: "bot:borin", toId: bea.id });
    // a chat line from a bot and one from a real player
    world.chat.post("bot:aria", "hello from aria");
    world.chat.post(ann.id, "hello from annika");

    const plan = world.seedBotPlan();
    const ironPlan = plan.guilds.find((g) => g.id === iron.id)!;
    expect(ironPlan.outcome).toBe("keep");
    expect(ironPlan.others.sort()).toEqual([ann.id, bea.id].sort());
    expect(ironPlan.newLeader).toBe(ann.id); // the oldest real member
    expect(plan.guilds.find((g) => g.id === dawn.id)!.outcome).toBe("disband");
    expect(plan.playersWithBotFriendship).toBeGreaterThanOrEqual(1);

    world.removeSeedBots();

    const ironAfter = world.guilds.list().find((g) => g.id === iron.id);
    expect(ironAfter).toBeDefined();
    expect(world.guilds.get(iron.id).leaderId).toBe(ann.id);
    expect(world.guilds.get(iron.id).members.length).toBe(2);
    // the bot's chat line stays readable, but no longer names the bot's account
    const lines = world.chat.list();
    expect(lines.some((m) => m.accountId === "bot:aria")).toBe(false);
    expect(lines.some((m) => m.accountId === ann.id && m.text === "hello from annika")).toBe(true);
    expect(world.guilds.list().find((g) => g.id === dawn.id)).toBeUndefined();

    const annAfter = world.accountsRepo.get(ann.id)!;
    const beaAfter = world.accountsRepo.get(bea.id)!;
    expect(annAfter.guildId).toBe(iron.id);
    expect(beaAfter.guildId).toBe(iron.id);
    expect(annAfter.friends.some((id) => SEED_BOT_IDS.has(id))).toBe(false);
    expect(beaAfter.friendRequestsIn.some((r) => SEED_BOT_IDS.has(r.id))).toBe(false);
    // the players' own progress is untouched
    expect(annAfter.gold).toBe(1_000_000);
    expect(annAfter.playerLevel).toBe(20);
    for (const b of SEED_BOTS) expect(world.accountsRepo.get(b.id)).toBeUndefined();
  });
});
