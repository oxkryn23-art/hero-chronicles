/**
 * Fenrirs (`hellvorge`) is shown on the map but closed to everyone
 * (config.progression.comingSoonRegions, the designer 2026-11-12), and the
 * player who finishes Nelychbo is told the next chapter is coming.
 *
 * Every test here runs the SAME account twice where it matters: once on the
 * shipped config (closed) and once on a copy with the switch off (open), so a
 * gate that refuses for some other reason - no heroes, no energy, a missing
 * clear - cannot pass for the lock.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG as C, createAccount, referenceTeam } from "../../src/game/config";
import { canUnlockRegion, chapterOpensComingSoon, isComingSoon } from "../../src/game/regions";
import { isRowUnlocked, requireStageUnlocked, requireRegionNotComingSoon } from "../../src/game/stageGate";
import { LAST_STAGE } from "../../src/game/regionStages";
import { GameService, chapterComingSoonNotice } from "../../src/game/service";
import { NotificationStore } from "../../src/game/notify";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { RunError, type Account, type GameConfig } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const CHAPTER = C.progression.chapters[0]!;
/** The same game with the switch off: Fenrirs open again. */
const OPEN: GameConfig = { ...C, progression: { ...C.progression, comingSoonRegions: [] } };

/** An account that has finished everything there is, Fenrirs included (an old save). */
function finishedEverything(id = "p1"): Account {
  const a = createAccount(id, NOW, C, referenceTeam(20));
  a.activeTeam = a.heroes.map((h) => h.instanceId);
  a.playerLevel = 30;
  a.energy = 500;
  a.tutorialDone = true;
  a.completedChapters = [CHAPTER.id];
  a.unlockedRegions = ["nelychbo", "arena", "hellvorge"];
  a.stageClears = { nightfallen: { normal: LAST_STAGE, hard: LAST_STAGE }, hellvorge: { normal: LAST_STAGE, hard: LAST_STAGE } };
  a.dungeonWins = { "nelychbo-1": 50, "nelychbo-2": 50, "nelychbo-boss": 50, "hellvorge-1": 50 };
  return a;
}

function code(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    if (err instanceof RunError) return err.code;
    throw err;
  }
}

function service(config: GameConfig) {
  const accounts = new InMemoryAccountRepository();
  const notify = new NotificationStore(50);
  const svc = new GameService({
    accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config,
    officialScenes: NO_SCENES, notify,
  });
  return { accounts, notify, svc };
}

describe("the switch", () => {
  it("ships with Fenrirs, Windhaven and Verdanthia closed - and not Nelychbo or the Arena", () => {
    expect([...C.progression.comingSoonRegions].sort()).toEqual(["hellvorge", "verdanthia", "windhaven"]);
    for (const r of ["hellvorge", "windhaven", "verdanthia"]) expect(isComingSoon(r, C), r).toBe(true);
    expect(isComingSoon("nelychbo", C)).toBe(false);
    expect(isComingSoon("arena", C)).toBe(false);
    expect(isComingSoon("hellvorge", OPEN)).toBe(false);
  });
});

describe("no way into Fenrirs, whatever the player has finished", () => {
  it("the map's unlock rule refuses it - and opens it with the switch off", () => {
    const a = finishedEverything();
    expect(canUnlockRegion("hellvorge", a, C)).toBe(false);
    expect(canUnlockRegion("hellvorge", a, OPEN), "control: the account qualifies").toBe(true);
  });

  it("every row, normal and hard, is shut - even on a save that cleared them all", () => {
    const a = finishedEverything();
    for (let row = 1; row <= LAST_STAGE; row++) {
      for (const d of ["normal", "hard"] as const) {
        expect(isRowUnlocked(a, "hellvorge", row, d, C), `row ${row} ${d}`).toBe(false);
        expect(isRowUnlocked(a, "hellvorge", row, d, OPEN), `control row ${row} ${d}`).toBe(true);
      }
    }
    // Nelychbo is untouched.
    expect(isRowUnlocked(a, "nightfallen", LAST_STAGE, "hard", C)).toBe(true);
  });

  it("a battle start without a row (quick paths) is refused too", () => {
    const a = finishedEverything();
    expect(code(() => requireStageUnlocked(a, "hellvorge-1", undefined, "normal", C))).toBe("DUNGEON_LOCKED");
    expect(code(() => requireStageUnlocked(a, "hellvorge-1", undefined, "normal", OPEN))).toBeNull();
    expect(code(() => requireRegionNotComingSoon("hellvorge-1", C))).toBe("REGION_COMING_SOON");
    expect(code(() => requireRegionNotComingSoon("nelychbo-1", C))).toBeNull();
  });

  it("the service: unlock-region, a run and quickplay all refuse it", () => {
    for (const [config, closed] of [[C, true], [OPEN, false]] as const) {
      const { accounts, svc } = service(config);
      accounts.save(finishedEverything());
      const want = (c: string) => (closed ? c : null);
      expect(code(() => svc.unlockRegion({ accountId: "p1", regionId: "hellvorge" }))).toBe(want("REGION_LOCKED"));
      expect(code(() => svc.runDungeon({ accountId: "p1", dungeonId: "hellvorge-1", teamHeroInstanceIds: accounts.get("p1")!.activeTeam, runId: `r-${closed}`, location: 1 }))).toBe(want("DUNGEON_LOCKED"));
      expect(code(() => svc.quickPlay({ accountId: "p1", dungeonId: "hellvorge-1", runId: `q-${closed}` }))).toBe(want("REGION_COMING_SOON"));
    }
  });
});

describe("Windhaven and Verdanthia: closed too (they opened after Nelychbo before 2026-11-12)", () => {
  it("every row, both difficulties, a run and quickplay - and all open with the switch off", () => {
    const a = finishedEverything();
    a.stageClears = { ...a.stageClears, windhaven: { normal: LAST_STAGE, hard: LAST_STAGE }, verdanthia: { normal: LAST_STAGE, hard: LAST_STAGE } };
    a.dungeonWins = { ...a.dungeonWins, "windhaven-1": 50, "verdanthia-1": 50 };
    for (const island of ["windhaven", "verdanthia"]) {
      for (let row = 1; row <= LAST_STAGE; row++) {
        for (const d of ["normal", "hard"] as const) {
          expect(isRowUnlocked(a, island, row, d, C), `${island} ${row} ${d}`).toBe(false);
          expect(isRowUnlocked(a, island, row, d, OPEN), `control ${island} ${row} ${d}`).toBe(true);
        }
      }
    }
    // The gap itself: a player who has ONLY finished Nelychbo (no clears there) could start row 1.
    const fresh = finishedEverything("p2");
    fresh.stageClears = { nightfallen: { normal: LAST_STAGE, hard: 0 } };
    for (const id of ["windhaven-1", "verdanthia-1"]) {
      expect(code(() => requireStageUnlocked(fresh, id, 1, "normal", C)), id).toBe("DUNGEON_LOCKED");
      expect(code(() => requireStageUnlocked(fresh, id, 1, "normal", OPEN)), `control ${id}`).toBeNull();
    }
    for (const [config, closed] of [[C, true], [OPEN, false]] as const) {
      const { accounts, svc } = service(config);
      accounts.save({ ...a, id: "p1" });
      for (const id of ["windhaven-1", "verdanthia-1"]) {
        const want = (c: string) => (closed ? c : null);
        expect(code(() => svc.runDungeon({ accountId: "p1", dungeonId: id, teamHeroInstanceIds: a.activeTeam, runId: `r-${id}-${closed}`, location: 1 })), id).toBe(want("DUNGEON_LOCKED"));
        expect(code(() => svc.quickPlay({ accountId: "p1", dungeonId: id, runId: `q-${id}-${closed}` })), id).toBe(want("REGION_COMING_SOON"));
      }
    }
  });
});

describe("finishing Nelychbo: the next chapter is coming soon", () => {
  const settleBoss = (svc: GameService, accounts: InMemoryAccountRepository, battleId: string) =>
    svc.settleManualBattle({
      accountId: "p1", dungeonId: CHAPTER.bossDungeonId, outcome: "win",
      teamHeroInstanceIds: accounts.get("p1")!.activeTeam, lootSeed: "seed", energySpent: 0, battleId,
    });

  it("the first boss win rings the bell once, in English, by the chapter's name", () => {
    expect(chapterOpensComingSoon(CHAPTER.id, C)).toBe(true);
    const { accounts, notify, svc } = service(C);
    const a = finishedEverything();
    a.completedChapters = [];
    accounts.save(a);
    settleBoss(svc, accounts, "b1");
    const items = notify.list("p1");
    expect(items.map((n) => n.text)).toEqual([chapterComingSoonNotice(CHAPTER.name)]);
    expect(items[0]!.text).toBe("Nelychbo is cleared. The next chapter is coming soon.");
    // Farming the boss afterwards finishes nothing new and says nothing more.
    settleBoss(svc, accounts, "b2");
    expect(notify.list("p1")).toHaveLength(1);
  });

  it("says nothing when the next region is open (switch off) or the fight is lost", () => {
    expect(chapterOpensComingSoon(CHAPTER.id, OPEN)).toBe(false);
    const open = service(OPEN);
    const a = finishedEverything();
    a.completedChapters = [];
    open.accounts.save(a);
    settleBoss(open.svc, open.accounts, "b1");
    expect(open.notify.list("p1")).toEqual([]);

    const lost = service(C);
    const b = finishedEverything();
    b.completedChapters = [];
    lost.accounts.save(b);
    lost.svc.settleManualBattle({
      accountId: "p1", dungeonId: CHAPTER.bossDungeonId, outcome: "lose",
      teamHeroInstanceIds: b.activeTeam, lootSeed: "seed", energySpent: 0, battleId: "lost",
    });
    expect(lost.notify.list("p1")).toEqual([]);
  });
});
