/**
 * gearForSelector — what the gear selector lists for one slot of one hero.
 */
import { describe, it, expect } from "vitest";
import { gearForSelector } from "./shared.js";

const piece = (id: string, o: Record<string, unknown>) => ({
  id, slot: "weapon", class: "warrior", rarity: "common", requiredLevel: 1, level: 0, ...o,
});

describe("gearForSelector", () => {
  it("lists only pieces of the hero's own class, in the asked slot", () => {
    const gear = [
      piece("w-war", {}),
      piece("w-mage", { class: "mage" }),
      piece("a-war", { slot: "armor" }),
    ];
    expect(gearForSelector(gear, "weapon", "warrior").map((g: { id: string }) => g.id)).toEqual(["w-war"]);
    expect(gearForSelector(gear, "weapon", "mage").map((g: { id: string }) => g.id)).toEqual(["w-mage"]);
  });

  it("lists nothing for a hero without a class — the server would refuse every piece", () => {
    expect(gearForSelector([piece("w", {})], "weapon", undefined)).toEqual([]);
    expect(gearForSelector([piece("w", {})], "weapon", null)).toEqual([]);
  });

  // A ring any class can wear (src/game/types.ts's own rule, which the server's
  // equipGear reads too). Offering nothing here for a ring the server WOULD
  // equip is what left the tutorial's "click Ring" step on an empty grid.
  it("lists a ring whatever class it was made for, and still filters every other slot", () => {
    const gear = [
      piece("r-warrior", { slot: "ring" }),
      piece("r-mage", { slot: "ring", class: "mage" }),
      piece("h-mage", { slot: "helmet", class: "mage" }),
    ];
    expect(gearForSelector(gear, "ring", "cleric").map((g: { id: string }) => g.id).sort())
      .toEqual(["r-mage", "r-warrior"]);
    expect(gearForSelector(gear, "helmet", "cleric")).toEqual([]);
  });

  it("sorts by the required level shown on the tile, then rarity, then enhancement", () => {
    const gear = [
      // a heavily enhanced low-level piece must NOT jump the queue
      piece("lv5-common-plus9", { requiredLevel: 5, level: 9 }),
      piece("lv10-common", { requiredLevel: 10 }),
      piece("lv10-legendary", { requiredLevel: 10, rarity: "legendary" }),
      piece("lv10-legendary-plus3", { requiredLevel: 10, rarity: "legendary", level: 3 }),
      piece("lv5-epic", { requiredLevel: 5, rarity: "epic" }),
    ];
    expect(gearForSelector(gear, "weapon", "warrior").map((g: { id: string }) => g.id)).toEqual([
      "lv10-legendary-plus3", "lv10-legendary", "lv10-common", "lv5-epic", "lv5-common-plus9",
    ]);
  });

  it("does not reorder the account's own inventory array", () => {
    const gear = [piece("a", { requiredLevel: 1 }), piece("b", { requiredLevel: 9 })];
    gearForSelector(gear, "weapon", "warrior");
    expect(gear.map((g: { id: string }) => g.id)).toEqual(["a", "b"]);
  });
});
