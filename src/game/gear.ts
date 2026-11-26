/**
 * Gear + runes → NOW: 6 class-restricted slots, each piece rolling 1–5 random
 * substats (by rarity — mirrors hero rarity odds) instead of one fixed mainstat.
 * Pieces drop from dungeon wins (seeded, in `loot.ts`); a piece's `requiredLevel`
 * (the HERO's level, not the player/account level) gates who can equip it, and
 * also scales the substat/weapon-baseDamage value bands — so a low-level mythical
 * is weaker than a high-level epic (grinding still matters).
 *
 * Stat application is pure pre-battle math in `buildPlayerTeam` (`heroes.ts`), so
 * the deterministic engine never sees gear (or class) — it just gets the boosted
 * stat block.
 */

import { Rng } from "../engine/rng";
import type { Stats } from "../types/entities";
import { itemArtFor } from "./itemArt";
import { gearDisplayName, heroDisplayName } from "./displayNames";
import {
  gearFitsClass,
  gearFitsLevel,
  RunError,
  type Account,
  type GameConfig,
  type GearConfig,
  type GearInstance,
  type GearSlot,
  type GearStatKey,
  type HeroClass,
  type HeroInstance,
  type Rarity,
} from "./types";
import { seedFor } from "./seed";

export const GEAR_SLOTS: GearSlot[] = ["weapon", "armor", "boots", "gloves", "helmet", "ring"];
const CLASSES: HeroClass[] = ["mage", "hunter", "warrior", "cleric"];
const RARITY_ORDER: Rarity[] = ["common", "rare", "epic", "legendary", "mythical"];
const STAT_KEYS: GearStatKey[] = ["hp", "atk", "def", "spd", "critRate", "critDmg", "acc", "res"];

/** One rollable (stat, flavor) identity. SPD has no percent flavor (flat-only). */
export interface StatIdentity {
  stat: GearStatKey;
  percent: boolean;
}

/** The fixed 15-combo pool: 8 stats flat + 7 of them also percent (not SPD). */
export const ALL_IDENTITIES: readonly StatIdentity[] = STAT_KEYS.flatMap((stat): StatIdentity[] =>
  stat === "spd" ? [{ stat, percent: false }] : [{ stat, percent: false }, { stat, percent: true }],
);

/**
 * An identity's weight in the substat draw: flat = (100 - pctChance), percent =
 * pctChance, SPD (flat-only) = 100. Percent flavors are the rarer, premium roll
 * (the grind driver); every stat is equally likely overall (flat+pct weights
 * sum to 100 per stat).
 */
export function identityWeight(config: GearConfig, id: StatIdentity): number {
  const pctChance = Math.min(100, Math.max(0, config.pctChance));
  return id.stat === "spd" ? 100 : id.percent ? pctChance : 100 - pctChance;
}

/**
 * `n` DISTINCT identities out of `from`, a WEIGHTED draw without replacement.
 * Zero-weight identities can never roll - they are dropped up front (e.g.
 * pctChance 0 = flat-only items) so the weighted walk always ends on a pick.
 * Consumes the RNG once per pick, in order.
 */
export function drawIdentities(rng: Rng, config: GearConfig, from: readonly StatIdentity[], n: number): StatIdentity[] {
  const pool = from.filter((id) => identityWeight(config, id) > 0);
  const picked: StatIdentity[] = [];
  for (let i = 0; i < Math.min(n, pool.length); i++) {
    const total = pool.reduce((sum, id) => sum + identityWeight(config, id), 0);
    let roll = rng.int(total);
    let idx = 0;
    for (; idx < pool.length - 1; idx++) {
      roll -= identityWeight(config, pool[idx]!);
      if (roll < 0) break;
    }
    picked.push(pool[idx]!);
    pool.splice(idx, 1);
  }
  return picked;
}

/** A piece's power scale from its `requiredLevel`: +`levelScale` a level above 1. */
export function levelMultOf(config: GearConfig, level: number): number {
  return 1 + config.levelScale * Math.max(0, level - 1);
}

/**
 * One value in the band a piece of this rarity and level rolls for a number
 * whose base high is `high`: [high x rarityMult x levelMult x (1 - variance),
 * that high], inclusive. Consumes the RNG once.
 */
export function rollBandValue(rng: Rng, config: GearConfig, rarity: Rarity, level: number, high: number): number {
  const bandHigh = Math.max(1, Math.round(high * config.rarityMult[rarity] * levelMultOf(config, level)));
  const bandLow = Math.round(bandHigh * (1 - config.variance));
  return bandLow + rng.int(Math.max(1, bandHigh - bandLow + 1)); // [low, high] inclusive
}

/** The base high a substat of this identity rolls against on this slot. */
export function substatHigh(config: GearConfig, slot: GearSlot, id: StatIdentity): number {
  const base = config.statBase[id.stat];
  let high = id.percent ? (base.pct ?? base.flat) : base.flat;
  // Percent rolls on a WEAPON get a boosted band — god-roll %-weapons are the
  // top grind target.
  if (id.percent && slot === "weapon") high *= config.weaponPctMult;
  return high;
}

/** A rolled gear piece without an id yet (the id is assigned at grant time). */
export type GearDropSpec = Omit<GearInstance, "id">;

/**
 * Roll one gear piece: rarity (basis-point rates, same pattern as `summon.ts`) →
 * class → slot → N DISTINCT (stat, flavor) substats (no replacement, so an item
 * never repeats an identity) → each substat's value in a rarity- AND
 * `requiredLevel`-scaled band → a weapon also rolls an innate `baseDamage`.
 * Pure — consumes the seeded RNG in this fixed order so a drop is reproducible/
 * auditable for a given seed. `requiredLevel` is a caller-supplied difficulty hint
 * (e.g. the dungeon's enemy level), NOT rolled; the piece requires at least its
 * rarity's `requiredLevelByRarity` on top of it — so item power tracks BOTH rarity
 * and level instead of rarity alone. Last, the piece picks its art (`itemId`) from
 * the item catalog: art of its slot and class whose tier holds its rarity
 * (itemArt.ts) - a legendary or mythical weapon, armor, boots or gloves has its
 * class's one legendary-and-mythical art, a mythical helmet its class's mythical
 * helmet.
 */
export function rollGearPiece(
  rng: Rng,
  config: GearConfig,
  requiredLevel = 1,
  forceSlot?: GearSlot,
  /**
   * The CHAPTER's drop band, when a chapter covers where this dropped
   * (chapters.ts). It bounds the piece's level from both ends: Nelychbo drops
   * in 1..20, the next chapter from 20 up — "gear drops for where you found
   * it". Omitted where no chapter covers the source (the Tower's generated
   * floors, and the regions still outside the chapter table), which keeps
   * those exactly as they were.
   */
  levelBand?: { min: number; max: number },
): GearDropSpec {
  // 1) rarity
  const roll = rng.int(10000); // 0..9999
  let cumulative = 0;
  let rarity: Rarity = "mythical"; // rounding guard (rates should sum to 100)
  for (const r of RARITY_ORDER) {
    cumulative += Math.round((config.dropRates[r] ?? 0) * 100);
    if (roll < cumulative) {
      rarity = r;
      break;
    }
  }
  // 2) class (uniformly random — a drop isn't tied to who killed the dungeon)
  const cls = CLASSES[rng.int(CLASSES.length)]!;

  // 3) slot — random for every rarity (a mythical was always a helmet until
  // 2026-10-12), but a caller (e.g. the dev "grant N per slot" test-gear route)
  // can force a specific one so every slot type is covered.
  const slot: GearSlot = forceSlot ?? GEAR_SLOTS[rng.int(GEAR_SLOTS.length)]!;
  // The band is applied BEFORE the value bands below, not to the finished
  // piece: `level` scales every substat and the weapon's base damage, so a
  // level corrected afterwards would leave a piece whose numbers belong to a
  // level it does not have.
  const wanted = Math.max(requiredLevel, config.requiredLevelByRarity[rarity] ?? 1);
  const level = levelBand
    ? Math.min(Math.max(wanted, levelBand.min), levelBand.max)
    : wanted;

  // 4) N distinct substats — a WEIGHTED draw without replacement
  // (drawIdentities), each valued in its rarity- and level-scaled band
  // (rollBandValue). The RNG is consumed in exactly the order it always was.
  const count = Math.min(config.slotCountByRarity[rarity] ?? 1, ALL_IDENTITIES.length);
  const picked = drawIdentities(rng, config, ALL_IDENTITIES, count);
  const substats = picked.map((id) => ({
    stat: id.stat, percent: id.percent, value: rollBandValue(rng, config, rarity, level, substatHigh(config, slot, id)),
  }));

  // 5) weapon-only innate base damage (same rarity/level scaling, rolled last)
  const baseDamage = slot === "weapon" ? rollBandValue(rng, config, rarity, level, config.weaponBaseDamage[rarity]) : undefined;

  // 6) art, rolled last so every draw above keeps its place in the sequence
  const art = itemArtFor(slot, cls, rarity);
  if (art.length === 0) throw new Error(`item catalog has no ${rarity} ${slot} for ${cls}`);
  const itemId = art[rng.int(art.length)]!.id;

  return {
    slot,
    rarity,
    class: cls,
    requiredLevel: level,
    itemId,
    substats,
    ...(baseDamage !== undefined ? { baseDamage } : {}),
  };
}

/**
 * Assign a unique id, roll the piece's price and push it onto the account.
 * Returns the instance.
 *
 * The price is rolled HERE, not in `rollGearPiece`, and from its own seed (the
 * account and the new id), so it never draws from the drop's RNG: every loot
 * roll keeps its place in the seeded sequence.
 */
export function grantGear(account: Account, spec: GearDropSpec, config: GameConfig): GearInstance {
  const id = `g-${account.gearCounter}`;
  const gear: GearInstance = {
    id,
    ...spec,
    price: rollItemPrice(spec.rarity, spec.requiredLevel, config, new Rng(priceSeed(config, account.id, id))),
  };
  account.gearCounter += 1;
  account.gear.push(gear);
  return gear;
}

const priceSeed = (config: GameConfig, accountId: string, gearId: string): string =>
  seedFor(config.seedSalt, accountId, "gearprice", gearId);

/**
 * The Gold range a piece of this rarity and required level is worth: the Gold
 * a win pays in its level band's dungeons, times the rarity's multiplier.
 */
export function itemPriceRange(rarity: Rarity, requiredLevel: number, config: GameConfig): { min: number; max: number } {
  const { bands, rarityMult } = config.gear.price;
  let band = bands[0]!;
  for (const b of bands) if (b.fromLevel <= requiredLevel) band = b;
  let goldMin = Infinity;
  let goldMax = -Infinity;
  for (const id of band.dungeons) {
    const dungeon = config.dungeons[id];
    if (!dungeon) throw new Error(`gear.price band from level ${band.fromLevel} names unknown dungeon ${id}`);
    goldMin = Math.min(goldMin, dungeon.loot.goldMin);
    goldMax = Math.max(goldMax, dungeon.loot.goldMax);
  }
  const mult = rarityMult[rarity];
  return { min: goldMin * mult, max: goldMax * mult };
}

/** One value inside `itemPriceRange`, a whole multiple of `gear.price.roundTo`. */
export function rollItemPrice(rarity: Rarity, requiredLevel: number, config: GameConfig, rng: Rng): number {
  const step = config.gear.price.roundTo;
  const { min, max } = itemPriceRange(rarity, requiredLevel, config);
  const lo = Math.ceil(min / step) * step;
  const hi = Math.max(lo, Math.floor(max / step) * step);
  return lo + rng.int((hi - lo) / step + 1) * step;
}

/**
 * What a piece is worth: the price it was granted with, or — for a piece saved
 * before prices existed — the value `grantGear` would have rolled for it, from
 * the same seed, so it is stable across queries.
 */
export function itemPrice(gear: GearInstance, account: Account, config: GameConfig): number {
  return gear.price ?? rollItemPrice(gear.rarity, gear.requiredLevel, config, new Rng(priceSeed(config, account.id, gear.id)));
}

/** Resolve the gear instances a hero has equipped (skips any dangling ids). */
export function equippedGearOf(instance: HeroInstance, account: Account): GearInstance[] {
  const eq = instance.equipped ?? {};
  const out: GearInstance[] = [];
  for (const slot of GEAR_SLOTS) {
    const id = eq[slot];
    if (!id) continue;
    const g = account.gear.find((x) => x.id === id);
    if (g) out.push(g);
  }
  return out;
}

const ZERO_STATS: Record<GearStatKey, number> = {
  hp: 0, atk: 0, def: 0, spd: 0, critRate: 0, critDmg: 0, acc: 0, res: 0,
};
/** HP/ATK/DEF/SPD floor at 1 (a 0-value core stat is a broken unit); the percent-
 * style stats legitimately start at 0 for many heroes, so they floor at 0. */
const CORE_STATS = new Set<GearStatKey>(["hp", "atk", "def", "spd"]);

/**
 * What `level` enhancement levels add to one number on a piece: `pct` percent
 * of it a level, rounded UP, so every level of a positive number adds at least
 * 1 - a small flat roll (SPD 3) would otherwise gain nothing from a paid +1.
 * Integers only, so the server and every reader of its numbers agree exactly.
 */
export function enhanceBonus(value: number, pct: number, level: number): number {
  if (level <= 0 || value <= 0 || pct <= 0) return 0;
  return Math.floor((value * pct * level + 99) / 100);
}

/**
 * The numbers a piece CARRIES at its enhancement level: every substat and the
 * weapon's base damage, each plus `enhanceBonus` at its slot's percentage
 * (`gear.upgrade.enhance.bonusPctBySlot`). The stored piece keeps the numbers
 * it rolled; this is the one place the enhancement is added, and everything
 * that reads a piece's power - `applyGear` in battle, the account view the
 * client draws, the Upgrade building's quotes - reads it from here. A copy:
 * the piece passed in is never changed.
 */
export function enhancedGear<T extends GearInstance>(gear: T, config: GearConfig, level = gear.level ?? 0): T {
  if (level <= 0) return gear;
  const pct = config.upgrade.enhance.bonusPctBySlot[gear.slot] ?? 0;
  return {
    ...gear,
    substats: gear.substats.map((s) => ({ ...s, value: s.value + enhanceBonus(s.value, pct, level) })),
    ...(gear.baseDamage !== undefined ? { baseDamage: gear.baseDamage + enhanceBonus(gear.baseDamage, pct, level) } : {}),
  };
}

/**
 * Apply a hero's equipped gear onto a base stat block: flats add directly,
 * percents scale the base, across ALL 8 stats (not just atk/def/hp). A weapon's
 * `baseDamage` folds into flat ATK. Every piece counts at its enhancement level
 * (`enhancedGear`). Integer + floored (deterministic).
 */
export function applyGear(base: Stats, instance: HeroInstance, account: Account, config: GearConfig): Stats {
  const pieces = equippedGearOf(instance, account).map((g) => enhancedGear(g, config));
  if (pieces.length === 0) return base;
  const flat: Record<GearStatKey, number> = { ...ZERO_STATS };
  const pct: Record<GearStatKey, number> = { ...ZERO_STATS };
  for (const g of pieces) {
    for (const s of g.substats) {
      if (s.percent) pct[s.stat] += s.value;
      else flat[s.stat] += s.value;
    }
    if (g.baseDamage) flat.atk += g.baseDamage;
  }
  const bump = (stat: GearStatKey, v: number): number =>
    Math.max(CORE_STATS.has(stat) ? 1 : 0, Math.floor(v + flat[stat] + (v * pct[stat]) / 100));
  return {
    hp: bump("hp", base.hp), atk: bump("atk", base.atk), def: bump("def", base.def), spd: bump("spd", base.spd),
    critRate: bump("critRate", base.critRate), critDmg: bump("critDmg", base.critDmg),
    acc: bump("acc", base.acc), res: bump("res", base.res),
  };
}

/**
 * Equip a piece onto its hero slot (the slot is fixed by the piece). Validates
 * ownership of both hero + gear, that its CLASS matches the hero's, and that
 * the hero's level meets its `requiredLevel`. Replaces whatever was in that
 * slot.
 *
 * A piece another hero is wearing MOVES: it comes off that hero and goes on
 * this one, as a rune does in the genre's classic games. It used to be refused
 * (GEAR_EQUIPPED_ELSEWHERE) while the selector listed it and Equip stayed
 * lit, so the player got "Could not equip this item" with nothing to tell
 * them why (2026-10-12: Flena and a Bloodband Embersna had on). Taking it off
 * the other hero is exactly what `unequipGear` already allows at any time.
 */
export function equipGear(account: Account, instanceId: string, gearId: string, config: GameConfig): void {
  const hero = account.heroes.find((h) => h.instanceId === instanceId);
  if (!hero) throw new RunError("UNOWNED_HERO", `account does not own hero ${instanceId}`);
  const gear = account.gear.find((g) => g.id === gearId);
  if (!gear) throw new RunError("GEAR_NOT_FOUND", `no gear ${gearId}`);

  const heroClass = config.heroes[hero.heroId]?.class;
  if (!gearFitsClass(gear.slot, gear.class, heroClass)) {
    throw new RunError(
      "GEAR_WRONG_CLASS",
      `${gearDisplayName(gear)} is for ${gear.class}; ${heroDisplayName(config.heroes, hero.heroId)} is ${heroClass ?? "classless"}`,
    );
  }
  if (!gearFitsLevel(gear.requiredLevel, hero.level)) {
    throw new RunError(
      "GEAR_LEVEL_TOO_LOW",
      `${gearDisplayName(gear)} requires hero level ${gear.requiredLevel} (have ${hero.level})`,
    );
  }
  for (const h of account.heroes) {
    if (h === hero || !h.equipped) continue;
    for (const [slot, id] of Object.entries(h.equipped)) {
      if (id === gearId) delete h.equipped[slot as GearSlot];
    }
  }
  hero.equipped = { ...(hero.equipped ?? {}), [gear.slot]: gearId };
}

/** Clear a hero's slot (no-op if empty). */
export function unequipGear(account: Account, instanceId: string, slot: GearSlot): void {
  const hero = account.heroes.find((h) => h.instanceId === instanceId);
  if (!hero) throw new RunError("UNOWNED_HERO", `account does not own hero ${instanceId}`);
  if (hero.equipped) delete hero.equipped[slot];
}

/**
 * The Gold a piece sells for: `gear.price.sellPct` of what it is worth
 * (`itemPrice`). Fixed per piece, so re-opening the sell confirmation always
 * shows the same number; enhancement does not change it.
 */
export function sellPrice(gear: GearInstance, account: Account, config: GameConfig): number {
  return Math.max(1, Math.round(itemPrice(gear, account, config) * config.gear.price.sellPct));
}

/**
 * Sell a gear piece for Gold: removes it from the account's inventory,
 * credits the (deterministic, per-piece) price. Guards: must be owned, and
 * must NOT be currently equipped on ANY hero (unequip first) — mirrors
 * fusion's and the rarity upgrade's guard, same reasoning: a worn piece
 * shouldn't silently vanish out from under a fielded hero.
 */
export function sellGear(account: Account, gearId: string, config: GameConfig): number {
  const gear = account.gear.find((g) => g.id === gearId);
  if (!gear) throw new RunError("GEAR_NOT_FOUND", `no gear ${gearId}`);
  for (const h of account.heroes) {
    if (h.equipped && Object.values(h.equipped).includes(gearId)) {
      throw new RunError("GEAR_EQUIPPED", `${gearDisplayName(gear)} is equipped — unequip it before selling`);
    }
  }
  const price = sellPrice(gear, account, config);
  account.gear.splice(account.gear.indexOf(gear), 1);
  account.gold += price;
  return price;
}
