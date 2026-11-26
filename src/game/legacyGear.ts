/**
 * Gear saved before a change to what a piece records, brought up to date on load.
 * The store that holds gear (account inventories) runs every piece through
 * `migrateGear` in its hydrate, the one
 * place a snapshot is read, so the rest of the code only sees the current shape.
 *
 * 1. `healer` became `cleric` (2026-09-15). A hero never stores its class (an
 *    instance reads it from its template), but a piece of gear does, and a
 *    snapshot written before the rename still says `healer` — nothing would
 *    equip it again.
 *
 * 2. Every piece names its art, `itemId` (2026-09-15, the designer's item
 *    icons). A piece saved before that has none, so it gets art matching its
 *    slot and class, picked by its own id — the same piece always loads with the
 *    same picture, out of the art drawn for its rarity (itemArt.ts).
 *
 * 3. Art is drawn for a range of rarities (2026-10-12, the designer): a
 *    legendary weapon, armor, boots or gloves has its class's one
 *    legendary-and-mythical art, a common to epic one never does, a mythical
 *    helmet has its class's mythical helmet. A piece saved before that whose
 *    art is not drawn for its rarity - a legendary sword with an epic's art,
 *    a mythical boot from the Upgrade building, which kept its picture until
 *    then - gets art that is, picked the same stable way. Its rarity and
 *    numbers stay; only the picture changes.
 */
import { artFitsRarity, itemArtFor } from "./itemArt";
import { ITEM_CATALOG } from "./itemCatalog";
import type { GearInstance, HeroClass } from "./types";

export function migrateGear(gear: GearInstance): void {
  if ((gear.class as string) === "healer") gear.class = "cleric" satisfies HeroClass;
  const current = gear.itemId ? ITEM_CATALOG.find((a) => a.id === gear.itemId) : undefined;
  // An itemId the catalog does not know is left alone: it is not this
  // migration's to guess at (gearDisplayName falls back to the slot's name).
  if (!gear.itemId || (current && !artFitsRarity(current, gear.rarity))) {
    const art = itemArtFor(gear.slot, gear.class, gear.rarity);
    if (art.length) gear.itemId = art[stableIndex(gear.id, art.length)]!.id;
  }
}

function stableIndex(id: string, n: number): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % n;
}
