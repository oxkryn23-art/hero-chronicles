// The Daily Shop's cards, from the SERVER's shelf (src/game/dailyShop.ts): one
// shelf per account and UTC day, rolled from a seed of the account and the date,
// so a reload shows the same cards and only REFRESH (counted on the server) rolls
// the next ones (the developer, 2026-10-11). Until then the shelf was rolled here
// with Math.random, and every reload was a free re-roll.
//
// The server sends real pieces (slot/rarity/class/requiredLevel/substats/
// baseDamage/itemId) with their currency, price and sold-out flag; this adds
// what only the client has - the piece's display name and its icon - so the
// shared item panel (ItemInfo.svelte) shows a card exactly as it shows a drop.

import { ITEM_CATALOG, itemDisplayName, itemTextureKey } from "../../itemIcons";

/** The server's offers as the Shop's rows: each with its name and icon key. */
export function dailyOfferRows(offers) {
  return (offers ?? []).map((o) => {
    const art = ITEM_CATALOG.find((a) => a.id === o.itemId);
    return { ...o, name: art ? itemDisplayName(art) : o.slot, iconKey: itemTextureKey(o.itemId) };
  });
}
