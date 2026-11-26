/**
 * Tower — an endless climb. Each floor generates a scaling enemy team (level
 * rises with depth, a boss every `bossEvery` floors) and a loot table that grows
 * with the floor. It's a pure generator: `towerDungeon(floor)` returns a normal
 * `DungeonDef`, so the whole existing battle + loot pipeline (`startRun` →
 * `resolveBattle`/manual → `settleRun`) is reused unchanged.
 */

import type { DungeonDef, GameConfig } from "./types";

/** Generate the dungeon definition for a Tower floor (deterministic). */
export function towerDungeon(floor: number, config: GameConfig): DungeonDef {
  const t = config.tower;
  const level = t.baseLevel + (floor - 1) * t.levelPerFloor;
  const isBoss = floor % t.bossEvery === 0;

  const enemies: Array<{ heroId: string; level: number }> = [];
  for (let i = 0; i < t.enemyCount; i++) {
    if (isBoss && i === t.enemyCount - 1) {
      enemies.push({ heroId: t.boss, level: level + 2 }); // the boss anchors a boss floor
    } else {
      enemies.push({ heroId: t.pool[(floor + i) % t.pool.length]!, level });
    }
  }

  const goldMin = t.goldBase + floor * t.goldPerFloor;
  return {
    id: `tower-${floor}`,
    name: `Tower · Floor ${floor}${isBoss ? " (Boss)" : ""}`,
    energyCost: t.energyCost,
    enemies,
    loot: {
      goldMin,
      goldMax: Math.round(goldMin * 1.6),
      scrollChance: Math.min(35, 12 + floor), // creeps up with depth
      items: [
        // upgradeq1 (35%) removed 2026-10-04: no screen spends it yet (gear upgrade has no UI)
        // upgradeq2 (18%) removed 2026-10-04: no screen spends it yet (gear upgrade has no UI)
      ],
    },
    rewardXp: t.rewardXp + floor * 4,
    heroXp: t.heroXp + floor * 3,
  };
}
