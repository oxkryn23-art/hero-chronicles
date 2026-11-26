/**
 * The Champion's Trial's preview and the ranked pick on the PC kit (ui/pcKit.ts):
 * the kit's window with its X, every text at the kit's floor, and the "leave"
 * confirm drawn above the window. That confirm stood beside the window's layer, under
 * its z-index, so a press on the X or Esc showed nothing at all (found 2026-11-01).
 * Off the PC layout the same window keeps the village's gold frame and house.
 */
import { render, fireEvent, screen } from "@testing-library/svelte";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));
vi.mock("../SmokeBg.svelte", async () => ({ default: (await import("../test/MapSceneStub.svelte")).default }));

import type { AccountView, LiveMatchView, LivePickView, TrialHeroView } from "../api";
import TrialPreview from "./TrialPreview.svelte";
import RankedPick from "./RankedPick.svelte";
import { TRIAL_PC, cardRectPc } from "./trialLayout";
import { installPcLayout, PC_QUERY } from "../pcLayout";
import { PC_TEXT_FLOOR } from "../ui/pcKit";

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
afterEach(() => pc(false));

const hero = (k: string): TrialHeroView => ({
  heroId: `hero-${k}`, name: `Hero ${k}`, element: "fire", cls: "mage", rarity: "epic", level: 20, stats: { hp: 1000 },
  skills: [{ id: `${k}-1`, name: `Spell ${k}`, target: "enemy", cooldown: 3 }],
}) as unknown as TrialHeroView;
const view = {
  opponentId: "agent", opponentName: "Apprentice Corvin", opponentRating: 0, opponentAvatarUrl: null,
  pick: { endsInMs: 15000, locked: false, opponentLocked: true, size: 4, yours: [] },
  trial: { mode: "agent", difficulty: "apprentice", portrait: "mesna", yours: ["a", "b", "c", "d"].map(hero), theirs: ["e", "f", "g", "h"].map(hero) },
} as unknown as LiveMatchView;

function trial() {
  const calls = { ready: vi.fn(), leave: vi.fn() };
  const r = render(TrialPreview, { view, receivedAt: performance.now(), onReady: calls.ready, onLeave: calls.leave });
  return { ...calls, ...r };
}

const account = { id: "me", name: "Me", heroes: [], activeTeam: [] } as unknown as AccountView;
const pick = { endsInMs: 15000, locked: false, opponentLocked: false, size: 4, yours: [] } as unknown as LivePickView;
function ranked() {
  const calls = { leave: vi.fn() };
  const r = render(RankedPick, {
    account, pick, receivedAt: performance.now(),
    opponent: { id: "bot", name: "Training Bot", rating: 200, avatarUrl: null },
    onChange: () => {}, onConfirm: () => {}, onLeave: calls.leave,
  });
  return { ...calls, ...r };
}

/** Every Label's size in this tree, read off its style. */
const labelSizes = (root: Element) => [...root.querySelectorAll<HTMLElement>(".ui-label")].map((l) => parseFloat(l.style.fontSize));

describe("the Trial's preview on the PC kit", () => {
  it("is the kit's window, both fours in their panels, nothing under the text floor", () => {
    pc(true);
    const t = trial();
    expect(t.container.querySelector(".pc-win")).toBeTruthy();
    expect(t.container.querySelector(".ui-kit-panel")).toBeTruthy();
    expect(screen.getByText("Your four")).toBeTruthy();
    expect(screen.getByText("Their four")).toBeTruthy();
    expect(screen.getByText("Hero h")).toBeTruthy();
    expect(Math.min(...labelSizes(t.container))).toBeGreaterThanOrEqual(PC_TEXT_FLOOR);
  });

  it("READY reports once; the X asks first, and the confirm stands inside the window's layer", async () => {
    pc(true);
    const t = trial();
    await fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    expect(t.ready).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("LEAVE THE MATCH")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const title = screen.getByText("LEAVE THE MATCH");
    expect(title.closest(".tp-layer")).toBeTruthy();
    expect(t.leave).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "LEAVE" }));
    expect(t.leave).toHaveBeenCalledTimes(1);
  });

  it("Esc opens the same confirm and Esc again closes it", async () => {
    pc(true);
    trial();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByText("LEAVE THE MATCH").closest(".tp-layer")).toBeTruthy();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("LEAVE THE MATCH")).toBeNull();
  });

  it("a card holds its three spell rows inside its box, and no card leaves its panel", () => {
    const c = TRIAL_PC.card;
    expect(c.skillsY + 3 * c.skillH).toBeLessThanOrEqual(c.h);
    expect(c.tilePad + c.tile).toBeLessThanOrEqual(c.skillsY);
    const last = cardRectPc(3);
    expect(last.x + last.w).toBeLessThanOrEqual(TRIAL_PC.panel.w);
    expect(last.y + last.h).toBeLessThanOrEqual(TRIAL_PC.panel.h);
    expect(TRIAL_PC.panel.y + TRIAL_PC.panel.h).toBeLessThanOrEqual(TRIAL_PC.ready.y);
  });

  it("off the PC layout it keeps the village's frame", () => {
    pc(false);
    const t = trial();
    expect(t.container.querySelector(".pc-win")).toBeNull();
    expect(screen.getByText("YOUR FOUR")).toBeTruthy();
  });
});

describe("the ranked pick on the PC kit", () => {
  it("is the kit's window, and the smoke stays in it", () => {
    pc(true);
    const r = ranked();
    const win = r.container.querySelector(".pc-win");
    expect(win).toBeTruthy();
    expect(win!.querySelector(".rp-smoke")).toBeTruthy();
    expect(Math.min(...labelSizes(r.container))).toBeGreaterThanOrEqual(PC_TEXT_FLOOR);
  });

  it("the X asks first, and the confirm stands inside the window's layer", async () => {
    pc(true);
    const r = ranked();
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("LEAVE THE MATCH").closest(".rp-layer")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "LEAVE" }));
    expect(r.leave).toHaveBeenCalledTimes(1);
  });

  it("off the PC layout it keeps the village's frame, with no smoke", () => {
    pc(false);
    const r = ranked();
    expect(r.container.querySelector(".pc-win")).toBeNull();
    expect(r.container.querySelector(".rp-smoke")).toBeNull();
  });
});

describe("the Arena's side panel (ArenaModes.svelte)", () => {
  // Its own `.panel` rule outranks the kit's frame: the developer saw a black ring (2026-11-01).
  it("names the kit's frame and background, and the ring of its own stays off the PC", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(__dirname, "../ArenaModes.svelte"), "utf8").replace(/\r\n/g, "\n");
    const css = src.split("<style>")[1]!;
    const rule = [...css.matchAll(/\.ah\.pc \.panel \{([^}]*)\}/g)].map((m) => m[1]).join(" ");
    expect(rule).toMatch(/box-shadow: var\(--ob-frame\);/);
    expect(rule).toMatch(/background: var\(--ob-win\);/);
    expect(src).toMatch(/class:pc-win-frame=\{\$pcLayout\}/);
    const kit = readFileSync(resolve(__dirname, "../ui/pcKit.css"), "utf8");
    expect(kit).toMatch(/\.pc-win-frame \{[^}]*--ob-frame:[^}]*box-shadow: var\(--ob-frame\);/);
  });
});
