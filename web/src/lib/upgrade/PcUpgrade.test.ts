/**
 * The PC layout's Upgrade window (PcUpgrade.svelte, pcUpgradeLayout.ts): the
 * kit's full window, laid out in the order of the work, with Upgrade.svelte's
 * words and the server's quote - and its geometry holds together: nothing
 * outside the content's box, nothing on top of anything else.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));
vi.mock("../audio", () => ({ play: () => null }));

import PcUpgrade from "./PcUpgrade.svelte";
import { tabIntro } from "./upgradeLayout";
import {
  WINDOW, LIST, RIGHT, DETAIL, DETAIL_CONTENT as D, FOOTER, FOOTER_CONTENT as F, tableShift,
} from "./pcUpgradeLayout";
import { PC_FULL_WINDOW } from "../ui/pcKit";
import { installPcLayout, PC_QUERY, PC_HUD } from "../pcLayout";
import type { AccountView, UpgradeQuote, UpgradeResult } from "../api";

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => {
  pc(false);
  document.body.innerHTML = "";
});

type Box = { x: number; y: number; w: number; h: number };
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

describe("the PC Upgrade window's geometry", () => {
  const parts: Box[] = [LIST, DETAIL, FOOTER];
  /** The UI kit's content box in a full window. */
  const CONTENT = { x: 26, y: 96, w: 1620, h: 821 };

  it("is the kit's full window, with every part in its content box and off every other part", () => {
    expect(WINDOW).toEqual(PC_FULL_WINDOW);
    for (const p of parts) expect(inside(p, CONTENT), JSON.stringify(p)).toBe(true);
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      expect(apart(parts[i]!, parts[j]!), `${JSON.stringify(parts[i])} x ${JSON.stringify(parts[j])}`).toBe(true);
    }
  });

  it("fills the content box to its edges, on all four", () => {
    expect(LIST.x).toBe(CONTENT.x);
    expect(LIST.y).toBe(CONTENT.y);
    expect(LIST.h).toBe(CONTENT.h);
    expect(RIGHT.x + RIGHT.w).toBe(CONTENT.x + CONTENT.w);
    expect(DETAIL.y).toBe(CONTENT.y);
    expect(FOOTER.y + FOOTER.h).toBe(CONTENT.y + CONTENT.h);
  });

  it("has room for the longest stat table and the longest cost, clear of the button", () => {
    // a weapon's base damage, five substats and the rarity roll's new-stat row
    expect(tableShift(7) + D.tableY + 7 * D.rowH).toBeLessThanOrEqual(DETAIL.h);
    // the table starts under the line that says what the tab does
    expect(D.tableHeadY).toBeGreaterThan(D.introY + 17);
    // three cost lines (Gold, Iron, Rekin) end above the button
    const btnTop = FOOTER.h - F.btn.padBottom - F.btn.h;
    expect(F.costY + 3 * F.costRowH).toBeLessThan(btnTop);
    // a short table comes down off the top, further than the longest
    expect(tableShift(3)).toBeGreaterThan(tableShift(7));
  });

  it("stands the piece's own column clear of the stat table", () => {
    expect(D.columnX + D.tile / 2).toBeLessThan(D.labelX);
    expect(D.nextRight).toBeLessThan(DETAIL.w);
    expect(D.tileY).toBeGreaterThan(D.introY + 17);
    expect(D.wornY + 16).toBeLessThan(DETAIL.h);
  });
});

const account = {
  id: "me", gold: 20000, items: { upgradeq1: 20, upgradeq2: 10 },
  heroes: [],
  gear: [{ id: "g1", itemId: "ring-all-1", slot: "ring", rarity: "epic", requiredLevel: 10, level: 0, substats: [{ stat: "hp", percent: false, value: 40 }] }],
} as unknown as AccountView;
const quote = {
  enhance: { level: 0, nextLevel: 1, maxLevel: 5, chancePct: 100, cost: { gold: 600, iron: 2, rekin: 0 },
    current: { substats: [{ stat: "hp", percent: false, value: 40 }] }, next: { substats: [{ stat: "hp", percent: false, value: 44 }] } },
  rarity: { to: "legendary", chancePct: 20, blocked: null, cost: { gold: 10000, iron: 12, rekin: 4 },
    current: { substats: [{ stat: "hp", percent: false, value: 40 }] }, next: { substats: [{ stat: "hp", percent: false, value: 60 }], newSubstats: 1 } },
} as unknown as UpgradeQuote;

describe("the PC Upgrade window", () => {
  const mount = (over: Record<string, unknown> = {}) => render(PcUpgrade, {
    props: { account, onClose: () => {}, onQuote: () => Promise.resolve(quote), onEnhance: () => Promise.resolve(null), onRarity: () => Promise.resolve(null), ...over },
  });
  const settle = async () => { await new Promise((r) => setTimeout(r, 0)); await tick(); };
  const tabNamed = (root: ParentNode, name: string) =>
    [...root.querySelectorAll<HTMLElement>('.pc-win-head [role="tab"]')].find((t) => t.textContent!.trim() === name)!;

  it("is a window beside the PC HUD, with no key cap drawn", async () => {
    pc(true);
    const { container } = mount();
    await tick();
    // ui/Stage.svelte starts a window's layer past the HUD when it is given an area
    const layer = container.querySelector<HTMLElement>(".ui-layer")!;
    expect(layer.style.left).toBe(`${PC_HUD.left}px`);
    expect(container.querySelector("kbd")).toBeNull();
  });

  it("stands in the kit's window at the full box: its X closes it, no house and no baked frame", async () => {
    pc(true);
    const onClose = vi.fn();
    const { container } = mount({ onClose });
    await tick();
    const win = container.querySelector<HTMLElement>(".pc-win")!;
    expect(win.style.width).toBe(`${PC_FULL_WINDOW.w}px`);
    expect(win.style.height).toBe(`${PC_FULL_WINDOW.h}px`);
    expect(container.querySelector(".ui-modal-line")).toBeNull();
    expect(container.querySelector('[aria-label="Back to the village"]')).toBeNull();
    await fireEvent.click(container.querySelector<HTMLElement>('.pc-win-close')!);
    expect(onClose).toHaveBeenCalled();
  });

  it("has its two tabs and what a roll spends in the title row", async () => {
    pc(true);
    const { container } = mount();
    await tick();
    expect(tabNamed(container, "ENHANCE").getAttribute("aria-selected")).toBe("true");
    expect(tabNamed(container, "RARITY").getAttribute("aria-selected")).toBe("false");
    const head = container.querySelector(".pc-win-head")!;
    expect(head.textContent).toContain("20,000");
    expect(head.textContent).toContain("20 Iron");
    expect(head.textContent).toContain("10 Rekin");
  });

  it("says what the tab in force does, and shows the server's chance for it", async () => {
    pc(true);
    const { container } = mount();
    await settle();
    expect(container.textContent).toContain(tabIntro("enhance"));
    expect(container.textContent).toContain("100% chance");
    await fireEvent.click(tabNamed(container, "RARITY"));
    await tick();
    expect(tabNamed(container, "RARITY").getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).toContain(tabIntro("rarity"));
    expect(container.textContent).not.toContain(tabIntro("enhance"));
    expect(container.textContent).toContain("20% chance");
    expect(container.textContent).toContain("DESTROYED");
  });

  it("asks in the kit's look, then shows the roll's answer over an opaque window", async () => {
    pc(true);
    const onEnhance = vi.fn(() => Promise.resolve({
      kind: "enhance", gearId: "g1", success: false, destroyed: false, chancePct: 100, cost: { gold: 600, iron: 2, rekin: 0 },
      before: { level: 0, rarity: "epic" }, after: null, gear: null, roll: 1,
    } as unknown as UpgradeResult));
    const { container } = mount({ onEnhance });
    await settle();
    const doc = container.ownerDocument;
    await fireEvent.click(doc.querySelector<HTMLElement>('[aria-label="Enhance"]')!);
    await tick();
    expect(onEnhance).not.toHaveBeenCalled();
    const yes = doc.querySelector<HTMLElement>('[aria-label="YES"]')!;
    expect(yes.querySelector(".ui-kit-btn")).not.toBeNull();
    // the window goes dark under the see-through confirm
    expect(container.querySelector(".pc-win .pu-dim")).not.toBeNull();
    await fireEvent.click(yes);
    await settle();
    expect(onEnhance).toHaveBeenCalledWith("g1");
    const panel = doc.querySelector<HTMLElement>('.pu-result[data-tone="kept"]')!;
    expect(panel.classList.contains("pc-win-frame")).toBe(true);
    const ok = doc.querySelector<HTMLElement>('[aria-label="OK"]')!;
    expect(ok.querySelector(".ui-kit-btn")).not.toBeNull();
    await fireEvent.click(ok);
    await tick();
    expect(doc.querySelector(".pu-result")).toBeNull();
    expect(doc.querySelector(".pu-dim")).toBeNull();
  });

  it("has nothing to say about a piece when there is no gear, in the kit's empty state", async () => {
    pc(true);
    const { container } = mount({ account: { ...account, gear: [] } });
    await tick();
    const empties = [...container.querySelectorAll(".pc-empty")].map((e) => e.textContent);
    expect(empties.some((t) => t!.includes("No gear yet."))).toBe(true);
    expect(empties.some((t) => t!.includes("No gear to upgrade."))).toBe(true);
  });

  it("draws no text under the kit's floor in its own labels", async () => {
    pc(true);
    const { container } = mount();
    await settle();
    const sizes = [...container.querySelectorAll<HTMLElement>(".ui-label")].map((l) => parseFloat(l.style.fontSize));
    expect(sizes.length).toBeGreaterThan(5);
    for (const s of sizes) expect(s).toBeGreaterThanOrEqual(16);
  });
});
