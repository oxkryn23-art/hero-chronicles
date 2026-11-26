/**
 * The Event window on the PC layout (the UI proposals' round 4, 2026-10-31):
 * the same server view and the same handlers as the phone's window, with the
 * ladder in a scrolling list and your own row pinned under it whatever you
 * have scored. The phone's window stays as it was (Event.test.ts).
 */
import { render, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Event from "./Event.svelte";
import type { TrialView } from "../api";
import { installPcLayout, PC_QUERY } from "../pcLayout";
import { pinnedRow } from "./trialEvent";
import { EVENT_PC, statBoxPc, findRowPc, agentButtonPc, redeemRowPc } from "./eventLayout";
import { DESIGN_W, DESIGN_H } from "../ui/designSpace";

const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : anything),
  apply: () => anything,
});
let getContext: typeof HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
});
afterAll(() => { HTMLCanvasElement.prototype.getContext = getContext; });

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => pc(false));

const P_NONE_W = EVENT_PC.none.w;
const NOW = 1_800_000_000_000;
const me = { rank: null, points: 0, wins: 0, losses: 0, streak: 0, bestStreak: 0, matches: 0, rewardedToday: 0, dailyLimit: 12, excluded: false, final: null };
function view(over: Partial<TrialView> = {}): TrialView {
  return {
    phase: "running", name: "Champion's Trial", startsAt: NOW - 1000, endsAt: NOW + 3_600_000 * 30, serverNow: NOW,
    ladder: [
      { rank: 1, accountId: "a1", name: "Ladder Leader", points: 1420, wins: 12, losses: 2, bestStreak: 6 },
      { rank: 2, accountId: "me", name: "Me Myself", points: 300, wins: 9, losses: 4, bestStreak: 3 },
    ],
    me,
    prizes: [{ fromRank: 1, toRank: 1, gold: 50_000, premiumScrolls: 10, title: "Trial Champion" }],
    participation: { minMatches: 5, gold: 1_000 },
    points: { pvpWin: 30, agentWin: { apprentice: 10, veteran: 20, champion: 30 }, loss: 5, streakStep: 5, streakMax: 25 },
    agents: [
      { difficulty: "apprentice", name: "Apprentice Corvin", portrait: "lena", winPoints: 10 },
      { difficulty: "veteran", name: "Veteran Isolde", portrait: "flena", winPoints: 20 },
      { difficulty: "champion", name: "Champion Maelor", portrait: "ryass", winPoints: 30 },
    ],
    ...over,
  };
}
const text = (c: Element | null) => c?.textContent?.replace(/\s+/g, " ").trim() ?? "";

describe("the Event window on the PC layout", () => {
  it("stands in the kit's full window, closed by its X, and the old frame off the PC layout", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const on = render(Event, { props: { loadTrial: async () => view(), onNavigate } });
    const win = on.container.querySelector(".pc-win") as HTMLElement;
    expect(win).not.toBeNull();
    expect([win.style.left, win.style.top, win.style.width, win.style.height]).toEqual(["0px", "0px", `${DESIGN_W}px`, `${DESIGN_H}px`]);
    expect(on.container.querySelector('[aria-label="Back to the village"]'), "no house").toBeNull();
    await fireEvent.click(on.container.querySelector('[aria-label="Close"]')!);
    expect(onNavigate).toHaveBeenCalledWith("village");
    on.unmount();
    pc(false);
    const off = render(Event, { props: { loadTrial: async () => view() } });
    expect(off.container.querySelector(".pc-win")).toBeNull();
    expect(off.container.querySelector('[aria-label="Back to the village"]')).not.toBeNull();
  });

  it("switches the list by its kit tabs, the chosen one marked", async () => {
    pc(true);
    const { container } = render(Event, { props: { loadTrial: async () => view(), myId: "me" } });
    await waitFor(() => expect(text(container)).toContain("Ladder Leader"));
    const tabs = [...container.querySelectorAll<HTMLElement>('.pc-tab[role="tab"]')];
    expect(tabs.map((t) => text(t))).toEqual(["LADDER", "PRIZES"]);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    await fireEvent.click(tabs[1]!);
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    expect(text(container)).not.toContain("Ladder Leader");
    expect(text(container)).toContain("Trial Champion");
    await fireEvent.click(tabs[0]!);
    expect(text(container)).toContain("Ladder Leader");
  });

  it("shows the server's ladder, in a list of its own, and its own LIVE only while the event runs", async () => {
    pc(true);
    const running = render(Event, { props: { loadTrial: async () => view(), myId: "me" } });
    await waitFor(() => expect(text(running.container)).toContain("Ladder Leader"));
    expect(text(running.container)).toContain("1,420");
    expect(running.container.querySelector(".evp-live")).not.toBeNull();
    running.unmount();
    const paused = render(Event, { props: { loadTrial: async () => view({ phase: "paused" }), myId: "me" } });
    await waitFor(() => expect(text(paused.container)).toContain("The event is paused"));
    expect(paused.container.querySelector(".evp-live")).toBeNull();
  });

  it("pins your own row: not ranked yet, or your place and points", async () => {
    pc(true);
    const none = render(Event, { props: { loadTrial: async () => view({ ladder: [] }), myId: "me" } });
    await waitFor(() => expect(text(none.container.querySelector(".pc-empty"))).toContain("Nobody has scored yet"));
    expect(text(none.container.querySelector("[data-pinned]"))).toBe("- You Not ranked yet");
    none.unmount();
    const ranked = render(Event, { props: { loadTrial: async () => view({ me: { ...me, rank: 2, points: 300 } }), myId: "me" } });
    await waitFor(() => expect(text(ranked.container)).toContain("Me Myself"));
    expect(text(ranked.container.querySelector("[data-pinned]"))).toBe("#2 You 300pts");
  });

  it("pinnedRow takes your place past the ladder's end from the server's view of you", () => {
    expect(pinnedRow(view({ ladder: [], me: { ...me, rank: 71, points: 2500 } }), "me")).toEqual({ rank: "#71", name: "You", points: "2,500" });
    expect(pinnedRow(null, null)).toEqual({ rank: "-", name: "You", points: null });
  });

  it("FIND OPPONENT, CANCEL, the Agent's levels and PRIZES reach their handlers", async () => {
    pc(true);
    const onFindOpponent = vi.fn();
    const onChallengeAgent = vi.fn();
    const onCancelSearch = vi.fn();
    const idle = render(Event, { props: { loadTrial: async () => view(), onFindOpponent, onChallengeAgent } });
    await waitFor(() => expect(idle.container.querySelector('[aria-label="Find opponent"]')).not.toBeNull());
    await fireEvent.click(idle.container.querySelector('[aria-label="Find opponent"]')!);
    expect(onFindOpponent).toHaveBeenCalledOnce();
    await fireEvent.click(idle.container.querySelector('[aria-label^="Challenge the Agent: veteran"]')!);
    expect(onChallengeAgent).toHaveBeenCalledWith("veteran");
    await fireEvent.click([...idle.container.querySelectorAll(".pc-tab")].find((t) => text(t) === "PRIZES")!);
    expect(text(idle.container)).toContain('50,000 Gold, 10 Premium Scrolls, "Trial Champion"');
    idle.unmount();
    onChallengeAgent.mockClear();
    const busy = render(Event, {
      props: { loadTrial: async () => view(), queue: { status: "queued", mode: "trial", waitedMs: 7_000, at: performance.now() }, onCancelSearch, onChallengeAgent },
    });
    await waitFor(() => expect(text(busy.container)).toContain("SEARCHING 0:07"));
    await fireEvent.click(busy.container.querySelector('[aria-label="Cancel the search"]')!);
    expect(onCancelSearch).toHaveBeenCalledOnce();
    await fireEvent.click(busy.container.querySelector('[aria-label^="Challenge the Agent: apprentice"]')!);
    expect(onChallengeAgent).not.toHaveBeenCalled();
  });

  it("redeems a code and shows the answer, the field making room for it", async () => {
    pc(true);
    const onRedeem = vi.fn(async () => ({ ok: true, message: "Code redeemed." }));
    const { container } = render(Event, { props: { loadTrial: async () => view(), onRedeem } });
    const field = container.querySelector("input")!;
    await fireEvent.input(field, { target: { value: "ABC" } });
    await fireEvent.click(container.querySelector('[aria-label="Redeem"]')!);
    await waitFor(() => expect(container.querySelector(".evp-msg")?.textContent).toContain("Code redeemed."));
    expect(onRedeem).toHaveBeenCalledWith("ABC");
  });

  it("says so when no event runs, and keeps the redeem row", async () => {
    pc(true);
    const { container } = render(Event, { props: { loadTrial: async () => view({ phase: "none", ladder: [] }) } });
    await waitFor(() => expect(text(container.querySelector(".pc-empty"))).toContain("No event running right now"));
    expect(container.querySelector('[aria-label="Find opponent"]')).toBeNull();
    expect(container.querySelector(".pc-tab"), "no tabs over nothing").toBeNull();
    expect(container.querySelector("input")).not.toBeNull();
    // The redeem row as wide as the panel over it: only redeemW can have made this.
    expect((container.querySelector('[aria-label="Redeem"]') as HTMLElement).style.left).toBe(`${redeemRowPc(false, P_NONE_W).buttonX}px`);
  });

  it("keeps the phone's window off the PC layout", async () => {
    pc(false);
    const { container } = render(Event, { props: { loadTrial: async () => view(), myId: "me" } });
    await waitFor(() => expect(text(container)).toContain("Ladder Leader"));
    expect(container.querySelector("[data-pinned]")).toBeNull();
    expect(container.querySelector(".pc-tab")).toBeNull();
  });

  it("keeps its own text at the kit's floor", () => {
    const src = readFileSync(resolve(process.cwd(), "src/lib/social/Event.svelte"), "utf8");
    const css = src.slice(src.indexOf("/* ---- the PC window ---- */"));
    const sizes = [...css.matchAll(/font:\s*\d+\s+(\d+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(10);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
    expect(css).not.toMatch(/border-radius: [4-9]px/);
  });
});

describe("the PC window's geometry", () => {
  type R = { x: number; y: number; w: number; h: number };
  const P = EVENT_PC;
  const LEFT = 26, RIGHT = 1646, TOP = 96, BOTTOM = 917;
  const clear = (a: R, b: R) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

  it("the panels stand apart, inside the window's margin", () => {
    const panels: R[] = [P.banner, ...[0, 1, 2, 3].map(statBoxPc), P.play, P.redeem, P.list, P.mine];
    for (const [i, a] of panels.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(LEFT);
      expect(a.y).toBeGreaterThanOrEqual(TOP);
      expect(a.x + a.w).toBeLessThanOrEqual(RIGHT + 0.001);
      expect(a.y + a.h).toBeLessThanOrEqual(BOTTOM);
      for (const b of panels.slice(i + 1)) expect(clear(a, b), `panels ${i}`).toBe(true);
    }
  });

  it("fills the content's rectangle, symmetric, its bottom rows level", () => {
    expect(P.w).toBe(DESIGN_W);
    expect(P.banner.x).toBe(LEFT);
    expect(P.list.x + P.list.w).toBe(RIGHT);
    expect(P.mine.x + P.mine.w).toBe(RIGHT);
    expect(P.redeem.y + P.redeem.h).toBe(BOTTOM);
    expect(P.mine.y).toBe(P.redeem.y);
    expect(P.list.y + P.list.h).toBe(P.play.y + P.play.h);
    expect(P.none.x + P.none.w).toBe(RIGHT);
  });

  it("PLAY holds its buttons, CANCEL beside FIND OPPONENT", () => {
    const B = P.playBody;
    for (const searching of [false, true]) {
      const { find, cancel } = findRowPc(searching);
      expect(find.x).toBeGreaterThan(0);
      if (searching) {
        expect(clear(find, cancel)).toBe(true);
        expect(cancel.x + cancel.w).toBeLessThan(P.play.w);
      }
      expect(find.y).toBeGreaterThan(B.headH);
      expect(find.y + find.h).toBeLessThan(B.sepY);
    }
    const last = agentButtonPc(2);
    expect(agentButtonPc(0).x).toBeGreaterThan(0);
    expect(last.x + last.w).toBeLessThan(P.play.w);
    expect(last.y + last.h).toBeLessThan(B.noteY);
    expect(B.noteY + 42).toBeLessThan(P.play.h); // two lines of the note
  });

  it("the redeem row keeps its order with and without an answer", () => {
    const R = P.redeem;
    for (const m of [false, true]) {
      const r = redeemRowPc(m);
      expect(R.fieldX + r.fieldW).toBeLessThan(m ? r.messageX : r.buttonX);
      expect(r.buttonX + R.buttonW).toBeLessThan(R.w);
    }
    const open = redeemRowPc(true);
    expect(open.messageX + R.messageW).toBeLessThan(open.buttonX);
  });
});
