/**
 * Equip greys out with the server's own two rules, and the line under it says
 * which one stopped it - never the server's raw "g-6 requires hero level 4
 * (have 1)".
 */
import { describe, it, expect } from "vitest";
import { equipRefusal, equipErrorText, wornByOther } from "./equipFit";

describe("equipRefusal", () => {
  it("refuses a piece above the hero's level", () => {
    expect(equipRefusal({ slot: "weapon", class: "warrior", requiredLevel: 3 }, { level: 1, heroClass: "warrior" })).toBe("level");
    expect(equipRefusal({ slot: "weapon", class: "warrior", requiredLevel: 3 }, { level: 3, heroClass: "warrior" })).toBeNull();
  });

  it("refuses another class's piece, and lets a classless slot through", () => {
    expect(equipRefusal({ slot: "weapon", class: "mage", requiredLevel: 1 }, { level: 9, heroClass: "warrior" })).toBe("class");
    // a ring is worn by any class (CLASSLESS_GEAR_SLOTS) whatever its own class says
    expect(equipRefusal({ slot: "ring", class: "mage", requiredLevel: 1 }, { level: 9, heroClass: "warrior" })).toBeNull();
  });

  it("names class before level, the order the server checks them in", () => {
    expect(equipRefusal({ slot: "weapon", class: "mage", requiredLevel: 30 }, { level: 1, heroClass: "warrior" })).toBe("class");
  });
});

describe("equipErrorText", () => {
  const piece = { slot: "weapon", class: "hunter", requiredLevel: 4 };
  it("says the level or the class, from the client's reason or the server's code", () => {
    expect(equipErrorText("level", piece)).toBe("Requires hero level 4");
    expect(equipErrorText("GEAR_LEVEL_TOO_LOW", piece)).toBe("Requires hero level 4");
    expect(equipErrorText("class", piece)).toBe("Hunter only");
    expect(equipErrorText("GEAR_WRONG_CLASS", piece)).toBe("Hunter only");
  });

  it("never passes the server's own message through", () => {
    expect(equipErrorText("GEAR_NOT_FOUND", piece)).toBe("Could not equip this item");
    expect(equipErrorText(null, piece)).not.toMatch(/have \d|g-\d/);
  });
});

describe("wornByOther", () => {
  const ring = { id: "g-166" };
  const heroes = [
    { instanceId: "h-flena", name: "Flena", equipped: { ring: null } },
    { instanceId: "h-embersna", name: "Firesna", equipped: { ring } },
  ];
  it("names the other hero wearing the piece", () => {
    expect(wornByOther(heroes, "g-166", "h-flena")?.name).toBe("Firesna");
  });
  it("is nobody for the hero's own piece, or a piece in the bag", () => {
    expect(wornByOther(heroes, "g-166", "h-embersna")).toBeNull();
    expect(wornByOther(heroes, "g-1", "h-flena")).toBeNull();
  });
});
