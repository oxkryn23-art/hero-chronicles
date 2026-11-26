/**
 * The Arena's fight on the PC battle HUD (combat/PcBattleHud.svelte): the
 * same HUD as a dungeon's, with what PvP does differently fitted into it -
 * the opponent's turn (their hero, nothing to press), a skill check owning
 * the screen, no AUTO, Esc naming the forfeit, both players and ranked's
 * clock in a strip under the turn order. And the shadow: a cast the server
 * gives a range draws its shadow, a skill-checked one (`unrangedSkills`)
 * none, in the same fight.
 *
 * On fake clocks (test/fakeClock.ts, 2026-10-19): every wait here - the
 * opening replay, the minigame card due 150 ms after the mount - was the real
 * clock's, with waitFor's 1 s and a 200 / 400 ms bound, and a loaded machine
 * failed them. Only the test moves time now, so every bound reads the same
 * number on every run.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { BattleState } from "./api";
import type { PcVersus } from "./combat/pcBattle";
import { useFakeClocks, advanceUntil, STEP } from "./test/fakeClock";

vi.mock("./combat/BattleSpriteScene.svelte", async () => ({
  default: (await import("./combat/testStubs/HitBoxSceneStub.svelte")).default,
}));
const Battle = (await import("./Battle.svelte")).default;
const PcBattleHud = (await import("./combat/PcBattleHud.svelte")).default;

const box = (left: number) => ({ left, top: 100, width: 80, height: 160, feet: 260, clip: "polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)" });
const boxes = () => { (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) }; };
beforeEach(() => useFakeClocks());
/** Dispatches a real key event and answers whether its default was left alone (fireEvent answers nothing here). */
const keyLeftAlone = (el: Element, key: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
afterEach(() => { delete (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes; vi.useRealTimers(); });
/** Moves the fake clocks until `done`, failing past `limit` ms of fake time. */
const until = (done: () => boolean, limit: number, what: string) => advanceUntil(done, limit, what);

/**
 * A ranked fight as App hands it over, mirrored: "ally" is the player's side.
 * The Knight acts; Slash is ranged, Pierce is skill-checked - the server sends
 * no range for it and names it in `unrangedSkills`. Pierce's numbers are left
 * beside the flag on purpose: the flag alone must keep them off the screen.
 */
function ranked(actorId = "ally-0"): Extract<BattleState, { status: "awaiting" }> {
  return {
    status: "awaiting", turn: 5, actorId,
    availableSkills: [
      { id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" },
      { id: "knight.pierce", name: "Pierce", cooldown: 2, targetType: "enemy-single" },
    ],
    actorSkills: [
      { id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single", remaining: 0 },
      { id: "knight.pierce", name: "Pierce", cooldown: 2, targetType: "enemy-single", remaining: 0 },
    ],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: [
      { id: "enemy-0", name: "Witch", side: "enemy", hp: 50, maxHp: 100, atb: 0, alive: true, effects: [] },
      { id: "enemy-1", name: "Death Knight", side: "enemy", hp: 90, maxHp: 100, atb: 0, alive: true, effects: [] },
    ],
    wave: 1, lastWave: true, nextActorId: "enemy-1",
    turnOrder: ["enemy-1", "enemy-0", "ally-0"],
    damagePreview: {
      "knight.slash": { "enemy-0": { "enemy-0": { min: 41, max: 66, kills: false } }, "enemy-1": { "enemy-1": { min: 38, max: 61, kills: false } } },
      "knight.pierce": { "enemy-0": { "enemy-0": { min: 70, max: 90, kills: true } }, "enemy-1": { "enemy-1": { min: 70, max: 90, kills: false } } },
    },
    unrangedSkills: ["knight.pierce"],
    log: [
      { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Witch" }, { id: "enemy-1", name: "Death Knight" }] } as never,
      { type: "turn-start", turn: 5, unitId: actorId } as never,
    ],
  } as unknown as Extract<BattleState, { status: "awaiting" }>;
}
/** Both players and ranked's clock, received now - on the clock the test is running. */
const versus = (): PcVersus => ({
  you: { name: "Oxkryn", avatar: null },
  foe: { name: "Rival", avatar: null, rating: 230 },
  clock: { yourTurn: true, endsInMs: 12_000, at: performance.now(), opponentAway: false },
});
/** Battle as App mounts it for the Arena on the PC layout. */
function arena(battle = ranked(), extra: Record<string, unknown> = {}) {
  return render(Battle, {
    props: {
      battle, pcHud: true, versus: versus(), autoplayUnlocked: true,
      onForfeit: () => {}, onSubmit: () => {}, onExit: () => {}, ...extra,
    },
  });
}
const settled = (c: HTMLElement) => until(() => c.querySelector(".battle.seqlock") === null, 30_000, "the opening replay");

describe("Battle - the Arena on the PC HUD: the shadow", () => {
  it("draws a ranged cast's shadow, and a skill-checked cast's none, in the same fight", async () => {
    boxes();
    const { container } = arena();
    await settled(container);
    const witch = container.querySelector('.hit[data-hit-id="enemy-0"]')!;
    // Slash (the basic attack, ranged): picked, the shade on the Witch's bar
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.pointerEnter(witch);
    await until(() => container.querySelector('.fighter[data-unit-id="enemy-0"] .hpshade') !== null, 1000, "Slash's shade");
    await fireEvent.pointerLeave(witch);
    // Pierce (skill-checked): picked with its key and aimed the same way - no number, no shade
    await fireEvent.keyDown(window, { key: "2" });
    await until(() => container.querySelector('.pcb .sk[aria-label="Pierce"]')?.classList.contains("sel") === true, 1000, "Pierce picked");
    await fireEvent.pointerEnter(witch);
    await fireEvent.keyDown(window, { key: "Tab" });
    await vi.advanceTimersByTimeAsync(50);
    expect(container.querySelector(".hpshade")).toBeNull();
  });
});

describe("Battle - the Arena on the PC HUD: the opponent's turn", () => {
  it("shows their acting hero as theirs, with nothing to press, and no key acts", async () => {
    boxes();
    const calls: string[] = [];
    // the Death Knight acts - the opponent's, after App's mirror; the skills on offer are theirs
    const { container } = arena(ranked("enemy-1"), { onSubmit: (s: string, t: string) => calls.push(`${s}>${t}`) });
    await settled(container);
    expect(container.querySelector(".pcb .panel.foe")).not.toBeNull();
    expect(container.querySelector(".pcb .panel .opp")?.textContent).toBe("Opponent's turn");
    // the skills stand over OUR acting hero (E1, 2026-10-17): on their turn there are none to press
    expect(container.querySelectorAll(".pcb .sk")).toHaveLength(0);
    for (const key of ["1", "Tab", " ", "Enter", "2", "Tab", " "]) await fireEvent.keyDown(window, { key });
    await fireEvent.click(container.querySelector('.hit[data-hit-id="enemy-0"]')!);
    await fireEvent.pointerEnter(container.querySelector('.hit[data-hit-id="enemy-0"]')!);
    await vi.advanceTimersByTimeAsync(50);
    expect(calls).toEqual([]);
    expect(container.querySelector(".hpshade")).toBeNull();
  });

  it("lets the player act again on their own turn", async () => {
    boxes();
    const calls: string[] = [];
    const { container } = arena(ranked("ally-0"), { onSubmit: (s: string, t: string) => calls.push(`${s}>${t}`) });
    await settled(container);
    expect(container.querySelector(".pcb .panel.foe")).toBeNull();
    for (const key of ["1", "Tab", " "]) await fireEvent.keyDown(window, { key });
    expect(calls).toEqual(["knight.slash>enemy-0"]);
  });
});

describe("Battle - the Arena on the PC HUD: its keys and its strip", () => {
  it("has no AUTO: no button, no Auto line, and neither A nor Space toggles it; Esc reads Forfeit", async () => {
    boxes();
    const onToggleAuto = vi.fn();
    const { container } = arena(ranked(), { onToggleAuto });
    await settled(container);
    expect([...container.querySelectorAll(".pcb .ctrl button")].map((b) => b.textContent?.trim().split(/\s+/)[0])).toEqual(["SPEED"]);
    const keys = container.querySelector(".pcb .keys")!.textContent!;
    expect(keys).not.toContain("Auto");
    expect(keys).toContain("Forfeit");
    for (const key of ["a", "A", " "]) await fireEvent.keyDown(window, { key });
    expect(onToggleAuto).not.toHaveBeenCalled();
  });

  it("lets the Arena's minigame own the screen: its card up, the panel, log and keys step aside, no cast", async () => {
    boxes();
    const calls: string[][] = [];
    const view = { n: 1, kind: "math" as const, reward: "fury" as const, phase: "countdown" as const, revealInMs: 2000, countdownMs: 3000, deadlineInMs: 6000, yours: null, theirs: null };
    const { container } = arena(ranked(), {
      onSubmit: (s: string, t: string) => calls.push([s, t]),
      minigame: { view, receivedAt: performance.now(), fetchChallenge: () => new Promise(() => {}), submit: async () => {} },
    });
    await settled(container);
    await until(() => container.querySelector(".mglay") !== null, 1000, "the minigame card");
    expect(container.querySelector(".pcb.checking")).not.toBeNull();
    expect(container.querySelector(".mglay")!.textContent).toContain("Reward: FURY +30% DMG");
    for (const key of ["1", "Tab", " "]) await fireEvent.keyDown(window, { key });
    expect(calls).toEqual([]);
  });

  it("while the minigame owns the screen the page's Tab, Space and Enter press nothing around the fight, its own controls and a typed line keep them", async () => {
    boxes();
    const view = { n: 1, kind: "math" as const, reward: "fury" as const, phase: "countdown" as const, revealInMs: 2000, countdownMs: 3000, deadlineInMs: 6000, yours: null, theirs: null };
    const { container } = arena(ranked(), {
      minigame: { view, receivedAt: performance.now(), fetchChallenge: () => new Promise(() => {}), submit: async () => {} },
    });
    await settled(container);
    await until(() => container.querySelector(".mglay") !== null, 1000, "the minigame card");
    const chat = document.body.appendChild(document.createElement("button"));
    const typed = document.body.appendChild(document.createElement("input"));
    const inCard = container.querySelector(".mglay")!.appendChild(document.createElement("button"));
    try {
      for (const key of ["Tab", " ", "Enter"]) expect(keyLeftAlone(chat, key), `${JSON.stringify(key)} on a button beside the fight`).toBe(false);
      expect(keyLeftAlone(document.body, "Tab"), "Tab with no focus").toBe(false);
      for (const key of ["Tab", " ", "Enter"]) expect(keyLeftAlone(typed, key), `${JSON.stringify(key)} in a field`).toBe(true);
      for (const key of [" ", "Enter"]) expect(keyLeftAlone(inCard, key), `${JSON.stringify(key)} on the card's own button`).toBe(true);
      expect(keyLeftAlone(chat, "x"), "any other key").toBe(true);
    } finally { chat.remove(); typed.remove(); }
  });

  it("holds the minigame card for the replay while more than its countdown is left, and puts it up over the replay once it is due", async () => {
    boxes();
    const view = (revealInMs: number) => ({ n: 1, kind: "math" as const, reward: "fury" as const, phase: "countdown" as const, revealInMs, countdownMs: 3000, deadlineInMs: revealInMs + 6000, yours: null, theirs: null });
    const hooks = (revealInMs: number) => ({ view: view(revealInMs), receivedAt: performance.now(), fetchChallenge: () => new Promise<never>(() => {}), submit: async () => {} });
    // plenty left: the card waits for the opening replay to end
    const held = arena(ranked(), { minigame: hooks(60_000) });
    expect(held.container.querySelector(".battle.seqlock")).not.toBeNull();
    expect(held.container.querySelector(".mglay")).toBeNull();
    await settled(held.container);
    await until(() => held.container.querySelector(".mglay") !== null, 1000, "the card after the replay");
    held.unmount();
    // the countdown is due now: the card is up while the replay still plays
    const due = arena(ranked(), { minigame: hooks(3000) });
    expect(due.container.querySelector(".battle.seqlock")).not.toBeNull();
    await until(() => due.container.querySelector(".mglay") !== null, 200, "the card already due");
    expect(due.container.querySelector(".battle.seqlock")).not.toBeNull();
    due.unmount();
    // due a moment later: held, then up on its own, the replay still playing
    const soon = arena(ranked(), { minigame: hooks(3150) });
    expect(soon.container.querySelector(".mglay")).toBeNull();
    const took = await until(() => soon.container.querySelector(".mglay") !== null, 400, "the card due in 150 ms");
    // held for its 150 ms, never put up at once (a step of the clock may land past it)
    expect(took).toBeGreaterThanOrEqual(150 - STEP);
    expect(soon.container.querySelector(".battle.seqlock")).not.toBeNull();
  });

  it("a battle waiting for its minigame is no finished one: no result, the HUD and the field stay", async () => {
    boxes();
    const a = ranked();
    const waiting = {
      status: "minigame" as const, n: 1, round: 4, turn: a.turn - 1, allies: a.allies, enemies: a.enemies,
      wave: 1, lastWave: true, turnOrder: ["ally-0", "enemy-0"], turnRounds: [4, 4], log: a.log,
    };
    const { container } = arena(waiting as unknown as ReturnType<typeof ranked>);
    await settled(container);
    await vi.advanceTimersByTimeAsync(50);
    expect(container.querySelector(".resultlay")).toBeNull();
    expect(container.querySelector(".pcb")).not.toBeNull();
    expect(container.querySelectorAll(".tl .dia").length).toBeGreaterThan(0);
  });

  it("marks the coming minigame in the turn order and writes each side's blessings under its name", async () => {
    boxes();
    const s = ranked();
    // the actor is in round 2; the projection reaches round 3
    (s as Record<string, unknown>).round = 2;
    (s as Record<string, unknown>).turnRounds = [2, 3, 3, 3];
    (s as Record<string, unknown>).turnOrder = ["enemy-0", "ally-0", "enemy-1", "ally-0"];
    s.log = [
      ...s.log,
      { type: "blessing-applied", turn: 4, side: "enemy", blessing: "bulwark", untilTurn: 12 },
    ];
    const { container } = arena(s, { nextMinigame: { round: 3, reward: "haste" } });
    await settled(container);
    const marker = container.querySelector('[data-testid="mg-marker"]');
    expect(marker).not.toBeNull();
    expect(marker!.getAttribute("title")).toBe("Minigame - reward: HASTE +20% SPD");
    // before the turn that opens round 3: after the acting hero and the round-2 turn
    const row = [...container.querySelectorAll(".tl .dia")];
    expect(row.indexOf(marker!.closest(".dia")!)).toBe(2);
    expect(container.querySelector('[data-testid="bless-foe"]')!.textContent).toBe(`BULWARK -30% DMG TAKEN · ${12 - (s.turn - 1)}`);
    expect(container.querySelector('[data-testid="bless-you"]')).toBeNull();
  });

  it("names both players and counts ranked's clock down from the server's number", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    const at = performance.now();
    const { container } = render(PcBattleHud, {
      props: {
        order: [], skills: [], autoUnlocked: false, autoActive: false, speed: 1, log: [], pvp: true,
        versus: { ...versus(), clock: { yourTurn: false, endsInMs: 9_000, at, opponentAway: false } },
        onSkill: () => {}, onAuto: () => {}, onSpeed: () => {},
      },
    });
    const strip = () => container.querySelector(".pcb .vs")!.textContent!.replace(/\s+/g, " ");
    expect(strip()).toContain("Oxkryn");
    expect(strip()).toContain("Rival");
    expect(strip()).toContain("Elo 230");
    expect(strip()).toContain("OPPONENT'S TURN · 9");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(strip()).toContain("OPPONENT'S TURN · 6");
  });
});
