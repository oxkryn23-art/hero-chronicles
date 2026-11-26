/**
 * The Arena's minigame card (MinigameCard.svelte) sends what the player did and
 * when, on its own clock from the moment the challenge arrived - never a verdict.
 * The challenges here are the server's own (src/game/minigame.ts
 * challengeFor), so the card is held to what the server will grade, and a test
 * grades the answer the card sent with the server's `grade` itself.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import MinigameCard from "./MinigameCard.svelte";
import { useFakeClocks } from "../test/fakeClock";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { challengeFor, grade, needleAt, type MinigameAnswer, type MinigameChallenge, type MinigameKind, type MinigameView } from "../../../../src/game/minigame";

const CFG = DEFAULT_CONFIG.pvp.minigame;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function view(kind: MinigameKind, over: Partial<MinigameView> = {}): MinigameView {
  return { n: 1, kind, reward: "fury", phase: "live", revealInMs: 0, countdownMs: 3000, deadlineInMs: 5000, yours: null, theirs: null, ...over };
}

/** Mount the card on fake clocks with the server's own challenge; resolves once it has arrived. */
async function mount(kind: MinigameKind, seed = "m1") {
  useFakeClocks();
  const c = challengeFor("salt", "live", seed, 1, kind, CFG);
  const sent: MinigameAnswer[] = [];
  const r = render(MinigameCard, {
    view: view(kind), receivedAt: performance.now(), rewardText: "FURY +30% DMG",
    fetchChallenge: () => Promise.resolve(c), submit: (a: MinigameAnswer) => { sent.push(a); },
  });
  await vi.advanceTimersByTimeAsync(0);
  return { c, sent, ...r };
}

describe("the minigame card", () => {
  it("shows the countdown, not the game, before the challenge arrives", async () => {
    useFakeClocks();
    render(MinigameCard, {
      view: view("math", { phase: "countdown", revealInMs: 2500 }), receivedAt: performance.now(), rewardText: "FURY +30% DMG",
      fetchChallenge: () => new Promise<MinigameChallenge | null>(() => {}), submit: () => {},
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.queryByText(/×/)).toBeNull();
  });

  it("math: the press of the right choice is a pass on the server's grade, its time from the arrival", async () => {
    const { c, sent } = await mount("math");
    if (c.kind !== "math") throw new Error("not math");
    await vi.advanceTimersByTimeAsync(800);
    const right = c.choices.indexOf(c.a * c.b);
    await fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${right + 1}${c.a * c.b}$`) }));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.choice).toBe(right);
    expect(sent[0]!.clientMs).toBeGreaterThanOrEqual(790);
    expect(sent[0]!.clientMs).toBeLessThanOrEqual(830);
    expect(grade(c, sent[0], 900, CFG).passed).toBe(true);
  });

  it("math: the number keys pick a choice", async () => {
    const { sent } = await mount("math");
    await fireEvent.keyDown(window, { key: "3" });
    expect(sent[0]!.choice).toBe(2);
  });

  it("reaction: red until the server's green moment, and a press after it is sent with its time", async () => {
    const { c, sent } = await mount("reaction");
    if (c.kind !== "reaction") throw new Error("not reaction");
    await vi.advanceTimersByTimeAsync(c.greenAtMs - 50);
    expect(screen.getByRole("button", { name: "WAIT…" })).toBeTruthy();
    await vi.advanceTimersByTimeAsync(250);
    const go = screen.getByRole("button", { name: "NOW!" });
    await fireEvent.pointerDown(go);
    expect(sent).toHaveLength(1);
    expect(grade(c, sent[0], sent[0]!.clientMs! + 40, CFG).passed).toBe(true);
  });

  it("reaction: a press before green is sent at once, and the server calls it early", async () => {
    const { c, sent } = await mount("reaction");
    await vi.advanceTimersByTimeAsync(300);
    await fireEvent.keyDown(window, { key: " " });
    expect(sent).toHaveLength(1);
    expect(grade(c, sent[0], 320, CFG).reason).toBe("early");
  });

  it("needle: drawn where the server's function puts it, and a press on the zone passes", async () => {
    const { c, sent } = await mount("needle", "m7");
    if (c.kind !== "needle") throw new Error("not needle");
    let hit = 0;
    // on the way back: a hit on the first sweep is faster than a person (the server's human floor)
    for (let ms = CFG.humanFloorMs.needle; ms < 3 * c.sweepMs; ms += 1) if (Math.abs(needleAt(ms, c.sweepMs) - c.center) < 0.005) { hit = ms; break; }
    await vi.advanceTimersByTimeAsync(hit);
    await fireEvent.keyDown(window, { key: " " });
    expect(sent).toHaveLength(1);
    expect(Math.abs(sent[0]!.clientMs! - hit)).toBeLessThanOrEqual(20);
    expect(grade(c, sent[0], sent[0]!.clientMs! + 60, CFG).passed).toBe(true);
  });

  it("arrows: each key with its time; all five right in time pass", async () => {
    const { c, sent } = await mount("arrows");
    if (c.kind !== "arrows") throw new Error("not arrows");
    const KEY = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" } as const;
    for (const dir of c.seq) {
      await vi.advanceTimersByTimeAsync(250);
      await fireEvent.keyDown(window, { key: KEY[dir] });
    }
    expect(sent).toHaveLength(1);
    expect(sent[0]!.keys).toEqual(c.seq);
    expect(sent[0]!.times).toHaveLength(5);
    expect(grade(c, sent[0], sent[0]!.times![4]! + 30, CFG).passed).toBe(true);
  });

  it("arrows: an arrow left too long sends what was pressed, which fails", async () => {
    const { c, sent } = await mount("arrows");
    if (c.kind !== "arrows") throw new Error("not arrows");
    await vi.advanceTimersByTimeAsync(c.perArrowMs + 20);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.keys).toEqual([]);
    expect(grade(c, sent[0], c.perArrowMs + 20, CFG).passed).toBe(false);
  });

  it("an unanswered game is sent as it stands once its time is up", async () => {
    const { c, sent } = await mount("math");
    if (c.kind !== "math") throw new Error("not math");
    await vi.advanceTimersByTimeAsync(c.limitMs + 200);
    expect(sent).toEqual([{}]);
  });

  it("a card taken off the screen before its challenge came back arms nothing and sends nothing", async () => {
    // live ranked, 2026-10-18: the gone card's arrow timer sent an empty answer, which the server graded first
    useFakeClocks();
    const c = challengeFor("salt", "live", "gone", 1, "arrows", CFG);
    let arrive: (c: MinigameChallenge) => void = () => {};
    const sent: MinigameAnswer[] = [];
    const r = render(MinigameCard, {
      view: view("arrows", { phase: "countdown", revealInMs: 1000 }), receivedAt: performance.now(), rewardText: "FURY +30% DMG",
      fetchChallenge: () => new Promise<MinigameChallenge | null>((ok) => (arrive = ok)), submit: (a: MinigameAnswer) => { sent.push(a); },
    });
    await vi.advanceTimersByTimeAsync(200);
    r.unmount();
    arrive(c);
    await vi.advanceTimersByTimeAsync(10_000);
    await fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(sent).toEqual([]);
  });

  it("shows the server's verdicts once it is over: its own and the opponent's", async () => {
    useFakeClocks();
    render(MinigameCard, {
      view: view("reaction", { phase: "done", yours: { passed: true, ms: 214 }, theirs: { passed: false, ms: null, reason: "absent" } }),
      receivedAt: performance.now(), rewardText: "HASTE +20% SPD", fetchChallenge: () => Promise.resolve(null), submit: () => {},
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(screen.getByText(/PASSED · HASTE \+20% SPD/)).toBeTruthy();
    expect(screen.getByText("214 ms")).toBeTruthy();
    expect(screen.getByText("Opponent: FAILED")).toBeTruthy();
  });
});
