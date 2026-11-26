/**
 * The non-gear item panel: everything that is not a piece of gear (summon
 * scrolls, currencies, shop goods, materials) opens the shared item panel
 * with its description from itemDescriptions.ts — on hover (a preview) and
 * on click (pinned).
 *
 * Mounted for real with the one ItemInfoHost the app mounts, so what is
 * checked is the text a player would read in the panel, not a store value.
 * The Shop's own cards are in shop/ShopItemInfo.test.ts.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import ChestReward from "./ChestReward.svelte";
import ItemInfoHost from "./ItemInfoHost.svelte";
import ResourceChips from "./ResourceChips.svelte";
import { ITEM_DESCRIPTIONS, describeItem } from "./itemDescriptions";
import { itemInfo, hideItemInfo } from "./itemInfo";
import { rollDailyShelf } from "../../../src/game/dailyShop";
import { DEFAULT_CONFIG } from "../../../src/game/config";

// The reward panel's rarity glow paints into a 2d canvas jsdom does not have
// (the same stub rewardSlots.test.ts installs, "2d" only).
beforeAll(() => {
  const proto = HTMLCanvasElement.prototype as unknown as { __itemDescStub?: boolean; getContext: unknown };
  if (proto.__itemDescStub) return;
  const fake = {
    clearRect() {}, drawImage() {}, fillRect() {}, save() {}, restore() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    set globalCompositeOperation(_v: string) {}, set fillStyle(_v: unknown) {},
  };
  proto.getContext = (type: string) => (type === "2d" ? fake : null);
  proto.__itemDescStub = true;
});
afterEach(() => hideItemInfo());

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
/** The panel the host draws: the preview or the pinned one. */
const panel = (kind: "preview" | "pinned") =>
  document.querySelector(kind === "preview" ? ".host.preview .iteminfo" : ".host:not(.preview) .iteminfo");

describe("the Daily Shop's prices", () => {
  it("every Daily Shop offer is priced in Gold, and Gold has a description", () => {
    // Rolled from the server's real roll (dailyShop.ts), many times: no offer
    // names a currency of its own any more - its price is Gold.
    for (let i = 0; i < 60; i++) {
      for (const o of rollDailyShelf(`c${i}`, DEFAULT_CONFIG, { showcase: true })) {
        expect(o, o.id).not.toHaveProperty("currency");
        expect(o.price, o.id).toBeGreaterThan(0);
      }
    }
    expect(describeItem("gold")).not.toBeNull();
  });
});

describe("the dungeon reward panel", () => {
  async function rewardWith(drops: unknown[]) {
    render(ItemInfoHost);
    const { container } = render(ChestReward, {
      props: { drops: drops as never, heroes: [], gold: 10, xp: 5, onContinue: () => {} },
    });
    await fireEvent.click(await screen.findByLabelText("Open chest", {}, { timeout: 4000 }));
    await tick();
    return [...container.querySelectorAll(".islot")] as HTMLElement[];
  }
  const SCROLLS = { src: "/summon/scroll-basic.png?v=2", label: "x2 Scroll", glow: "neutral", item: "scrolls", amount: 2 };
  const MATERIAL = { src: null, label: "Upgrade Material I x3", glow: "neutral", item: "upgradeq1", amount: 3 };

  it("hovering a scroll's slot previews its description", async () => {
    const [slot] = await rewardWith([SCROLLS]);
    await fireEvent.pointerEnter(slot!);
    await tick();
    expect(text(panel("preview")?.querySelector(".name"))).toBe(ITEM_DESCRIPTIONS.scrolls.name);
    expect(text(panel("preview")?.querySelector(".desc"))).toBe(ITEM_DESCRIPTIONS.scrolls.text);
    // No rarity, so the name alone, and no tag beside it (2026-10-11).
    expect(panel("preview")?.querySelector(".chip")).toBeNull();
    await fireEvent.pointerLeave(slot!);
    await tick();
    expect(panel("preview")).toBeNull();
  });

  it("clicking a material's slot pins its description, with how many dropped", async () => {
    const [, slot] = await rewardWith([SCROLLS, MATERIAL]);
    await fireEvent.click(slot!);
    await tick();
    const pinned = panel("pinned");
    expect(text(pinned?.querySelector(".desc"))).toBe(ITEM_DESCRIPTIONS.upgradeq1.text);
    expect([...(pinned?.querySelectorAll(".req .k, .req .v") ?? [])].map(text)).toEqual(["Amount", "3"]);
    // No stats and no required level: that is gear's half of the panel.
    expect(text(pinned)).not.toMatch(/Requires|No stats/);
    // A click anywhere else closes it, as it does for a gear slot.
    await fireEvent.pointerDown(document.body);
    await tick();
    expect(panel("pinned")).toBeNull();
  });

  it("a gear slot still opens the gear panel, not a description", async () => {
    const gear = { id: "g1", slot: "ring", rarity: "rare", class: null, requiredLevel: 5, itemId: "ring-all-1", baseDamage: 0, substats: [] };
    const [slot] = await rewardWith([{ src: "/items/ring-all-1.png", label: "rare ring", glow: "rare", gear }]);
    await fireEvent.click(slot!);
    await tick();
    expect(get(itemInfo).pinned?.gear?.slot).toBe("ring");
    expect(panel("pinned")?.querySelector(".desc")).toBeNull();
    expect(text(panel("pinned"))).toMatch(/Requires/);
  });
});

describe("a currency chip (itemInfoTrigger)", () => {
  const account = { gold: 1200, energy: 30, energyCap: 120 } as never;

  it("hover previews, click pins, a second click on the same chip closes it", async () => {
    render(ItemInfoHost);
    const { container } = render(ResourceChips, { props: { account } });
    const [gold] = [...container.querySelectorAll(".r")] as HTMLElement[];
    await fireEvent.pointerEnter(gold!);
    await tick();
    expect(text(panel("preview")?.querySelector(".desc"))).toBe(ITEM_DESCRIPTIONS.gold.text);
    await fireEvent.pointerDown(gold!);
    await fireEvent.click(gold!);
    await tick();
    expect(panel("preview")).toBeNull();
    expect(text(panel("pinned")?.querySelector(".desc"))).toBe(ITEM_DESCRIPTIONS.gold.text);
    // The host closes it on the press; the click that follows must not reopen it.
    await fireEvent.pointerDown(gold!);
    await fireEvent.click(gold!);
    await tick();
    expect(panel("pinned")).toBeNull();
  });

  it("each chip names its own item", async () => {
    render(ItemInfoHost);
    const { container } = render(ResourceChips, { props: { account } });
    const chips = [...container.querySelectorAll(".r")] as HTMLElement[];
    const names: string[] = [];
    for (const chip of chips) {
      await fireEvent.pointerEnter(chip);
      await tick();
      names.push(text(panel("preview")?.querySelector(".name")));
      await fireEvent.pointerLeave(chip);
    }
    expect(names).toEqual([ITEM_DESCRIPTIONS.gold.name, ITEM_DESCRIPTIONS.energy.name]);
  });
});
