/**
 * Which of the designer's item art a gear piece may be drawn with.
 *
 * Every art has a `tier`, the rarities it is drawn for (the designer,
 * 2026-10-12; itemCatalog.ts). In the weapon, armor, boots and gloves slots a
 * class has exactly one art that is ONLY ever legendary or mythical, and the
 * rest of its art is only ever common to epic: a legendary piece never shows
 * common-to-epic art, and the other way round. Helmets are as they were (since
 * 2026-09-15): one mythical helmet per class that only a mythical helmet uses,
 * and every other helmet common to legendary. A ring is drawn for any rarity.
 *
 * Any slot can be mythical - a drop (gear.ts) as well as the Upgrade
 * building's rarity roll - and takes art its tier allows; a piece whose rarity
 * changes takes new art when its own no longer fits (upgrade.ts). The catalog
 * guarantees art for every (slot, class, rarity) - `item-catalog.test.ts`
 * holds it to that.
 */
import { ITEM_CATALOG, type ArtTier, type ItemArt } from "./itemCatalog";
import type { GearSlot, HeroClass, Rarity } from "./types";

export const TIER_RARITIES: Readonly<Record<ArtTier, readonly Rarity[]>> = {
  "common-epic": ["common", "rare", "epic"],
  "legendary-mythical": ["legendary", "mythical"],
  mythical: ["mythical"],
  "common-legendary": ["common", "rare", "epic", "legendary"],
  all: ["common", "rare", "epic", "legendary", "mythical"],
};

/** Whether a piece of `rarity` may be drawn with this art. */
export function artFitsRarity(art: ItemArt, rarity: Rarity): boolean {
  return TIER_RARITIES[art.tier].includes(rarity);
}

/** The art a piece of this slot, class and rarity may be drawn with. */
export function itemArtFor(slot: GearSlot, cls: HeroClass, rarity: Rarity): ItemArt[] {
  return ITEM_CATALOG.filter((a) => a.slot === slot && a.classes.includes(cls) && artFitsRarity(a, rarity));
}
