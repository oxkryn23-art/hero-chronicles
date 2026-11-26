/**
 * Gear drops by LOCATION (the designer, 2026-11-12): every Nelychbo location
 * but 1-1 drops 0-2 pieces a win; a piece's level is its location's level
 * minus 2-4 (never under 1), Lord's Grave (8-3, the chapter's boss) drops at
 * 20 exactly; the rarity odds are the ones every drop uses (gear.dropRates).
 *
 * Every check goes through settleRun - the one place a won run is paid, for
 * a manual fight, auto and skip alike - on the row's own dungeon
 * (dungeonForRow), the way the server builds it.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG as C, createAccount, referenceTeam } from "../../src/game/config";
import { settleRun } from "../../src/game/run";
import { dungeonForRow } from "../../src/game/dungeonRows";
import { Rng } from "../../src/engine/rng";
import { rollLocationLevels } from "../../src/game/loot";
import type { Account, DungeonDef, GameConfig, GearInstance } from "../../src/game/types";

const NOW = 1_000_000;
const SEEDS = 600;

/** Which dungeon each Nelychbo row plays (regionStages.ts). */
const ROW_DUNGEON: Record<number, string> = {
  1: "nelychbo-1", 2: "nelychbo-1",
  3: "nelychbo-2", 4: "nelychbo-2", 5: "nelychbo-2", 6: "nelychbo-2", 7: "nelychbo-2",
  8: "nelychbo-boss",
};

/** The table the designer reads: location -> its level. 1-1 drops nothing. */
const LOCATION_LEVEL: Record<number, number> = { 2: 6, 3: 8, 4: 10, 5: 12, 6: 14, 7: 16, 8: 20 };

function account(): Account {
  const a = createAccount("p1", NOW, C, referenceTeam(20));
  a.activeTeam = a.heroes.map((h) => h.instanceId);
  a.playerLevel = 20;
  a.tutorialDone = true;
  return a;
}

function rowDungeon(row: number, config: GameConfig = C): DungeonDef {
  return dungeonForRow(config.dungeons[ROW_DUNGEON[row]!]!, row);
}

/** Win a row `n` times; each win's pieces, as granted. */
function winRow(row: number, n = SEEDS, config: GameConfig = C): GearInstance[][] {
  const dungeon = rowDungeon(row, config);
  const out: GearInstance[][] = [];
  for (let i = 0; i < n; i++) {
    const a = account();
    const settled = settleRun({
      account: a, dungeon, outcome: "win", participantIds: a.activeTeam,
      lootSeed: `loc-${row}-${i}`, now: NOW, config,
    });
    // what was granted is what the reward says, and the audit log has one line a piece
    expect(a.gear.map((g) => g.id).sort()).toEqual(settled.rewards.gear.map((g) => g.id).sort());
    expect(settled.dropLog.filter((e) => e.kind === "gear").length).toBe(settled.rewards.gear.length);
    out.push(settled.rewards.gear);
  }
  return out;
}

describe("location levels", () => {
  it("each row's location level is the designer's table; 1-1 drops none", () => {
    for (const [row, level] of Object.entries(LOCATION_LEVEL)) {
      expect(rowDungeon(Number(row)).locationLevel, `row ${row}`).toBe(level);
    }
    expect(rowDungeon(1).noGearDrop).toBe(true);
    expect(rowDungeon(8).dropsAtLocationLevel).toBe(true);
    for (let row = 2; row <= 7; row++) expect(rowDungeon(row).dropsAtLocationLevel, `row ${row}`).toBeUndefined();
  });

  it("the last boss drops at the gear's max level, and that max is 20", () => {
    expect(C.progression.chapters[0]!.dropLevels.max).toBe(20);
    expect(C.heroLevel.maxLevel).toBe(20);
    expect(rowDungeon(8).locationLevel).toBe(C.progression.chapters[0]!.dropLevels.max);
  });

  it("the levels fall toward the start of the game", () => {
    for (let row = 3; row <= 8; row++) {
      expect(rowDungeon(row).locationLevel!, `row ${row}`).toBeGreaterThan(rowDungeon(row - 1).locationLevel!);
    }
  });
});

describe("what a won location drops", () => {
  it("1-1 never drops gear", () => {
    for (const pieces of winRow(1)) expect(pieces).toEqual([]);
  });

  for (let row = 2; row <= 7; row++) {
    it(`row ${row}: 0, 1 or 2 pieces, each 2-4 levels under ${LOCATION_LEVEL[row]}`, () => {
      const L = LOCATION_LEVEL[row]!;
      const counts = new Set<number>();
      const levels = new Set<number>();
      for (const pieces of winRow(row)) {
        counts.add(pieces.length);
        for (const g of pieces) levels.add(g.requiredLevel);
      }
      expect([...counts].sort()).toEqual([0, 1, 2]);
      expect([...levels].sort((a, b) => a - b)).toEqual([L - 4, L - 3, L - 2].map((v) => Math.max(1, v)));
    });
  }

  it("8-3 (Lord's Grave): every piece at exactly 20", () => {
    const counts = new Set<number>();
    for (const pieces of winRow(8)) {
      counts.add(pieces.length);
      for (const g of pieces) expect(g.requiredLevel).toBe(20);
    }
    expect([...counts].sort()).toEqual([0, 1, 2]);
  });

  it("a rare-or-better piece keeps its location's level: the rarity's level floor does not lift it", () => {
    // row 2 drops at 2-4; a rare's floor is 5, an epic's 10 - only the new rule can put one at 4
    const better = winRow(2).flat().filter((g) => g.rarity !== "common");
    expect(better.length).toBeGreaterThan(0);
    for (const g of better) expect(g.requiredLevel, `${g.rarity}`).toBeLessThanOrEqual(4);
  });

  it("the rarity odds are the usual drop odds", () => {
    const pieces = [2, 3, 4, 5, 6, 7, 8].flatMap((row) => winRow(row, 300).flat());
    const commons = pieces.filter((g) => g.rarity === "common").length / pieces.length;
    expect(commons).toBeGreaterThan(C.gear.dropRates.common / 100 - 0.05);
    expect(commons).toBeLessThan(C.gear.dropRates.common / 100 + 0.05);
  });

  it("never under level 1, however low the location", () => {
    const rng = new Rng("low");
    for (let i = 0; i < 500; i++) {
      for (const lv of rollLocationLevels(rng, C.gear, { level: 2, exact: false })) expect(lv).toBe(1);
    }
  });

  it("a dungeon with no location level keeps the old single roll (a run that names no row)", () => {
    const plain = C.dungeons["nelychbo-2"]!;
    expect(plain.locationLevel).toBeUndefined();
    let most = 0;
    for (let i = 0; i < 300; i++) {
      const a = account();
      const s = settleRun({ account: a, dungeon: plain, outcome: "win", participantIds: a.activeTeam, lootSeed: `plain-${i}`, now: NOW, config: C });
      most = Math.max(most, s.rewards.gear.length);
    }
    expect(most).toBe(1);
  });
});
