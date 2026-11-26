/**
 * What every item that is NOT a piece of gear is, and what it is for: the one
 * table the shared item panel (ItemInfo.svelte) reads for its non-gear variant
 * — summon scrolls, currencies, shop goods, materials.
 *
 * Keyed by the ids the game itself uses for these things:
 *   - the reward / grant fields (`gold`, `energy`, `scrolls`) that
 *     dungeon loot, quests, level-ups, guild wars and the tutorial hand out
 *     (src/game/config.ts, src/game/types.ts),
 *   - the account's inventory fields (`scrolls`, `premiumScrolls`),
 *   - the shop catalog's item ids (`energyRefill`, `premiumScroll`,
 *     `autoplayUnlock`, src/game/goodsShop.ts),
 *   - the Daily Shop's price currency (`gold`),
 *   - the material ids in `inventory.items` (`upgradeq1`, `upgradeq2`: iron
 *     and Rekin metal, the Upgrade building's materials in
 *     `config.gear.upgrade.materials`).
 *
 * Every sentence says what the code does with the item today; where the game
 * does nothing with it yet, it says so. `itemDescriptions.test.ts` (web) and
 * `tests/itemDescriptions.test.ts` (root) fail on an id the game can grant or
 * sell that has no row here.
 */
import { MATERIAL_ICONS } from "./itemIcons";
import { uiPicture } from "./sheetFormat";

export interface ItemDescription {
  /** The name the panel shows. */
  name: string;
  /** The small label beside the name (what kind of thing this is). */
  kind: string;
  /** The icon the panel shows when the caller does not pass its own. */
  icon: string;
  /** One or two short sentences: what it is and what it is for. */
  text: string;
}

export const ITEM_DESCRIPTIONS = {
  scrolls: {
    name: "Basic Scroll",
    kind: "Summon Scroll",
    icon: "/summon/scroll-basic.png?v=2",
    text: "Use it at the Summon Platform to summon a hero. Found in dungeons and given by quests and level-ups.",
  },
  premiumScrolls: {
    name: "Premium Scroll",
    kind: "Summon Scroll",
    icon: uiPicture("/summon/scroll-premium.png"),
    // The Basic Scroll's sentence, told grander (the developer, 2026-10-11):
    // the odds are the premium table's (config.summon), rarer tiers higher.
    text: "Use it at the Summon Platform and your call rings out further than a Basic Scroll's: the rarer heroes are more likely to answer it.",
  },
  gold: {
    name: "Gold",
    kind: "Currency",
    icon: "/hud/gold.png",
    text: "Earned from battles, quests, level-ups, ranked Arena wins and guild wars. Spent on spells, gear upgrades, guilds and everything in the Shop.",
  },
  energy: {
    name: "Energy",
    kind: "Resource",
    icon: "/hud/energy.png",
    text: "Every dungeon, Tower floor and arena battle costs energy. It refills over time, up to your cap.",
  },
  energyRefill: {
    name: "Energy Refill",
    kind: "Shop",
    icon: "/hud/energy.png",
    text: "Adds energy at once, paid in Gold. Each refill costs more than the last one bought that day, up to a daily limit.",
  },
  autoplayUnlock: {
    name: "Auto-play",
    kind: "Unlock",
    icon: "/shop/autoplay.png?v=2",
    text: "Your team fights on its own, turn after turn. Unlocked permanently: bought once, with Gold.",
  },
  // The Upgrade building's two materials (config.gear.upgrade.materials):
  // the ids are the old enhancement's, the names the developer's (2026-10-09;
  // "Rekin metal" is a working name).
  upgradeq1: {
    name: "Iron",
    kind: "Material",
    icon: MATERIAL_ICONS.upgradeq1!,
    text: "A common metal for upgrading gear at the Upgrade building. Found in dungeons from Nelychbo's Paths onward.",
  },
  upgradeq2: {
    name: "Rekin Metal",
    kind: "Material",
    icon: MATERIAL_ICONS.upgradeq2!,
    text: "A rare metal for the higher gear upgrades and rarity changes at the Upgrade building. Found where Iron is.",
  },
} as const satisfies Record<string, ItemDescription>;

export type ItemDescriptionId = keyof typeof ITEM_DESCRIPTIONS;

/**
 * Other names the game uses for the SAME thing: the shop sells `premiumScroll`
 * (one premium scroll per buy) into the inventory's `premiumScrolls`.
 */
const ALIASES: Record<string, ItemDescriptionId> = {
  premiumScroll: "premiumScrolls",
};

/** The row for an item id, or null for an id the table does not know. */
export function describeItem(id: string): ItemDescription | null {
  const key = (ALIASES[id] ?? id) as ItemDescriptionId;
  return Object.prototype.hasOwnProperty.call(ITEM_DESCRIPTIONS, key) ? ITEM_DESCRIPTIONS[key] : null;
}
