/**
 * The HEROES screen's rules.
 *
 * Six tabs, three of them actions; a spell slot that says why it cannot be
 * bought; a defense team that is sent whole, never as a delta; a collection
 * that counts heroes rather than copies. Each was a decision in the scene this
 * replaces, and each is the kind that goes wrong quietly.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { HeroEntry } from "./heroEntries";
import {
  CONTENT_TABS, TABS, DEFENSE_MAX, DEFENSE_PANEL, SKILL_PANEL, defenseTitle,
  isContentTab, tabLabel, slotState, toggleDefense,
  collectionCatalog, collectionForElement,
  collectibleByElement, missingInElement, collectionTotals,
} from "./heroesLayout";

// From the repo, not from import.meta.url: vitest does not hand this file a
// file:// URL (same note as auraPipeline.test.ts).
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const TIERS = [{ requiredLevel: 10, goldCost: 500 }, { requiredLevel: 20, goldCost: 2000 }];
const hero = (over: Partial<HeroEntry> = {}): HeroEntry =>
  ({ instanceId: "h1", heroId: "aqua", name: "Aqua", rarity: "rare", element: "water", level: 10, ...over }) as HeroEntry;

describe("the tabs", () => {
  it("has three that switch content and three that act", () => {
    // A sixth lit frame would read as two tabs alight at once, so COLLECTION,
    // EQUIPMENT and FAVORITE never become the active tab.
    expect([...CONTENT_TABS]).toEqual(["info", "skill", "defense"]);
    for (const key of ["collection", "equipment", "favorite"]) {
      expect(isContentTab(key)).toBe(false);
    }
    // ...and every label on screen is one or the other, none left over.
    for (const label of TABS.labels) {
      const key = label.toLowerCase();
      const known = isContentTab(key) || ["collection", "equipment", "favorite"].includes(key);
      expect(known, label).toBe(true);
    }
  });

  it("puts FAVORITE's state in its LABEL, since the lit frame is taken", () => {
    expect(tabLabel("favorite", "FAVORITE", false)).toBe("FAVORITE");
    expect(tabLabel("favorite", "FAVORITE", true)).toBe("FAVORITED");
    // Every other tab's label is fixed.
    expect(tabLabel("skill", "SKILL", true)).toBe("SKILL");
  });

  it("draws each tab wider than it reads, so the panel can cover its edge", () => {
    // Sizing a tab to its visible width left every one with its own right
    // border butting against the panel instead of one continuous surface.
    expect(TABS.frameW).toBeGreaterThan(TABS.visibleW);
    // 58px apart, not the 64px height: the interiors blend while both gold
    // lines survive as a seam.
    expect(TABS.ys[1]! - TABS.ys[0]!).toBe(58);
    expect(TABS.ys[1]! - TABS.ys[0]!).toBeLessThan(TABS.h);
  });
});

describe("a spell slot", () => {
  const base = { unlockedSpells: 1, tiers: TIERS, heroLevel: 10, gold: 500, busy: false, maxSpells: 5 };

  it("is unlocked below the count, and locked far past it", () => {
    expect(slotState({ ...base, index: 0 }).kind).toBe("unlocked");
    expect(slotState({ ...base, index: 2 }).kind).toBe("locked");
  });

  it("offers only the slot RIGHT AFTER the last unlocked one", () => {
    // The engine's own rule: tiers[unlockedSpells - 1]. A slot further out has
    // no tier that applies yet.
    const next = slotState({ ...base, index: 1 });
    expect(next.kind).toBe("next");
    if (next.kind !== "next") return;
    expect(next.tier).toEqual(TIERS[0]);
    expect(slotState({ ...base, index: 3 }).kind).toBe("locked");
  });

  it("says WHY it cannot be bought, rather than sitting inert", () => {
    const poor = slotState({ ...base, index: 1, gold: 100 });
    expect(poor.kind === "next" && poor.eligible).toBe(false);
    expect(poor.kind === "next" && poor.label).toBe("Need 500g (have 100)");

    const low = slotState({ ...base, index: 1, heroLevel: 4 });
    expect(low.kind === "next" && low.label).toBe("Need Lv.10");

    const ready = slotState({ ...base, index: 1 });
    expect(ready.kind === "next" && ready.eligible).toBe(true);
    expect(ready.kind === "next" && ready.label).toBe("Lv.10 · 500g");
  });

  it("shows the level first when BOTH are missing", () => {
    // Levelling is the longer road; naming the gold first would send the
    // player to the wrong problem.
    const both = slotState({ ...base, index: 1, heroLevel: 4, gold: 0 });
    expect(both.kind === "next" && both.label).toBe("Need Lv.10");
  });

  it("past the hero's own spell count there is nothing to unlock, even with a tier and the gold", () => {
    // A hero of two spells with one unlocked: slot 2 (index 1) is next...
    expect(slotState({ ...base, index: 1, maxSpells: 2 }).kind).toBe("next");
    // ...and with both unlocked, the third slot is not "next" - the server
    // refuses it as ALL_SPELLS_UNLOCKED.
    const third = slotState({ ...base, unlockedSpells: 2, index: 2, maxSpells: 2 });
    expect(third).toEqual({ kind: "locked", reason: "This hero has 2 spells" });
  });

  it("names the reason a next slot is locked, for its tooltip", () => {
    expect(slotState({ ...base, index: 1, heroLevel: 4 })).toMatchObject({ reason: "The hero needs level 10 (now 4)" });
    expect(slotState({ ...base, index: 1, gold: 1234 - 1000 })).toMatchObject({ reason: "Needs 500 gold (you have 234)" });
    expect(slotState({ ...base, index: 1 })).toMatchObject({ reason: null });
  });

  it("goes quiet while a request is in flight", () => {
    const busy = slotState({ ...base, index: 1, busy: true });
    expect(busy.kind === "next" && busy.label).toBe("…");
  });
});

describe("the defense team", () => {
  it("adds, removes, and sends the whole list either way", () => {
    expect(toggleDefense([], "a")).toEqual(["a"]);
    expect(toggleDefense(["a", "b"], "a")).toEqual(["b"]);
    expect(toggleDefense(["a", "b"], "c")).toEqual(["a", "b", "c"]);
  });

  it("is a silent no-op when full, never an eviction", () => {
    // The same rule the active team has always had: a full team does nothing
    // rather than throwing somebody out to make room.
    const full = ["a", "b", "c", "d"];
    expect(full).toHaveLength(DEFENSE_MAX);
    expect(toggleDefense(full, "e")).toBeNull();
    // ...but removing from a full team still works.
    expect(toggleDefense(full, "b")).toEqual(["a", "c", "d"]);
  });
});

// The tab is the offline Arena's private team: one title at the top, centred,
// and the four slots centred in what is left - nothing else in the panel.
describe("the defense tab's layout", () => {
  const D = DEFENSE_PANEL;
  const panelBottom = SKILL_PANEL.y + SKILL_PANEL.h;

  it("titles itself with the count, and says nothing else", () => {
    expect(defenseTitle(2)).toBe("SELECT DEFENSE TEAM 2/4");
    expect(Object.keys(D)).not.toContain("explain");
    expect(Object.keys(D)).not.toContain("hint");
  });

  it("puts the title in the middle, a little below the panel's top edge", () => {
    expect(D.titleX).toBe(SKILL_PANEL.x + SKILL_PANEL.w / 2);
    expect(D.titleY - SKILL_PANEL.y).toBeGreaterThan(20);
    expect(D.titleY - SKILL_PANEL.y).toBeLessThan(60);
  });

  it("centres the slot row between the title and the panel's bottom", () => {
    const above = D.slotsY - (D.titleY + D.titleCap / 2);
    const below = panelBottom - (D.slotsY + D.slotSize);
    expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
    expect(above).toBeGreaterThan(0);
  });
});

describe("the collection", () => {
  it("counts HEROES, not copies, and keeps the best one", () => {
    const heroes = [
      hero({ instanceId: "a1", heroId: "aqua", level: 5 }),
      hero({ instanceId: "a2", heroId: "aqua", level: 20 }),
      hero({ instanceId: "b1", heroId: "lena", level: 3 }),
    ];
    const catalog = collectionCatalog(heroes);
    expect(catalog).toHaveLength(2);
    expect(catalog.find((h) => h.heroId === "aqua")!.instanceId).toBe("a2");
  });

  it("pages by element, rarest first", () => {
    const heroes = [
      hero({ instanceId: "1", heroId: "c", rarity: "common", element: "water" }),
      hero({ instanceId: "2", heroId: "m", rarity: "mythical", element: "water" }),
      hero({ instanceId: "3", heroId: "r", rarity: "rare", element: "water" }),
      hero({ instanceId: "4", heroId: "f", rarity: "epic", element: "fire" }),
    ];
    const page = collectionForElement(collectionCatalog(heroes), "water");
    expect(page.map((h) => h.rarity)).toEqual(["mythical", "rare", "common"]);
    expect(collectionForElement(collectionCatalog(heroes), "fire").map((h) => h.heroId)).toEqual(["f"]);
  });

  // A made-up pool: "x" sits in two tiers (it must count once), "ghost" has
  // no template (skipped), and the owned "starter" is in no tier at all.
  const pool = { common: ["w1", "w2", "x"], rare: ["x", "f1"], epic: ["ghost"] };
  const templates = { w1: { element: "water" }, w2: { element: "water" }, x: { element: "water" }, f1: { element: "fire" } };

  it("counts each element's missing heroes from the pool, owned ones and extras excluded", () => {
    const collectible = collectibleByElement(pool, templates);
    const catalog = collectionCatalog([
      hero({ instanceId: "1", heroId: "w1", element: "water" }),
      hero({ instanceId: "2", heroId: "starter", element: "water" }),
    ]);
    expect(missingInElement(catalog, "water", collectible)).toBe(2);
    expect(missingInElement(catalog, "fire", collectible)).toBe(1);
    expect(missingInElement(catalog, "ice", collectible)).toBe(0);
    expect(collectionTotals(catalog, collectible)).toEqual({ owned: 2, total: 5 });
  });
});

describe("the screen uses those rules", () => {
  it("routes every tab press through them, with no branch of its own", () => {
    const window = read("src/lib/equipment/Heroes.svelte");
    const fn = window.match(/function pressTab\([\s\S]*?\n  \}/);
    expect(fn, "pressTab").not.toBeNull();
    expect(fn![0]).toMatch(/if \(isContentTab\(key\)\)/);
  });

  it("waits for the server on every action, updating nothing optimistically", () => {
    const window = read("src/lib/equipment/Heroes.svelte");
    for (const fn of ["doUnlock", "toggleDefenseHero", "toggleFavorite"]) {
      const body = window.match(new RegExp(`async function ${fn}\\([\\s\\S]*?\\n  \\}`));
      expect(body, fn).not.toBeNull();
      expect(body![0], fn).toMatch(/await on/);
    }
    // No local copy of the favourite flag: the label and the roster dot both
    // read the hero entry, so they cannot drift.
    expect(window).not.toMatch(/let favorite = \$state/);
  });
});
