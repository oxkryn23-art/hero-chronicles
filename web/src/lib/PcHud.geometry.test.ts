/**
 * The PC top bar and side menu keep their boxes, whatever is drawn inside them: the
 * world map, a region, the team select and a fight stand in the rectangle they leave
 * (pcLayout.ts pcMapRect), the developer's hard rule of 2026-11-02. The numbers are
 * written out here on purpose, per window size, so that moving a panel by a pixel has
 * to change this file too. jsdom lays nothing out, so a panel's box is read from its
 * own CSS; the same boxes are measured live in `tools/battle_viewport/beside.cjs`.
 */
import { render } from "@testing-library/svelte";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import PcHud from "./PcHud.svelte";
import { PC_HUD, PC_MAP_INSETS, pcMapRect } from "./pcLayout";
import type { AccountView } from "./api";

const here = dirname(fileURLToPath(import.meta.url));
const hud = readFileSync(join(here, "PcHud.svelte"), "utf8");
const kit = readFileSync(join(here, "ui", "pcKit.css"), "utf8");

/** What would move or resize a panel while its left, top, width and height still read the same. */
const MOVES_A_BOX = /^(margin|transform|translate|scale|rotate|zoom|border|min-|max-|inset)/;

/** The declarations of the one rule with exactly this selector. */
function rule(css: string, selector: string): Map<string, string> {
  const at = css.search(new RegExp(`(^|\\n)\\s*${selector.replace(".", "\\.")}\\s*\\{`));
  expect(at, `no rule ${selector}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", at);
  const body = css.slice(open + 1, css.indexOf("}", open));
  const out = new Map<string, string>();
  // a url() or a gradient holds colons and semicolons of its own only in `background`, which no check reads
  for (const d of body.split(";")) {
    const i = d.indexOf(":");
    if (i > 0) out.set(d.slice(0, i).trim(), d.slice(i + 1).trim());
  }
  return out;
}

describe("the boxes the map's rectangle stands on", () => {
  it.each([
    [1920, 1080, { left: 220, top: 76, width: 1700, height: 1004 }],
    [1366, 768, { left: 220, top: 76, width: 1146, height: 692 }],
    [1280, 680, { left: 220, top: 76, width: 1060, height: 604 }],
    [2560, 1440, { left: 220, top: 76, width: 2340, height: 1364 }],
  ])("pcMapRect at %i x %i", (w, h, box) => {
    expect(pcMapRect(w, h)).toEqual(box);
  });

  it("the HUD's numbers", () => {
    expect(PC_HUD).toEqual({ top: 76, left: 220 });
    expect(PC_MAP_INSETS).toEqual({ left: 220, top: 76, right: 0, bottom: 0 });
  });

  it("the top bar is the window's width and 76 px, the same at every size", () => {
    const top = rule(hud, ".pctop");
    for (const [k, v] of Object.entries({ position: "absolute", left: "0", right: "0", top: "0", height: "76px", "box-sizing": "border-box" })) expect(top.get(k), k).toBe(v);
    for (const k of top.keys()) expect(k, k).not.toMatch(MOVES_A_BOX);
    expect(top.has("width")).toBe(false);
  });

  it("the side menu is 220 px wide, from under the bar to the window's foot, the same at every size", () => {
    const nav = rule(hud, ".pcnav");
    for (const [k, v] of Object.entries({ position: "absolute", left: "0", top: "76px", bottom: "0", width: "220px", "box-sizing": "border-box" })) expect(nav.get(k), k).toBe(v);
    for (const k of nav.keys()) expect(k, k).not.toMatch(MOVES_A_BOX);
    for (const k of ["height", "right"]) expect(nav.has(k), k).toBe(false);
  });

  it("no line of their frame reaches past the panel", () => {
    const style = hud.slice(hud.indexOf("<style>"));
    const frame = rule(style, ".pctop::after, .pcnav::after");
    expect(frame.get("position")).toBe("absolute");
    expect(frame.get("inset")).toBe("0");
  });
});

describe("the panels' picture", () => {
  it("is named in one place, a file the game has", () => {
    const m = /--pc-hud-bg:\s*url\("([^"]+)"\)/.exec(kit);
    expect(m).not.toBeNull();
    expect(existsSync(join(here, "..", "..", "public", m![1]!))).toBe(true);
    const style = hud.slice(hud.indexOf("<style>"));
    expect(rule(style, ".pctop, .pcnav").get("background")).toContain("var(--pc-hud-bg)");
    expect(rule(style, ".pctop, .pcnav").get("background-attachment")).toBe("fixed");
    expect(style).not.toMatch(/landing\/|\/bg\//);
  });
});

describe("what stands inside them", () => {
  const account = (over: Partial<AccountView> = {}) => ({
    name: "Player", gold: 1234567, energy: 60, energyCap: 120, playerLevel: 7, guild: null,
    playerXp: 0, playerXpPerLevel: 200, playerMaxLevel: 50, unlockedRegions: [],
    badges: { quests: 3, friends: 0, guild: 0 }, event: { name: "Trial", endsAt: 1 }, ...over,
  } as unknown as AccountView);
  const show = () => render(PcHud, { props: { account: account(), onNav: () => {}, onClose: () => {}, activeTab: "quests" } }).container;

  it("a menu row has its name on the left and its icon on the right, in the old order", () => {
    const rows = [...show().querySelectorAll(".pcnav .navlist .item")];
    expect(rows.map((r) => r.firstElementChild!.textContent)).toEqual(["Village", "Heroes", "Summon", "Shop", "Quests", "Guild", "Friends", "Ranking", "Event"]);
    for (const r of rows) expect(r.lastElementChild!.tagName).toBe("IMG");
  });

  it("keeps the badge and LIVE between the name and the icon, and marks the open screen", () => {
    const c = show();
    const row = (n: string) => [...c.querySelectorAll(".pcnav .item")].find((r) => r.textContent!.includes(n))!;
    const badge = row("Quests").querySelector("[data-alert-badge]")!;
    expect(badge.previousElementSibling!.textContent).toBe("Quests");
    expect(badge.nextElementSibling!.tagName).toBe("IMG");
    expect(badge.textContent).toBe("");
    expect(row("Quests").classList.contains("active")).toBe(true);
    expect(row("Event").querySelector(".live")!.textContent).toBe("LIVE");
    expect(row("Event").lastElementChild!.tagName).toBe("IMG");
  });

  it("each balance has its small label over its value, with its icon beside them - energy and Gold, nothing else", () => {
    const chips = [...show().querySelectorAll(".pctop .chip")];
    expect(chips.map((c) => c.querySelector(".cl")!.textContent)).toEqual(["Energy", "Gold"]);
    expect(chips.map((c) => c.querySelector("b")!.textContent)).toEqual(["60 / 120", "1,234,567"]);
    expect(chips.map((c) => c.querySelector("img")!.getAttribute("src"))).toEqual(["/hud/energy.png", "/hud/gold.png"]);
  });

  it("draws no ornament at the panels' corners: no window corners, no ring", () => {
    const c = show();
    expect(c.querySelectorAll(".pc-win-corner")).toHaveLength(0);
    expect(c.querySelectorAll(".pchud > span")).toHaveLength(0);
  });
});
