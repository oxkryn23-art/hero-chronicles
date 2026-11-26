/**
 * Gear saved before a change to what a piece records loads in today's shape
 * (legacyGear.ts): `healer` reads as `cleric`, and a piece with no `itemId`
 * gets art matching its slot and class — the same art every time it loads —
 * and a piece whose art is not drawn for its rarity (2026-10-12) gets art that is.
 * Account inventories run it on load.
 */
import { describe, it, expect } from "vitest";
import { InMemoryAccountRepository } from "../../src/game/repository";
import { createAccount, DEFAULT_CONFIG, referenceTeam } from "../../src/game/config";
import { ITEM_CATALOG } from "../../src/game/itemCatalog";
import { artFitsRarity } from "../../src/game/itemArt";
import type { GearInstance } from "../../src/game/types";

const NOW = 1_700_000_000_000;
const art = new Map(ITEM_CATALOG.map((a) => [a.id, a]));

/** Gear as a snapshot from before the change holds it: an old class string, no itemId. */
function savedGear(id: string, fields: { cls?: string; slot?: string; rarity?: string } = {}): GearInstance {
  return {
    id, slot: fields.slot ?? "weapon", rarity: fields.rarity ?? "rare", class: fields.cls ?? "mage",
    requiredLevel: 1, level: 0, substats: [],
  } as unknown as GearInstance;
}

function loadAccount(gear: GearInstance[]): GearInstance[] {
  const account = createAccount("a", NOW, DEFAULT_CONFIG, referenceTeam(), "a");
  account.gear = gear;
  const repo = new InMemoryAccountRepository();
  repo.hydrate([JSON.parse(JSON.stringify(account))]);
  return repo.get("a")!.gear;
}

describe("gear saved as `healer` loads as `cleric`", () => {
  it("in an account's inventory — and leaves every other class alone", () => {
    const got = loadAccount([savedGear("g-1", { cls: "healer" }), savedGear("g-2", { cls: "mage" })]);
    expect(got.map((g) => g.class)).toEqual(["cleric", "mage"]);
  });

});

describe("gear saved without art gets art of its own slot and class", () => {
  it("art a piece's class may wear, drawn for its rarity, the same on every load", () => {
    const pieces = [
      savedGear("g-1", { slot: "armor", cls: "healer" }),
      savedGear("g-2", { slot: "gloves", cls: "warrior" }),
      savedGear("g-3", { slot: "ring", cls: "hunter" }),
    ];
    const first = loadAccount(JSON.parse(JSON.stringify(pieces)));
    const again = loadAccount(JSON.parse(JSON.stringify(pieces)));
    expect(first.map((g) => g.itemId)).toEqual(again.map((g) => g.itemId));
    for (const g of first) {
      const a = art.get(g.itemId)!;
      expect(a, g.id).toBeDefined();
      expect(a.slot).toBe(g.slot);
      expect(a.classes).toContain(g.class);
      expect(artFitsRarity(a, g.rarity)).toBe(true);
    }
  });

  it("a mythical helmet gets its class's mythical helmet; a mythical weapon its class's legendary-and-mythical art", () => {
    const [helmet, weapon] = loadAccount([
      savedGear("g-1", { slot: "helmet", rarity: "mythical", cls: "warrior" }),
      savedGear("g-2", { slot: "weapon", rarity: "mythical", cls: "warrior" }),
    ]);
    expect(helmet!.itemId).toBe("helmet-warrior-mythical");
    expect(weapon!.itemId).toBe("weapon-warrior-1");
    expect(weapon!.rarity).toBe("mythical"); // left as saved
  });

  it("never replaces art a piece already names when that art is drawn for its rarity", () => {
    const [ring, sword] = loadAccount([
      { ...savedGear("g-1", { slot: "ring", rarity: "mythical" }), itemId: "ring-all-2" } as GearInstance,
      { ...savedGear("g-2", { cls: "warrior", rarity: "epic" }), itemId: "weapon-warrior-2" } as GearInstance,
    ]);
    expect(ring!.itemId).toBe("ring-all-2");
    expect(sword!.itemId).toBe("weapon-warrior-2");
  });
});

describe("gear saved with art its rarity is no longer drawn for (2026-10-12) gets art that is", () => {
  it("a legendary with common-to-epic art, a common with legendary art, a mythical boot that kept its picture", () => {
    const pieces = [
      { ...savedGear("g-1", { cls: "warrior", rarity: "legendary" }), itemId: "weapon-warrior-2" },
      { ...savedGear("g-2", { cls: "warrior", rarity: "common" }), itemId: "weapon-warrior-1" },
      { ...savedGear("g-3", { slot: "boots", cls: "hunter", rarity: "mythical" }), itemId: "boots-hunter-1" },
      { ...savedGear("g-4", { slot: "helmet", cls: "mage", rarity: "legendary" }), itemId: "helmet-all-mask-3" },
    ] as GearInstance[];
    const [legendary, common, boot, helmet] = loadAccount(pieces);
    expect(legendary!.itemId).toBe("weapon-warrior-1");
    expect(common!.itemId).toBe("weapon-warrior-2");
    expect(boot!.itemId).toBe("boots-hunter-2");
    expect(helmet!.itemId).toBe("helmet-all-mask-3"); // a legendary helmet's art still fits
    expect([legendary, common, boot, helmet].map((g) => g!.rarity)).toEqual(["legendary", "common", "mythical", "legendary"]);
  });

  it("leaves an id the catalog does not know alone", () => {
    const [g] = loadAccount([{ ...savedGear("g-1", { rarity: "legendary" }), itemId: "weapon-gone-9" } as GearInstance]);
    expect(g!.itemId).toBe("weapon-gone-9");
  });
});
