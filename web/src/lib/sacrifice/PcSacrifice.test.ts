/**
 * The Sacrifice Hall on the PC layout (pcSacrificeLayout.ts): the kit's full
 * window, two columns and ONE grid of heroes. The grid takes over the phone's
 * HEROES bar through the tabs in the title row, so everything the bar did must still be possible: a fielded hero may
 * receive the XP, a press on the receiver empties the slot, and a sale needs no
 * receiver at all. The phone keeps its grid and its bar.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Sacrifice from "./Sacrifice.svelte";
import { RECEIVER_PANEL, SLOTS_PANEL, RESULT_PANEL, RIGHT, WINDOW, RECEIVER, SLOTS, slotY, RESULT_ROWS, ACTIONS, PICKER } from "./pcSacrificeLayout";
import { PC_FULL_WINDOW } from "../ui/pcKit";
import { MAX_FODDER } from "./sacrificeLayout";
import { AVATAR_KINDS } from "../bakedArt";
import { installPcLayout, PC_QUERY } from "../pcLayout";
import type { AccountView } from "../api";

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};

const realGetContext = HTMLCanvasElement.prototype.getContext;
const realToDataURL = HTMLCanvasElement.prototype.toDataURL;
beforeEach(() => {
  const noop = (): unknown => new Proxy(() => {}, { get: (_t, k) => (k === "then" ? undefined : noop()), apply: () => noop() });
  HTMLCanvasElement.prototype.getContext = (() => noop()) as never;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
});
afterEach(() => {
  pc(false);
  document.body.innerHTML = "";
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLCanvasElement.prototype.toDataURL = realToDataURL;
});

const hero = (i: number, over: Record<string, unknown> = {}) => ({
  instanceId: `h${i}`, heroId: "flena", name: `Hero${i}`, rarity: "common", element: "fire", level: 1 + i, maxLevel: 20, ...over,
});

function open(isPc = true) {
  pc(isPc);
  const onSacrifice = vi.fn();
  const onSell = vi.fn();
  const heroes = [hero(0, { favorite: true }), hero(1), hero(2), hero(3), hero(4), hero(5), hero(6)];
  const account = { id: "me", gold: 0, heroes, activeTeam: ["h6"], defenseTeam: [] } as unknown as AccountView;
  const r = render(Sacrifice, {
    props: { account, onSacrifice, onSell, onQuoteSacrifice: async () => ({ xp: 123 }), onQuoteSell: async () => ({ gold: 456 }) },
  });
  const doc = r.container.ownerDocument;
  const by = (label: string) => doc.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  const tab = (name: string) => [...doc.querySelectorAll<HTMLElement>('.pc-win-head [role="tab"]')].find((t) => t.textContent!.trim() === name) ?? null;
  return { ...r, onSacrifice, onSell, by, tab, doc };
}

describe("the one grid", () => {
  it("opens on the receiver, and a fielded hero may receive the XP though it may not be fed", async () => {
    const { by, tab } = open();
    expect(tab("RECEIVES THE XP")!.getAttribute("aria-selected")).toBe("true");
    expect(by("Hero6 - ACTIVE TEAM")).toBeNull();
    await fireEvent.click(by("Choose Hero6 to receive the XP")!);
    await tick();
    // the grid has moved on to what is left to choose, without the receiver in it
    expect(by("Select Hero1")).not.toBeNull();
    expect(by("Select Hero6")).toBeNull();
    expect(by("Remove Hero6 and choose another")).not.toBeNull();
    expect(tab("SACRIFICE OR SELL")!.getAttribute("aria-selected")).toBe("true");
  });

  it("shows a fielded hero locked in the sacrifice tab, with the reason", async () => {
    const { by, tab } = open();
    await fireEvent.click(tab("SACRIFICE OR SELL")!);
    await tick();
    const locked = by("Hero6 - ACTIVE TEAM")!;
    expect(locked).not.toBeNull();
    await fireEvent.click(locked);
    expect(by("Put Hero6 back")).toBeNull();
  });

  it("the receiver's own tile empties the slot and asks for another; so does a second press in the grid", async () => {
    const { by, tab } = open();
    await fireEvent.click(by("Choose Hero1 to receive the XP")!);
    await tick();
    await fireEvent.click(by("Remove Hero1 and choose another")!);
    await tick();
    expect(by("Choose Hero1 to receive the XP")).not.toBeNull();
    await fireEvent.click(by("Choose Hero2 to receive the XP")!);
    await tick();
    await fireEvent.click(tab("RECEIVES THE XP")!);
    await tick();
    await fireEvent.click(by("Remove Hero2 as the receiver")!);
    await tick();
    expect(by("Remove Hero2 and choose another")).toBeNull();
    expect(by("Choose Hero2 to receive the XP")).not.toBeNull();
  });

  it("choosing a picked hero as the receiver takes it out of the picks", async () => {
    const { by, tab } = open();
    await fireEvent.click(tab("SACRIFICE OR SELL")!);
    await tick();
    await fireEvent.click(by("Select Hero3")!);
    await tick();
    expect(by("Put Hero3 back")).not.toBeNull();
    await fireEvent.click(tab("RECEIVES THE XP")!);
    await tick();
    await fireEvent.click(by("Choose Hero3 to receive the XP")!);
    await tick();
    expect(by("Put Hero3 back")).toBeNull();
  });

  it("draws no second list of heroes on the PC layout; the phone keeps its bar", async () => {
    const a = open();
    expect(a.doc.body.textContent).not.toContain("HEROES");
    a.unmount();
    const b = open(false);
    expect(b.doc.body.textContent).toContain("HEROES");
    expect(b.by("Choose Hero1 to receive the XP")).toBeNull();
  });

  it("names what a press on the grid does in its panel's title, and the order beside it", async () => {
    const { doc, tab } = open();
    const titles = () => [...doc.querySelectorAll(".pc-panel-head")].map((t) => t.textContent);
    expect(titles()).toContain("Choose the hero that receives the XP");
    expect(doc.querySelector(".sc-pc-hint")!.textContent).toBe("Favourites first");
    await fireEvent.click(tab("SACRIFICE OR SELL")!);
    await tick();
    expect(titles()).toContain("Choose heroes to sacrifice or sell");
    expect(doc.querySelector(".sc-pc-hint")!.textContent).toBe("Lowest level first");
  });

  it("says why a ninth pick is refused, beside the grid", async () => {
    const heroes = Array.from({ length: 10 }, (_, i) => hero(i));
    pc(true);
    const account = { id: "me", gold: 0, heroes, activeTeam: [], defenseTeam: [] } as unknown as AccountView;
    const r = render(Sacrifice, { props: { account, onSacrifice: () => {}, onSell: () => {}, onQuoteSacrifice: async () => ({ xp: 1 }), onQuoteSell: async () => ({ gold: 1 }) } });
    const doc = r.container.ownerDocument;
    const tabEl = [...doc.querySelectorAll<HTMLElement>('.pc-win-head [role="tab"]')].find((t) => t.textContent!.trim() === "SACRIFICE OR SELL")!;
    await fireEvent.click(tabEl);
    await tick();
    for (let i = 0; i < 9; i++) {
      await fireEvent.click(doc.querySelector<HTMLElement>(`[aria-label="Select Hero${i}"]`)!);
      await tick();
    }
    const hint = doc.querySelector(".sc-pc-hint")!;
    expect(hint.textContent).toBe(`Up to ${MAX_FODDER} heroes at a time`);
    expect(hint.classList.contains("sc-pc-refused")).toBe(true);
    expect(doc.querySelector(".sc-pc-count")!.textContent).toBe(`${MAX_FODDER} / ${MAX_FODDER}`);
  });
});

describe("the window", () => {
  it("on the PC layout stands in the kit's window at the full box; its X goes to the village", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const account = { id: "me", gold: 0, heroes: [hero(0)], activeTeam: [], defenseTeam: [] } as unknown as AccountView;
    const r = render(Sacrifice, { props: { account, onNavigate, onSacrifice: () => {}, onSell: () => {}, onQuoteSacrifice: async () => ({ xp: 1 }), onQuoteSell: async () => ({ gold: 1 }) } });
    const win = r.container.querySelector<HTMLElement>(".pc-win")!;
    expect(win.style.width).toBe(`${PC_FULL_WINDOW.w}px`);
    expect(win.style.height).toBe(`${PC_FULL_WINDOW.h}px`);
    expect(r.container.querySelector('[aria-label="Back to the village"]')).toBeNull();
    await fireEvent.click(r.container.querySelector<HTMLElement>(".pc-win-close")!);
    expect(onNavigate).toHaveBeenCalledWith("village");
  });

  it("off the PC layout keeps the old frame and its house", async () => {
    const { doc, by, tab } = open(false);
    await tick();
    expect(doc.querySelector(".pc-win")).toBeNull();
    expect(doc.querySelector(".ui-kit-panel")).toBeNull();
    expect(by("Back to the village")).not.toBeNull();
    expect(tab("SACRIFICE OR SELL")).toBeNull();
  });

  it("shows nothing-to-feed in the kit's empty state", async () => {
    pc(true);
    const account = { id: "me", gold: 0, heroes: [], activeTeam: [], defenseTeam: [] } as unknown as AccountView;
    const r = render(Sacrifice, { props: { account, onSacrifice: () => {}, onSell: () => {}, onQuoteSacrifice: async () => ({ xp: 1 }), onQuoteSell: async () => ({ gold: 1 }) } });
    expect(r.container.querySelector(".pc-empty")!.textContent).toContain("No other heroes yet.");
  });

  it("draws no text under the kit's floor in its own labels", async () => {
    const { doc } = open();
    await tick();
    const sizes = [...doc.querySelectorAll<HTMLElement>(".ui-label")].map((l) => parseFloat(l.style.fontSize));
    expect(sizes.length).toBeGreaterThan(1);
    for (const s of sizes) expect(s).toBeGreaterThanOrEqual(16);
  });
});

describe("the buttons and the result", () => {
  it("a sale needs no receiver, and shows the server's numbers before it asks", async () => {
    const { by, tab, doc, onSell, onSacrifice } = open();
    await fireEvent.click(tab("SACRIFICE OR SELL")!);
    await tick();
    await fireEvent.click(by("Select Hero1")!);
    await new Promise((r) => setTimeout(r, 0));
    await tick();
    expect(doc.body.textContent).toContain("+123 XP");
    expect(doc.body.textContent).toContain("+456 gold");
    // nobody receives it, so nothing can be sacrificed; selling is open
    await fireEvent.click(by("SACRIFICE ALL")!);
    await tick();
    expect(by("YES")).toBeNull();
    await fireEvent.click(by("SELL ALL")!);
    await tick();
    // the confirm over a kit window takes the kit's look
    expect(by("YES")!.querySelector(".ui-kit-btn")).not.toBeNull();
    expect(doc.querySelector(".pc-win .sc-pc-dim")).not.toBeNull();
    await fireEvent.click(by("YES")!);
    expect(onSell).toHaveBeenCalledWith(["h1"]);
    expect(onSacrifice).not.toHaveBeenCalled();
  });

  it("SACRIFICE ALL hands the receiver and the whole selection over, after asking", async () => {
    const { by, onSacrifice } = open();
    await fireEvent.click(by("Choose Hero5 to receive the XP")!);
    await tick();
    await fireEvent.click(by("Select Hero1")!);
    await tick();
    await fireEvent.click(by("Select Hero2")!);
    await tick();
    await fireEvent.click(by("SACRIFICE ALL")!);
    await tick();
    expect(onSacrifice).not.toHaveBeenCalled();
    await fireEvent.click(by("YES")!);
    expect(onSacrifice).toHaveBeenCalledWith("h5", ["h1", "h2"]);
  });
});

describe("the geometry", () => {
  /** The UI kit's content box in a full window. */
  const CONTENT = { x: 26, y: 96, r: 1646, b: 917 };

  it("the two columns stand side by side and fill the kit's content box", () => {
    expect(WINDOW).toEqual(PC_FULL_WINDOW);
    expect(RECEIVER_PANEL.x).toBe(CONTENT.x);
    expect(RECEIVER_PANEL.y).toBe(CONTENT.y);
    expect(RECEIVER_PANEL.x + RECEIVER_PANEL.w).toBeLessThan(RIGHT.x);
    expect(RIGHT.x + RIGHT.w).toBe(CONTENT.r);
    expect(RIGHT.y + RIGHT.h).toBe(CONTENT.b);
    expect(RESULT_PANEL.y + RESULT_PANEL.h).toBe(CONTENT.b);
  });

  it("the left column's panels follow one another", () => {
    expect(RECEIVER_PANEL.y + RECEIVER_PANEL.h).toBeLessThan(SLOTS_PANEL.y);
    expect(SLOTS_PANEL.y + SLOTS_PANEL.h).toBeLessThan(RESULT_PANEL.y);
    for (const p of [SLOTS_PANEL, RESULT_PANEL]) expect(p.w).toBe(RECEIVER_PANEL.w);
  });

  it("each panel holds its parts", () => {
    // the receiver's two-line note ends in its panel, under the tile
    expect(RECEIVER.tileY + RECEIVER.tile).toBeLessThanOrEqual(RECEIVER.noteY);
    expect(RECEIVER.noteY + 44).toBeLessThanOrEqual(RECEIVER_PANEL.h);
    expect(slotY(MAX_FODDER - 1) + SLOTS.size).toBeLessThan(SLOTS_PANEL.h);
    expect(SLOTS.rows * SLOTS.cols).toBe(MAX_FODDER);
    expect(RESULT_ROWS.y + 2 * RESULT_ROWS.rowH).toBeLessThan(ACTIONS.y);
    expect(ACTIONS.y + ACTIONS.h).toBeLessThan(RESULT_PANEL.h);
    expect(ACTIONS.x + ACTIONS.w * 2 + ACTIONS.gap).toBeLessThan(RESULT_PANEL.w);
  });

  it("the grid fits its panel with equal margins, in sizes the bake paints", () => {
    expect(PICKER.x).toBeCloseTo(RIGHT.w - PICKER.x - PICKER.w - PICKER.bar);
    expect(PICKER.x).toBeGreaterThan(0);
    expect(PICKER.y + PICKER.h).toBeLessThan(RIGHT.h);
    const painted = (size: number, dim = false) => AVATAR_KINDS.some((k) => k.size === size && k.framed && !!k.dim === dim);
    expect(painted(PICKER.size)).toBe(true);
    expect(painted(PICKER.size, true)).toBe(true);
    expect(painted(RECEIVER.tile)).toBe(true);
    expect(painted(SLOTS.size)).toBe(true);
  });
});
