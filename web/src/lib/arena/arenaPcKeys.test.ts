/**
 * The Arena's windows on the PC layout (pcLayout.ts): each key does what a
 * press on the control it is drawn on does, and nothing a press could not -
 * the modes' 1 / 2, the pick's Enter and Esc, the result's Enter and Esc.
 * No key cap is drawn on any of them (the developer, 2026-10-29: outside a
 * fight no key is shown), and off the PC layout no key does anything. The modes
 * and the pick are drawn beside the village HUD there (ui/Stage.svelte `area`),
 * and the pick is a dialog, so the screen under it keeps its keys to itself.
 */
import { render, fireEvent, screen } from "@testing-library/svelte";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountView, LivePickView } from "../api";
import ArenaModes from "../ArenaModes.svelte";
import RankedPick from "./RankedPick.svelte";
import MatchResult from "./MatchResult.svelte";
import { installPcLayout, PC_QUERY, PC_WINDOW_INSETS, PC_ADVENTURE_INSETS } from "../pcLayout";

const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : anything),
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

const heroes = ["a", "b"].map((k, i) => ({
  instanceId: `h-${k}`, heroId: "mesna", name: `Hero ${k.toUpperCase()}`, rarity: "common", level: 5 + i, maxLevel: 40,
  xp: 0, unlockedSpells: 1, maxSpells: 3, favorite: false,
}));
const account = { id: "me", name: "Me", pvpRating: 210, heroes, activeTeam: ["h-a"], defenseTeam: [] } as unknown as AccountView;
const difficulties = [{ id: "easy", label: "Easy", levelScale: 0.8, aiAccuracy: 0.5, reward: { gold: 40, playerXp: 10 } }] as never;

function modes(over: Record<string, unknown> = {}) {
  const calls = { queue: vi.fn(), leave: vi.fn(), casual: vi.fn() };
  const r = render(ArenaModes, {
    account, difficulties, onCasual: calls.casual, onQueue: calls.queue, onLeaveQueue: calls.leave,
    onClose: () => {}, ...over,
  });
  return { ...calls, ...r };
}

describe("the Arena's modes on the PC layout", () => {
  it("1 and 2 press Ranked's button and open Casual, with no key cap drawn", async () => {
    pc(true);
    const m = modes();
    expect(m.container.querySelector("kbd")).toBeNull();
    await fireEvent.keyDown(window, { key: "1" });
    expect(m.queue).toHaveBeenCalledTimes(1);
    await fireEvent.keyDown(window, { key: "2" });
    expect(await screen.findByRole("button", { name: "Easy" })).toBeTruthy();
  });

  it("1 cancels the search while queued, as the card's CANCEL does", async () => {
    pc(true);
    const m = modes({ queue: { status: "queued", waitedMs: 3000, range: 50 } });
    await fireEvent.keyDown(window, { key: "1" });
    expect(m.leave).toHaveBeenCalledTimes(1);
    expect(m.queue).not.toHaveBeenCalled();
  });

  it("presses nothing a press could not: no team, a dialog over the window", async () => {
    pc(true);
    const none = modes({ account: { ...account, activeTeam: [] } });
    for (const key of ["1", "2"]) await fireEvent.keyDown(window, { key });
    expect(none.queue).not.toHaveBeenCalled();
    expect(none.container.querySelector(".panel")).toBeNull();
    none.unmount();
    const m = modes();
    const dialog = document.createElement("div");
    dialog.setAttribute("data-modal", "");
    document.body.append(dialog);
    await fireEvent.keyDown(window, { key: "1" });
    dialog.remove();
    expect(m.queue).not.toHaveBeenCalled();
  });

  it("does nothing off the PC layout, and draws no key cap", async () => {
    pc(false);
    const m = modes();
    expect(m.container.querySelector("kbd")).toBeNull();
    for (const key of ["1", "2"]) await fireEvent.keyDown(window, { key });
    expect(m.queue).not.toHaveBeenCalled();
    expect(m.container.querySelector(".panel")).toBeNull();
  });
});

describe("the Arena's gates (the colosseum, 2026-10-29)", () => {
  const gateBtn = (c: HTMLElement, name: string) => c.querySelector<HTMLElement>(`[aria-label^="${name}"]`)!;
  it("Ranked and Casual open their panel; the other gates open their windows", async () => {
    pc(true);
    const onTrial = vi.fn(), onShop = vi.fn(), onLeaderboard = vi.fn();
    const m = modes({ onTrial, onShop, onLeaderboard, loadTrial: () => new Promise(() => {}) });
    await fireEvent.click(gateBtn(m.container, "CASUAL"));
    expect(await screen.findByRole("button", { name: "Easy" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Easy" }));
    expect(m.casual).toHaveBeenCalledWith("easy");
    await fireEvent.click(gateBtn(m.container, "RANKED"));
    await fireEvent.click(screen.getByRole("button", { name: "FIND MATCH" }));
    expect(m.queue).toHaveBeenCalledTimes(1);
    expect(m.container.querySelectorAll(".gate")).toHaveLength(5);
    await fireEvent.click(gateBtn(m.container, "CHAMPION'S TRIAL"));
    await fireEvent.click(gateBtn(m.container, "ARENA SHOP"));
    await fireEvent.click(gateBtn(m.container, "LEADERBOARD"));
    expect([onTrial, onShop, onLeaderboard].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("a locked gate presses nothing and says why", async () => {
    pc(true);
    const m = modes({ account: { ...account, activeTeam: [] } });
    const ranked = gateBtn(m.container, "RANKED");
    expect(ranked.getAttribute("aria-label")).toMatch(/locked\. Pick a team/);
    await fireEvent.click(ranked);
    await fireEvent.click(gateBtn(m.container, "CASUAL"));
    expect(m.container.querySelector(".panel")).toBeNull();
    expect(m.queue).not.toHaveBeenCalled();
  });

  it("Esc closes an open panel and leaves the screen's own Esc alone", async () => {
    pc(true);
    const m = modes();
    await fireEvent.keyDown(window, { key: "2" });
    expect(m.container.querySelector(".panel")).not.toBeNull();
    const seen: boolean[] = [];
    const app = (e: KeyboardEvent) => seen.push(e.defaultPrevented);
    window.addEventListener("keydown", app); // App's own listener, after the panel's
    await fireEvent.keyDown(window, { key: "Escape" });
    await fireEvent.keyDown(window, { key: "Escape" });
    window.removeEventListener("keydown", app);
    expect(m.container.querySelector(".panel")).toBeNull();
    expect(seen).toEqual([true, false]); // the second Esc is the screen's: back to the village
  });

  it("off the PC layout the gates are five tiles, and a tile opens the same panel", async () => {
    pc(false);
    const m = modes();
    expect(m.container.querySelectorAll(".tile")).toHaveLength(5);
    expect(m.container.querySelector(".gate")).toBeNull();
    await fireEvent.click(gateBtn(m.container, "CASUAL"));
    expect(await screen.findByRole("button", { name: "Easy" })).toBeTruthy();
  });
});

const pick = (over: Partial<LivePickView> = {}): LivePickView =>
  ({ endsInMs: 15_000, size: 4, yours: ["h-a"], locked: false, opponentLocked: false, ...over });
const opponent = { id: "p2", name: "Rival", rating: 230, avatarUrl: null };
function openPick(over: Record<string, unknown> = {}) {
  const onConfirm = vi.fn();
  const onLeave = vi.fn();
  const r = render(RankedPick, { account, pick: pick(), receivedAt: performance.now(), opponent, onChange: () => {}, onConfirm, onLeave, ...over });
  return { onConfirm, onLeave, ...r };
}

describe("the ranked pick on the PC layout", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["performance", "setInterval", "clearInterval"] }); });
  afterEach(() => { vi.useRealTimers(); });

  it("Enter confirms the team as CONFIRM does, with no key cap drawn; Esc asks to leave and Esc again stays", async () => {
    pc(true);
    const p = openPick();
    expect(p.container.querySelector("kbd")).toBeNull();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(await screen.findByText("LEAVE THE MATCH")).toBeTruthy();
    // Enter under the question confirms nothing
    await fireEvent.keyDown(window, { key: "Enter" });
    expect(p.onConfirm).not.toHaveBeenCalled();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("LEAVE THE MATCH")).toBeNull();
    expect(p.onLeave).not.toHaveBeenCalled();
    await fireEvent.keyDown(window, { key: "Enter" });
    expect(p.onConfirm).toHaveBeenCalledWith(["h-a"]);
  });

  it("is a dialog over the screen under it, drawn in the area it is given", () => {
    pc(true);
    const p = openPick({ area: PC_WINDOW_INSETS });
    const layer = p.container.querySelector<HTMLElement>(".rp-layer .ui-layer")!;
    expect(layer.hasAttribute("data-modal")).toBe(true);
    // the layer starts past the village HUD, which stays in reach beside it
    expect(layer.style.left).not.toBe("");
  });

  it("started in Adventure, where no side menu stands, its layer runs from the screen's left edge", () => {
    pc(true);
    const p = openPick({ area: PC_ADVENTURE_INSETS });
    const layer = p.container.querySelector<HTMLElement>(".rp-layer .ui-layer")!;
    // no strip of the screen left undimmed and pressable through to the map
    expect(layer.style.left).toBe("");
    expect(layer.style.top).not.toBe("");
  });

  it("does nothing off the PC layout", async () => {
    pc(false);
    const p = openPick();
    await fireEvent.keyDown(window, { key: "Enter" });
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(p.onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByText("LEAVE THE MATCH")).toBeNull();
  });
});

describe("the match result on the PC layout", () => {
  const result = { title: "VICTORY", outcome: "win" as const, rows: [{ label: "Elo", value: "200 → 217" }] };

  it("Enter and Esc leave it, as CONTINUE and the house do, with no key cap drawn", async () => {
    // The developer, 2026-10-17: the keys stay, their labels go.
    pc(true);
    for (const key of ["Enter", "Escape"]) {
      const onExit = vi.fn();
      const r = render(MatchResult, { result, onExit });
      expect(r.container.querySelector("kbd")).toBeNull();
      await fireEvent.keyDown(window, { key });
      expect(onExit).toHaveBeenCalledTimes(1);
      r.unmount();
    }
  });

  it("does nothing off the PC layout", async () => {
    pc(false);
    const onExit = vi.fn();
    render(MatchResult, { result, onExit });
    for (const key of ["Enter", "Escape"]) await fireEvent.keyDown(window, { key });
    expect(onExit).not.toHaveBeenCalled();
  });
});
