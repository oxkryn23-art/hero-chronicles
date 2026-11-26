/**
 * A Shop control the player cannot pay for is LOCKED (2026-10-19,
 * lib/ui/lockHint.ts): greyed, its reason on hover or a long press, and its
 * press asks nothing of the server - so the red error toast and its sound are
 * left to real failures. The server still refuses the same presses
 * (spend.ts, goodsShop.ts, dailyShop.ts, service.ts).
 *
 * Every lock reason below is built from numbers only this test's props hold
 * (a 37-Gold balance, a 4321-Gold price...), so a lock that read anything else
 * could not produce it.
 *
 * Everything the Shop sells for money is priced in Gold: Gold is earned in
 * play, the Shop sells none, so there is nowhere to send the press.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const played: string[] = [];
vi.mock("../audio", () => ({ play: (cue: string) => { played.push(cue); return null; } }));
vi.mock("./data/dailyOffers.js", () => ({ dailyOfferRows: (offers: unknown[] | null) => offers ?? [] }));

import Shop from "./Shop.svelte";
import ItemInfoHost from "../ItemInfoHost.svelte";
import { hideItemInfo } from "../itemInfo";
import { cardLock, refreshLock, arenaLock } from "./shopLocks";
import type { ShopCard } from "./shopOffers";

const realGetContext = HTMLCanvasElement.prototype.getContext;
const realToDataURL = HTMLCanvasElement.prototype.toDataURL;
beforeEach(() => {
  played.length = 0;
  const noop = (): unknown => new Proxy(() => {}, { get: (_t, k) => (k === "then" ? undefined : noop()), apply: () => noop() });
  HTMLCanvasElement.prototype.getContext = (() => noop()) as never;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
});
afterEach(() => {
  hideItemInfo();
  document.body.innerHTML = "";
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLCanvasElement.prototype.toDataURL = realToDataURL;
});

const account = (gold: number, points = 0) =>
  ({ gold, devTools: false, tutorial: { current: null }, arena: { points }, energy: 1, energyCap: 120 }) as never;
const daily = (refreshCost: number) =>
  ({ day: "2026-10-19", refreshesLeft: 3, refreshesPerDay: 5, refreshCost, msToReset: 3_600_000, offers: [] }) as never;
const catalog = {
  items: [
    { item: "premiumScroll", price: 73, available: true, perDay: 0, usedToday: 0, describe: "+1 premium scroll" },
    { item: "autoplayUnlock", price: 4321, available: true, perDay: 1, usedToday: 0, describe: "auto" },
  ],
} as never;

const byLabelStart = (c: HTMLElement, start: string) =>
  [...c.querySelectorAll("[aria-label]")].find((e) => e.getAttribute("aria-label")?.startsWith(start)) as HTMLElement | undefined;

describe("shopLocks", () => {
  const card = (over: Partial<ShopCard>): ShopCard =>
    ({ kind: "catalog", id: "x", name: "X", iconUrl: "", sub: null, subColor: "", tileRarity: "", currency: "gold", price: 10, soldOut: false, raw: null, ...over }) as ShopCard;

  it("a PREMIUM Gold spend locks below its price and not at it", () => {
    expect(cardLock(card({ price: 10 }), { gold: 9 })).toBe("Needs 10 Gold (you have 9)");
    expect(cardLock(card({ price: 10 }), { gold: 10 })).toBeNull();
  });

  it("a sold-out card has no lock: it is drawn as SOLD OUT", () => {
    expect(cardLock(card({ soldOut: true }), { gold: 0 })).toBeNull();
  });

  it("a Daily card short of Gold is a plain lock with its reason", () => {
    expect(cardLock(card({ kind: "gear", price: 12_400 }), { gold: 5 }))
      .toBe("Needs 12,400 Gold (you have 5)");
    expect(cardLock(card({ kind: "gear", price: 12_400 }), { gold: 12_400 })).toBeNull();
  });

  it("the REFRESH and an Arena row", () => {
    expect(refreshLock(1000, 2, { gold: 999 })).toBe("Needs 1,000 Gold (you have 999)");
    expect(refreshLock(1000, 2, { gold: 1000 })).toBeNull();
    expect(refreshLock(1000, 0, { gold: 0 })).toBeNull(); // exhausted is its own look
    expect(arenaLock(30, 29)).toBe("Needs 30 Arena Points (you have 29)");
  });
});

describe("the Shop's locked controls", () => {
  it("REFRESH with too little Gold is locked and asks nothing", async () => {
    const onRefreshDaily = vi.fn();
    const { container } = render(Shop, { props: { account: account(37), catalog: null, daily: daily(51), onRefreshDaily } });
    const btn = byLabelStart(container, "Refresh ")!;
    expect(btn.classList.contains("is-locked")).toBe(true);
    expect(btn.dataset.lockReason).toBe("Needs 51 Gold (you have 37)");
    await fireEvent.click(btn);
    expect(onRefreshDaily).not.toHaveBeenCalled();
    expect(played).toEqual([]);
  });

  it("REFRESH with enough Gold presses", async () => {
    const onRefreshDaily = vi.fn();
    const { container } = render(Shop, { props: { account: account(51), catalog: null, daily: daily(51), onRefreshDaily } });
    const btn = byLabelStart(container, "Refresh ")!;
    expect(btn.classList.contains("is-locked")).toBe(false);
    await fireEvent.click(btn);
    expect(onRefreshDaily).toHaveBeenCalledTimes(1);
  });

  it("a PREMIUM card short of Gold is locked and asks nothing", async () => {
    const onBuy = vi.fn();
    const { container } = render(Shop, { props: { account: account(41), catalog, initialTab: "premium", onBuy } });
    const scroll = byLabelStart(container, "Buy Premium Scroll for")!;
    expect(scroll.dataset.lockReason).toBe("Needs 73 Gold (you have 41)");
    expect(scroll.classList.contains("is-locked")).toBe(true);
    await fireEvent.click(scroll);
    expect(onBuy).not.toHaveBeenCalled();
    // Still the PREMIUM tab: the press went nowhere.
    expect(byLabelStart(container, "Buy Premium Scroll for")).toBe(scroll);
    expect(played).toEqual([]);
  });

  it("Auto-play has one price, in Gold: locked below it, bought through onBuy at it", async () => {
    const onBuy = vi.fn();
    const short = render(Shop, { props: { account: account(4320), catalog, initialTab: "premium", onBuy } });
    const locked = [...short.container.querySelectorAll("[aria-label]")].filter((e) => e.getAttribute("aria-label")?.startsWith("Buy Auto-play for")) as HTMLElement[];
    expect(locked).toHaveLength(1);
    expect(locked[0]!.dataset.lockReason).toBe("Needs 4,321 Gold (you have 4,320)");
    await fireEvent.click(locked[0]!);
    expect(onBuy).not.toHaveBeenCalled();
    short.unmount();
    const { container } = render(Shop, { props: { account: account(4321), catalog, initialTab: "premium", onBuy } });
    const btn = byLabelStart(container, "Buy Auto-play for 4321")!;
    expect(btn.classList.contains("is-locked")).toBe(false);
    await fireEvent.click(btn);
    expect(onBuy).toHaveBeenCalledWith("autoplayUnlock");
    expect(played).toEqual([]);
  });

  it("the detail panel's BUY carries the card's lock", async () => {
    const onBuy = vi.fn();
    render(ItemInfoHost);
    const { container } = render(Shop, { props: { account: account(2), catalog, initialTab: "premium", onBuy } });
    await fireEvent.click(byLabelStart(container, "Premium Scroll details")!);
    const buy = [...document.querySelectorAll(".iteminfo button")].find((b) => b.textContent === "Buy") as HTMLElement;
    expect(buy.dataset.lockReason).toBe("Needs 73 Gold (you have 2)");
    await fireEvent.click(buy);
    expect(onBuy).not.toHaveBeenCalled();
    expect(byLabelStart(container, "Buy Premium Scroll for")).toBeDefined();
  });

  it("an Arena row the player cannot afford says how many points it needs", async () => {
    const onArenaBuy = vi.fn();
    const rows = [{ item: "energy30", cost: 77, describe: "Energy x30" }];
    const { container } = render(Shop, { props: { account: account(0, 76), catalog: null, initialTab: "arena", arenaShop: rows, onArenaBuy } });
    const btn = byLabelStart(container, "Buy Energy x30 for")!;
    expect(btn.dataset.lockReason).toBe("Needs 77 Arena Points (you have 76)");
    await fireEvent.click(btn);
    expect(onArenaBuy).not.toHaveBeenCalled();
  });
});
