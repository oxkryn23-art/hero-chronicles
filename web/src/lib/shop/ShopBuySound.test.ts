/**
 * Every Daily Shop offer is a real Gold purchase (since 2026-10-28; until
 * then a placebo that marked itself sold in this window and played shop.buy).
 * The window hands it to `onDailyBuy` - the server takes the price, App plays
 * the sound - and changes nothing itself. An offer the player cannot afford is LOCKED
 * (lockHint.ts): greyed, its reason on hover, its press goes nowhere and
 * plays nothing. The offer itself stays on the shelf at its price.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const played: string[] = [];
vi.mock("../audio", () => ({ play: (cue: string) => { played.push(cue); return null; } }));
// a common offer and a mythical one (a premium Gold band), fixed, as the server's shelf; their names
// as given (the real mapping names a piece after its catalog art)
vi.mock("./data/dailyOffers.js", () => ({ dailyOfferRows: (offers: unknown[] | null) => offers ?? [] }));
const daily = {
  day: "2026-10-11", refreshesLeft: 5, refreshesPerDay: 5, refreshCost: 50, msToReset: 3_600_000,
  offers: [
    { id: "o-gold", name: "Gold Ring", itemId: "ring_common", rarity: "common", price: 300 },
    { id: "o-myth", name: "Moon Ring", itemId: "ring_common", rarity: "mythical", price: 12_400 },
  ],
} as never;

import Shop from "./Shop.svelte";

const account = (gold: number) => ({ gold, devTools: false, tutorial: { current: null } }) as never;
const buyButton = (c: HTMLElement, name: string) =>
  [...c.querySelectorAll("[aria-label]")].find((e) => e.getAttribute("aria-label")?.startsWith(`Buy ${name} for`)) as HTMLElement | undefined;

/** jsdom has no 2D canvas, and the Shop paints its frames: a context whose
 *  every method is a no-op (and whose gradients are too) is enough here. */
const realGetContext = HTMLCanvasElement.prototype.getContext;
const realToDataURL = HTMLCanvasElement.prototype.toDataURL;
function stubCanvas() {
  const noop = (): unknown => new Proxy(() => {}, { get: (_t, k) => (k === "then" ? undefined : noop()), apply: () => noop() });
  HTMLCanvasElement.prototype.getContext = (() => noop()) as never;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
}

beforeEach(() => { played.length = 0; stubCanvas(); });
afterEach(() => {
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLCanvasElement.prototype.toDataURL = realToDataURL;
});

describe("the Daily Shop's buy sound", () => {
  it("an affordable Gold offer goes to the server - the window neither plays a sound nor marks it sold", async () => {
    const bought: string[] = [];
    const { container } = render(Shop, { props: { account: account(1000), catalog: null, daily, onDailyBuy: (id: string) => bought.push(id) } });
    await fireEvent.click(buyButton(container, "Gold Ring")!);
    expect(bought).toEqual(["o-gold"]);
    expect(played).toEqual([]);
    expect(buyButton(container, "Gold Ring")).toBeDefined();
  });

  it("a Gold offer the player cannot afford is locked: greyed, its reason, no sound, asks nothing of the server, stays", async () => {
    const bought: string[] = [];
    const { container } = render(Shop, { props: { account: account(299), catalog: null, daily, onDailyBuy: (id: string) => bought.push(id) } });
    const btn = buyButton(container, "Gold Ring")!;
    expect(btn.classList.contains("is-locked")).toBe(true);
    expect(btn.dataset.lockReason).toBe("Needs 300 Gold (you have 299)");
    await fireEvent.click(btn);
    expect(bought).toEqual([]);
    expect(played).toEqual([]);
    expect(buyButton(container, "Gold Ring")).toBeDefined();
  });

  it("a premium-band offer is Gold too: affordable, it goes to the server", async () => {
    const bought: string[] = [];
    const { container } = render(Shop, { props: { account: account(12_400), catalog: null, daily, onDailyBuy: (id: string) => bought.push(id) } });
    await fireEvent.click(buyButton(container, "Moon Ring")!);
    expect(bought).toEqual(["o-myth"]);
    expect(played).toEqual([]);
  });

  it("a premium-band offer short of Gold stays on the shelf, locked, and asks nothing of the server", async () => {
    const bought: string[] = [];
    const { container } = render(Shop, { props: { account: account(12_399), catalog: null, daily, onDailyBuy: (id: string) => bought.push(id) } });
    const btn = buyButton(container, "Moon Ring")!;
    expect(btn.classList.contains("is-locked")).toBe(true);
    expect(btn.dataset.lockReason).toBe("Needs 12,400 Gold (you have 12,399)");
    await fireEvent.click(btn);
    expect(bought).toEqual([]);
    expect(played).toEqual([]);
    expect(buyButton(container, "Moon Ring")).toBeDefined();
  });

});
