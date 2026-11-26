/** The Daily Shop's cards are the SERVER's shelf (src/game/dailyShop.ts) with a
 * name and an icon added here - real pieces from the drop roll, not bare art. */

import { describe, it, expect } from "vitest";
import { dailyOfferRows } from "./dailyOffers.js";
import { rollDailyShelf } from "../../../../../src/game/dailyShop";
import { DEFAULT_CONFIG } from "../../../../../src/game/config";
import { ITEM_CATALOG, itemDisplayName, itemTextureKey } from "../../itemIcons";

describe("dailyOfferRows", () => {
  it("keeps the server's piece and adds the art's own name and icon", () => {
    const gear = DEFAULT_CONFIG.gear;
    for (let shop = 0; shop < 40; shop++) {
      // The showcase spread, so every rarity - mythical included - comes up.
      const offers = rollDailyShelf(`shop${shop}`, DEFAULT_CONFIG, { showcase: true });
      dailyOfferRows(offers).forEach((o: Record<string, any>, i: number) => {
        expect(o).toMatchObject(offers[i]!); // nothing of the server's is changed
        const art = ITEM_CATALOG.find((a) => a.id === o.itemId);
        expect(art, o.itemId).toBeTruthy();
        expect(o.name).toBe(itemDisplayName(art!));
        expect(o.iconKey).toBe(itemTextureKey(o.itemId));
        expect(art!.slot).toBe(o.slot);
        // The class is the roll's, and the art was picked for it.
        expect(art!.classes).toContain(o.class);
        // ...and for its rarity (src/game/itemArt.ts): only a mythical helmet
        // shows mythical-only art.
        expect(art!.tier === "mythical").toBe(o.rarity === "mythical" && o.slot === "helmet");
        expect(o.substats.length).toBe(gear.slotCountByRarity[o.rarity as keyof typeof gear.slotCountByRarity]);
        expect(o.requiredLevel).toBe(gear.requiredLevelByRarity[o.rarity as keyof typeof gear.requiredLevelByRarity]);
        if (o.slot === "weapon") expect(o.baseDamage).toBeGreaterThan(0);
        else expect(o.baseDamage).toBeUndefined();
      });
    }
  });

  it("is empty before the shelf has arrived", () => {
    expect(dailyOfferRows(null)).toEqual([]);
  });
});
