/**
 * The dungeon ids were renamed on 2026-10-03 (`forest-1` -> `nelychbo-1` and
 * the rest, src/game/legacyDungeonIds.ts). An account saved before then holds
 * its wins and its quest progress under the old ids. Loaded through the real
 * repository, it must keep both - and the game must ACT on them: quick play
 * unlocks on the migrated wins, a quest goes on from where it was, a
 * claimed one stays claimed.
 */
import { describe, expect, it } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { listAllQuests } from "../../src/game/quest";
import { LEGACY_DUNGEON_IDS, LEGACY_QUEST_IDS, currentDungeonId, migrateAccountIds } from "../../src/game/legacyDungeonIds";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_800_000_000_000;

/** An account as a snapshot written before the rename holds it. */
function oldFormatAccount(): Account {
  const a = createAccount("old-1", NOW, DEFAULT_CONFIG, referenceTeam());
  listAllQuests(a, NOW, DEFAULT_CONFIG); // today's quest maps, as a player who opened them has
  // the maps now hold the NEW quest ids; put the account back the way an old save had it
  for (const field of ["dailyQuests", "weeklyQuests", "monthlyQuests"] as const) {
    for (const [oldId, newId] of Object.entries(LEGACY_QUEST_IDS)) {
      if (a[field][newId]) { a[field][oldId] = a[field][newId]!; delete a[field][newId]; }
    }
  }
  a.dungeonWins = { "forest-1": 8, "forest-1b": 2, "cave-2": 1, "nelychbo-boss": 1 };
  a.dailyQuests["daily-clear-forest1-5"] = { progress: 3, claimed: false };
  a.weeklyQuests["weekly-clear-forest1-25"] = { progress: 25, claimed: true };
  a.monthlyQuests["monthly-clear-forest1-100"] = { progress: 41, claimed: false };
  return a;
}

function loaded(account: Account) {
  const accounts = new InMemoryAccountRepository();
  // through a snapshot, the way the server loads one
  accounts.hydrate(JSON.parse(JSON.stringify([account])));
  const service = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: DEFAULT_CONFIG, officialScenes: NO_SCENES });
  return { accounts, service };
}

describe("the rename's table", () => {
  it("maps every old id to a dungeon that exists, and no old id is still a dungeon", () => {
    for (const [oldId, newId] of Object.entries(LEGACY_DUNGEON_IDS)) {
      expect(DEFAULT_CONFIG.dungeons[newId], newId).toBeDefined();
      expect(DEFAULT_CONFIG.dungeons[oldId], oldId).toBeUndefined();
    }
    const questIds = [...DEFAULT_CONFIG.quests.daily, ...DEFAULT_CONFIG.quests.weekly, ...DEFAULT_CONFIG.quests.monthly].map((q) => q.id);
    for (const [oldId, newId] of Object.entries(LEGACY_QUEST_IDS)) {
      expect(questIds).toContain(newId);
      expect(questIds).not.toContain(oldId);
    }
  });

  it("a request naming an old id means its new one; any other id is left as it is", () => {
    expect(currentDungeonId("forest-1")).toBe("nelychbo-1");
    expect(currentDungeonId("cave-2")).toBe("hellvorge-1");
    expect(currentDungeonId("nelychbo-boss")).toBe("nelychbo-boss");
    expect(currentDungeonId("no-such")).toBe("no-such");
  });
});

describe("an account saved before the rename, loaded after it", () => {
  it("keeps every win, under the new ids", () => {
    const { accounts } = loaded(oldFormatAccount());
    expect(accounts.get("old-1")!.dungeonWins).toEqual({ "nelychbo-1": 8, "nelychbo-2": 2, "hellvorge-1": 1, "nelychbo-boss": 1 });
  });

  it("keeps every quest's progress and claim, under the new ids", () => {
    const { accounts } = loaded(oldFormatAccount());
    const a = accounts.get("old-1")!;
    expect(a.dailyQuests["daily-clear-nelychbo1-5"]).toEqual({ progress: 3, claimed: false });
    expect(a.weeklyQuests["weekly-clear-nelychbo1-25"]).toEqual({ progress: 25, claimed: true });
    expect(a.monthlyQuests["monthly-clear-nelychbo1-100"]).toEqual({ progress: 41, claimed: false });
    for (const m of [a.dailyQuests, a.weeklyQuests, a.monthlyQuests]) {
      for (const oldId of Object.keys(LEGACY_QUEST_IDS)) expect(m[oldId]).toBeUndefined();
    }
  });

  it("is still unlocked for quick play on the migrated wins", () => {
    const { service } = loaded(oldFormatAccount());
    const res = service.quickPlay({ accountId: "old-1", dungeonId: "nelychbo-1", runId: "q1" });
    expect(res.energySpent).toBeGreaterThan(0);
  });

  it("goes on with a quest from where it was, and a claimed one stays claimed", () => {
    const { service, accounts } = loaded(oldFormatAccount());
    service.runDungeon({ accountId: "old-1", dungeonId: "nelychbo-1", runId: "r1", teamHeroInstanceIds: accounts.get("old-1")!.activeTeam });
    // the reference team wins this dungeon every time (difficulty.test.ts)
    expect(accounts.get("old-1")!.dungeonWins["nelychbo-1"], "the run was a win").toBe(9);
    const q = service.listQuests("old-1");
    expect(q.daily.find((x) => x.id === "daily-clear-nelychbo1-5")!.progress).toBe(4);
    expect(q.weekly.find((x) => x.id === "weekly-clear-nelychbo1-25")!.claimed).toBe(true);
    expect(() => service.claimQuest({ accountId: "old-1", questId: "weekly-clear-nelychbo1-25", claimId: "c1" })).toThrow();
  });

  it("is moved once: a second load changes nothing", () => {
    const a = oldFormatAccount();
    migrateAccountIds(a);
    const once = JSON.parse(JSON.stringify(a));
    expect(migrateAccountIds(a)).toBe(false);
    expect(a).toEqual(once);
  });

  it("loses nothing if a count already sits under the new id too", () => {
    const a = oldFormatAccount();
    a.dungeonWins["nelychbo-1"] = 2;
    a.dailyQuests["daily-clear-nelychbo1-5"] = { progress: 1, claimed: true };
    migrateAccountIds(a);
    expect(a.dungeonWins["nelychbo-1"]).toBe(10);
    expect(a.dailyQuests["daily-clear-nelychbo1-5"]).toEqual({ progress: 3, claimed: true });
  });
});
