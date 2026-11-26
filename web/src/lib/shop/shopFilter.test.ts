import { describe, it, expect } from "vitest";
import { filterCards, narrows, NO_FILTER, type ShopFilter } from "./shopFilter";
import { dailyCards, tutorialScrollCard, type ShopCard } from "./shopOffers";

// A shelf as the server sends it (src/game/dailyShop.ts): every offer priced in Gold.
const shelf = dailyCards([
  { id: "a", name: "Moonstep", slot: "boots", rarity: "common", price: 720, itemId: "x" },
  { id: "b", name: "Stormcaller Bow", slot: "weapon", rarity: "legendary", price: 450, itemId: "x" },
  { id: "c", name: "Hexfingers", slot: "gloves", rarity: "common", price: 490, itemId: "x" },
  { id: "d", name: "Duskmask", slot: "helmet", rarity: "epic", price: 1850, itemId: "x" },
  { id: "e", name: "Plague Hood", slot: "helmet", rarity: "mythical", price: 900, itemId: "x" },
]);
const ids = (cs: ShopCard[]) => cs.map((c) => c.id).join("");
const f = (more: Partial<ShopFilter>): ShopFilter => ({ ...NO_FILTER, ...more });

describe("the Shop's PC toolbar", () => {
  it("shows the shelf in the server's order when nothing is set", () => {
    expect(ids(filterCards(shelf, NO_FILTER))).toBe("abcde");
    expect(narrows(NO_FILTER)).toBe(false);
  });

  it("searches names, either case", () => {
    expect(ids(filterCards(shelf, f({ query: "  MASK " })))).toBe("d");
    expect(narrows(f({ query: "x" }))).toBe(true);
  });

  it("filters by slot and by rarity, together", () => {
    expect(ids(filterCards(shelf, f({ slot: "helmet" })))).toBe("de");
    expect(ids(filterCards(shelf, f({ slot: "helmet", rarity: "mythical" })))).toBe("e");
  });

  it("sorts the Gold prices, cheapest or dearest first", () => {
    // 450, 490, 720, 900, 1850 - one currency, one order
    expect(ids(filterCards(shelf, f({ sort: "price-asc" })))).toBe("bcaed");
    expect(ids(filterCards(shelf, f({ sort: "price-desc" })))).toBe("deacb");
  });

  it("sorts by rarity, best first, and by name", () => {
    expect(ids(filterCards(shelf, f({ sort: "rarity" })))).toBe("ebdac");
    expect(ids(filterCards(shelf, f({ sort: "name" })))).toBe("dcaeb");
  });

  it("never changes a card - it keeps its currency and price", () => {
    const out = filterCards(shelf, f({ sort: "price-desc", rarity: "legendary" }));
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(shelf[1]);
    expect(out[0]!.currency).toBe("gold");
    expect(out[0]!.price).toBe(450);
  });

  it("keeps the tutorial's free card first, whatever is searched or sorted", () => {
    const withFree = [tutorialScrollCard(3), ...shelf];
    const out = filterCards(withFree, f({ query: "hood", sort: "name" }));
    expect(out[0]!.kind).toBe("tutorial");
    expect(ids(out.slice(1))).toBe("e");
  });
});
