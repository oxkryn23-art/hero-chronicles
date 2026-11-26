/**
 * The designer's item art, and who gets which (2026-09-15):
 *  - 46 icons, each on disk; every (slot, class) pair has ordinary art (the
 *    46th, weapon-mage-3, a small wand, came on 2026-09-15 with a re-export of
 *    weapon-mage-1 without its smoke);
 *  - one mythical helmet per class, and only a mythical helmet uses it — the
 *    shared priest folders split: mythicalMage is mage's, mythicalNelychbo
 *    cleric's;
 *  - each art is drawn for a range of rarities, its tier (2026-10-12): in the
 *    weapon, armor, boots and gloves slots every class has exactly one art
 *    that is only legendary or mythical — the designer's own list — and the
 *    rest is only common to epic; other helmets are common to legendary, rings
 *    any rarity;
 *  - a rolled piece's art fits its slot, its class and its rarity, and a
 *    mythical piece rolls any slot, not a helmet alone;
 *  - a piece requires at least its rarity's level;
 *  - gear still drops from every dungeon and Tower floor. The designer named
 *    Nelychbo as where the new items drop, not a limit on the rest; limiting
 *    it anyway (2026-09-15) silently took gear out of three regions and the
 *    Tower, and was reverted.
 */
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { Rng } from "../../src/engine/rng";
import { ITEM_CATALOG } from "../../src/game/itemCatalog";
import { artFitsRarity, itemArtFor } from "../../src/game/itemArt";
import { rollGearPiece, GEAR_SLOTS } from "../../src/game/gear";
import { settleRun } from "../../src/game/run";
import { towerDungeon } from "../../src/game/tower";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { DungeonDef, GameConfig, HeroClass, Rarity } from "../../src/game/types";

const CLASSES: HeroClass[] = ["mage", "hunter", "warrior", "cleric"];
const RARITIES: Rarity[] = ["common", "rare", "epic", "legendary", "mythical"];
const LOW: Rarity[] = ["common", "rare", "epic"];
const TIERED_SLOTS = ["weapon", "armor", "boots", "gloves"] as const;
const byId = new Map(ITEM_CATALOG.map((a) => [a.id, a]));
const { gear } = DEFAULT_CONFIG;

describe("item catalog", () => {
  it("holds the designer's 46 icons, each one on disk", () => {
    expect(ITEM_CATALOG).toHaveLength(46);
    expect(new Set(ITEM_CATALOG.map((a) => a.id)).size).toBe(46);
    for (const a of ITEM_CATALOG) {
      expect(existsSync(resolve("web/public/items", `${a.id}.png`)), a.id).toBe(true);
    }
  });

  it("gives every slot, class and rarity art", () => {
    for (const slot of GEAR_SLOTS) {
      for (const cls of CLASSES) {
        for (const r of RARITIES) expect(itemArtFor(slot, cls, r).length, `${slot}/${cls}/${r}`).toBeGreaterThan(0);
      }
    }
  });

  it("has exactly one mythical helmet per class, and mythical-only art nowhere else", () => {
    for (const cls of CLASSES) {
      expect(itemArtFor("helmet", cls, "mythical").map((a) => a.id)).toEqual([`helmet-${cls}-mythical`]);
    }
    expect(ITEM_CATALOG.filter((a) => a.tier === "mythical").map((a) => a.slot)).toEqual(["helmet", "helmet", "helmet", "helmet"]);
  });

  // The designer's list (2026-10-12), by the ids on the review page: one art per
  // slot and class that drops only as legendary or mythical. Armor and boots
  // share their mage and cleric art, gloves their mage, cleric and hunter art,
  // so "mage-1, cleric-1" is one file there.
  it("marks exactly the designer's twelve legendary-and-mythical pieces", () => {
    const high = ITEM_CATALOG.filter((a) => a.tier === "legendary-mythical").map((a) => a.id).sort();
    expect(high).toEqual([
      "armor-hunter-1", "armor-mage-cleric-1", "armor-warrior-2",
      "boots-hunter-2", "boots-mage-cleric-1", "boots-warrior-2",
      "gloves-mage-cleric-hunter-5", "gloves-warrior-1",
      "weapon-cleric-1", "weapon-hunter-2", "weapon-mage-1", "weapon-warrior-1",
    ]);
  });

  it("splits weapons, armor, boots and gloves: one legendary-and-mythical art a class, the rest common to epic", () => {
    for (const slot of TIERED_SLOTS) {
      for (const cls of CLASSES) {
        expect(itemArtFor(slot, cls, "legendary").map((a) => a.tier), `${slot}/${cls}`).toEqual(["legendary-mythical"]);
        expect(itemArtFor(slot, cls, "mythical")).toEqual(itemArtFor(slot, cls, "legendary"));
        for (const r of LOW) {
          for (const a of itemArtFor(slot, cls, r)) expect(a.tier, `${a.id} as ${r}`).toBe("common-epic");
        }
      }
    }
    for (const a of ITEM_CATALOG.filter((x) => (TIERED_SLOTS as readonly string[]).includes(x.slot))) {
      expect(["common-epic", "legendary-mythical"]).toContain(a.tier);
    }
  });

  it("keeps helmets as they were and gives rings every rarity", () => {
    for (const a of ITEM_CATALOG.filter((x) => x.slot === "helmet" && x.tier !== "mythical")) {
      expect(a.tier, a.id).toBe("common-legendary");
    }
    for (const a of ITEM_CATALOG.filter((x) => x.slot === "ring")) {
      expect(RARITIES.every((r) => artFitsRarity(a, r)), a.id).toBe(true);
    }
  });

  it("gives the four universal masks to every class, as ordinary helmets", () => {
    const masks = ITEM_CATALOG.filter((a) => a.id.includes("-mask-"));
    expect(masks).toHaveLength(4);
    for (const m of masks) {
      expect(m.slot).toBe("helmet");
      expect(m.tier).toBe("common-legendary");
      expect([...m.classes].sort()).toEqual([...CLASSES].sort());
    }
  });
});

describe("a rolled piece's art and level", () => {
  const onlyMythical = { ...gear, dropRates: { common: 0, rare: 0, epic: 0, legendary: 0, mythical: 100 } };

  it("a mythical piece rolls any slot; a helmet takes its class's mythical helmet, the rest legendary-and-mythical art", () => {
    const slots = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const piece = rollGearPiece(new Rng(`myth-${i}`), onlyMythical, 1);
      slots.add(piece.slot);
      const art = byId.get(piece.itemId)!;
      if (piece.slot === "helmet") expect(piece.itemId).toBe(`helmet-${piece.class}-mythical`);
      else if (piece.slot === "ring") expect(art.tier).toBe("all");
      else expect(art.tier, piece.itemId).toBe("legendary-mythical");
    }
    expect([...slots].sort()).toEqual([...GEAR_SLOTS].sort());
  });

  it("every rolled piece's art is of its slot, its class may wear it, and it is drawn for its rarity", () => {
    const tiers = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const piece = rollGearPiece(new Rng(`art-${i}`), gear, 1);
      const art = byId.get(piece.itemId);
      expect(art, piece.itemId).toBeDefined();
      expect(art!.slot).toBe(piece.slot);
      expect(art!.classes).toContain(piece.class);
      expect(artFitsRarity(art!, piece.rarity), `${piece.itemId} as ${piece.rarity}`).toBe(true);
      if ((TIERED_SLOTS as readonly string[]).includes(piece.slot)) {
        expect(art!.tier).toBe(LOW.includes(piece.rarity) ? "common-epic" : "legendary-mythical");
      }
      tiers.add(art!.tier);
    }
    // Every kind of art came up, so the check above ran against each of them.
    expect([...tiers].sort()).toEqual(["all", "common-epic", "common-legendary", "legendary-mythical", "mythical"]);
  });

  it("forcing a slot keeps a mythical roll mythical, in that slot", () => {
    for (let i = 0; i < 50; i++) {
      const piece = rollGearPiece(new Rng(`force-${i}`), onlyMythical, 1, "boots");
      expect(piece.slot).toBe("boots");
      expect(piece.rarity).toBe("mythical");
      expect(byId.get(piece.itemId)!.tier).toBe("legendary-mythical");
    }
  });

  it("requires at least its rarity's level, and the dungeon's hint when that is higher", () => {
    for (let i = 0; i < 300; i++) {
      const piece = rollGearPiece(new Rng(`lvl-${i}`), gear, 1);
      expect(piece.requiredLevel).toBe(gear.requiredLevelByRarity[piece.rarity]);
    }
    const hinted = rollGearPiece(new Rng("hint"), { ...gear, dropRates: { ...onlyMythical.dropRates, mythical: 0, common: 100 } }, 12);
    expect(hinted.requiredLevel).toBe(12);
  });
});

describe("where gear drops", () => {
  const alwaysDrop: GameConfig = { ...DEFAULT_CONFIG, gear: { ...gear, dropChance: 100 } };
  const winIn = (dungeon: DungeonDef) => {
    const account = createAccount("p", 1_000_000, undefined, referenceTeam());
    return settleRun({
      account, dungeon, outcome: "win",
      participantIds: account.activeTeam, lootSeed: `drop-${dungeon.id}`, now: 1_000_000, config: alwaysDrop,
    });
  };

  it("drops in every dungeon — Nelychbo's and every other region's", () => {
    const ids = Object.keys(DEFAULT_CONFIG.dungeons);
    expect(ids).toEqual(expect.arrayContaining(["nelychbo-1", "nelychbo-2", "windhaven-1", "verdanthia-1", "hellvorge-1"]));
    for (const id of ids) expect(winIn(DEFAULT_CONFIG.dungeons[id]!).rewards.gear, id).toHaveLength(1);
  });

  it("drops on a Tower floor", () => {
    expect(winIn(towerDungeon(3, DEFAULT_CONFIG)).rewards.gear).toHaveLength(1);
  });
});
