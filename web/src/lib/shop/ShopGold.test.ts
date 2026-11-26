/**
 * The Shop speaks Gold only: the phone header has
 * an energy pill and a Gold pill and nothing else, REFRESH is priced in Gold
 * and asks the server (which charges it), and PREMIUM's goods - the energy
 * refill, the premium scroll and Auto-play - are priced in Gold with the Gold
 * icon and bought through the goods shop (onBuy). Gold is earned in play: the
 * Shop has no tab that sells it.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../audio", () => ({ play: () => null }));
vi.mock("./data/dailyOffers.js", () => ({ dailyOfferRows: (offers: unknown[] | null) => offers ?? [] }));

import Shop from "./Shop.svelte";
import { TABS } from "./shopLayout";

// A refresh cost and prices no other number on the window could produce.
const daily = {
  day: "2026-11-15", refreshesLeft: 3, refreshesPerDay: 5, refreshCost: 1037, msToReset: 3_600_000,
  offers: [{ id: "o-ring", name: "Moon Ring", itemId: "ring_common", rarity: "mythical", price: 10_403 }],
} as never;
const account = { gold: 98_765, energy: 10, energyCap: 120, devTools: false, tutorial: { current: null }, arena: { points: 0 } } as never;
const catalog = {
  items: [
    { item: "premiumScroll", price: 4_011, available: true, perDay: 0, usedToday: 0, describe: "+1 premium scroll" },
    { item: "autoplayUnlock", price: 40_017, available: true, perDay: 1, usedToday: 0, describe: "auto" },
  ],
};

const realGetContext = HTMLCanvasElement.prototype.getContext;
const realToDataURL = HTMLCanvasElement.prototype.toDataURL;
beforeEach(() => {
  const noop = (): unknown => new Proxy(() => {}, { get: (_t, k) => (k === "then" ? undefined : noop()), apply: () => noop() });
  HTMLCanvasElement.prototype.getContext = (() => noop()) as never;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
});
afterEach(() => {
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLCanvasElement.prototype.toDataURL = realToDataURL;
});

const pills = (c: HTMLElement) =>
  [...c.querySelectorAll("[aria-label$=' details']")].map((e) => e.getAttribute("aria-label")!).filter((l) => /^(energy|gold) details$/.test(l));
const buyButton = (c: HTMLElement, name: string) =>
  [...c.querySelectorAll("[aria-label]")].find((e) => e.getAttribute("aria-label")?.startsWith(`Buy ${name} for`)) as HTMLElement | undefined;

describe("the Shop in Gold", () => {
  it("the header shows energy and Gold, on every tab - no gem pill, no gem art", () => {
    for (const tab of TABS.keys) {
      const { container, unmount } = render(Shop, { props: { account, catalog, daily, initialTab: tab } });
      expect(pills(container), tab).toEqual(["energy details", "gold details"]);
      expect(container.textContent, tab).toContain("98765");
      expect(container.innerHTML, tab).not.toMatch(/gem\.png/);
      unmount();
    }
  });

  it("has no tab that sells a currency", () => {
    expect(TABS.keys).toEqual(["daily", "premium", "arena"]);
  });

  it("REFRESH shows its Gold price and asks the server, once per press", async () => {
    let asked = 0;
    const { container } = render(Shop, { props: { account, catalog: null, daily, onRefreshDaily: () => asked++ } });
    const refresh = [...container.querySelectorAll("[aria-label]")].find((e) => /refresh 3 \/ 5/i.test(e.getAttribute("aria-label") ?? "")) as HTMLElement;
    expect(refresh).toBeDefined();
    expect(refresh.textContent).toContain("1037");
    expect(refresh.querySelector("img")?.getAttribute("src")).toBe("/hud/gold.png");
    await fireEvent.click(refresh);
    expect(asked).toBe(1);
  });

  it("a Daily Shop card is priced in Gold", () => {
    const { container } = render(Shop, { props: { account: { ...(account as object), gold: 1_000_000 } as never, catalog, daily } });
    const buy = buyButton(container, "Moon Ring")!;
    expect(buy, "a buy button").toBeDefined();
    expect(buy.textContent).toContain("10403");
    expect(buy.querySelector("img")?.getAttribute("src")).toBe("/hud/gold.png");
  });

  it("PREMIUM's cards are priced in Gold, one price each, and go to onBuy", async () => {
    const bought: string[] = [];
    const { container } = render(Shop, { props: { account, catalog, daily, initialTab: "premium", onBuy: (i: string) => bought.push(i) } });
    const scroll = buyButton(container, "Premium Scroll")!;
    expect(scroll, "a buy button").toBeDefined();
    expect(scroll.querySelector("img")?.getAttribute("src")).toBe("/hud/gold.png");
    expect(scroll.textContent).toContain("4011");
    await fireEvent.click(scroll);
    expect(bought).toEqual(["premiumScroll"]);
    // Auto-play: ONE price, the server's Gold price - no second (gem) route.
    const auto = [...container.querySelectorAll("[aria-label]")].filter((e) => e.getAttribute("aria-label")?.startsWith("Buy Auto-play for"));
    expect(auto).toHaveLength(1);
    expect(auto[0]!.textContent).toContain("40017");
  });
});
