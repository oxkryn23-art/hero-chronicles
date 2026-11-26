/**
 * Every non-gear item the game can GRANT or SELL has a description in the one
 * table the item panel reads (web/src/lib/itemDescriptions.ts).
 *
 * The ids are collected from the real sources, never from a list copied into
 * this file: every reward/grant object in the shipped config (dungeon loot,
 * level-ups, guild wars, the tutorial, quests, casual PvP), the gear upgrade's
 * materials, a new account's inventory, and the shop catalog the server
 * actually serves (`GoodsShopService.catalog`). A new reward field, material,
 * loot item or catalog product with no row fails here.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, createAccount } from "../src/game/config";
import { GoodsShopService } from "../src/game/goodsShop";
import { InMemoryAccountRepository } from "../src/game/repository";
import { fixedClock } from "../src/game/clock";
import { describeItem, ITEM_DESCRIPTIONS } from "../web/src/lib/itemDescriptions";

/**
 * Reward fields that are not items: `gear` is equipment (its own panel, with
 * stats), `playerXp` is experience and `heroLevel` a level the tutorial's
 * battle raises its team to - neither is something held.
 */
const NOT_ITEMS = new Set(["gear", "playerXp", "heroLevel"]);

/** The keys of every object the config hands out as a reward or a grant. */
function rewardKeys(): Set<string> {
  const ids = new Set<string>();
  const walk = (o: unknown, key: string) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { for (const v of o) walk(v, key); return; }
    if (/reward|grant/i.test(key)) for (const k of Object.keys(o)) ids.add(k);
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) walk(v, k);
  };
  walk(DEFAULT_CONFIG, "");
  return ids;
}

/** What a dungeon win can drop besides gear: Gold, a scroll, loot items. */
function lootIds(): Set<string> {
  const ids = new Set<string>();
  for (const d of Object.values(DEFAULT_CONFIG.dungeons)) {
    if (d.loot.goldMax > 0) ids.add("gold");
    if (d.loot.scrollChance > 0) ids.add("scrolls");
    for (const it of d.loot.items) ids.add(it.itemId);
  }
  return ids;
}

function catalogIds(): Set<string> {
  const accounts = new InMemoryAccountRepository();
  const account = createAccount("item-desc", 1_000_000);
  account.playerLevel = 99; // every gate open: the catalog lists everything it sells
  accounts.save(account);
  const service = new GoodsShopService({ accounts, clock: fixedClock(1_000_000), config: DEFAULT_CONFIG });
  const view = service.catalog(account.id);
  return new Set(view.items.map((i) => i.item));
}

function allIds(): string[] {
  const ids = new Set<string>([
    ...rewardKeys(),
    ...lootIds(),
    DEFAULT_CONFIG.gear.upgrade.materials.iron,
    DEFAULT_CONFIG.gear.upgrade.materials.rekin,
    // A new account's inventory fields (`scrolls`, `premiumScrolls`); `items`
    // is the bag of materials, whose ids come from the loot and the upgrade.
    ...Object.keys(createAccount("x", 0).inventory).filter((k) => k !== "items"),
    ...catalogIds(),
  ]);
  return [...ids].filter((id) => !NOT_ITEMS.has(id)).sort();
}

describe("item descriptions", () => {
  it("collects the ids from the real sources", () => {
    const ids = allIds();
    // Values only those sources produce: the upgrade's materials, the
    // catalog's products, a new account's premium scrolls.
    expect(ids).toEqual(expect.arrayContaining(["gold", "upgradeq1", "upgradeq2", "energyRefill", "premiumScroll", "autoplayUnlock", "premiumScrolls"]));
  });

  it("has a description for every non-gear item the game can grant or sell", () => {
    const missing = allIds().filter((id) => !describeItem(id));
    expect(missing).toEqual([]);
  });

  it("writes every row as plain English: a name, a kind, an icon and one or two short sentences", () => {
    for (const [id, row] of Object.entries(ITEM_DESCRIPTIONS)) {
      // A hyphen joins two words ("Auto-play", the designer's name for it), never ends one.
      expect(row.name, id).toMatch(/^[A-Za-z]+(?:[ -][A-Za-z]+)*$/);
      expect(row.kind, id).toMatch(/^[A-Za-z][A-Za-z ]+$/);
      expect(row.icon, id).toMatch(/^\//);
      // ASCII only: no emoji, no non-English letters.
      expect(row.text, id).toMatch(/^[\x20-\x7e]+$/);
      const sentences = row.text.split(/(?<=\.)\s+/).filter(Boolean);
      expect(sentences.length, id).toBeGreaterThanOrEqual(1);
      expect(sentences.length, id).toBeLessThanOrEqual(2);
      expect(row.text.length, id).toBeLessThanOrEqual(160);
    }
  });
});
