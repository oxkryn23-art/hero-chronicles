/**
 * A daily limit on a Shop card is the server's, shown and never computed: the card
 * says what is left ("3/5 today"), its tooltip when one comes back, counted from the
 * catalog's arrival; spent, the whole card is locked and says why. Goods the server
 * does not limit say nothing.
 */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Shop from "./Shop.svelte";
import { limitLine, limitTip, premiumCards } from "./shopOffers";
import { installPcLayout, PC_QUERY } from "../pcLayout";

const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : k === "measureText" ? () => ({ width: 10 }) : anything),
  apply: () => anything,
});
let realGetContext: typeof HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  realGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
});
afterAll(() => { HTMLCanvasElement.prototype.getContext = realGetContext; });

const HOUR = 3_600_000;
const item = (o: Record<string, unknown>) => ({ available: true, perDay: 5, usedToday: 0, describe: "", ...o });
const catalog = (energy: Record<string, unknown>) => ({
  items: [
    item({ item: "energyRefill", price: 200, ...energy }),
    item({ item: "autoplayUnlock", price: 25, perDay: 1 }),
  ],
});
const account = { gold: 100_000, energy: 0, energyCap: 60, arena: { points: 0 } } as never;

describe("the words", () => {
  const limit = { left: 3, perDay: 5, nextBackInMs: 5 * HOUR };
  it("a card says what is left", () => {
    expect(limitLine(limit)).toBe("3/5 today");
  });
  it("the tooltip counts from the answer's arrival, not from the device's clock", () => {
    expect(limitTip(limit, 0)).toBe("3 of 5 left. One more in 05 : 00 : 00.");
    expect(limitTip(limit, HOUR)).toBe("3 of 5 left. One more in 04 : 00 : 00.");
  });
  it("spent, it says so; untouched, it says how the limit counts", () => {
    expect(limitTip({ left: 0, perDay: 5, nextBackInMs: HOUR }, 0)).toBe("Daily limit reached (0/5). One more in 01 : 00 : 00.");
    expect(limitTip({ left: 5, perDay: 5, nextBackInMs: null }, 0)).toBe("5 of 5 left. The limit counts the last 24 hours.");
  });
  it("the limit is what the server sent, and only what it sent", () => {
    const [energy, auto] = premiumCards({ catalog: catalog({ dailyLimit: { left: 1, perDay: 77, nextBackInMs: 9 } }) as never, devTools: false });
    expect(energy!.limit).toEqual({ left: 1, perDay: 77, nextBackInMs: 9 });
    expect(auto!.limit).toBeUndefined();
  });
});

describe("the card", () => {
  let stopPc: () => void = () => {};
  beforeEach(() => {
    const mq = { matches: true, addEventListener() {}, removeEventListener() {} };
    stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
  });
  afterEach(() => { stopPc(); vi.useRealTimers(); });

  const open = (c: unknown, extra: Record<string, unknown> = {}) =>
    render(Shop, { props: { account, catalog: c as never, initialTab: "premium" as const, ...extra } });

  it("shows x/y on a limited card and nothing on the rest, with no lock while some are left", () => {
    const r = open(catalog({ dailyLimit: { left: 3, perDay: 5, nextBackInMs: HOUR } }));
    const lines = [...r.container.querySelectorAll(".shop-limit")].map((e) => e.textContent);
    expect(lines).toEqual(["3/5 today"]);
    expect(r.container.querySelector(".shop-cardlock")).toBeNull();
  });

  it("tells when one comes back, on hover", async () => {
    const r = open(catalog({ dailyLimit: { left: 3, perDay: 5, nextBackInMs: HOUR } }));
    await fireEvent.pointerEnter(r.container.querySelector(".shop-limit")!, { pointerType: "mouse" });
    expect(document.getElementById("lock-tip")?.textContent).toMatch(/^3 of 5 left\. One more in 0[01] : /);
  });

  it("spent, the whole card is locked: the tooltip says why and the press buys nothing", async () => {
    const onBuy = vi.fn();
    const r = open(catalog({ available: false, unavailableLabel: "SOLD OUT TODAY", dailyLimit: { left: 0, perDay: 5, nextBackInMs: HOUR } }), { onBuy });
    const lock = r.container.querySelector(".shop-cardlock") as HTMLElement;
    expect(lock).not.toBeNull();
    expect(lock.querySelector(".ui-padlock")).not.toBeNull();
    expect(screen.getByText("0/5 today")).toBeTruthy();
    await fireEvent.pointerEnter(lock, { pointerType: "mouse" });
    expect(document.getElementById("lock-tip")?.textContent).toMatch(/^Daily limit reached \(0\/5\)\./);
    await fireEvent.click(lock);
    expect(onBuy).not.toHaveBeenCalled();
  });

  it("asks the server again when a limit has given one back, and once", async () => {
    vi.useFakeTimers();
    const onCatalogDue = vi.fn();
    open(catalog({ dailyLimit: { left: 0, perDay: 5, nextBackInMs: 2000 } }), { onCatalogDue });
    await vi.advanceTimersByTimeAsync(1000);
    expect(onCatalogDue).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(onCatalogDue).toHaveBeenCalledTimes(1);
  });

  it("REFRESH says how many are left and when they come back, and still presses", async () => {
    const onRefreshDaily = vi.fn();
    const r = render(Shop, { props: { account, catalog: null, initialTab: "daily" as const, onRefreshDaily, daily: { offers: [], refreshesLeft: 2, refreshesPerDay: 3, refreshCost: 50, msToReset: HOUR } as never } });
    const btn = r.getByRole("button", { name: "Refresh 2 / 3" });
    await fireEvent.pointerEnter(btn, { pointerType: "mouse" });
    expect(document.getElementById("lock-tip")?.textContent).toMatch(/^2\/3 refreshes left today\. New ones in /);
    await fireEvent.click(btn);
    await fireEvent.keyDown(btn, { key: "Enter" });
    expect(onRefreshDaily).toHaveBeenCalledTimes(2);
  });

  it("a shelf's sold card says when the next shelf comes", async () => {
    const offer = { id: "o1", name: "Ring", slot: "ring", rarity: "rare", itemId: null, currency: "gold", price: 10, soldOut: true, requiredLevel: 1, substats: [] };
    const r = render(Shop, { props: { account, catalog: null, initialTab: "daily" as const, daily: { offers: [offer], refreshesLeft: 1, refreshesPerDay: 3, refreshCost: 50, msToReset: HOUR } as never } });
    await fireEvent.pointerEnter(r.container.querySelector(".shop-soldtip")!, { pointerType: "mouse" });
    expect(document.getElementById("lock-tip")?.textContent).toMatch(/^Sold out on this shelf\. A new shelf in /);
  });

  it("REFRESH spent: locked, with the same words, and no press", async () => {
    const onRefreshDaily = vi.fn();
    const r = render(Shop, { props: { account, catalog: null, initialTab: "daily" as const, onRefreshDaily, daily: { offers: [], refreshesLeft: 0, refreshesPerDay: 3, refreshCost: 50, msToReset: HOUR } as never } });
    const btn = r.getByRole("button", { name: "Refresh 0 / 3" });
    await fireEvent.click(btn);
    expect(onRefreshDaily).not.toHaveBeenCalled();
    expect(btn.dataset.lockReason).toMatch(/^0\/3 refreshes left today/);
  });
});
