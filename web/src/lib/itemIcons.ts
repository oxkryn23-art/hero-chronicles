/**
 * Item icons: the developer's item art, one transparent PNG per catalog entry in
 * web/public/items/ (cut out by tools/items/cut_item_icons.py). The catalog is
 * the server's own (src/game/itemCatalog.ts) — the client never keeps a list of
 * items of its own, so the two cannot disagree about what exists.
 */
import { ITEM_CATALOG, type ItemArt } from "../../../src/game/itemCatalog";

export { ITEM_CATALOG, type ItemArt };

export const itemIconUrl = (itemId: string): string => `/items/${itemId}.png`;

/**
 * The stand-in icon a MATERIAL without art of its own shows: a reward slot is
 * an empty frame or an item with an icon - never its rarity glow over nothing
 * (the developer, 2026-10-03). Drawn by tools/items/placeholder_material_icon.py.
 */
export const MATERIAL_ICON_PLACEHOLDER = "/items/placeholder-material.png";

/**
 * The materials' own art (the icon pack the developer approved on 2026-10-28),
 * by the id `inventory.items` carries: Iron and Rekin Metal, the Upgrade
 * building's two (config.gear.upgrade.materials). This is the one place that
 * learns a new material's picture; anything not here keeps the stand-in.
 */
export const MATERIAL_ICONS: Readonly<Record<string, string>> = {
  upgradeq1: "/items/material-iron.png",
  upgradeq2: "/items/material-rekin.png",
};
export const materialIconUrl = (materialId: string): string => MATERIAL_ICONS[materialId] ?? MATERIAL_ICON_PLACEHOLDER;

/** The Phaser texture key an item's icon is preloaded under. */
export const itemTextureKey = (itemId: string): string => `item:${itemId}`;

/** Every item icon as texture key -> URL, for a Phaser wrapper's preload. */
export function itemIconSources(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of ITEM_CATALOG) out[itemTextureKey(a.id)] = itemIconUrl(a.id);
  return out;
}

/** An item's name, and the plain class + slot one - the server's own (src/game/displayNames.ts), so a
 *  refusal names a piece as the shop does. */
export { itemDisplayName, plainItemName } from "../../../src/game/displayNames";
