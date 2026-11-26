/**
 * The last windows on the PC kit (2026-11-01): the first name window, every Confirm
 * over a PC window. Drop Info, the region menu, the unit's stats and its spell window
 * went back to their art the same day, on every layout, with Esc and every press kept;
 * their kit look is in reserve behind one line each (featureFlags.ts), and is held here
 * with those lines on so that it still works when someone turns it on.
 */
import { render, fireEvent, screen } from "@testing-library/svelte";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("./backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));
const flags = vi.hoisted(() => ({ kit: false }));
vi.mock("../featureFlags", async (real) => ({
  ...(await real<typeof import("../featureFlags")>()),
  get KIT_DROP_INFO() { return flags.kit; },
  get KIT_UNIT_WINDOW() { return flags.kit; },
}));

import DropInfo from "../DropInfo.svelte";
import UnitStats from "../UnitStats.svelte";
import NameEntry from "../NameEntry.svelte";
import { installPcLayout, PC_QUERY } from "../pcLayout";
import { PC_TEXT_FLOOR } from "./pcKit";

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

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => { pc(false); flags.kit = false; });

const labelSizes = (root: Element) => [...root.querySelectorAll<HTMLElement>(".ui-label")].map((l) => parseFloat(l.style.fontSize));

describe("Drop Info", () => {
  it("is the render's art on the PC: OK and Esc close it, and App is told a dialog is up", async () => {
    pc(true);
    const close = vi.fn();
    const r = render(DropInfo, { onClose: close });
    expect(r.container.querySelector(".pc-win")).toBeNull();
    expect(r.container.querySelector(".bg")).toBeTruthy();
    expect(r.container.querySelector("[data-modal]")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(2);
  });
  it("in reserve, one line away, the kit's window: the cards, the four drops, and OK, the X and Esc all close it", async () => {
    flags.kit = true;
    pc(true);
    const close = vi.fn();
    const r = render(DropInfo, { onClose: close });
    expect(r.container.querySelector(".pc-win")).toBeTruthy();
    expect(r.container.querySelector(".bg")).toBeNull();
    expect(r.container.querySelectorAll(".dk-card").length).toBe(2);
    for (const d of ["Summon Scroll", "Weapon", "Armor", "Gloves"]) expect(screen.getByText(d)).toBeTruthy();
    expect(Math.min(...labelSizes(r.container))).toBeGreaterThanOrEqual(PC_TEXT_FLOOR);
    await fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(3);
  });
  it("off the PC layout it keeps the render", () => {
    pc(false);
    const r = render(DropInfo, { onClose: () => {} });
    expect(r.container.querySelector(".pc-win")).toBeNull();
    expect(r.container.querySelector(".bg")).toBeTruthy();
  });
});

describe("the unit's window", () => {
  const props = () => ({
    name: "Skeleton", element: "dark" as const, level: 7, heroClass: "warrior" as const,
    stats: { hp: 900, atk: 80, def: 40, spd: 100, critRate: 15, critDmg: 150, acc: 10, res: 20 },
    skills: [{ id: "bone-strike", name: "Bone Strike", target: "enemy", cooldown: 0 }] as never,
    onClose: vi.fn(),
  });
  it("is the render's art on the PC: the rows, a spell's window on hover, OK and Esc close it, the element's icon stays", async () => {
    pc(true);
    const p = { ...props(), element: "fire" as const };
    const r = render(UnitStats, p);
    expect(r.container.querySelector(".pc-win")).toBeNull();
    expect(r.container.querySelector(".bg")).toBeTruthy();
    expect(r.container.querySelector("[data-modal]")).toBeTruthy();
    expect(r.container.querySelector("img.el")).toBeTruthy();
    expect(screen.getByText("900")).toBeTruthy();
    await fireEvent.pointerEnter(screen.getByRole("button", { name: "Bone Strike details" }));
    const info = r.container.querySelector(".skillinfo")!;
    expect(screen.getByText("Bone Strike")).toBeTruthy();
    expect(info.classList.contains("kit")).toBe(false);
    await fireEvent.pointerLeave(screen.getByRole("button", { name: "Bone Strike details" }));
    expect(screen.queryByText("Bone Strike")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(p.onClose).toHaveBeenCalledTimes(2);
  });
  it("in reserve, one line away, the kit's window: all ten rows, a spell's window on hover, OK and the X close it", async () => {
    flags.kit = true;
    pc(true);
    const p = props();
    const r = render(UnitStats, p);
    expect(r.container.querySelector(".pc-win")).toBeTruthy();
    expect(r.container.querySelector(".bg")).toBeNull();
    expect(r.container.querySelectorAll(".uk-row").length).toBe(10);
    expect(screen.getByText("900")).toBeTruthy();
    expect(screen.queryByText("Bone Strike")).toBeNull();
    await fireEvent.pointerEnter(screen.getByRole("button", { name: "Bone Strike details" }));
    expect(screen.getByText("Bone Strike")).toBeTruthy();
    expect(r.container.querySelector(".skillinfo")!.classList.contains("kit")).toBe(true);
    await fireEvent.pointerLeave(screen.getByRole("button", { name: "Bone Strike details" }));
    expect(screen.queryByText("Bone Strike")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(p.onClose).toHaveBeenCalledTimes(2);
  });
  it("off the PC layout it keeps the render", () => {
    pc(false);
    const r = render(UnitStats, props());
    expect(r.container.querySelector(".pc-win")).toBeNull();
    expect(r.container.querySelector(".bg")).toBeTruthy();
  });
});

describe("the name window", () => {
  it("takes the kit's frame and still sends the name", async () => {
    const submit = vi.fn();
    const r = render(NameEntry, { look: "kit", onSubmit: submit });
    expect(r.container.querySelector(".card")!.classList.contains("pc-win-frame")).toBe(true);
    await fireEvent.input(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Rowan" } });
    await fireEvent.submit(r.container.querySelector("form")!);
    expect(submit).toHaveBeenCalledWith("Rowan");
  });
  it("the film's look stays as it was", () => {
    const r = render(NameEntry, { look: "graphite", onSubmit: () => {} });
    expect(r.container.querySelector(".card")!.classList.contains("pc-win-frame")).toBe(false);
  });
});

describe("the sources", () => {
  const LIB = join(dirname(fileURLToPath(import.meta.url)), "..");
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".svelte") ? [p] : [];
  });
  /** Windows the PC layout never draws: App takes PcHeroes, PcGuild, PcGuildHall and PcUpgrade instead. */
  const PHONE_ONLY = /[\\/](Heroes|Equipment|Guild|GuildDetail|Upgrade|Confirm|Collection)\.svelte$/;

  it("every Confirm a PC window opens says it stands on the kit", () => {
    const missing: string[] = [];
    for (const f of walk(LIB)) {
      if (PHONE_ONLY.test(f)) continue;
      for (const m of readFileSync(f, "utf8").matchAll(/<Confirm\b[\s\S]*?\/>/g)) if (!/\bkit\b/.test(m[0])) missing.push(f);
    }
    expect(missing).toEqual([]);
  });

  it("the region menu's art goes only when its reserve line is on, and its kit rules ask that line", () => {
    const src = readFileSync(join(LIB, "Adventure.svelte"), "utf8").replace(/\r\n/g, "\n");
    expect(src).toMatch(/kitMenu = \$derived\(\$pcLayout && KIT_REGION_MENU\)/);
    for (const art of ["regionmenu-border.png", "regionmenu-row.png", "regionmenu-pill.png", "slot-frame.png"]) {
      // the picture's <img>, its URL as it is or through uiPicture (its WebP, sheetFormat.ts)
      const line = src.split("\n").find((l) => l.includes("<img") && (l.includes(`src="/ui/nelychbo2/${art}`) || l.includes(`uiPicture("/ui/nelychbo2/${art}`)));
      expect(line, art).toContain("{#if !kitMenu}");
    }
    const block = src.slice(src.indexOf("/* The region menu on the PC kit"), src.indexOf("/* A narrow PC window draws the island smaller"));
    expect(block.match(/^\s*\.advwrap[^{]*\{/gm)?.length).toBeGreaterThan(10);
    for (const rule of block.match(/^\s*\.advwrap[^{]*\{/gm)!) expect(rule).toContain(".advwrap.pc.kitm ");
  });

  it("all three windows are on their art today, each with its own line", async () => {
    const real = await vi.importActual<typeof import("../featureFlags")>("../featureFlags");
    expect([real.KIT_DROP_INFO, real.KIT_REGION_MENU, real.KIT_UNIT_WINDOW]).toEqual([false, false, false]);
  });
});
