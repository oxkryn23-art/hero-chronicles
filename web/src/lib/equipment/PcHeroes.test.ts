/**
 * The PC layout's Heroes window (PcHeroes.svelte, pcHeroesLayout.ts): the bag
 * beside the paperdoll, a piece dragged onto its own slot (and only its own)
 * equipped through the same call the Equipment screen makes, and a hover that
 * compares the piece with what the hero has on in that slot.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));
vi.mock("../audio", () => ({ play: () => null }));

import PcHeroes from "./PcHeroes.svelte";
import {
  bagFor, compareRows, dropsOn, filterRoster, rosterRarities, rosterTile, dollSlot, tabBox, PCC, PCC_WINDOW, pccTile, pccPages,
  BAG, BAG_PANEL, TIP, ROSTER, ROSTER_PAGE, ROSTER_PANEL, PCH_WINDOW, PCH_TABS, PCH_PANEL, DOLL, DOLL_PANEL, PCH_STATS_BOX, PCH_SKILLS_BOX,
  HERO, PCH_SPELLS, spellSlotX,
} from "./pcHeroesLayout";
import { buildGear, buildHeroes } from "./heroEntries";
import { hideItemInfo } from "../itemInfo";
import { installPcLayout, PC_QUERY } from "../pcLayout";
import type { AccountView } from "../api";

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => { hideItemInfo(); pc(false); });

const base = { atk: 100, def: 50, hp: 1000, spd: 100, critRate: 15, critDmg: 50, acc: 0, res: 15 };
const ring = (id: string, value: number, stat = "hp") => ({
  id, slot: "ring", rarity: "epic", class: null, requiredLevel: 1, level: 0, substats: [{ stat, percent: false, value }], itemId: null,
});
const account = {
  id: "me", gold: 0, defenseTeam: [], activeTeam: [], spellTiers: [],
  heroes: [{
    instanceId: "h1", heroId: "flena", name: "Arno", rarity: "common", element: "wind", class: "hunter", level: 10, maxLevel: 20,
    skills: [], unlockedSpells: 1, maxSpells: 3, stats: base, baseStats: base, equipped: { ring: "worn" },
  }],
  gear: [ring("worn", 100), ring("better", 300), { ...ring("boots1", 5, "spd"), slot: "boots", class: "hunter" }],
} as unknown as AccountView;

const mount = (props: Record<string, unknown> = {}) =>
  render(PcHeroes, {
    props: {
      account, onClose: () => {}, onUnlockSpell: () => Promise.resolve(), onSetDefenseTeam: () => Promise.resolve(),
      onSetHeroFavorite: () => Promise.resolve(), onEquip: () => Promise.resolve(null), onUnequip: () => {}, onSell: () => {},
      ...props,
    },
  });
// jsdom has no DataTransfer or DragEvent: a plain event carrying a stand-in.
const dt = { setData() {}, getData: () => "", effectAllowed: "", dropEffect: "" };
const drag = (type: string) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "dataTransfer", { value: dt });
  return e;
};
const piece = (c: HTMLElement, gearName: RegExp) =>
  [...c.querySelectorAll<HTMLElement>(".pch-piece")].find((e) => gearName.test(e.getAttribute("aria-label") ?? ""));

describe("the PC Heroes window's own rules", () => {
  it("keeps what the hero wears out of the bag, and a slot filter to its slot", () => {
    const gear = buildGear(account);
    const hero = buildHeroes(account, gear)[0]!;
    expect(bagFor(gear, hero, null).map((g) => g.id).sort()).toEqual(["better", "boots1"]);
    expect(bagFor(gear, hero, "boots").map((g) => g.id)).toEqual(["boots1"]);
  });

  it("lays the Collection out inside its own window, on the roster's tiles", () => {
    expect(PCC.perPage).toBe(PCC.cols * PCC.rows);
    expect(PCC.size).toBe(ROSTER.size);
    const last = pccTile(PCC.perPage - 1);
    expect(pccTile(0).x).toBeGreaterThan(PCC_WINDOW.x);
    expect(last.x + PCC.size).toBeLessThan(PCC_WINDOW.x + PCC_WINDOW.w);
    expect(last.y + PCC.size).toBeLessThan(PCC.pagerY);
    expect(PCC.pagerY + 34).toBeLessThan(PCC_WINDOW.y + PCC_WINDOW.h);
    expect([pccPages(0), pccPages(PCC.perPage), pccPages(PCC.perPage + 1)]).toEqual([1, 1, 2]);
  });

  it("puts the bag's arrows in its heading row and inside its panel, and the comparison in column B", () => {
    const bagRight = BAG.x + BAG.cols * BAG.size + (BAG.cols - 1) * BAG.gap;
    const bagBottom = BAG.y + (BAG.rows - 1) * BAG.pitch + BAG.size;
    expect(BAG.pagerY + 34).toBeLessThanOrEqual(BAG.y); // above the tiles, never over them
    expect(BAG.pagerY).toBeGreaterThan(BAG_PANEL.y);
    expect(BAG.pagerX + 88).toBe(bagRight); // two 38 px arrows and their 12 px gap, flush right
    expect(BAG.filterX + 40 + 6 * 36 + 2).toBeLessThanOrEqual(BAG.pagerX); // the slot filter stops short of them
    expect(bagRight).toBeLessThan(BAG_PANEL.x + BAG_PANEL.w);
    expect(bagBottom).toBeLessThan(BAG_PANEL.y + BAG_PANEL.h);
    expect(TIP.x).toBeGreaterThan(PCH_PANEL.x);
    expect(TIP.x + TIP.w).toBeLessThan(BAG_PANEL.x);
  });

  it("keeps the three columns apart and every panel inside the window", () => {
    const roster = rosterTile(ROSTER_PAGE - 1);
    expect(roster.x + ROSTER.size).toBeLessThan(ROSTER_PANEL.x + ROSTER_PANEL.w);
    expect(roster.y + ROSTER.size).toBeLessThan(ROSTER_PANEL.y + ROSTER_PANEL.h);
    expect(ROSTER_PANEL.x + ROSTER_PANEL.w).toBeLessThan(PCH_PANEL.x);
    expect(PCH_PANEL.x + PCH_PANEL.w).toBeLessThan(BAG_PANEL.x);
    expect(BAG_PANEL.x + BAG_PANEL.w).toBeLessThan(PCH_WINDOW.width);
    for (const p of [ROSTER_PANEL, PCH_PANEL, BAG_PANEL]) expect(p.y + p.h).toBeLessThan(PCH_WINDOW.height);
    // the paperdoll's last slot with its caption, and the tabs in their column
    const doll = dollSlot(5);
    expect(doll.x + DOLL.size).toBeLessThan(DOLL_PANEL.x + DOLL_PANEL.w);
    expect(doll.y + DOLL.size + 20).toBeLessThan(DOLL_PANEL.y + DOLL_PANEL.h);
    const lastTab = tabBox(PCH_TABS.keys.length - 1);
    expect(lastTab.x + lastTab.w).toBeLessThanOrEqual(PCH_PANEL.x + PCH_PANEL.w);
    expect(lastTab.y + lastTab.h).toBeLessThan(PCH_PANEL.y);
    // STATS' two panels share the room every other tab has
    expect(PCH_STATS_BOX.y).toBe(PCH_PANEL.y);
    expect(PCH_STATS_BOX.y + PCH_STATS_BOX.h).toBeLessThan(PCH_SKILLS_BOX.y);
    expect(PCH_SKILLS_BOX.y + PCH_SKILLS_BOX.h).toBe(PCH_PANEL.y + PCH_PANEL.h);
  });

  it("filters the roster by name and rarity, in the roster's own order, and offers only rarities it holds", () => {
    const list = [{ name: "Zed", rarity: "common" }, { name: "Arno", rarity: "epic" }, { name: "Zelda", rarity: "mythical" }];
    expect(filterRoster(list, "  ZE ", null).map((h) => h.name)).toEqual(["Zed", "Zelda"]);
    expect(filterRoster(list, "ze", "mythical").map((h) => h.name)).toEqual(["Zelda"]);
    expect(filterRoster(list, "", "epic").map((h) => h.name)).toEqual(["Arno"]);
    expect(filterRoster(list, "", null)).toEqual(list);
    expect(rosterRarities(list)).toEqual(["mythical", "epic", "common"]);
  });

  it("drops a piece only on its own slot", () => {
    expect(dropsOn({ slot: "ring" }, "ring")).toBe(true);
    expect(dropsOn({ slot: "ring" }, "boots")).toBe(false);
  });

  it("compares a piece with the one worn in its slot, not with nothing", () => {
    const gear = buildGear(account);
    const rows = compareRows(base, gear.find((g) => g.id === "worn")!, gear.find((g) => g.id === "better")!);
    expect(rows.map((r) => [r.def.statKey, r.text, r.positive])).toEqual([["hp", "+200", true]]);
  });
});

describe("the window", () => {
  it("equips a piece dragged onto its slot through the Equipment screen's call, and ignores another slot", async () => {
    const onEquip = vi.fn(() => Promise.resolve(null));
    const { container } = mount({ onEquip });
    await tick();
    const better = [...container.querySelectorAll<HTMLElement>(".pch-piece")].find((t) => !/boots/i.test(t.getAttribute("aria-label") ?? ""))!;
    await fireEvent(better, drag("dragstart"));
    await tick();
    const zones = [...container.querySelectorAll<HTMLElement>(".pch-drop")];
    expect(zones).toHaveLength(6);
    const can = container.querySelector<HTMLElement>(".pch-drop.can")!;
    const wrong = container.querySelector<HTMLElement>(".pch-drop.dim")!;
    await fireEvent(wrong, drag("drop"));
    expect(onEquip).not.toHaveBeenCalled();
    await fireEvent(better, drag("dragstart"));
    await tick();
    await fireEvent(container.querySelector<HTMLElement>(".pch-drop.can") ?? can, drag("drop"));
    await tick();
    expect(onEquip).toHaveBeenCalledTimes(1);
    expect(onEquip).toHaveBeenCalledWith("h1", "better");
  });

  it("shows the comparison while a piece is hovered, and a double-click equips it", async () => {
    const onEquip = vi.fn(() => Promise.resolve(null));
    const { container } = mount({ onEquip });
    await tick();
    const tiles = [...container.querySelectorAll<HTMLElement>(".pch-piece")];
    const ringTile = tiles.find((t) => !/boots/i.test(t.getAttribute("aria-label") ?? ""))!;
    await fireEvent.pointerEnter(ringTile);
    await tick();
    const tip = container.querySelector(".pch-tip")!;
    // the piece's icon and the hero's own number, its change BEFORE it (the
    // developer, 2026-10-17) - and nothing about the piece worn now
    expect(tip.querySelector(".icon")).not.toBeNull();
    expect(tip.textContent).not.toContain("EQUIPPED");
    const change = tip.querySelector(".rows i")!;
    const now = tip.querySelector(".rows b")!;
    expect(change.textContent).toBe("+200");
    expect(now.textContent).toBe("1000");
    expect(change.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await fireEvent.dblClick(ringTile);
    expect(onEquip).toHaveBeenCalledWith("h1", "better");
  });

  it("pages the bag with the roster's arrows, and says nothing about rows (the developer, 2026-10-17)", async () => {
    const many = { ...account, gear: [...(account as unknown as { gear: unknown[] }).gear, ...Array.from({ length: BAG.cols * BAG.rows + 5 }, (_, i) => ring(`r${i}`, 10 + i))] } as unknown as AccountView;
    const { container } = mount({ account: many });
    await tick();
    expect(container.textContent).not.toMatch(/scroll the bag|Rows \d/);
    const shown = () => [...container.querySelectorAll<HTMLElement>(".pch-piece")].map((e) => e.getAttribute("aria-label"));
    const prev = container.querySelector<HTMLButtonElement>("[aria-label='Previous bag page']")!;
    const next = container.querySelector<HTMLButtonElement>("[aria-label='Next bag page']")!;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    const first = shown();
    await fireEvent.click(next);
    await tick();
    expect(shown()).not.toEqual(first);
    expect(prev.disabled).toBe(false);
  });

  it("reads the selected hero's unlocked spells, and no locked one, under STATS", async () => {
    const skills = [{ id: "s1", name: "First Spell", cooldown: 3 }, { id: "s2", name: "Locked Spell" }];
    const a = { ...account, heroes: [{ ...(account as unknown as { heroes: object[] }).heroes[0], skills }] } as unknown as AccountView;
    const { container } = mount({ account: a });
    await tick();
    const rows = [...container.querySelectorAll(".pch-skill")];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("First Spell");
    expect(rows[0]!.textContent).toContain("Cooldown 3 turns");
  });

  it("narrows the roster with the search and the rarity button, and Tab walks only what is left", async () => {
    const hero0 = (account as unknown as { heroes: object[] }).heroes[0];
    const a = { ...account, heroes: [
      { ...hero0, instanceId: "a", name: "Arno", rarity: "common" },
      { ...hero0, instanceId: "b", name: "Bera", rarity: "epic" },
      { ...hero0, instanceId: "c", name: "Cora", rarity: "epic" },
    ] } as unknown as AccountView;
    const seen: number[] = [];
    const { container } = mount({ account: a, onIndexChange: (i: number) => seen.push(i) });
    await tick();
    const shown = () => ["Arno", "Bera", "Cora"].filter((n) => container.querySelector(`[aria-label='${n}']`));
    expect(shown()).toEqual(["Arno", "Bera", "Cora"]);
    const search = container.querySelector<HTMLInputElement>("input[aria-label='Search heroes']")!;
    await fireEvent.input(search, { target: { value: "ora" } });
    await tick();
    expect(shown()).toEqual(["Cora"]);
    await fireEvent.input(search, { target: { value: "" } });
    await tick();
    await fireEvent.click(container.querySelector<HTMLElement>("[aria-label='Rarity shown: ALL RARITIES']")!);
    await tick();
    expect(shown()).toEqual(["Bera", "Cora"]);
    // App's index stays the whole roster's, whatever the filter leaves: Tab onto Bera is index 1
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", cancelable: true }));
    await tick();
    expect(seen.at(-1)).toBe(1);
    // the next press cycles back round to everyone
    await fireEvent.click(container.querySelector<HTMLElement>("[aria-label='Rarity shown: EPIC']")!);
    await fireEvent.click(container.querySelector<HTMLElement>("[aria-label='Rarity shown: COMMON']")!);
    await tick();
    expect(shown()).toEqual(["Arno", "Bera", "Cora"]);
  });

  it("opens the Collection as its own small window; Esc closes it and leaves Heroes open", async () => {
    const onClose = vi.fn();
    const { container } = mount({ onClose });
    await tick();
    await fireEvent.click([...container.querySelectorAll<HTMLElement>(".pc-tab")].find((t) => t.textContent?.trim() === "COLLECTION")!);
    await tick();
    expect(document.querySelector(".pcc-filter")).not.toBeNull();
    expect(document.querySelector("[aria-label='Next page']")).not.toBeNull();
    const esc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    window.dispatchEvent(esc);
    await tick();
    expect(esc.defaultPrevented).toBe(true); // so the village's Esc (hotkeys.ts) leaves Heroes alone
    expect(document.querySelector(".pcc-filter")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("draws no key cap at all, on the PC layout (the developer, 2026-10-29)", async () => {
    pc(true);
    const { container } = mount();
    await tick();
    expect(document.documentElement.classList.contains("pc")).toBe(true);
    expect([...container.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual([]);
    expect(container.textContent).not.toContain("next hero");
    const tab = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    window.dispatchEvent(tab);
    expect(tab.defaultPrevented, "Heroes took its Tab: the next hero").toBe(true);
  });
});

describe("drag and drop (the developer, 2026-11-02)", () => {
  // the hero is a level 10 hunter wearing the ring "worn"
  const hero0 = (account as unknown as { heroes: Record<string, unknown>[] }).heroes[0]!;
  const withGear = (...extra: object[]) =>
    ({ ...account, gear: [...(account as unknown as { gear: object[] }).gear, ...extra] }) as unknown as AccountView;
  const zoneOf = (c: HTMLElement, slot: number) => c.querySelectorAll<HTMLElement>(".pch-drop")[slot]!;
  const RING = 4; // DOLL_ORDER: weapon, helmet, armor, gloves, ring, boots

  it("a piece dropped on its OCCUPIED slot goes on in place of the worn one, as Equip does", async () => {
    const onEquip = vi.fn(() => Promise.resolve(null));
    const { container } = mount({ onEquip });
    await tick();
    await fireEvent(piece(container, /^Epic Ring/)!, drag("dragstart"));
    await tick();
    const ring = zoneOf(container, RING);
    expect(ring.classList.contains("can")).toBe(true);
    expect(ring.querySelector(".ui-padlock")).toBeNull();
    await fireEvent(ring, drag("dragover"));
    await fireEvent(ring, drag("drop"));
    await tick();
    expect(onEquip).toHaveBeenCalledWith("h1", "better");
  });

  it("a slot the hero cannot take the piece in shows the lock and why, takes no drop, and shows no red error", async () => {
    const onEquip = vi.fn(() => Promise.resolve(null));
    const { container } = mount({ onEquip, account: withGear({ ...ring("high", 900), requiredLevel: 30 }) });
    await tick();
    const high = [...container.querySelectorAll<HTMLElement>(".pch-piece")][0]!; // the highest level first
    await fireEvent(high, drag("dragstart"));
    await tick();
    const zone = zoneOf(container, RING);
    expect(zone.classList.contains("can")).toBe(false);
    expect(zone.querySelector(".ui-padlock")).not.toBeNull();
    const over = drag("dragover");
    await fireEvent(zone, over);
    expect(over.defaultPrevented, "a refused slot does not accept the drop").toBe(false);
    expect(document.querySelector(".lock-tip")?.textContent).toBe("Requires hero level 30");
    await fireEvent(zone, drag("drop"));
    await tick();
    expect(onEquip).not.toHaveBeenCalled();
    expect(document.querySelector(".lock-tip[data-shown]")).toBeNull();
    expect(document.querySelector(".iteminfo .err")).toBeNull();
    // another slot says where the piece goes, with no lock
    await fireEvent(high, drag("dragstart"));
    await tick();
    const boots = zoneOf(container, 5);
    expect(boots.querySelector(".ui-padlock")).toBeNull();
    await fireEvent(boots, drag("dragover"));
    expect(document.querySelector(".lock-tip")?.textContent).toBe("Goes in the Ring slot");
  });

  it("a worn piece dragged onto the bag comes off", async () => {
    const onUnequip = vi.fn();
    const { container } = mount({ onUnequip });
    await tick();
    const worn = container.querySelector<HTMLElement>(".pch-worn")!;
    expect(container.querySelector(".pch-bagdrop")).toBeNull();
    await fireEvent(worn, drag("dragstart"));
    await tick();
    // dragged from a slot, the paperdoll takes no drop: only the bag does
    expect(container.querySelectorAll(".pch-drop")).toHaveLength(0);
    const bag = container.querySelector<HTMLElement>(".pch-bagdrop")!;
    const over = drag("dragover");
    await fireEvent(bag, over);
    expect(over.defaultPrevented).toBe(true);
    await fireEvent(bag, drag("drop"));
    expect(onUnequip).toHaveBeenCalledWith("h1", "ring");
  });

  it("INV lists every piece the player owns, worn or for another class, with who wears it - and stays on", async () => {
    const other = { ...hero0, instanceId: "h2", name: "Bera", class: "mage", equipped: { boots: "mageboots" } };
    const a = { ...withGear({ ...ring("mageboots", 3, "spd"), slot: "boots", class: "mage" }), heroes: [hero0, other] } as unknown as AccountView;
    const first = mount({ account: a });
    await tick();
    const labels = () => [...first.container.querySelectorAll<HTMLElement>(".pch-piece")].map((e) => e.getAttribute("aria-label") ?? "");
    expect(labels().some((l) => /worn by/.test(l))).toBe(false);
    expect(labels()).toHaveLength(2); // "better" and the hunter's boots
    const inv = [...first.container.querySelectorAll<HTMLButtonElement>(".pch-filter button")].find((b) => b.textContent === "INV")!;
    expect(first.container.textContent).not.toContain("BAG");
    await fireEvent.click(inv);
    await tick();
    expect(inv.getAttribute("aria-pressed")).toBe("true");
    expect(labels()).toHaveLength(4);
    expect(labels().filter((l) => /worn by Arno/.test(l))).toHaveLength(1);
    expect(labels().filter((l) => /worn by Bera/.test(l))).toHaveLength(1);
    expect(first.container.querySelectorAll(".pch-wearer")).toHaveLength(2);
    first.unmount();
    const again = mount({ account: a });
    await tick();
    expect([...again.container.querySelectorAll(".pch-filter button")].find((b) => b.textContent === "INV")!.getAttribute("aria-pressed")).toBe("true");
    await fireEvent.click([...again.container.querySelectorAll<HTMLElement>(".pch-filter button")].find((b) => b.textContent === "INV")!);
  });
});

describe("the hero's header and the SKILL tab (the developer, 2026-11-02)", () => {
  it("shows the class alone, no element word, no portrait, the facts on the panels' left edge", async () => {
    const { container } = mount();
    await tick();
    const meta = container.querySelector(".pch-meta")!;
    expect(meta.textContent?.trim()).toBe("Class: Hunter");
    expect(meta.textContent).not.toMatch(/wind|·/i);
    expect(container.querySelector(".pch-portrait")).toBeNull();
    expect(HERO.x).toBe(PCH_PANEL.x);
    expect(HERO.x + HERO.w).toBe(PCH_PANEL.x + PCH_PANEL.w);
  });

  it("centres the spell slots in the panel, the same margin either side, for any count", () => {
    for (const n of [1, 3, 5]) {
      const left = spellSlotX(0, n) - PCH_PANEL.x;
      const right = PCH_PANEL.x + PCH_PANEL.w - (spellSlotX(n - 1, n) + PCH_SPELLS.size);
      expect(left, `${n} slots`).toBeCloseTo(right, 6);
    }
  });
});
