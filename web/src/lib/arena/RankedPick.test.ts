/**
 * The ranked pick window and the ranked clocks.
 *
 * The window sends every tap as it is made (so a pick the deadline cuts off
 * keeps it), stops at the server's team size, locks with CONFIRM, and never
 * takes a tap once locked. The clocks read the SERVER's milliseconds and round
 * up, so a turn never reads as over while the server still waits.
 */
import { render, fireEvent, screen, within } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountView, LivePickView } from "../api";
import RankedPick from "./RankedPick.svelte";
import { clockText, secondsLeft } from "./turnClock";
import { togglePick } from "./pickRules";
import { PICK, ROSTER_COLS, rosterRowsToLoad } from "./pickLayout";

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

const heroes = ["a", "b", "c", "d", "e"].map((k, i) => ({
  instanceId: `h-${k}`, heroId: "mesna", name: `Hero ${k.toUpperCase()}`, rarity: "common", level: 5 + i, maxLevel: 40,
  xp: 0, unlockedSpells: 1, maxSpells: 3, favorite: k === "e",
}));
const account = { heroes, activeTeam: ["h-a"], defenseTeam: [] } as unknown as AccountView;
const pick = (over: Partial<LivePickView> = {}): LivePickView =>
  ({ endsInMs: 15_000, size: 4, yours: [], locked: false, opponentLocked: false, ...over });
const opponent = { id: "p2", name: "Rival", rating: 230, avatarUrl: null };

function open(over: Partial<LivePickView> = {}) {
  const onChange = vi.fn();
  const onConfirm = vi.fn();
  render(RankedPick, { account, pick: pick(over), receivedAt: performance.now(), opponent, onChange, onConfirm, onLeave: () => {} });
  return { onChange, onConfirm };
}

describe("the ranked pick window", () => {
  // The window's clock is `performance.now()`, re-read by a 200 ms interval.
  // Both are fake here, so no test reads the machine's time: a loaded machine
  // (several suites at once) ticked the real one past a second
  // between the render and the assertion, and "13" read "12" (2026-10-12).
  beforeEach(() => { vi.useFakeTimers({ toFake: ["performance", "setInterval", "clearInterval"] }); });
  afterEach(() => { vi.useRealTimers(); });

  it("lists favourites first and shows the opponent without their heroes", () => {
    open();
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")).filter((l) => l?.startsWith("Pick "));
    expect(names[0]).toBe("Pick Hero E");
    expect(screen.getByText("Rival")).toBeTruthy();
    expect(screen.getByText("Picking...")).toBeTruthy();
  });

  it("sends every tap as it is made, and CONFIRM sends the same team", async () => {
    const { onChange, onConfirm } = open();
    await fireEvent.click(screen.getByRole("button", { name: "Pick Hero B" }));
    await fireEvent.click(screen.getByRole("button", { name: "Pick Hero C" }));
    expect(onChange).toHaveBeenLastCalledWith(["h-b", "h-c"]);
    await fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onConfirm).toHaveBeenCalledWith(["h-b", "h-c"]);
  });

  it("takes no tap once locked", async () => {
    const { onChange } = open({ yours: ["h-a"], locked: true });
    expect(screen.getByText("LOCKED IN")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pick Hero B" })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("counts the server's time down, rounded up", () => {
    // From when the number arrived, on the fake clock only; read off the
    // countdown's own box, so no other number on the window can answer.
    open({ endsInMs: 12_001 });
    const clock = () => within(document.querySelector('[aria-label="Seconds left"]') as HTMLElement);
    expect(clock().getByText("13")).toBeTruthy();
    vi.advanceTimersByTime(1_000);
    flushSync();
    expect(clock().getByText("12")).toBeTruthy();
    vi.advanceTimersByTime(10_800);
    flushSync();
    expect(clock().getByText("1")).toBeTruthy();
    vi.advanceTimersByTime(400);
    flushSync();
    expect(clock().getByText("0")).toBeTruthy();
  });
});

describe("the roster's avatars load as their rows come into view (slow networks, 2026-11-10)", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["performance", "setInterval", "clearInterval"] }); });
  afterEach(() => { vi.useRealTimers(); });

  it("asks only for the rows in view and the next; a scroll asks for the rows it brings in, and none goes again", async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...heroes[0]!, instanceId: `m-${i}`, name: `M ${i}`, favorite: false }));
    render(RankedPick, {
      account: { heroes: many, activeTeam: [], defenseTeam: [] } as unknown as AccountView,
      pick: pick(), receivedAt: performance.now(), opponent, onChange: vi.fn(), onConfirm: vi.fn(), onLeave: () => {},
    });
    const asked = () => document.querySelectorAll(".rp-content img.ui-herotile-avatar").length;
    expect(rosterRowsToLoad(0)).toBe(4);
    expect(asked()).toBe(4 * ROSTER_COLS);
    expect(document.querySelectorAll(".rp-content .ui-herotile-pending").length).toBe(60);
    const view = document.querySelector(".rp-content")!.parentElement as HTMLElement;
    view.scrollTop = 3 * (PICK.tile + PICK.tileGap);
    await fireEvent.scroll(view);
    expect(asked()).toBe(7 * ROSTER_COLS);
    view.scrollTop = 0;
    await fireEvent.scroll(view);
    expect(asked(), "a row once asked for stays").toBe(7 * ROSTER_COLS);
  });
});

describe("the pick's rule and the clocks' words", () => {
  it("a full team takes no one more, and says so by returning the same array", () => {
    const full = ["1", "2", "3", "4"];
    expect(togglePick(full, "5", 4)).toBe(full);
    expect(togglePick(full, "2", 4)).toEqual(["1", "3", "4"]);
  });

  it("rounds up and names whose turn it is", () => {
    expect(secondsLeft(1)).toBe(1);
    expect(secondsLeft(0)).toBe(0);
    expect(clockText(true, 9_200)).toBe("YOUR TURN · 10");
    expect(clockText(false, 3_000)).toBe("OPPONENT'S TURN · 3");
    expect(clockText(false, 3_000, true)).toBe("OPPONENT AWAY · 3");
  });
});
