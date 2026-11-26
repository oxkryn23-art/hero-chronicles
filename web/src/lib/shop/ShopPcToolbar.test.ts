/**
 * The Shop on the PC layout (pcLayout.ts): a window with a slot and a rarity
 * filter and a sort (shopFilter.ts), no search (2026-10-17), and a card's
 * detail on a hover - and without html.pc exactly the shelf it always was. The Daily Shop's cards keep their Gold price and
 * currency either way.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../audio", () => ({ play: () => null }));
vi.mock("./data/dailyOffers.js", () => ({ dailyOfferRows: (offers: unknown[] | null) => offers ?? [] }));
const daily = {
  day: "2026-10-16", refreshesLeft: 5, refreshesPerDay: 5, refreshCost: 50, msToReset: 3_600_000,
  offers: [
    { id: "o1", name: "Moonstep", itemId: "boots-hunter-1", slot: "boots", rarity: "common", price: 720 },
    { id: "o2", name: "Stormcaller Bow", itemId: "weapon-hunter-2", slot: "weapon", rarity: "legendary", price: 450 },
    { id: "o3", name: "Duskmask", itemId: "helmet-all-mask-3", slot: "helmet", rarity: "epic", price: 1850 },
  ],
} as never;

import Shop from "./Shop.svelte";
import { installPcLayout, PC_QUERY } from "../pcLayout";
import { probeTarget } from "../tutorial/targets";
import { TABS, GRID, cardPosition, SHELF_PC, TOOLBAR, HEADER_PC } from "./shopLayout";
import { PC_FULL_WINDOW, PC_TEXT_FLOOR } from "../ui/pcKit";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { itemInfo, hideItemInfo } from "../itemInfo";
import { get } from "svelte/store";

const realGetContext = HTMLCanvasElement.prototype.getContext;
const realToDataURL = HTMLCanvasElement.prototype.toDataURL;
let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
beforeEach(() => {
  const noop = (): unknown => new Proxy(() => {}, { get: (_t, k) => (k === "then" ? undefined : noop()), apply: () => noop() });
  HTMLCanvasElement.prototype.getContext = (() => noop()) as never;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
});
afterEach(() => {
  vi.useRealTimers();
  hideItemInfo();
  pc(false);
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLCanvasElement.prototype.toDataURL = realToDataURL;
});

const account = { gold: 1000, energy: 10, energyCap: 120, devTools: false, tutorial: { current: null } } as never;
const cardNames = (c: HTMLElement) =>
  [...c.querySelectorAll("[aria-label$=' details']")].map((e) => e.getAttribute("aria-label")!.replace(/ details$/, "")).filter((n) => !/^(energy|gold)$/.test(n));
const prices = (c: HTMLElement) => [...c.querySelectorAll("[aria-label^='Buy ']")].map((e) => e.getAttribute("aria-label"));

describe("the Shop's PC toolbar", () => {
  it("is absent off the PC layout, and the shelf is the server's, in its order", async () => {
    pc(false);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    expect(container.querySelector(".tb-search")).toBeNull();
    expect(container.querySelector(".tb-slots")).toBeNull();
    expect(cardNames(container)).toEqual(["Moonstep", "Stormcaller Bow", "Duskmask"]);
  });

  it("filters and sorts on the PC layout, and has no search field (the developer, 2026-10-17)", async () => {
    pc(true);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    expect(container.querySelector(".tb-search")).toBeNull();
    expect(container.querySelector("input[type='search']")).toBeNull();
    await fireEvent.change(container.querySelector<HTMLSelectElement>("select[aria-label='Slot']")!, { target: { value: "weapon" } });
    expect(cardNames(container)).toEqual(["Stormcaller Bow"]);
    expect(container.querySelector(".tb-count")?.textContent).toContain("1 of 3");
    await fireEvent.change(container.querySelector<HTMLSelectElement>("select[aria-label='Slot']")!, { target: { value: "" } });
    expect(cardNames(container)).toHaveLength(3);
  });

  // The round-4 window (2026-10-31): the tabs in the title row, no category
  // column, no currency pills (the PC HUD shows those), ten equal cards.
  it("has the categories as the kit's tabs in the window's own title row, and no column or pills of the phone's", async () => {
    pc(true);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    const tabs = [...container.querySelectorAll<HTMLElement>(".pc-win-head [role='tab']")];
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(TABS.labels);
    expect(container.textContent).not.toContain("CATEGORIES");
    expect(container.querySelector("[aria-label='gold details']")).toBeNull();
    await fireEvent.click(tabs[2]!);
    expect(tabs[2]!.getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).toContain("Arena Points");
    await fireEvent.click(tabs[1]!);
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).not.toContain("Arena Points");
    await fireEvent.click(tabs[0]!);
    expect(container.textContent).toContain("Refreshes in");
  });

  it("stands in the kit's window, the full box, with the X and no house; off the PC layout in the old frame with the house", async () => {
    pc(true);
    const on = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    const win = on.container.querySelector<HTMLElement>(".pc-win")!;
    expect(win).not.toBeNull();
    expect(win.style.width).toBe(`${PC_FULL_WINDOW.w}px`);
    expect(win.style.height).toBe(`${PC_FULL_WINDOW.h}px`);
    expect(on.container.querySelector("[aria-label='Back to the village']")).toBeNull();
    on.unmount();
    pc(false);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    expect(container.querySelector(".pc-win")).toBeNull();
    expect(container.querySelector("[role='tab']")).toBeNull();
    expect(container.querySelector("[aria-label='Back to the village']")).not.toBeNull();
  });

  it("closes to the village from the window's X", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const { container } = render(Shop, { props: { account, catalog: null, daily, onNavigate } });
    await tick();
    await fireEvent.click(container.querySelector<HTMLElement>(".pc-win-close")!);
    expect(onNavigate).toHaveBeenCalledWith("village");
  });

  it("says so when a shelf has nothing to show, in the kit's empty line", async () => {
    pc(true);
    const { container } = render(Shop, { props: { account, catalog: null, daily: null } });
    await tick();
    expect(container.querySelector(".pc-empty")?.textContent).toContain("Nothing on this shelf right now.");
  });

  it("keeps every size of a card and of its own CSS at the kit's text floor", () => {
    const P = SHELF_PC;
    for (const s of [P.nameSize, P.subSize, P.priceFont, P.actionFont, P.soldFont]) {
      expect(s).toBeGreaterThanOrEqual(PC_TEXT_FLOOR);
    }
    const read = (f: string) => readFileSync(resolve(process.cwd(), f), "utf8");
    const pcCss = read("src/lib/shop/Shop.svelte").split("<style>")[1]!.split("\n").filter((l) => /html\.pc|\.pc[ .]/.test(l)).join("\n");
    const sizes = [...pcCss.matchAll(/(?:font-size: |\b(?:500|600|700|800) )(\d+)px/g), ...read("src/lib/shop/ShopToolbar.svelte").matchAll(/\b(?:500|600|700) (\d+)px/g)];
    expect(sizes.length).toBeGreaterThan(3);
    for (const m of sizes) expect(Number(m[1]), m[0]).toBeGreaterThanOrEqual(PC_TEXT_FLOOR);
  });

  it("keeps the phone's window off the PC layout: its column, its pills, the card at the phone's size", async () => {
    pc(false);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    expect(container.textContent).toContain("CATEGORIES");
    expect(container.querySelector("[aria-label='gold details']")).not.toBeNull();
    const card = container.querySelector<HTMLElement>("[aria-label='Moonstep details']")!;
    expect(card.style.width).toBe(`${GRID.cardW}px`);
    expect(card.style.left).toBe(`${cardPosition(0).x}px`);
  });

  it("keeps the tutorial's two targets on the PC window", async () => {
    pc(true);
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 1, top: 1, width: 10, height: 10 } as DOMRect);
    const { container } = render(Shop, { props: { account, catalog: null, daily, tutorialScrolls: 3, onTutorialClaim: () => {} } });
    await tick();
    const close = container.querySelector<HTMLElement>(".pc-win-close")!;
    const free = container.querySelector<HTMLElement>("[aria-label^='Take ']")!;
    expect(probeTarget("screen-close", () => close)).not.toBeNull();
    expect(probeTarget("shop-free-scrolls", () => free)).not.toBeNull();
    expect(probeTarget("screen-close", () => free), "each target is on its own control").toBeNull();
    rect.mockRestore();
    // The free scrolls stand in the first card of the shelf, where the pointer goes.
    expect(free.style.left).toBe(`${SHELF_PC.price(SHELF_PC.at(0).x, 0).x}px`);
  });

  it("fits ten equal cards in the PC window, none over another, filling its content box edge to edge", () => {
    const P = SHELF_PC;
    const rects = Array.from({ length: GRID.cols * GRID.rows }, (_, i) => ({ ...P.at(i), w: P.cardW, h: P.cardH }));
    // The kit's content box: the same margin left and right, down to its bottom edge.
    expect(rects[0]!.x).toBe(26);
    expect(rects[4]!.x + P.cardW).toBe(PC_FULL_WINDOW.w - 26);
    expect(rects[9]!.y + P.cardH).toBe(PC_FULL_WINDOW.h - 24);
    for (const [i, a] of rects.entries()) {
      expect(a.y).toBeGreaterThanOrEqual(TOOLBAR.row.y + TOOLBAR.h);
      for (const b of rects.slice(i + 1)) {
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `cards ${i} overlap`).toBe(true);
      }
      const price = P.price(a.x, a.y);
      expect(price.y).toBeGreaterThanOrEqual(a.y + P.subOffsetY + P.subSize);
      expect(price.y + price.h).toBeLessThan(a.y + a.h);
    }
    // The row starts under the title row; the tools end before REFRESH, in order.
    expect(TOOLBAR.row.y).toBeGreaterThanOrEqual(78);
    expect(TOOLBAR.count.x).toBeGreaterThan(HEADER_PC.countdownX);
    expect(TOOLBAR.count.x + 200).toBeLessThan(TOOLBAR.slots.x);
    expect(TOOLBAR.slots.x + TOOLBAR.slots.w).toBeLessThan(TOOLBAR.rarity.x);
    expect(TOOLBAR.rarity.x + TOOLBAR.rarity.w).toBeLessThan(TOOLBAR.sort.x);
    expect(TOOLBAR.sort.x + TOOLBAR.sort.w).toBeLessThan(HEADER_PC.refreshBtn.x);
    expect(HEADER_PC.refreshBtn.x + HEADER_PC.refreshBtn.w).toBe(PC_FULL_WINDOW.w - 26);
    // A tab with no REFRESH has the sort at the row's end, not a hole beside it.
    expect(TOOLBAR.sortAlone.x + TOOLBAR.sort.w).toBe(PC_FULL_WINDOW.w - 26);
  });

  it("opens a card's detail on a hover - the click's own panel, with BUY - and closes it when the pointer leaves", async () => {
    vi.useFakeTimers();
    pc(true);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    const card = container.querySelector<HTMLElement>("[aria-label='Duskmask details']")!;
    await fireEvent.pointerEnter(card);
    const open = get(itemInfo).pinned;
    // the pinned panel (a click's), beside the card, offering the card's price
    expect(open?.gear?.name).toBe("Duskmask");
    expect(open?.anchor).toEqual({ element: card });
    expect(open?.buy).toMatchObject({ price: 1850, currency: "gold" });
    // the pointer off the card and the panel: gone once the grace runs out
    await fireEvent.pointerMove(window, { clientX: 5000, clientY: 5000 });
    expect(get(itemInfo).pinned).not.toBeNull();
    vi.advanceTimersByTime(1000);
    expect(get(itemInfo).pinned).toBeNull();
  });

  it("keeps a clicked card's detail open when the pointer leaves", async () => {
    vi.useFakeTimers();
    pc(true);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    const card = container.querySelector<HTMLElement>("[aria-label='Duskmask details']")!;
    await fireEvent.pointerEnter(card);
    await fireEvent.click(card);
    await fireEvent.pointerMove(window, { clientX: 5000, clientY: 5000 });
    vi.advanceTimersByTime(1000);
    expect(get(itemInfo).pinned?.gear?.name).toBe("Duskmask");
  });

  it("draws no key cap at all, on the PC layout - its Tab still steps the category (the developer, 2026-10-29)", async () => {
    pc(true);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    expect([...container.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual([]);
    expect(container.textContent).not.toContain("next category");
    expect(container.textContent).toContain("Refreshes in"); // the Daily Shop's row
    const tab = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    window.dispatchEvent(tab);
    await tick();
    expect(tab.defaultPrevented, "the Shop took its Tab").toBe(true);
    expect(container.textContent).not.toContain("Refreshes in");
  });

  it("steps Tab through every category and back round to the first", async () => {
    pc(true);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    const selected = () => container.querySelector(".pc-win-head [role='tab'][aria-selected='true']")?.textContent?.trim();
    const seen = [selected()];
    for (let i = 0; i < TABS.keys.length; i++) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", cancelable: true }));
      await tick();
      seen.push(selected());
    }
    expect(seen).toEqual([...TABS.labels, TABS.labels[0]]);
    // Shift+Tab goes the other way, round to the last.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, cancelable: true }));
    await tick();
    expect(selected()).toBe(TABS.labels[TABS.labels.length - 1]);
  });

  it("opens nothing on a hover off the PC layout (the phone's shop is unchanged)", async () => {
    pc(false);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    await fireEvent.pointerEnter(container.querySelector<HTMLElement>("[aria-label='Duskmask details']")!);
    expect(get(itemInfo).pinned).toBeNull();
  });

  it("leaves every price and currency as it was - every card still sold for Gold", async () => {
    pc(false);
    const before = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    const off = prices(before.container);
    before.unmount();
    pc(true);
    const { container } = render(Shop, { props: { account, catalog: null, daily } });
    await tick();
    expect(prices(container)).toEqual(off);
    expect(off).toContain("Buy Stormcaller Bow for 450");
  });
});
