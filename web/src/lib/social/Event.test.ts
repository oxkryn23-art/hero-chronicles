/**
 * The Event window: the launch event, the Champion's Trial (src/game/trial.ts)
 * from the server's view - its countdown, your standing, the ladder, FIND
 * OPPONENT and the Agent's three levels - and the one small redeem row. The
 * placeholder "Arena Clash" it replaced is gone for good.
 */
import { render, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import Event from "./Event.svelte";
import type { TrialView } from "../api";
import { ARENA_LOCKED } from "./trialEvent";

// jsdom has no 2D canvas, and the window's frame paints into one: a context
// that takes any call and returns another such context is enough here.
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

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

function view(over: Partial<TrialView> = {}): TrialView {
  return {
    phase: "running",
    name: "Champion's Trial",
    startsAt: NOW - DAY,
    endsAt: NOW + 2 * DAY + 5 * 3_600_000,
    serverNow: NOW,
    ladder: [
      { rank: 1, accountId: "a1", name: "Ladder Leader", points: 420, wins: 12, losses: 2, bestStreak: 6 },
      { rank: 2, accountId: "me", name: "Me Myself", points: 300, wins: 9, losses: 4, bestStreak: 3 },
    ],
    me: { rank: 2, points: 300, wins: 9, losses: 4, streak: 2, bestStreak: 3, matches: 13, rewardedToday: 3, dailyLimit: 12, excluded: false, final: null },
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

const text = (c: HTMLElement) => c.textContent?.replace(/\s+/g, " ") ?? "";

describe("Event window", () => {
  it("shows the event from the server: its name, countdown, your standing and the ladder - and no Arena Clash", async () => {
    const { container } = render(Event, { props: { loadTrial: async () => view(), myId: "me" } });
    await waitFor(() => expect(text(container)).toContain("Ladder Leader"));
    const body = text(container);
    expect(body).toContain("Champion's Trial");
    expect(body).toContain("ends in 2d 5h");
    expect(body).toContain("#2");
    expect(body).toContain("9 - 4");
    expect(body).toContain("9 of 12 rewarded matches left today");
    expect(body).not.toMatch(/Arena Clash|HOST|up to 50,000/);
    expect(container.querySelector("input")).not.toBeNull(); // the redeem row
  });

  it("FIND OPPONENT and each of the Agent's levels call their own handler", async () => {
    const onFindOpponent = vi.fn();
    const onChallengeAgent = vi.fn();
    const { container } = render(Event, { props: { loadTrial: async () => view(), onFindOpponent, onChallengeAgent } });
    await waitFor(() => expect(container.querySelector('[aria-label="Find opponent"]')).not.toBeNull());
    await fireEvent.click(container.querySelector('[aria-label="Find opponent"]')!);
    expect(onFindOpponent).toHaveBeenCalledOnce();
    await fireEvent.click(container.querySelector('[aria-label^="Challenge the Agent: champion"]')!);
    expect(onChallengeAgent).toHaveBeenCalledWith("champion");
  });

  // A tester reached a PvP fight in the middle of the tutorial (2026-10-17):
  // every way into the Arena asks its gate (arenaGate.ts).
  it("presses nothing while the Arena is shut, and says why", async () => {
    const onFindOpponent = vi.fn();
    const onChallengeAgent = vi.fn();
    const { container } = render(Event, { props: { loadTrial: async () => view(), pvpOpen: false, onFindOpponent, onChallengeAgent } });
    await waitFor(() => expect(text(container)).toContain(ARENA_LOCKED));
    expect(container.querySelector('[aria-label="Find opponent"]')).toBeNull();
    for (const el of container.querySelectorAll(`[aria-label="${ARENA_LOCKED}"]`)) await fireEvent.click(el);
    expect(container.querySelectorAll(`[aria-label="${ARENA_LOCKED}"]`).length).toBe(4);
    expect(onFindOpponent).not.toHaveBeenCalled();
    expect(onChallengeAgent).not.toHaveBeenCalled();
  });

  it("while it searches: SEARCHING with the time, CANCEL, and no second way in", async () => {
    const onCancelSearch = vi.fn();
    const onChallengeAgent = vi.fn();
    const { container } = render(Event, {
      props: { loadTrial: async () => view(), queue: { status: "queued", mode: "trial", waitedMs: 7_000, at: performance.now() }, onCancelSearch, onChallengeAgent },
    });
    await waitFor(() => expect(text(container)).toContain("SEARCHING 0:07"));
    await fireEvent.click(container.querySelector('[aria-label="Cancel the search"]')!);
    expect(onCancelSearch).toHaveBeenCalledOnce();
    await fireEvent.click(container.querySelector('[aria-label^="Challenge the Agent: apprentice"]')!);
    expect(onChallengeAgent).not.toHaveBeenCalled();
  });

  it("starts nothing while the event is paused or over, and says which", async () => {
    const onFindOpponent = vi.fn();
    const paused = render(Event, { props: { loadTrial: async () => view({ phase: "paused" }), onFindOpponent } });
    await waitFor(() => expect(text(paused.container)).toContain("The event is paused"));
    await fireEvent.click(paused.container.querySelector('[aria-label="Find opponent"]')!);
    expect(onFindOpponent).not.toHaveBeenCalled();
    paused.unmount();

    const final = { rank: 2, points: 300, gold: 30_000, premiumScrolls: 6, title: "Trial Finalist" };
    const over = render(Event, { props: { loadTrial: async () => view({ phase: "ended", me: { ...view().me, final } }) } });
    await waitFor(() => expect(text(over.container)).toContain("You finished #2 with 300 points - 30,000 Gold, 6 Premium Scrolls, the title Trial Finalist."));
  });

  it("says so when no event runs", async () => {
    const { container } = render(Event, { props: { loadTrial: async () => view({ phase: "none", ladder: [] }) } });
    await waitFor(() => expect(text(container)).toContain("No event running right now"));
    expect(container.querySelector('[aria-label="Find opponent"]')).toBeNull();
  });

  it("shows what the end pays under PRIZES", async () => {
    const { container } = render(Event, { props: { loadTrial: async () => view() } });
    await waitFor(() => expect(container.querySelector('[aria-label="Show the prizes"]')).not.toBeNull());
    await fireEvent.click(container.querySelector('[aria-label="Show the prizes"]')!);
    expect(text(container)).toContain('50,000 Gold, 10 Premium Scrolls, "Trial Champion"');
    expect(text(container)).toContain("1,000 Gold after 5 matches");
  });
});
