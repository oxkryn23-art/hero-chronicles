/**
 * Loot rolls must be deterministic per seed (auditable drops) and stay within
 * the configured ranges.
 */

import { describe, it, expect } from "vitest";
import { rollLoot } from "../../src/game/loot";
import type { LootTable } from "../../src/game/types";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { towerDungeon } from "../../src/game/tower";
import { dungeonIdForStage, LAST_STAGE, LOCATION_NAMES } from "../../src/game/regionStages";

const table: LootTable = {
  goldMin: 100,
  goldMax: 300,
  scrollChance: 50,
  items: [
    { itemId: "upgradeq1", chance: 60 },
    { itemId: "upgradeq2", chance: 20 },
  ],
};

describe("rollLoot", () => {
  it("is deterministic for the same seed", () => {
    const a = rollLoot(table, 50, "loot-seed");
    const b = rollLoot(table, 50, "loot-seed");
    expect(a).toEqual(b);
  });

  it("varies across seeds", () => {
    const seeds = ["s1", "s2", "s3", "s4", "s5"].map((s) => JSON.stringify(rollLoot(table, 50, s)));
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });

  it("keeps gold within range and xp flat", () => {
    for (const s of ["a", "b", "c", "d", "e", "f"]) {
      const { rewards } = rollLoot(table, 50, s);
      expect(rewards.gold).toBeGreaterThanOrEqual(100);
      expect(rewards.gold).toBeLessThanOrEqual(300);
      expect(rewards.xp).toBe(50);
    }
  });

  it("logs every granted drop and matches rewards", () => {
    const { rewards, log } = rollLoot(table, 50, "log-seed");
    const goldEntry = log.find((e) => e.kind === "gold");
    expect(goldEntry).toMatchObject({ kind: "gold", amount: rewards.gold });
    // item log entries reconcile with the rewards.items map
    const loggedItems = log.filter((e) => e.kind === "item").length;
    const rewardItems = Object.values(rewards.items).reduce((n, q) => n + q, 0);
    expect(loggedItems).toBe(rewardItems);
  });
});

describe("the Upgrade building's materials drop from Nelychbo's 4th location onward (2026-10-09)", () => {
  // mat-herb, mat-wood, mat-iron and mat-rune-shard went on 2026-10-04 and
  // stay gone: nothing in the game uses them. upgradeq1/upgradeq2 went the
  // same day because no screen spent them; they are the Upgrade building's
  // iron and Rekin metal now, and come back where the designer put them:
  // from Nelychbo's 4th location (Paths) onward. Loot is a DUNGEON's, so
  // "where" is the dungeon that row runs - read here from the region menu's
  // own table, never written out - and every dungeon after it.
  const { iron, rekin } = DEFAULT_CONFIG.gear.upgrade.materials;
  const MATERIALS = new Set([iron, rekin]);
  const NELYCHBO = "nightfallen";
  const dropsOf = (loot: LootTable, seeds: number, tag: string) => {
    const got: Record<string, number> = {};
    for (let i = 0; i < seeds; i++) {
      const roll = rollLoot(loot, 0, `materials-${tag}-${i}`, DEFAULT_CONFIG.gear);
      for (const [id, n] of Object.entries(roll.rewards.items)) got[id] = (got[id] ?? 0) + n;
    }
    return got;
  };

  it("the 4th location is Paths, and it runs nelychbo-2", () => {
    expect(LOCATION_NAMES[NELYCHBO]![3]).toBe("Paths");
    expect(dungeonIdForStage(NELYCHBO, 4)).toBe("nelychbo-2");
  });

  it("no location before Paths runs a dungeon that drops them, unless it shares Paths' dungeon", () => {
    const paths = dungeonIdForStage(NELYCHBO, 4)!;
    for (const stage of [1, 2, 3]) {
      const id = dungeonIdForStage(NELYCHBO, stage)!;
      const dropped = Object.keys(dropsOf(DEFAULT_CONFIG.dungeons[id]!.loot, 400, `early-${stage}`));
      // East (3) runs nelychbo-2 like Paths: a row has no loot of its own
      if (id === paths) continue;
      expect(dropped.filter((x) => MATERIALS.has(x)), `location ${stage} (${id})`).toEqual([]);
    }
  });

  it("every Nelychbo location from Paths on, and every dungeon past Nelychbo, drops both", () => {
    const late = new Set<string>();
    for (let stage = 4; stage <= LAST_STAGE; stage++) late.add(dungeonIdForStage(NELYCHBO, stage)!);
    // the regions past Nelychbo: every dungeon that is not Nelychbo's
    for (const d of Object.values(DEFAULT_CONFIG.dungeons)) if (d.region !== "nelychbo") late.add(d.id);
    expect([...late].sort()).toEqual(["hellvorge-1", "nelychbo-2", "nelychbo-boss", "verdanthia-1", "windhaven-1"]);
    for (const id of late) {
      const got = dropsOf(DEFAULT_CONFIG.dungeons[id]!.loot, 400, id);
      expect(got[iron] ?? 0, `${id} iron`).toBeGreaterThan(0);
      expect(got[rekin] ?? 0, `${id} Rekin metal`).toBeGreaterThan(0);
      // iron is the common one
      expect(got[iron]!, id).toBeGreaterThan(got[rekin]!);
    }
  });

  it("no dungeon drops any other material, and no Tower floor drops any", () => {
    for (const [id, d] of Object.entries(DEFAULT_CONFIG.dungeons)) {
      for (const it of d.loot.items) expect(MATERIALS.has(it.itemId), `${id}: ${it.itemId}`).toBe(true);
    }
    let scrolls = 0, gear = 0;
    for (let f = 1; f <= 60; f++) {
      for (let i = 0; i < 50; i++) {
        const roll = rollLoot(towerDungeon(f, DEFAULT_CONFIG).loot, 0, `tower-${f}-${i}`, DEFAULT_CONFIG.gear);
        expect(roll.rewards.items, `tower floor ${f}, seed ${i}`).toEqual({});
        scrolls += roll.rewards.scrolls;
        gear += roll.gearDrops.length;
      }
    }
    // the rolls really happen
    expect(scrolls).toBeGreaterThan(0);
    expect(gear).toBeGreaterThan(0);
  });
});
