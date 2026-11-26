/**
 * The summon's result on the PC layout stands in the kit's window (the developer,
 * 2026-11-01), with the grid, the BEST ribbon, the rarities and OK it had; the
 * phone keeps its Phaser scene.
 */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import PcSummonResult from "./PcSummonResult.svelte";
import Summon from "../Summon.svelte";
import { gridCell, gridRect, singleRect, spellSlots, PCR_GRID, PCR_OK, PCR_SINGLE } from "./pcSummonResultLayout";
import { probeTarget } from "../tutorial/targets";
import { DESIGN_W, DESIGN_H } from "../equipment/shared.js";
import { RARITY_COLOR } from "../rarityGlow";
import { UI_ICON } from "../ui/uiIcons";
import type { AccountView, Rarity, SummonResultView } from "../api";

const RARITIES: Rarity[] = ["common", "rare", "epic", "legendary", "mythical"];
const pulls = Array.from({ length: 10 }, (_, i) => ({
  summonId: `s${i}`, heroId: "longbo", name: `Hero ${i}`, rarity: RARITIES[i % 5]!, element: "fire", isBest: i === 3,
}));
const hero = {
  name: "Tidebo", rarity: "rare" as Rarity, element: "water", classLabel: "Hunter", level: 7,
  stats: { hp: 750, atk: 57, def: 40, spd: 112, critRate: 24, critDmg: 54, acc: 22, res: 10 },
  maxSpells: 3, skillCount: 1, skillIds: ["lich.soul-bolt"],
};

describe("the ×10 window", () => {
  it("is the kit's window: its frame, title, corners, and its frames as CSS lines", () => {
    const { container } = render(PcSummonResult, { props: { mode: "grid", pulls, onClose() {} } });
    expect(container.querySelector(".pc-win.pc-win-frame")).not.toBeNull();
    expect(container.querySelector(".pc-win-title")?.textContent).toBe("Summon ×10");
    expect(container.querySelectorAll(".pc-win-corner")).toHaveLength(4);
    expect(container.querySelectorAll(".ui-kit-slot")).toHaveLength(10);
    expect(container.querySelector(".ui-kit-btn")).not.toBeNull();
  });

  it("is not a full window's blur over the Summon window behind it", () => {
    const { container } = render(PcSummonResult, { props: { mode: "grid", pulls, onClose() {} } });
    expect(container.querySelector(".ui-stage > .pc-win")).toBeNull();
  });

  it("shows every pull's name and rarity, and the ribbon on the best alone", () => {
    const { container } = render(PcSummonResult, { props: { mode: "grid", pulls, onClose() {} } });
    for (const p of pulls) expect(screen.getByText(p.name)).toBeTruthy();
    const ribbons = container.querySelectorAll(".pcsr-best");
    expect(ribbons).toHaveLength(1);
    expect(ribbons[0]!.querySelector("img")?.getAttribute("src")).toBe(UI_ICON.bestRibbon);
    expect(ribbons[0]!.textContent).toContain("BEST");
    const legendary = [...container.querySelectorAll<HTMLElement>("*")].find((e) => e.children.length === 0 && e.textContent === "LEGENDARY")!;
    // jsdom hands a colour back as rgb(): compare it through jsdom too
    const probe = document.createElement("i"); probe.style.color = RARITY_COLOR.legendary;
    expect(legendary.style.color).toBe(probe.style.color);
  });

  it("closes on OK, on its X, on Esc and on Enter - and is the tutorial's OK", async () => {
    const onClose = vi.fn();
    const { container } = render(PcSummonResult, { props: { mode: "grid", pulls, onClose } });
    await fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(3);
    await fireEvent.keyDown(window, { key: "Enter" });
    expect(onClose).toHaveBeenCalledTimes(4);
    expect(container.querySelector("[data-modal]")).not.toBeNull();
    const ok = screen.getByRole("button", { name: "OK" });
    // jsdom lays nothing out: the button gets a box of its own for the probe
    ok.getBoundingClientRect = () => ({ left: 10, top: 10, right: 110, bottom: 50, width: 100, height: 40, x: 10, y: 10, toJSON() {} });
    expect(probeTarget("summon-ok", () => ok)).not.toBeNull();
  });
});

describe("the single pull's window", () => {
  it("has the hero's name, facts and own spell in a filled tile, the others locked", () => {
    const { container } = render(PcSummonResult, { props: { mode: "single", hero, onClose() {} } });
    expect(container.querySelector(".pc-win-title")?.textContent).toBe("Tidebo");
    for (const t of ["RARE", "Water", "Hunter", "750", "24%", "Resistance"]) expect(screen.getByText(t)).toBeTruthy();
    expect(container.querySelector(".pcsr-spell .sia .art")?.getAttribute("src")).toContain("/skills/lich/soul-bolt.png");
    expect(container.querySelectorAll(".pcsr-spell")).toHaveLength(1);
    expect(container.querySelectorAll(".ui-padlock")).toHaveLength(2);
  });
});

describe("the layout", () => {
  const inside = (r: { x: number; y: number; w: number; h: number }) => {
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(DESIGN_W);
    expect(r.y + r.h).toBeLessThanOrEqual(DESIGN_H);
  };

  it("keeps both windows in the design space", () => {
    inside(gridRect(10));
    inside(gridRect(1));
    inside(singleRect());
  });

  it("keeps the ×10's rows off each other and off OK", () => {
    const r = gridRect(10);
    const lastTile = gridCell(9, 10);
    expect(gridCell(5, 10).y - gridCell(0, 10).y).toBeGreaterThanOrEqual(PCR_GRID.tile + PCR_GRID.rarityY + 22);
    expect(lastTile.y + PCR_GRID.tile + PCR_GRID.rarityY + 22).toBeLessThanOrEqual(r.h - PCR_OK.bottom - PCR_OK.h);
    expect(lastTile.x + PCR_GRID.tile).toBeLessThanOrEqual(r.w);
  });

  it("centres a short last row", () => {
    const c = gridCell(0, 3);
    const r = gridRect(3);
    expect(c.x).toBeCloseTo((r.w - (3 * PCR_GRID.tile + 2 * PCR_GRID.gapX)) / 2, 6);
  });

  it("fits five spell slots in the single pull's window", () => {
    const s = spellSlots(5);
    expect(s[0]!.x).toBeGreaterThanOrEqual(PCR_SINGLE.pad);
    expect(s[4]!.x + s[4]!.size).toBeLessThanOrEqual(PCR_SINGLE.w - PCR_SINGLE.pad);
  });

  it("keeps the single pull's spells off OK", () => {
    const r = singleRect();
    expect(PCR_SINGLE.spellsY + PCR_SINGLE.spell).toBeLessThanOrEqual(r.h - PCR_OK.bottom - PCR_OK.h);
  });
});

describe("Summon picks the window by its layout", () => {
  const account = { id: "demo", gold: 0, energy: 120, energyCap: 120, scrolls: 40, premiumScrolls: 40, playerLevel: 1, pity: 2, pityThreshold: 30, freeRollReady: false, freeRollInMs: 1000, heroes: [], activeTeam: ["a"] } as unknown as AccountView;
  const pull: SummonResultView = { summonId: "s", free: true, premium: false, rarity: "legendary", heroId: "rogue", name: "Rogue", instanceId: "sm-0", pityBefore: 29, pityAfter: 0, pityForced: true };
  const open = async (pc: boolean) => {
    const props = { account, lastPull: null, lastBatch: null as { batchId: string; pulls: SummonResultView[] } | null, onSummon() {}, onSummonX10() {}, pc };
    const r = render(Summon, { props });
    await r.rerender({ ...props, lastBatch: { batchId: "b", pulls: [pull] } });
    return r.container;
  };

  it("the kit's on the PC", async () => {
    const c = await open(true);
    expect(c.querySelector(".reveal .pc-win")).not.toBeNull();
    expect(c.querySelector(".reveal .resultlayer")).toBeNull();
  });

  it("the Phaser scene's off the PC", async () => {
    const c = await open(false);
    expect(c.querySelector(".reveal .pc-win")).toBeNull();
    expect(c.querySelector(".reveal .resultlayer")).not.toBeNull();
  });
});
