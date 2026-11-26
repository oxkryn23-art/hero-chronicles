/**
 * The ARENA SHOP tab (the developer, 2026-10-12): the Arena's own shop moved
 * into the Shop. It lists the server's `pvp.arenaShop` rows - fed the real
 * config here, so a tab that listed a copy of them would fail the day the two
 * drift - buys through `onArenaBuy` with the row's own item id, and refuses a
 * row the player has too few Arena Points for, as the old window's disabled
 * button did.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { arenaCards, arenaDescribes } from "./shopOffers";
import { TABS } from "./shopLayout";

vi.mock("../audio", () => ({ play: () => null }));

import Shop from "./Shop.svelte";

const rows = DEFAULT_CONFIG.pvp.arenaShop;
const cheapest = [...rows].sort((a, b) => a.cost - b.cost)[0]!;
const dearest = [...rows].sort((a, b) => b.cost - a.cost)[0]!;

const account = (points: number) =>
  ({ gold: 0, devTools: false, tutorial: { current: null }, arena: { points } }) as never;
const buyButton = (c: HTMLElement, name: string) =>
  [...c.querySelectorAll("[aria-label]")].find((e) => e.getAttribute("aria-label")?.startsWith(`Buy ${name} for`)) as HTMLElement | undefined;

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

describe("the Arena Shop's cards", () => {
  it("are the server's rows, in order, named and priced by them", () => {
    const cards = arenaCards(rows, 0);
    expect(cards.map((c) => [c.id, c.name, c.price])).toEqual(rows.map((r) => [r.item, r.describe, r.cost]));
  });

  it("are closed exactly while the player has fewer points than the row costs", () => {
    expect(arenaCards([cheapest], cheapest.cost - 1)[0]!.soldOut).toBe(true);
    expect(arenaCards([cheapest], cheapest.cost)[0]!.soldOut).toBe(false);
  });

  it("each open the item panel's description of what they grant", () => {
    for (const c of arenaCards(rows, 0)) expect(arenaDescribes(c)).not.toBeNull();
  });
});

describe("the ARENA SHOP tab", () => {
  it("is the Shop's third tab", () => {
    expect(TABS.keys).toContain("arena");
    expect(TABS.labels[TABS.keys.indexOf("arena")]).toBe("ARENA SHOP");
  });

  it("buys an affordable row through onArenaBuy with the row's own item id", async () => {
    const onArenaBuy = vi.fn();
    const { container } = render(Shop, {
      props: { account: account(cheapest.cost), catalog: null, initialTab: "arena", arenaShop: rows, onArenaBuy },
    });
    await fireEvent.click(buyButton(container, cheapest.describe)!);
    expect(onArenaBuy).toHaveBeenCalledWith(cheapest.item);
  });

  it("does not ask the server for a row the player cannot afford", async () => {
    const onArenaBuy = vi.fn();
    const { container } = render(Shop, {
      props: { account: account(dearest.cost - 1), catalog: null, initialTab: "arena", arenaShop: rows, onArenaBuy },
    });
    await fireEvent.click(buyButton(container, dearest.describe)!);
    expect(onArenaBuy).not.toHaveBeenCalled();
  });

  it("shows the player's Arena Points", () => {
    const { container } = render(Shop, {
      props: { account: account(4321), catalog: null, initialTab: "arena", arenaShop: rows },
    });
    expect(container.textContent).toContain("Arena Points");
    expect(container.textContent).toContain("4321");
  });
});
