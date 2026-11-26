/**
 * The UPGRADE building's window: what it says, and that it says only what the
 * server answered.
 *
 * The rolls and their numbers are the server's (src/game/upgrade.ts; tests/
 * game/upgrade.test.ts holds them). What can go wrong HERE is the window
 * telling the player something the server did not: odds it worked out
 * itself, a failure that sounds like the piece survived when it was
 * destroyed, or the other way round. The quote fixtures below carry values no
 * client formula produces (a 37% chance, a 4,321 Gold cost), so a number on
 * screen can only have come from the quote.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "" }));

import Upgrade from "./Upgrade.svelte";
import {
  upgradeRows, resultText, failLine, blockedLine, chanceLine, tabIntro, costLines, statRows, canAfford, plus, CONFIRM_TEXT,
} from "./upgradeLayout";
import type { AccountView, GearInstance, UpgradeQuote, UpgradeResult } from "../api";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const piece = (over: Partial<GearInstance> = {}): GearInstance => ({
  id: "g-1", slot: "weapon", rarity: "rare", class: "hunter", requiredLevel: 5, itemId: "weapon-hunter-1",
  substats: [{ stat: "atk", percent: false, value: 40 }], baseDamage: 37, level: 2,
  ...over,
});

const QUOTE: UpgradeQuote = {
  enhance: {
    gearId: "g-1", level: 2, maxLevel: 5, nextLevel: 3, chancePct: 37,
    cost: { gold: 4321, iron: 4, rekin: 1 },
    current: { requiredLevel: 5, substats: [{ stat: "atk", percent: false, value: 48 }], baseDamage: 45 },
    next: { requiredLevel: 5, substats: [{ stat: "atk", percent: false, value: 52 }], baseDamage: 49 },
    onFail: "kept",
  },
  rarity: {
    gearId: "g-1", from: "rare", to: "epic", chancePct: 37, cost: { gold: 4321, iron: 8, rekin: 2 }, blocked: null,
    current: { requiredLevel: 5, substats: [{ stat: "atk", percent: false, value: 48 }], baseDamage: 45 },
    next: { requiredLevel: 10, substats: [{ stat: "atk", percent: false, value: 77 }], baseDamage: 101, newSubstats: 1 },
    onFail: "destroyed",
  },
};
const RICH = { gold: 1_000_000, iron: 100, rekin: 100 };

const result = (over: Partial<UpgradeResult>): UpgradeResult => ({
  kind: "enhance", gearId: "g-1", success: true, destroyed: false, chancePct: 37,
  cost: { gold: 4321, iron: 4, rekin: 1 }, before: { level: 2, rarity: "rare" }, after: { level: 3, rarity: "rare" },
  gear: null, roll: 7, ...over,
});

describe("the gear list", () => {
  it("lists every piece best first, named from the catalog, with who wears it", () => {
    const rows = upgradeRows({
      gear: [
        piece({ id: "a", rarity: "common", level: 0 }),
        piece({ id: "b", rarity: "legendary", level: 1, requiredLevel: 15 }),
        piece({ id: "c", rarity: "legendary", level: 4, requiredLevel: 15 }),
      ],
      heroes: [{ instanceId: "h1", name: "Dagerna", equipped: { weapon: "b" } }],
    });
    expect(rows.map((r) => r.id)).toEqual(["c", "b", "a"]);
    expect(rows[0]!.name).toBe("Jadewing Bow");
    expect(rows[1]!.wornBy).toBe("Dagerna");
    expect(rows[2]!.wornBy).toBeNull();
    expect(plus(4)).toBe(" +4");
    expect(plus(0)).toBe("");
  });
});

describe("what a failure does is said before and after, and the two can never be confused", () => {
  it("before: an enhance keeps the piece, a rarity roll destroys it", () => {
    expect(failLine("enhance", 2)).toBe("On a failure the item stays at +2 and the cost is spent.");
    expect(failLine("rarity", 0)).toMatch(/DESTROYED/);
    expect(failLine("enhance", 2)).not.toMatch(/destroy/i);
  });

  it("the footer's headline is the server's chance, and none when the server gives none", () => {
    expect(chanceLine("enhance", QUOTE)).toBe("To +3:  37% chance");
    expect(chanceLine("rarity", QUOTE)).toBe("To Epic:  37% chance");
    expect(chanceLine("rarity", { ...QUOTE, rarity: { ...QUOTE.rarity, to: null, chancePct: null, cost: null } })).toBeNull();
    // the tab's own line explains in words; a number there would be the client's
    expect(tabIntro("enhance")).not.toMatch(/\d+%/);
    expect(tabIntro("rarity")).not.toMatch(/\d/);
  });

  it("after: success, kept and destroyed are three different windows", () => {
    expect(resultText(result({}), "Hunter Weapon")).toEqual({ title: "SUCCESS", body: "Hunter Weapon is now +3.", tone: "success" });
    const kept = resultText(result({ success: false, after: { level: 2, rarity: "rare" } }), "Hunter Weapon");
    expect(kept.tone).toBe("kept");
    expect(kept.body).toMatch(/stays at \+2\. The item is kept/);
    const gone = resultText(result({ kind: "rarity", success: false, destroyed: true, after: null }), "Hunter Weapon");
    expect(gone.tone).toBe("destroyed");
    expect(gone.title).toBe("DESTROYED");
    expect(gone.body).toMatch(/was destroyed/);
    const up = resultText(result({ kind: "rarity", after: { level: 2, rarity: "epic" } }), "Hunter Weapon");
    expect(up.body).toBe("Hunter Weapon is now Epic.");
  });
});

describe("the button says why it cannot be pressed", () => {
  it("at +5, short of Gold, a worn piece on the rarity tab, a mythical", () => {
    expect(blockedLine("enhance", QUOTE, RICH)).toBeNull();
    expect(blockedLine("enhance", { ...QUOTE, enhance: { ...QUOTE.enhance, nextLevel: null } }, RICH)).toMatch(/\+5/);
    expect(blockedLine("enhance", QUOTE, { ...RICH, gold: 4320 })).toMatch(/Not enough/);
    expect(blockedLine("rarity", { ...QUOTE, rarity: { ...QUOTE.rarity, blocked: "equipped" } }, RICH)).toMatch(/Unequip/);
    // mythical is the top for every slot: no line names a slot (the developer, 2026-10-12)
    for (const from of ["legendary", "mythical"] as const) {
      expect(blockedLine("rarity", { ...QUOTE, rarity: { ...QUOTE.rarity, from, to: null, blocked: "max-rarity" } }, RICH))
        .toBe("This item is at the highest rarity.");
    }
    expect(canAfford(QUOTE.enhance.cost, RICH)).toBe(true);
  });

  it("lists each cost with what the player holds, marks a shortfall, and leaves out what is free", () => {
    const lines = costLines({ gold: 4321, iron: 4, rekin: 0 }, { gold: 5000, iron: 3, rekin: 0 });
    expect(lines).toEqual([
      { label: "4,321 Gold  (you have 5,000)", short: false },
      { label: "4 Iron  (you have 3)", short: true },
    ]);
  });
});

describe("every number is the quote's", () => {
  it("the stat table is the quote's now and next, verbatim, and names the new stats a rarity success adds", () => {
    const rows = statRows(QUOTE.rarity.current, QUOTE.rarity.next);
    expect(rows).toEqual([
      { label: "Base Damage", now: "45", next: "101", changed: true },
      { label: "Attack", now: "+48", next: "+77", changed: true },
      { label: "+1 new random stat", now: "", next: "?", changed: true },
    ]);
  });

  it("no formula on the client: neither file reads the server's tables or rolls anything", () => {
    for (const p of ["src/lib/upgrade/upgradeLayout.ts", "src/lib/upgrade/Upgrade.svelte"]) {
      const src = read(p);
      expect(src, p).not.toMatch(/from "[^"]*src\/game\/(config|upgrade|gear)"|bonusPctBySlot|goldRarityMult|enhanceBonus|Math\.random/);
    }
  });

  it("a roll sends the piece and a request id, nothing else", () => {
    const api = read("src/lib/api.ts");
    const calls = api.match(/upgrade(Enhance|Rarity): \(gearId: string\) =>[\s\S]*?\.then/g) ?? [];
    expect(calls).toHaveLength(2);
    for (const c of calls) expect(c).toMatch(/body: JSON\.stringify\(\{ gearId, upgradeId: crypto\.randomUUID\(\) \}\)/);
  });
});

describe("the window", () => {
  const account = {
    gold: 1_000_000,
    items: { upgradeq1: 100, upgradeq2: 100 },
    gear: [piece()],
    heroes: [],
  } as unknown as AccountView;

  async function open(onRarity: () => Promise<UpgradeResult | null>) {
    const onQuote = vi.fn(async () => QUOTE);
    const r = render(Upgrade, {
      props: { account, onQuote, onEnhance: async () => null, onRarity, initialTab: "rarity" },
    });
    await vi.waitFor(() => expect(r.container.textContent).toContain("37% chance"));
    return { ...r, onQuote };
  }

  it("says the chance, cost and stake on the window, asks only \"Are you sure?\", and says DESTROYED", async () => {
    const onRarity = vi.fn(async () => result({ kind: "rarity", success: false, destroyed: true, after: null }));
    const { container, onQuote, getAllByText } = await open(onRarity);
    expect(onQuote).toHaveBeenCalledWith("g-1");
    expect(container.textContent).toContain("4,321 Gold");
    expect(container.textContent).toContain("On a failure the item is DESTROYED");
    await fireEvent.click(container.querySelector('[aria-label="Raise the rarity"]')!);
    // one small confirm, with nothing in it but the question
    const doc = container.ownerDocument;
    expect(CONFIRM_TEXT).toBe("Are you sure?");
    expect(getAllByText(CONFIRM_TEXT)).toHaveLength(1);
    expect(doc.querySelector(".ui-confirm-body")).toBeNull();
    expect(doc.querySelector('[aria-label="NO"]')).not.toBeNull();
    expect(onRarity).not.toHaveBeenCalled();
    await fireEvent.click(doc.querySelector('[aria-label="YES"]')!);
    await vi.waitFor(() => expect(onRarity).toHaveBeenCalledWith("g-1"));
    await vi.waitFor(() => expect(container.ownerDocument.body.textContent).toContain("DESTROYED"));
    expect(container.ownerDocument.body.textContent).toContain("Jadewing Bow (Rare) was destroyed.");
  });

  it("NO closes the confirm and rolls nothing", async () => {
    const onRarity = vi.fn(async () => null);
    const { container, queryByText } = await open(onRarity);
    await fireEvent.click(container.querySelector('[aria-label="Raise the rarity"]')!);
    expect(queryByText(CONFIRM_TEXT)).not.toBeNull();
    await fireEvent.click(container.ownerDocument.querySelector('[aria-label="NO"]')!);
    expect(queryByText(CONFIRM_TEXT)).toBeNull();
    expect(onRarity).not.toHaveBeenCalled();
  });

  it("a tab is a control: pressing ENHANCE turns the footer to the enhance attempt", async () => {
    const { container } = await open(async () => null);
    const marked = () => [...container.ownerDocument.querySelectorAll(".up-tab-rule")].map((e) => e.getAttribute("data-tab"));
    expect(container.textContent).toContain("To Epic:  37% chance");
    expect(marked()).toEqual(["rarity"]);
    await fireEvent.click(container.querySelector('[aria-label="ENHANCE"]')!);
    await vi.waitFor(() => expect(container.textContent).toContain("To +3:  37% chance"));
    expect(marked()).toEqual(["enhance"]);
    expect(container.textContent).toContain("On a failure the item stays at +2");
    expect(container.textContent).not.toContain("DESTROYED");
  });
});
