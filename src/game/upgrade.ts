/**
 * THE UPGRADE BUILDING - gear upgrading, the recurring Gold + material sink
 * of the economy (the designer's design, 2026-10-09).
 *
 * Two actions, on one piece at a time:
 *   - ENHANCE: +1 .. +`enhance.maxLevel`. Each level adds `bonusPctBySlot` of
 *     every number on the piece (a weapon's base damage +10% a level). The
 *     roll can fail: the piece is KEPT at its level and the cost is spent.
 *   - RARITY: a chance at the next rarity. The roll can fail: the piece is
 *     DESTROYED, and the cost is spent with it.
 *
 * Everything that decides an outcome is here, on the server:
 *   - the chance and the cost come from `config.gear.upgrade`, never from the
 *     request - a request names a piece and nothing else;
 *   - the roll is seeded (`seedFor`: the server's salt, the account, and the
 *     account's own monotonic `upgradeCounter`), never `Math.random()`, so a
 *     roll is reproducible and auditable from (salt, account, counter), and
 *     the counter moves on every roll so a failed one is never re-rolled by
 *     asking again;
 *   - the numbers a level adds are DERIVED from the piece's own rolled numbers
 *     (`enhancedGear`, gear.ts), so a client can neither choose them nor carry
 *     an inflated copy - the account view sends the server's result.
 * Every check runs before anything is spent, so a refused request leaves the
 * account exactly as it was. Idempotency per request id is the service's
 * (`GameService.applyOnce`), the same as a summon's.
 */

import { Rng } from "../engine/rng";
import {
  ALL_IDENTITIES,
  drawIdentities,
  enhancedGear,
  itemPrice,
  levelMultOf,
  rollBandValue,
  substatHigh,
} from "./gear";
import { artFitsRarity, itemArtFor } from "./itemArt";
import { ITEM_CATALOG } from "./itemCatalog";
import { gearDisplayName } from "./displayNames";
import { seedFor } from "./seed";
import { RunError, type Account, type GameConfig, type GearInstance, type Rarity } from "./types";

/** The rarity a successful rarity roll reaches, or null at the top. */
const NEXT_RARITY: Record<Rarity, Rarity | null> = {
  common: "rare", rare: "epic", epic: "legendary", legendary: "mythical", mythical: null,
};

/** What one attempt costs. `iron` / `rekin` are counts of the two material items. */
export interface UpgradeCost {
  gold: number;
  iron: number;
  rekin: number;
}

/** A piece's numbers as the client shows them: AT its enhancement level. */
export interface GearNumbers {
  requiredLevel: number;
  substats: GearInstance["substats"];
  baseDamage?: number;
}

export interface EnhanceQuote {
  gearId: string;
  level: number;
  maxLevel: number;
  /** The level a success reaches; null when the piece is already at the top. */
  nextLevel: number | null;
  chancePct: number | null;
  cost: UpgradeCost | null;
  /** The piece's numbers now, and at `nextLevel` (null at the top). */
  current: GearNumbers;
  next: GearNumbers | null;
  /** What a FAILED roll does to the piece. */
  onFail: "kept";
}

export interface RarityQuote {
  gearId: string;
  from: Rarity;
  /** The rarity a success reaches; null when there is none (a mythical piece). */
  to: Rarity | null;
  chancePct: number | null;
  cost: UpgradeCost | null;
  /** Why the attempt is refused even with the cost in hand, or null. */
  blocked: "max-rarity" | "equipped" | null;
  current: GearNumbers;
  /**
   * The piece at `to`: its existing substats scaled to the new rarity (and the
   * level floor that rarity carries), at its enhancement level. The substats a
   * success ADDS are rolled by the success itself, so only their count is known.
   */
  next: (GearNumbers & { newSubstats: number }) | null;
  onFail: "destroyed";
}

export interface UpgradeResult {
  kind: "enhance" | "rarity";
  gearId: string;
  success: boolean;
  /** Only a failed RARITY roll destroys the piece. */
  destroyed: boolean;
  chancePct: number;
  cost: UpgradeCost;
  /** Level and rarity before and after the roll (after = before on a failure). */
  before: { level: number; rarity: Rarity };
  after: { level: number; rarity: Rarity } | null;
  /** The piece after the roll, at its enhancement level; null when destroyed. */
  gear: GearInstance | null;
  /** The account's `upgradeCounter` this roll was seeded from: with the salt
   *  and the account id, everything needed to reproduce it. */
  roll: number;
}

/** The building's own unlock, by the ACCOUNT's level - never a hero's. */
export function requireUpgradeUnlocked(account: { playerLevel: number }, config: GameConfig): void {
  const need = config.gear.upgrade.unlockLevel;
  if (account.playerLevel < need) {
    throw new RunError(
      "UPGRADE_LOCKED",
      `the upgrade building unlocks at player level ${need} (you are ${account.playerLevel})`,
    );
  }
}

function numbersOf(gear: GearInstance, config: GameConfig, level = gear.level ?? 0): GearNumbers {
  const e = enhancedGear(gear, config.gear, level);
  return {
    requiredLevel: e.requiredLevel,
    substats: e.substats.map((s) => ({ ...s })),
    ...(e.baseDamage !== undefined ? { baseDamage: e.baseDamage } : {}),
  };
}

/** A detached copy of the piece at its enhancement level, for a result. */
function viewOf(gear: GearInstance, config: GameConfig): GearInstance {
  return enhancedGear({ ...gear, substats: gear.substats.map((s) => ({ ...s })) }, config.gear);
}

function ownedGear(account: Account, gearId: string): GearInstance {
  const gear = account.gear.find((g) => g.id === gearId);
  if (!gear) throw new RunError("GEAR_NOT_FOUND", `no gear ${gearId}`);
  return gear;
}

function isEquipped(account: Account, gearId: string): boolean {
  return account.heroes.some((h) => h.equipped && Object.values(h.equipped).includes(gearId));
}

/** The cost of the attempt at `level + 1` for this piece, or null at the top. */
export function enhanceCost(gear: GearInstance, config: GameConfig): (UpgradeCost & { chancePct: number }) | null {
  const e = config.gear.upgrade.enhance;
  const level = gear.level ?? 0;
  if (level >= e.maxLevel) return null;
  const step = e.steps[level];
  if (!step) throw new Error(`gear.upgrade.enhance.steps has no row for +${level + 1}`);
  return {
    chancePct: step.chancePct,
    gold: Math.round(step.gold * (e.goldRarityMult[gear.rarity] ?? 1)),
    iron: step.iron,
    rekin: step.rekin,
  };
}

/**
 * The rarity this piece can try for, or null (a mythical piece). Every slot
 * can be raised to mythical (the designer, 2026-10-12); a success that takes
 * the piece past what its art is drawn for changes its art (`upgradeRarity`).
 */
export function nextRarityOf(gear: GearInstance): Rarity | null {
  return NEXT_RARITY[gear.rarity];
}

/** The cost of the attempt at the next rarity, or null when there is none. */
export function rarityCost(gear: GearInstance, config: GameConfig): (UpgradeCost & { chancePct: number }) | null {
  if (!nextRarityOf(gear)) return null;
  const row = config.gear.upgrade.rarity[gear.rarity];
  if (!row) return null;
  return { chancePct: row.chancePct, gold: row.gold, iron: row.iron, rekin: row.rekin };
}

/**
 * The piece's existing numbers at the next rarity: each one scaled by the
 * ratio of the band it would roll in now to the band it rolls in at `to` (the
 * rarity multiplier, and the level multiplier of the rarity's level floor),
 * at least +1. Pure: no RNG, so the quote shows exactly what a success keeps.
 */
function scaledToRarity(gear: GearInstance, to: Rarity, config: GameConfig): GearInstance {
  const g = config.gear;
  const level = Math.max(gear.requiredLevel, g.requiredLevelByRarity[to] ?? 1);
  const scale = (g.rarityMult[to] * levelMultOf(g, level)) / (g.rarityMult[gear.rarity] * levelMultOf(g, gear.requiredLevel));
  const grow = (v: number, k: number) => Math.max(v + 1, Math.round(v * k));
  return {
    ...gear,
    rarity: to,
    requiredLevel: level,
    substats: gear.substats.map((s) => ({ ...s, value: grow(s.value, scale) })),
    ...(gear.baseDamage !== undefined
      ? { baseDamage: grow(gear.baseDamage, scale * (g.weaponBaseDamage[to] / g.weaponBaseDamage[gear.rarity])) }
      : {}),
  };
}

export function quoteEnhance(account: Account, gearId: string, config: GameConfig): EnhanceQuote {
  const gear = ownedGear(account, gearId);
  const level = gear.level ?? 0;
  const c = enhanceCost(gear, config);
  return {
    gearId,
    level,
    maxLevel: config.gear.upgrade.enhance.maxLevel,
    nextLevel: c ? level + 1 : null,
    chancePct: c ? c.chancePct : null,
    cost: c ? { gold: c.gold, iron: c.iron, rekin: c.rekin } : null,
    current: numbersOf(gear, config),
    next: c ? numbersOf(gear, config, level + 1) : null,
    onFail: "kept",
  };
}

export function quoteRarity(account: Account, gearId: string, config: GameConfig): RarityQuote {
  const gear = ownedGear(account, gearId);
  const to = nextRarityOf(gear);
  const c = rarityCost(gear, config);
  const blocked = !to || !c ? "max-rarity" : isEquipped(account, gearId) ? "equipped" : null;
  const scaled = to ? scaledToRarity(gear, to, config) : null;
  return {
    gearId,
    from: gear.rarity,
    to,
    chancePct: c ? c.chancePct : null,
    cost: c ? { gold: c.gold, iron: c.iron, rekin: c.rekin } : null,
    blocked,
    current: numbersOf(gear, config),
    next: scaled && to
      ? {
        ...numbersOf(scaled, config),
        newSubstats: Math.max(0, (config.gear.slotCountByRarity[to] ?? 0) - gear.substats.length),
      }
      : null,
    onFail: "destroyed",
  };
}

/** Refuse a shortfall BEFORE anything is spent. */
function requireCost(account: Account, cost: UpgradeCost, config: GameConfig): void {
  const { iron, rekin } = config.gear.upgrade.materials;
  if (account.gold < cost.gold) throw new RunError("NOT_ENOUGH_GOLD", `this costs ${cost.gold} gold`);
  if ((account.inventory.items[iron] ?? 0) < cost.iron || (account.inventory.items[rekin] ?? 0) < cost.rekin) {
    throw new RunError("NOT_ENOUGH_MATERIALS", `this needs ${cost.iron} iron and ${cost.rekin} Rekin metal`);
  }
}

function spend(account: Account, cost: UpgradeCost, config: GameConfig): void {
  const { iron, rekin } = config.gear.upgrade.materials;
  account.gold -= cost.gold;
  account.inventory.items[iron] = (account.inventory.items[iron] ?? 0) - cost.iron;
  account.inventory.items[rekin] = (account.inventory.items[rekin] ?? 0) - cost.rekin;
}

/** The next roll's RNG, and the counter it came from; the counter moves on. */
function nextRoll(account: Account, config: GameConfig): { rng: Rng; roll: number } {
  const roll = account.upgradeCounter ?? 0;
  account.upgradeCounter = roll + 1;
  return { rng: new Rng(seedFor(config.seedSalt, account.id, "gearupgrade", roll)), roll };
}

/**
 * ENHANCE one level. Spends the cost, then rolls `chancePct`: a success raises
 * `level` by one; a failure leaves the piece exactly as it was. An equipped
 * piece may be enhanced - it never leaves its hero either way.
 */
export function enhanceGear(account: Account, gearId: string, config: GameConfig): UpgradeResult {
  const gear = ownedGear(account, gearId);
  const level = gear.level ?? 0;
  const c = enhanceCost(gear, config);
  if (!c) throw new RunError("GEAR_MAX_LEVEL", `${gearDisplayName(gear)} is already +${level} (max)`);
  const cost = { gold: c.gold, iron: c.iron, rekin: c.rekin };
  requireCost(account, cost, config);

  spend(account, cost, config);
  const { rng, roll } = nextRoll(account, config);
  const success = rng.chance(c.chancePct);
  if (success) gear.level = level + 1;
  return {
    kind: "enhance",
    gearId,
    success,
    destroyed: false,
    chancePct: c.chancePct,
    cost,
    before: { level, rarity: gear.rarity },
    after: { level: gear.level ?? 0, rarity: gear.rarity },
    gear: viewOf(gear, config),
    roll,
  };
}

/**
 * Try for the NEXT RARITY. The piece must be unequipped: a failure destroys
 * it, and a worn piece never vanishes from under a hero (the rule sellGear
 * already keeps). Spends the cost, then rolls `chancePct`:
 *   - success: the piece becomes the next rarity - its numbers scaled to it
 *     (`scaledToRarity`), its level raised to that rarity's floor, the
 *     substats it now lacks rolled in that rarity's band, and new art when
 *     its own is not drawn for the new rarity (itemArt.ts): epic -> legendary
 *     moves a weapon, armor, boots or gloves onto its class's one
 *     legendary-and-mythical art, legendary -> mythical a helmet onto its
 *     class's mythical helmet; art that fits is kept. Its enhancement level stays,
 *     and so does its price: the price was fixed when it was granted, so a
 *     rarity roll can never turn into Gold (sink >= source);
 *   - failure: the piece is removed from the account.
 */
export function upgradeRarity(account: Account, gearId: string, config: GameConfig): UpgradeResult {
  const gear = ownedGear(account, gearId);
  const to = nextRarityOf(gear);
  const c = rarityCost(gear, config);
  if (!to || !c) throw new RunError("UPGRADE_MAX_RARITY", `${gearDisplayName(gear)} cannot go above ${gear.rarity}`);
  if (isEquipped(account, gearId)) {
    throw new RunError("GEAR_EQUIPPED", `${gearDisplayName(gear)} is equipped - unequip it before trying for a higher rarity`);
  }
  const cost = { gold: c.gold, iron: c.iron, rekin: c.rekin };
  requireCost(account, cost, config);

  spend(account, cost, config);
  const { rng, roll } = nextRoll(account, config);
  const level = gear.level ?? 0;
  const before = { level, rarity: gear.rarity };
  const success = rng.chance(c.chancePct);
  if (!success) {
    account.gear.splice(account.gear.indexOf(gear), 1);
    return {
      kind: "rarity", gearId, success, destroyed: true, chancePct: c.chancePct, cost,
      before, after: null, gear: null, roll,
    };
  }

  // The price first, while the piece is still what it was granted as: a piece
  // saved before prices existed derives it from its rarity, which is about to change.
  const price = itemPrice(gear, account, config);
  const scaled = scaledToRarity(gear, to, config);
  const have = scaled.substats.map((s) => `${s.stat}:${s.percent}`);
  const missing = Math.max(0, (config.gear.slotCountByRarity[to] ?? 0) - scaled.substats.length);
  const fresh = drawIdentities(rng, config.gear, ALL_IDENTITIES.filter((id) => !have.includes(`${id.stat}:${id.percent}`)), missing);
  const added = fresh.map((id) => ({
    stat: id.stat, percent: id.percent,
    value: rollBandValue(rng, config.gear, to, scaled.requiredLevel, substatHigh(config.gear, gear.slot, id)),
  }));
  let itemId = gear.itemId;
  // Art is drawn for a range of rarities (itemArt.ts): a piece whose art does
  // not reach the new rarity takes art of its slot and class that does - an
  // epic weapon's art is never seen on a legendary one. Keeping the old art was
  // the other choice; it would break that rule for every upgraded piece.
  const current = ITEM_CATALOG.find((a) => a.id === gear.itemId);
  if (!current || !artFitsRarity(current, to)) {
    const art = itemArtFor(gear.slot, gear.class, to);
    if (art.length === 0) throw new Error(`item catalog has no ${to} ${gear.slot} for ${gear.class}`);
    itemId = art[rng.int(art.length)]!.id;
  }
  gear.rarity = to;
  gear.requiredLevel = scaled.requiredLevel;
  gear.substats = [...scaled.substats, ...added];
  if (scaled.baseDamage !== undefined) gear.baseDamage = scaled.baseDamage;
  gear.itemId = itemId;
  gear.price = price;
  return {
    kind: "rarity", gearId, success, destroyed: false, chancePct: c.chancePct, cost,
    before, after: { level, rarity: to }, gear: viewOf(gear, config), roll,
  };
}
