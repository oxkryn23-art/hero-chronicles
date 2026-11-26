import { describe, it, expect } from "vitest";
import { ITEM_NAMES } from "../../../src/game/itemNames";
import { ITEM_CATALOG, itemDisplayName, plainItemName } from "./itemIcons";

describe("item names", () => {
  it("names every art in the catalog, and nothing the catalog does not have", () => {
    expect(Object.keys(ITEM_NAMES).sort()).toEqual(ITEM_CATALOG.map((a) => a.id).sort());
  });

  it("are at most two English words, and no two items share one", () => {
    for (const [id, name] of Object.entries(ITEM_NAMES)) {
      expect(name, id).toMatch(/^[A-Z][A-Za-z']*( [A-Z][A-Za-z']*)?$/);
    }
    expect(new Set(Object.values(ITEM_NAMES)).size).toBe(Object.keys(ITEM_NAMES).length);
  });

  it("is what an item is called, the plain class + slot name only for an art the table lacks", () => {
    const ring = ITEM_CATALOG.find((a) => a.id === "ring-all-2")!;
    expect(itemDisplayName(ring)).toBe("Amethyst Seal");
    const unknown = { ...ring, id: "ring-all-99" };
    expect(itemDisplayName(unknown)).toBe(plainItemName(unknown));
    expect(plainItemName(unknown)).toBe("Ring");
  });
});
