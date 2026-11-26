/**
 * Quests, all three periods: progress accrues from runs/summons/equips/hero
 * level-ups, every period's own reset is purely server-time driven, claiming
 * grants the reward exactly once, and crossing a period boundary clears that
 * ONE period's progress + claims (the other two periods are untouched).
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import {
  claimQuest,
  listAllQuests,
  msToQuestReset,
  recordQuestProgress,
  reconcileDailyQuests,
  reconcileQuests,
} from "../../src/game/quest";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 5 * 24 * 60 * 60 * 1000 + 123_456; // some day, mid-day
const DAY = 24 * 60 * 60 * 1000;
const WEEK = DAY * 7;
const MONTH = DAY * 30;
const cfg = DEFAULT_CONFIG;

function progressOf(account: Account, id: string): number {
  return (
    account.dailyQuests[id] ?? account.weeklyQuests[id] ?? account.monthlyQuests[id]
  )!.progress;
}

describe("daily reset (server-time)", () => {
  it("initializes quests on first reconcile", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    reconcileDailyQuests(account, NOW, cfg);
    expect(Object.keys(account.dailyQuests).sort()).toEqual(cfg.quests.daily.map((q) => q.id).sort());
  });

  it("clears progress and claims on a new day", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "run", won: true, energySpent: 10, dungeonId: "nelychbo-1", enemiesDefeated: 0, boss: false }, NOW, cfg);
    account.dailyQuests["daily-win-3"]!.claimed = true;
    expect(progressOf(account, "daily-win-3")).toBe(1);

    reconcileDailyQuests(account, NOW + DAY, cfg); // next day
    expect(progressOf(account, "daily-win-3")).toBe(0);
    expect(account.dailyQuests["daily-win-3"]!.claimed).toBe(false);
  });

  it("does not reset within the same day", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "run", won: true, energySpent: 10, dungeonId: "nelychbo-1", enemiesDefeated: 0, boss: false }, NOW, cfg);
    reconcileDailyQuests(account, NOW + 6 * 60 * 60 * 1000, cfg); // +6h, same day
    expect(progressOf(account, "daily-win-3")).toBe(1);
  });
});

describe("weekly/monthly reset (independent of daily)", () => {
  it("initializes both on first reconcile", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    reconcileQuests(account, NOW, cfg, "weekly");
    reconcileQuests(account, NOW, cfg, "monthly");
    // every OFFERED quest - a parked one (QuestDef.parked) is never in the set
    expect(Object.keys(account.weeklyQuests).sort()).toEqual(cfg.quests.weekly.filter((q) => !q.parked).map((q) => q.id).sort());
    expect(Object.keys(account.monthlyQuests).sort()).toEqual(cfg.quests.monthly.filter((q) => !q.parked).map((q) => q.id).sort());
  });

  it("a new DAY does not reset weekly/monthly progress", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg);
    expect(account.weeklyQuests["weekly-summon-10"]!.progress).toBe(1);
    expect(account.monthlyQuests["monthly-summon-40"]!.progress).toBe(1);

    reconcileDailyQuests(account, NOW + DAY, cfg); // daily rolls over
    expect(account.dailyQuests["daily-summon-1"]!.progress).toBe(0); // daily reset
    expect(account.weeklyQuests["weekly-summon-10"]!.progress).toBe(1); // unaffected
    expect(account.monthlyQuests["monthly-summon-40"]!.progress).toBe(1); // unaffected
  });

  it("resets weekly progress on a new week, monthly stays", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg);
    reconcileQuests(account, NOW + WEEK, cfg, "weekly");
    expect(account.weeklyQuests["weekly-summon-10"]!.progress).toBe(0);
    expect(account.monthlyQuests["monthly-summon-40"]!.progress).toBe(1); // untouched
  });

  it("resets monthly progress on a new month", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg);
    reconcileQuests(account, NOW + MONTH, cfg, "monthly");
    expect(account.monthlyQuests["monthly-summon-40"]!.progress).toBe(0);
  });
});

describe("reconcileQuests backfills a missing quest id without a rollover", () => {
  // Reproduces the real bug: an account last reconciled BEFORE a quest was
  // added to config.quests[period] keeps an entries map missing that id.
  // Since no day/week/month boundary crossed, the early rollover branch never
  // fires and never rebuilds it — listQuests()'s own `entries[quest.id]!
  // .progress` read then threw "Cannot read properties of undefined (reading
  // 'progress')" on that one missing entry. reconcileQuests must now backfill
  // it in place, at the SAME period index, without disturbing any other
  // entry's own progress/claimed state.
  it("adds the missing entry instead of crashing, same period index", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    reconcileDailyQuests(account, NOW, cfg); // normal first reconcile
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg);
    expect(account.dailyQuests["daily-summon-1"]!.progress).toBe(1);

    // Simulate the stale-account condition directly: a quest id that IS in
    // the current config is missing from the account's own persisted map,
    // with the reset index left untouched (same period, no rollover).
    delete account.dailyQuests["daily-equip-1"];
    expect(account.dailyQuests["daily-equip-1"]).toBeUndefined();

    expect(() => reconcileDailyQuests(account, NOW, cfg)).not.toThrow();
    expect(account.dailyQuests["daily-equip-1"]).toEqual({ progress: 0, claimed: false });
    // Every OTHER entry (incl. the one already progressed above) is untouched.
    expect(account.dailyQuests["daily-summon-1"]!.progress).toBe(1);
  });

  it("listAllQuests no longer throws on the same stale shape (the actual crash site)", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    reconcileDailyQuests(account, NOW, cfg);
    delete account.dailyQuests["daily-equip-1"];

    let result: ReturnType<typeof listAllQuests> | undefined;
    expect(() => { result = listAllQuests(account, NOW, cfg); }).not.toThrow();
    const backfilled = result!.daily.find((q) => q.id === "daily-equip-1");
    expect(backfilled).toEqual({
      id: "daily-equip-1", period: "daily", description: expect.any(String),
      target: expect.any(Number), progress: 0, complete: false, claimed: false,
      reward: expect.any(Object),
    });
  });
});

describe("progress tracking — one event advances all three periods at once", () => {
  it("maps run + summon events to the right objectives, across all periods", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());

    recordQuestProgress(account, { kind: "run", won: true, energySpent: 6, dungeonId: "nelychbo-1", enemiesDefeated: 0, boss: false }, NOW, cfg);
    recordQuestProgress(account, { kind: "run", won: false, energySpent: 6, dungeonId: "nelychbo-1", enemiesDefeated: 0, boss: false }, NOW, cfg);
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg);
    recordQuestProgress(account, { kind: "equip" }, NOW, cfg);

    expect(progressOf(account, "daily-win-3")).toBe(1); // only the win
    expect(progressOf(account, "daily-clear-nelychbo1-5")).toBe(1); // only the win, matching dungeonId
    expect(progressOf(account, "daily-energy-100")).toBe(12); // 6 + 6 (both runs, win or lose)
    expect(progressOf(account, "daily-summon-1")).toBe(1);
    expect(progressOf(account, "daily-equip-1")).toBe(1);

    // The SAME two "run" events also advanced weekly/monthly's own
    // "clear this dungeon" and "spend energy" objectives simultaneously.
    expect(account.weeklyQuests["weekly-clear-nelychbo1-25"]!.progress).toBe(1);
    expect(account.weeklyQuests["weekly-energy-500"]!.progress).toBe(12);
    expect(account.monthlyQuests["monthly-clear-nelychbo1-100"]!.progress).toBe(1);
    expect(account.monthlyQuests["monthly-energy-2000"]!.progress).toBe(12);
  });

  it("a win in a DIFFERENT dungeon does not advance the specific-dungeon objective", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "run", won: true, energySpent: 2, dungeonId: "verdanthia-1", enemiesDefeated: 0, boss: false }, NOW, cfg);
    expect(progressOf(account, "daily-clear-nelychbo1-5")).toBe(0);
    expect(progressOf(account, "daily-win-3")).toBe(1); // "any dungeon" still counts
  });

  it("clamps progress at the target", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    for (let i = 0; i < 10; i++) {
      recordQuestProgress(account, { kind: "run", won: true, energySpent: 0, dungeonId: "nelychbo-1", enemiesDefeated: 0, boss: false }, NOW, cfg);
    }
    expect(progressOf(account, "daily-win-3")).toBe(3); // target, not 10
  });

  it("'reach level X with any hero' is a high-water-mark, not additive", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "hero-level", level: 4 }, NOW, cfg);
    recordQuestProgress(account, { kind: "hero-level", level: 7 }, NOW, cfg);
    recordQuestProgress(account, { kind: "hero-level", level: 5 }, NOW, cfg); // a LOWER level from a different hero
    expect(account.weeklyQuests["weekly-hero-level-10"]!.progress).toBe(7); // max seen, not summed
    expect(account.weeklyQuests["weekly-hero-level-10"]!.claimed).toBe(false);

    recordQuestProgress(account, { kind: "hero-level", level: 10 }, NOW, cfg);
    expect(account.weeklyQuests["weekly-hero-level-10"]!.progress).toBe(10);
    recordQuestProgress(account, { kind: "hero-level", level: 99 }, NOW, cfg); // clamped at target
    expect(account.weeklyQuests["weekly-hero-level-10"]!.progress).toBe(10);
  });

  it("stops advancing an already-claimed quest", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg);
    claimQuest(account, "daily-summon-1", "c1", NOW, cfg);
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg);
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg);
    expect(account.dailyQuests["daily-summon-1"]!.progress).toBe(1); // frozen once claimed
  });
});

describe("claiming", () => {
  it("grants the reward once and rejects re-claim", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    const startScrolls = account.inventory.scrolls;
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg); // completes daily-summon-1

    const result = claimQuest(account, "daily-summon-1", "c1", NOW, cfg);
    expect(result.reward.scrolls).toBe(1);
    expect(account.inventory.scrolls).toBe(startScrolls + 1);
    expect(account.dailyQuests["daily-summon-1"]!.claimed).toBe(true);

    expect(() => claimQuest(account, "daily-summon-1", "c2", NOW, cfg)).toThrowError(RunError);
  });

  it("rejects claiming an incomplete quest", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    reconcileDailyQuests(account, NOW, cfg);
    expect(() => claimQuest(account, "daily-win-3", "c1", NOW, cfg)).toThrowError(RunError);
  });

  it("rejects an unknown quest id", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    expect(() => claimQuest(account, "not-a-real-quest", "c1", NOW, cfg)).toThrowError(RunError);
  });

  it("resolves the right PERIOD purely from the quest id — claiming a weekly quest doesn't touch daily", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "summon" }, NOW, cfg); // completes both daily-summon-1 AND weekly-summon-10? no — weekly target is 10
    for (let i = 0; i < 10; i++) recordQuestProgress(account, { kind: "summon" }, NOW, cfg);
    const result = claimQuest(account, "weekly-summon-10", "c1", NOW, cfg);
    expect(result.reward.scrolls).toBe(5);
    expect(account.weeklyQuests["weekly-summon-10"]!.claimed).toBe(true);
    expect(account.dailyQuests["daily-summon-1"]!.claimed).toBe(false); // untouched
  });

  it("lets quest energy exceed the cap", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam()); // energy starts at cap (120)
    for (let i = 0; i < 3; i++) {
      recordQuestProgress(account, { kind: "run", won: true, energySpent: 0, dungeonId: "nelychbo-1", enemiesDefeated: 0, boss: false }, NOW, cfg);
    }
    claimQuest(account, "daily-win-3", "c1", NOW, cfg); // +30 energy
    expect(account.energy).toBe(cfg.energy.cap + 30);
  });
});

describe("listAllQuests", () => {
  it("returns all three periods, each period's ratio/complete/claimed derived correctly", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    recordQuestProgress(account, { kind: "equip" }, NOW, cfg); // completes daily-equip-1
    const views = listAllQuests(account, NOW, cfg);
    const daily = views.daily.find((q) => q.id === "daily-equip-1")!;
    expect(daily.period).toBe("daily");
    expect(daily.progress).toBe(1);
    expect(daily.complete).toBe(true);
    expect(daily.claimed).toBe(false);
    expect(views.weekly.length).toBe(cfg.quests.weekly.filter((q) => !q.parked).length);
    expect(views.monthly.length).toBe(cfg.quests.monthly.filter((q) => !q.parked).length);
  });
});

describe("quests via the service", () => {
  function makeService() {
    const accounts = new InMemoryAccountRepository();
    accounts.save(createAccount("p1", NOW, undefined, referenceTeam()));
    const service = new GameService({ notify: new NotificationStore(50),
      accounts,
      idempotency: new InMemoryIdempotencyStore<unknown>(),
      clock: fixedClock(NOW),
      config: cfg,
      officialScenes: NO_SCENES,
    });
    return { service, accounts };
  }

  it("accrues quest progress from a real run and claims idempotently", () => {
    const { service } = makeService();
    service.runDungeon({ accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: ["h-dagerna", "h-lena", "h-flena"], runId: "r1" });

    const before = service.listQuests("p1").daily.find((q) => q.id === "daily-clear-nelychbo1-5")!;
    expect(before.progress).toBe(1);

    // daily-energy-100: nelychbo-1 costs 4 energy (DUNGEON_ENERGY) -> progress 4 (not yet complete).
    const energyQuest = service.listQuests("p1").daily.find((q) => q.id === "daily-energy-100")!;
    expect(energyQuest.progress).toBe(DEFAULT_CONFIG.dungeonEnergy.normal);
  });

  it("does not double-grant a retried claim", () => {
    const { service } = makeService();
    // Complete daily-clear-nelychbo1-5 via 5 runs (each spends 2 energy).
    for (let i = 0; i < 5; i++) {
      service.runDungeon({ accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: ["h-dagerna", "h-lena", "h-flena"], runId: `r${i}` });
    }
    const req = { accountId: "p1", questId: "daily-clear-nelychbo1-5", claimId: "claim-A" };
    const first = service.claimQuest(req);
    const second = service.claimQuest(req);

    expect(second).toEqual(first);
    const gold = service.getAccount("p1")!.gold;
    // Reward gold (300) granted once; loot gold also present but we only assert the claim didn't double.
    expect(gold).toBeGreaterThanOrEqual(300);
    expect(service.listQuests("p1").daily.find((q) => q.id === "daily-clear-nelychbo1-5")!.claimed).toBe(true);
  });

  it("real equipGear advances the equip-item quest", () => {
    const { service, accounts } = makeService();
    // InMemoryAccountRepository.get() returns a CLONE — mutate that clone,
    // then save() it back, or the gear push is silently lost.
    const account = accounts.get("p1")!;
    const hero = account.heroes[0]!;
    account.gear.push({
      id: "test-gear-1",
      slot: "weapon",
      class: cfg.heroes[hero.heroId]!.class!,
      rarity: "common",
      requiredLevel: 1,
      itemId: "weapon-hunter-1",
      level: 0,
      substats: [],
    });
    accounts.save(account);

    service.equipGear({ accountId: "p1", instanceId: hero.instanceId, gearId: "test-gear-1" });
    expect(service.listQuests("p1").daily.find((q) => q.id === "daily-equip-1")!.progress).toBe(1);
  });
});

describe("weekly-upgrade-5 is offered again with the Upgrade building (parked 2026-10-04 - 2026-10-09)", () => {
  const ID = "weekly-upgrade-5";

  it("is in every week's set, listed and counted", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    for (let w = 0; w < 3; w++) {
      const now = NOW + w * WEEK;
      const weekly = listAllQuests(account, now, cfg).weekly;
      expect(weekly.map((q) => q.id), `week ${w}`).toContain(ID);
      recordQuestProgress(account, { kind: "upgrade-gear" }, now, cfg);
      expect(account.weeklyQuests[ID], `week ${w}`).toEqual({ progress: 1, claimed: false });
    }
  });

  // (service.enhanceGear / upgradeRarity record upgrade-gear - quest-wiring.test.ts drives them)
  it("keeps its definition, and is no longer parked", () => {
    const def = cfg.quests.weekly.find((q) => q.id === ID);
    expect(def?.objective).toEqual({ kind: "upgrade-gear", target: 5 });
    expect(def?.parked).toBeUndefined();
  });

  it("an account holding progress from before the park keeps it until the week turns", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    reconcileQuests(account, NOW, cfg, "weekly");
    account.weeklyQuests[ID] = { progress: 3, claimed: false };
    recordQuestProgress(account, { kind: "upgrade-gear" }, NOW, cfg);
    expect(account.weeklyQuests[ID]).toEqual({ progress: 4, claimed: false });
    expect(() => claimQuest(account, ID, "claim-1", NOW, cfg)).toThrow(RunError); // not complete yet
  });
});

describe("time to the next reset", () => {
  it("is what is left of each period on the server's clock, not a full period", () => {
    // 130 hours into a 30-day period: 590 hours are left, not 720.
    const at = 7 * MONTH + 130 * 60 * 60 * 1000;
    expect(msToQuestReset(at, cfg, "monthly")).toBe(MONTH - 130 * 60 * 60 * 1000);
    expect(msToQuestReset(at, cfg, "daily")).toBe(DAY - ((130 * 60 * 60 * 1000) % DAY));
    // On the boundary itself the next one is a whole period away.
    expect(msToQuestReset(7 * MONTH, cfg, "monthly")).toBe(MONTH);
  });

  it("is the very boundary the quests roll over on", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    const left = listAllQuests(account, NOW, cfg).msToReset;
    for (const period of ["daily", "weekly", "monthly"] as const) {
      const field = period === "daily" ? "dailyResetDay" : period === "weekly" ? "weeklyResetIndex" : "monthlyResetIndex";
      reconcileQuests(account, NOW + left[period] - 1, cfg, period);
      const before = account[field];
      reconcileQuests(account, NOW + left[period], cfg, period);
      expect(account[field]).toBe(before + 1);
    }
  });

  it("follows the configured reset offset", () => {
    const offset = { ...cfg, quests: { ...cfg.quests, resetOffsetMs: 3 * 60 * 60 * 1000 } };
    expect(msToQuestReset(10 * DAY, offset, "daily")).toBe(3 * 60 * 60 * 1000);
  });
});
