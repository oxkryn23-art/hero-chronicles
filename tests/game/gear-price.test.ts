/**
 * What a piece of gear is worth, and what it sells for (the designer's model,
 * 2026-09-16): the Gold a win pays in the dungeons of the piece's level band,
 * times its rarity's multiplier, rolled once when the piece is granted; a sale
 * returns 10% of that.
 */
import { describe, it, expect } from "vitest";
import { Rng } from "../../src/engine/rng";
import { grantGear, itemPrice, itemPriceRange, rollItemPrice, sellGear, sellPrice, type GearDropSpec } from "../../src/game/gear";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { GameConfig, Rarity } from "../../src/game/types";

const piece = (rarity: Rarity, requiredLevel: number): GearDropSpec => ({
  slot: "helmet", rarity, class: "warrior", requiredLevel, itemId: "helmet-warrior-1",
  substats: [{ stat: "hp", percent: false, value: 10 }],
});

describe("item price range", () => {
  it("is the designer's worked example: a level-15 legendary helmet", () => {
    // Band 13-16 is Gloom Cave I (280-560 a win), legendary is 11x.
    expect(itemPriceRange("legendary", 15, DEFAULT_CONFIG)).toEqual({ min: 3080, max: 6160 });
  });

  it("takes its Gold from the band's dungeons, not from a copy of their numbers", () => {
    // A value only the dungeon itself could have produced: change what a
    // Gloom Cave I win pays, and a level-15 piece's worth follows.
    const config: GameConfig = {
      ...DEFAULT_CONFIG,
      dungeons: {
        ...DEFAULT_CONFIG.dungeons,
        "verdanthia-1": { ...DEFAULT_CONFIG.dungeons["verdanthia-1"]!, loot: { ...DEFAULT_CONFIG.dungeons["verdanthia-1"]!.loot, goldMin: 1000, goldMax: 1010 } },
      },
    };
    expect(itemPriceRange("common", 15, config)).toEqual({ min: 3000, max: 3030 });
  });

  it("uses the last band at or below the level, and the top band above it", () => {
    const common = (lv: number) => itemPriceRange("common", lv, DEFAULT_CONFIG);
    expect(common(1)).toEqual({ min: 360, max: 840 }); // nelychbo-1 120-280
    expect(common(7)).toEqual({ min: 360, max: 840 });
    expect(common(8)).toEqual({ min: 540, max: 1440 }); // nelychbo-2 + windhaven-1 180-480
    expect(common(12)).toEqual({ min: 540, max: 1440 });
    expect(common(13)).toEqual({ min: 840, max: 1680 }); // verdanthia-1 280-560
    expect(common(17)).toEqual({ min: 1140, max: 2160 }); // hellvorge-1 380-720
    expect(common(104)).toEqual({ min: 1140, max: 2160 }); // a deep Tower floor
  });

  it("names only dungeons that exist", () => {
    for (const band of DEFAULT_CONFIG.gear.price.bands) {
      for (const id of band.dungeons) expect(DEFAULT_CONFIG.dungeons[id], id).toBeDefined();
    }
  });
});

describe("a rolled price", () => {
  it("lands inside the range, on a whole step, and varies between pieces", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) {
      const p = rollItemPrice("epic", 10, DEFAULT_CONFIG, new Rng(`p-${i}`));
      expect(p).toBeGreaterThanOrEqual(1440);
      expect(p).toBeLessThanOrEqual(3840);
      expect(p % DEFAULT_CONFIG.gear.price.roundTo).toBe(0);
      seen.add(p);
    }
    expect(seen.size).toBeGreaterThan(50);
  });
});

describe("a granted piece", () => {
  it("carries its price, and sells for 10% of it", () => {
    const account = createAccount("seller", 0, undefined, referenceTeam());
    const g = grantGear(account, piece("legendary", 15), DEFAULT_CONFIG);
    expect(g.price).toBeGreaterThanOrEqual(3080);
    expect(g.price).toBeLessThanOrEqual(6160);
    expect(sellPrice(g, account, DEFAULT_CONFIG)).toBe(Math.round(g.price! * 0.1));

    const gold = account.gold;
    expect(sellGear(account, g.id, DEFAULT_CONFIG)).toBe(Math.round(g.price! * 0.1));
    expect(account.gold).toBe(gold + Math.round(g.price! * 0.1));
  });

  it("keeps the price it was granted with, whatever the table says later", () => {
    const account = createAccount("keeper", 0, undefined, referenceTeam());
    const g = grantGear(account, piece("rare", 5), DEFAULT_CONFIG);
    const retuned: GameConfig = {
      ...DEFAULT_CONFIG,
      gear: { ...DEFAULT_CONFIG.gear, price: { ...DEFAULT_CONFIG.gear.price, rarityMult: { ...DEFAULT_CONFIG.gear.price.rarityMult, rare: 500 } } },
    };
    expect(itemPrice(g, account, retuned)).toBe(g.price);
  });

  it("a piece saved before prices existed gets the value it would have been granted", () => {
    const account = createAccount("legacy", 0, undefined, referenceTeam());
    const g = grantGear(account, piece("common", 2), DEFAULT_CONFIG);
    const granted = g.price;
    delete g.price;
    expect(itemPrice(g, account, DEFAULT_CONFIG)).toBe(granted);
    expect(itemPrice(g, account, DEFAULT_CONFIG)).toBe(granted); // stable across queries
  });

  it("ignores enhancement", () => {
    const account = createAccount("enh", 0, undefined, referenceTeam());
    const g = grantGear(account, piece("epic", 10), DEFAULT_CONFIG);
    const before = sellPrice(g, account, DEFAULT_CONFIG);
    g.level = 5;
    expect(sellPrice(g, account, DEFAULT_CONFIG)).toBe(before);
  });
});
