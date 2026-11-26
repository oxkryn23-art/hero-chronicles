/**
 * Region-menu rows open ONLY by clearing the row before them - never by player
 * level, on normal or on hard; hard opens once the normal chain is cleared and
 * fights the same line-up with higher stats (the designer, 2026-10-11).
 * src/game/stageGate.ts holds the rule, run.ts enforces and records it.
 */
import { describe, it, expect } from "vitest";
import { startRun, settleRun, runDungeon } from "../../src/game/run";
import { DEFAULT_CONFIG as C, createAccount, referenceTeam } from "../../src/game/config";
import {
  backfillStageClears,
  clearsOf,
  hardUnlocked,
  isRowUnlocked,
  requireStageUnlocked,
} from "../../src/game/stageGate";
import { InMemoryAccountRepository } from "../../src/game/repository";
import { RunError, type Account } from "../../src/game/types";

const NOW = 1_700_000_000_000;
const TEAM = ["h-dagerna", "h-lena", "h-flena"];

function fresh(prep?: (a: Account) => void): Account {
  const a = createAccount("p1", NOW, C, referenceTeam());
  a.energy = 1000;
  prep?.(a);
  return a;
}

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return (err as RunError).code;
  }
};

const start = (a: Account, dungeonId: string, row: number | undefined, difficulty: "normal" | "hard" = "normal") =>
  startRun({ account: a, dungeonId, teamHeroInstanceIds: TEAM, now: NOW, config: C, ...(row !== undefined ? { row } : {}), difficulty });

describe("normal: row n needs row n-1", () => {
  it("a fresh account may play Nelychbo row 1 only", () => {
    const a = fresh();
    expect(isRowUnlocked(a, "nightfallen", 1, "normal", C)).toBe(true);
    expect(isRowUnlocked(a, "nightfallen", 2, "normal", C)).toBe(false);
    expect(codeOf(() => start(a, "nelychbo-1", 2))).toBe("DUNGEON_LOCKED");
    expect(codeOf(() => start(fresh(), "nelychbo-1", 1))).toBe("ok");
  });

  it("level opens nothing: a max-level account with no clears is still on row 1", () => {
    const a = fresh((x) => (x.playerLevel = C.player.maxLevel));
    expect(codeOf(() => start(a, "nelychbo-2", 3))).toBe("DUNGEON_LOCKED");
    expect(codeOf(() => start(a, "nelychbo-boss", 8))).toBe("DUNGEON_LOCKED");
  });

  it("a level-1 account with row 7 cleared may fight the boss", () => {
    const a = fresh((x) => (x.stageClears = { nightfallen: { normal: 7, hard: 0 } }));
    expect(a.playerLevel).toBe(1);
    expect(codeOf(() => start(a, "nelychbo-boss", 8))).toBe("ok");
  });

  it("a request with no row is gated as the dungeon's first row", () => {
    expect(codeOf(() => start(fresh(), "nelychbo-2", undefined))).toBe("DUNGEON_LOCKED");
    const a = fresh((x) => (x.stageClears = { nightfallen: { normal: 2, hard: 0 } }));
    expect(codeOf(() => start(a, "nelychbo-2", undefined))).toBe("ok");
  });

  it("a row that does not run the named dungeon is refused", () => {
    const a = fresh((x) => (x.stageClears = { nightfallen: { normal: 8, hard: 8 } }));
    expect(codeOf(() => start(a, "nelychbo-1", 8))).toBe("BAD_STAGE");
    expect(codeOf(() => start(a, "nelychbo-boss", 3))).toBe("BAD_STAGE");
  });

  it("a region whose map rule does not hold keeps row 1 closed (Hellvorge before the chapter)", () => {
    // Hellvorge as it plays once its coming-soon switch is off
    // (config.progression.comingSoonRegions; tests/game/coming-soon-region.test.ts
    // holds it shut while the switch is on).
    const open = { ...C, progression: { ...C.progression, comingSoonRegions: [] } };
    const startOpen = (a: Account) => startRun({ account: a, dungeonId: "hellvorge-1", teamHeroInstanceIds: TEAM, now: NOW, config: open, row: 1 });
    const a = fresh();
    expect(codeOf(() => startOpen(a))).toBe("DUNGEON_LOCKED");
    a.completedChapters = [C.progression.chapters[0]!.id];
    expect(codeOf(() => startOpen(a))).toBe("ok");
    expect(codeOf(() => start(a, "hellvorge-1", 1)), "the shipped config: closed").toBe("DUNGEON_LOCKED");
  });
});

describe("an island the world map has no rule for (Windhaven, Verdanthia)", () => {
  it("opens row 1 after the first chapter, like Hellvorge, and chains from there", () => {
    // As they play once their coming-soon switch is off (both are on it since
    // 2026-11-12; tests/game/coming-soon-region.test.ts holds them shut).
    const open = { ...C, progression: { ...C.progression, comingSoonRegions: [] } };
    const startOpen = (a: Account, id: string, row: number) => startRun({ account: a, dungeonId: id, teamHeroInstanceIds: TEAM, now: NOW, config: open, row });
    const a = fresh();
    expect(codeOf(() => startOpen(a, "windhaven-1", 1))).toBe("DUNGEON_LOCKED");
    expect(codeOf(() => startOpen(a, "verdanthia-1", 1))).toBe("DUNGEON_LOCKED");
    a.completedChapters = [C.progression.chapters[0]!.id];
    expect(codeOf(() => startOpen(a, "windhaven-1", 1))).toBe("ok");
    expect(codeOf(() => startOpen(a, "verdanthia-1", 2))).toBe("DUNGEON_LOCKED");
    expect(codeOf(() => start(a, "windhaven-1", 1)), "the shipped config: closed").toBe("DUNGEON_LOCKED");
  });
});

describe("hard", () => {
  it("opens only once the normal chain's last row is cleared", () => {
    const a = fresh((x) => (x.stageClears = { nightfallen: { normal: 7, hard: 0 } }));
    expect(hardUnlocked(a, "nightfallen")).toBe(false);
    expect(codeOf(() => start(a, "nelychbo-1", 1, "hard"))).toBe("DUNGEON_LOCKED");
    a.stageClears!.nightfallen!.normal = 8;
    expect(hardUnlocked(a, "nightfallen")).toBe(true);
    expect(codeOf(() => start(a, "nelychbo-1", 1, "hard"))).toBe("ok");
  });

  it("chains like normal: hard row 2 needs hard row 1", () => {
    const a = fresh((x) => (x.stageClears = { nightfallen: { normal: 8, hard: 0 } }));
    expect(codeOf(() => start(a, "nelychbo-1", 2, "hard"))).toBe("DUNGEON_LOCKED");
    a.stageClears!.nightfallen!.hard = 1;
    expect(codeOf(() => start(a, "nelychbo-1", 2, "hard"))).toBe("ok");
  });

  it("costs 8, normal costs 4", () => {
    const a = fresh((x) => (x.stageClears = { nightfallen: { normal: 8, hard: 0 } }));
    const before = a.energy;
    expect(start(a, "nelychbo-1", 1, "hard").energySpent).toBe(8);
    expect(start(a, "nelychbo-1", 1, "normal").energySpent).toBe(4);
    expect(a.energy).toBe(before - 12);
  });

  it("fields the same line-up, boss included, with every stat multiplied by hardMode.statMult", () => {
    const mk = () => fresh((x) => (x.stageClears = { nightfallen: { normal: 8, hard: 7 } }));
    const normal = start(mk(), "nelychbo-boss", 8, "normal").battleInput;
    const hard = start(mk(), "nelychbo-boss", 8, "hard").battleInput;
    const ids = (t: typeof normal.enemies) => t.map((u) => u.name);
    expect(ids(hard.enemies)).toEqual(ids(normal.enemies));
    expect(hard.enemyWaves!.map(ids)).toEqual(normal.enemyWaves!.map(ids));
    const boss = (b: typeof normal) => b.enemyWaves![b.enemyWaves!.length - 1]![0]!;
    // Each side is rounded once from its own product, so allow 1 point.
    const m = C.hardMode.statMult;
    expect(m).toBeGreaterThan(1);
    expect(Math.abs(boss(hard).stats.hp - boss(normal).stats.hp * m)).toBeLessThanOrEqual(1); // both sides rounded
    expect(Math.abs(boss(hard).stats.atk - boss(normal).stats.atk * m)).toBeLessThanOrEqual(1); // both sides rounded
    expect(Math.abs(boss(hard).stats.def - boss(normal).stats.def * m)).toBeLessThanOrEqual(1); // both sides rounded
    expect(boss(hard).stats.spd).toBe(boss(normal).stats.spd);
  });

  it("a row of the Nelychbo curve keeps hard's ratio: its scales, then hardMode.statMult on top", async () => {
    const { dungeonForRow } = await import("../../src/game/dungeonRows");
    const mk = () => fresh((x) => (x.stageClears = { nightfallen: { normal: 8, hard: 7 } }));
    const at = (row: number | undefined, difficulty: "normal" | "hard") => {
      const base = C.dungeons["nelychbo-boss"]!;
      const dungeon = row === undefined ? base : dungeonForRow(base, row);
      return startRun({ account: mk(), dungeonId: "nelychbo-boss", dungeon, teamHeroInstanceIds: TEAM, now: NOW, config: C, row: 8, difficulty }).battleInput.enemies[0]!.stats;
    };
    const plain = at(undefined, "normal"), row = at(8, "normal"), hard = at(8, "hard");
    const r = C.dungeons["nelychbo-boss"]!.rows![8]!;
    // the row's own factors, each on its own stat
    expect(Math.abs(row.atk - plain.atk * r.atkScale!)).toBeLessThanOrEqual(1);
    expect(Math.abs(row.hp - plain.hp * r.hpScale!)).toBeLessThanOrEqual(1);
    expect(r.defScale).toBeLessThan(1);
    expect(Math.abs(row.def - plain.def * r.defScale!)).toBeLessThanOrEqual(1);
    expect(row.spd).toBe(plain.spd);
    // hard: the row's numbers x statMult, as on every dungeon
    const m = C.hardMode.statMult;
    expect(Math.abs(hard.atk - row.atk * m)).toBeLessThanOrEqual(1);
    expect(Math.abs(hard.hp - row.hp * m)).toBeLessThanOrEqual(1);
    expect(Math.abs(hard.def - row.def * m)).toBeLessThanOrEqual(1);
  });

  it("a dungeon no row runs (a Tower floor) has no hard mode", () => {
    const a = fresh();
    const tower = { ...C.dungeons["nelychbo-1"]!, id: "tower-5" };
    expect(codeOf(() => startRun({ account: a, dungeonId: "tower-5", dungeon: tower, teamHeroInstanceIds: TEAM, now: NOW, config: C, difficulty: "hard" }))).toBe("BAD_STAGE");
    expect(codeOf(() => startRun({ account: a, dungeonId: "tower-5", dungeon: tower, teamHeroInstanceIds: TEAM, now: NOW, config: C }))).toBe("ok");
  });
});

describe("a win records the row it was played as", () => {
  const settle = (a: Account, started: ReturnType<typeof start>, outcome: "win" | "lose") =>
    settleRun({
      account: a, dungeon: started.dungeon, outcome, participantIds: started.participantIds,
      lootSeed: started.seeds.loot, now: NOW, config: C, energySpent: started.energySpent,
      ...(started.stage ? { stage: started.stage } : {}),
    });

  it("a won row 1 opens row 2; a loss opens nothing", () => {
    const a = fresh();
    settle(a, start(a, "nelychbo-1", 1), "lose");
    expect(clearsOf(a, "nightfallen").normal).toBe(0);
    settle(a, start(a, "nelychbo-1", 1), "win");
    expect(clearsOf(a, "nightfallen").normal).toBe(1);
    expect(isRowUnlocked(a, "nightfallen", 2, "normal", C)).toBe(true);
  });

  it("replaying an earlier row never lowers the mark; hard and normal are separate", () => {
    const a = fresh((x) => (x.stageClears = { nightfallen: { normal: 8, hard: 0 } }));
    settle(a, start(a, "nelychbo-1", 1), "win");
    expect(clearsOf(a, "nightfallen")).toEqual({ normal: 8, hard: 0 });
    settle(a, start(a, "nelychbo-1", 1, "hard"), "win");
    expect(clearsOf(a, "nightfallen")).toEqual({ normal: 8, hard: 1 });
  });

  it("a run that does not name its row (quickplay, autofarm) records nothing", () => {
    const a = fresh();
    const r = runDungeon({ account: a, dungeonId: "nelychbo-1", teamHeroInstanceIds: TEAM, runId: "r", now: NOW, config: C });
    expect(r.outcome).toBe("win");
    expect(clearsOf(a, "nightfallen").normal).toBe(0);
  });
});

describe("saves made before stageClears", () => {
  it("count every row up to the furthest dungeon won; a finished chapter clears the region", () => {
    const a = fresh();
    delete a.stageClears;
    a.dungeonWins = { "nelychbo-2": 3 };
    backfillStageClears(a, C);
    expect(a.stageClears).toEqual({ nightfallen: { normal: 7, hard: 0 } });

    const b = fresh();
    delete b.stageClears;
    b.completedChapters = [C.progression.chapters[0]!.id];
    backfillStageClears(b, C);
    expect(b.stageClears!.nightfallen).toEqual({ normal: 8, hard: 0 });
  });

  it("an account that already has a record is left alone", () => {
    const a = fresh((x) => (x.stageClears = { nightfallen: { normal: 1, hard: 0 } }));
    a.dungeonWins = { "nelychbo-boss": 1 };
    backfillStageClears(a, C);
    expect(a.stageClears).toEqual({ nightfallen: { normal: 1, hard: 0 } });
  });

  it("runs on load, through the repository", () => {
    const repo = new InMemoryAccountRepository();
    const a = fresh();
    delete a.stageClears;
    a.dungeonWins = { "nelychbo-1": 1 };
    repo.hydrate([a]);
    expect(repo.get("p1")!.stageClears).toEqual({ nightfallen: { normal: 2, hard: 0 } });
  });

  it("requireStageUnlocked reports where it was played", () => {
    const a = fresh((x) => (x.stageClears = { nightfallen: { normal: 2, hard: 0 } }));
    expect(requireStageUnlocked(a, "nelychbo-2", 3, "normal", C)).toEqual({ island: "nightfallen", row: 3, difficulty: "normal" });
    expect(requireStageUnlocked(a, "tower-9", undefined, "normal", C)).toBeNull();
  });
});
