/**
 * Loot rolls — server-side, seeded, deterministic and auditable (same seed =>
 * same drops). Consumes the RNG in a fixed order (gold, scroll, then each item
 * in table order) so the drop log is stable for a given seed.
 */

import { Rng } from "../engine/rng";
import { rollGearPiece, type GearDropSpec } from "./gear";
import type { DropLogEntry, GearConfig, LootTable, Rewards } from "./types";

export interface LootRoll {
  rewards: Rewards;
  log: DropLogEntry[];
  /** The rolled gear pieces (ids assigned + granted by the caller), in order; empty when none dropped. */
  gearDrops: GearDropSpec[];
}

/**
 * Where a win drops gear (DungeonDef): a location with a level of its own
 * drops by `gear.locationDrops`; "none" drops nothing (1-1); omitted, the old
 * single `gear.dropChance` roll.
 */
export type LocationDrop = { level: number; exact: boolean } | "none";

/**
 * The levels a location's pieces drop at, before the rarity is rolled: a count
 * 0..maxPieces, then each piece's level. Pure and seeded; exported so a test
 * can read the rule without re-deriving it.
 */
export function rollLocationLevels(rng: Rng, gear: GearConfig, drop: { level: number; exact: boolean }): number[] {
  const { maxPieces, below } = gear.locationDrops;
  const count = rng.int(maxPieces + 1);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const under = drop.exact ? 0 : below.min + rng.int(below.max - below.min + 1);
    out.push(Math.max(1, drop.level - under));
  }
  return out;
}

/**
 * Roll a dungeon's loot table with a seeded RNG. `rewardXp` is added flat. When
 * `gearConfig` is given, a gear piece may also drop (rolled last, fixed RNG order).
 * `requiredLevel` (a difficulty hint — e.g. the dungeon's enemy level) sets the
 * dropped item's hero-level gate + power scaling; defaults to 1 when omitted.
 */
export function rollLoot(
  table: LootTable,
  rewardXp: number,
  seed: string,
  gearConfig?: GearConfig,
  requiredLevel = 1,
  /** The chapter's drop band, when one covers this dungeon (see rollGearPiece). */
  levelBand?: { min: number; max: number },
  /** A location's own drop rule (LocationDrop); omitted, the single dropChance roll. */
  location?: LocationDrop,
): LootRoll {
  const rng = new Rng(seed);
  const log: DropLogEntry[] = [];
  const items: Record<string, number> = {};

  // 1) Gold — inclusive range [goldMin, goldMax].
  const span = Math.max(0, table.goldMax - table.goldMin);
  const gold = table.goldMin + rng.int(span + 1);
  log.push({ kind: "gold", amount: gold });

  // 2) Scroll — single independent roll.
  let scrolls = 0;
  if (rng.chance(table.scrollChance)) {
    scrolls = 1;
    log.push({ kind: "scroll", amount: 1 });
  }

  // 3) Items — independent roll per entry, in table order.
  for (const drop of table.items) {
    if (rng.chance(drop.chance)) {
      items[drop.itemId] = (items[drop.itemId] ?? 0) + 1;
      log.push({ kind: "item", itemId: drop.itemId, amount: 1 });
    }
  }

  // 4) Gear — last (the caller assigns ids + grants them).
  const gearDrops: GearDropSpec[] = [];
  if (!gearConfig || location === "none") {
    // no gear config, or a location that drops no gear (1-1)
  } else if (location) {
    // A location's pieces drop at exactly the level rolled for them: the
    // rarity's level floor does not lift them (a band of one level), only the
    // chapter's band bounds them.
    for (const wanted of rollLocationLevels(rng, gearConfig, location)) {
      const lv = levelBand ? Math.min(Math.max(wanted, levelBand.min), levelBand.max) : wanted;
      gearDrops.push(rollGearPiece(rng, gearConfig, lv, undefined, { min: lv, max: lv }));
    }
  } else if (rng.chance(gearConfig.dropChance)) {
    gearDrops.push(rollGearPiece(rng, gearConfig, requiredLevel, undefined, levelBand));
  }

  return {
    rewards: { gold, xp: rewardXp, scrolls, items, gear: [] },
    log,
    gearDrops,
  };
}
