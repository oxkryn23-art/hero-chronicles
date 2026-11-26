/**
 * The Shop's non-gear cards and currency pills open the shared item panel with
 * their description (itemDescriptions.ts): hover previews it beside the card,
 * a click pins it where a gear card's detail goes, with BUY where the card
 * sells. The Daily Shop's offers themselves are untouched - only the panel
 * is new.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../audio", () => ({ play: () => null }));
vi.mock("./data/dailyOffers.js", () => ({ dailyOfferRows: (offers: unknown[] | null) => offers ?? [] }));
// The server's shelf, one fixed Gold offer.
const daily = {
  day: "2026-10-11", refreshesLeft: 5, refreshesPerDay: 5, refreshCost: 50, msToReset: 3_600_000,
  offers: [{ id: "o-gold", name: "Gold Ring", itemId: "ring-all-1", slot: "ring", rarity: "common", price: 300 }],
} as never;

import Shop from "./Shop.svelte";
import ItemInfoHost from "../ItemInfoHost.svelte";
import { ITEM_DESCRIPTIONS } from "../itemDescriptions";
import { hideItemInfo } from "../itemInfo";

const realGetContext = HTMLCanvasElement.prototype.getContext;
const realToDataURL = HTMLCanvasElement.prototype.toDataURL;
beforeEach(() => {
  const noop = (): unknown => new Proxy(() => {}, { get: (_t, k) => (k === "then" ? undefined : noop()), apply: () => noop() });
  HTMLCanvasElement.prototype.getContext = (() => noop()) as never;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
});
afterEach(() => {
  hideItemInfo();
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLCanvasElement.prototype.toDataURL = realToDataURL;
});

const account = { gold: 1000, energy: 10, energyCap: 120, devTools: false, tutorial: { current: null } } as never;
const catalog = {
  items: [
    { item: "energyRefill", price: 10, available: true, perDay: 5, usedToday: 0, describe: "+60 energy" },
    { item: "premiumScroll", price: 20, available: true, perDay: 10, usedToday: 0, describe: "+1 premium scroll" },
  ],
} as never;

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const panel = (kind: "preview" | "pinned") =>
  document.querySelector(kind === "preview" ? ".host.preview .iteminfo" : ".host:not(.preview) .iteminfo");
const byLabel = (c: HTMLElement, label: string) =>
  [...c.querySelectorAll("[aria-label]")].find((e) => e.getAttribute("aria-label") === label) as HTMLElement | undefined;

function mount(props: Record<string, unknown> = {}) {
  render(ItemInfoHost);
  return render(Shop, { props: { account, catalog, daily, initialTab: "premium", ...props } }).container;
}

describe("the Shop's non-gear cards", () => {
  it("hovering a catalog card previews its description", async () => {
    const c = mount();
    const card = byLabel(c, "Premium Scroll details")!;
    expect(card).toBeDefined();
    await fireEvent.pointerEnter(card);
    await tick();
    expect(text(panel("preview")?.querySelector(".name"))).toBe(ITEM_DESCRIPTIONS.premiumScrolls.name);
    expect(text(panel("preview")?.querySelector(".desc"))).toBe(ITEM_DESCRIPTIONS.premiumScrolls.text);
    await fireEvent.pointerLeave(card);
    await tick();
    expect(panel("preview")).toBeNull();
  });

  it("clicking one pins its description with the card's own BUY", async () => {
    const onBuy = vi.fn();
    const c = mount({ onBuy });
    await fireEvent.click(byLabel(c, "Premium Scroll details")!);
    await tick();
    const pinned = panel("pinned");
    // The shop sells `premiumScroll` into the inventory's premium scrolls: one row.
    expect(text(pinned?.querySelector(".desc"))).toBe(ITEM_DESCRIPTIONS.premiumScrolls.text);
    const buy = [...(pinned?.querySelectorAll("button") ?? [])].find((b) => text(b) === "Buy")!;
    await fireEvent.click(buy);
    expect(onBuy).toHaveBeenCalledWith("premiumScroll");
    await tick();
    expect(panel("pinned")).toBeNull();
  });

  it("the tutorial's free scrolls describe the Basic Scroll, with no BUY", async () => {
    const c = mount({ initialTab: "daily", tutorialScrolls: 2 });
    await fireEvent.click(byLabel(c, "Basic Scroll x2 details")!);
    await tick();
    expect(text(panel("pinned")?.querySelector(".desc"))).toBe(ITEM_DESCRIPTIONS.scrolls.text);
    expect(panel("pinned")?.querySelector("button")).toBeNull();
  });

  it("a currency pill previews and pins what it is - the Gold pill the Gold", async () => {
    const c = mount();
    const pill = byLabel(c, "gold details")!;
    await fireEvent.pointerEnter(pill);
    await tick();
    expect(text(panel("preview")?.querySelector(".desc"))).toBe(ITEM_DESCRIPTIONS.gold.text);
    await fireEvent.click(pill);
    await tick();
    expect(text(panel("pinned")?.querySelector(".desc"))).toBe(ITEM_DESCRIPTIONS.gold.text);
  });

  it("a Daily Shop gear card still opens the gear panel", async () => {
    const c = mount({ initialTab: "daily" });
    await fireEvent.click(byLabel(c, "Gold Ring details")!);
    await tick();
    expect(panel("pinned")?.querySelector(".desc")).toBeNull();
    expect(text(panel("pinned"))).toMatch(/Requires/);
  });
});
