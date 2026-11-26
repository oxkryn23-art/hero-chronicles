/**
 * The live PvP turn clock gives the screen time to play the action that
 * started a turn (src/game/turnAllowance.ts): the allowance comes from the
 * events the server produced, never from the client, and it has a cap.
 */

import { describe, it, expect } from "vitest";
import { LivePvpService } from "../../src/game/pvp-live";
import { turnAllowanceMs, type TurnAllowanceConfig } from "../../src/game/turnAllowance";
import { InMemoryAccountRepository } from "../../src/game/repository";
import type { Clock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import type { GameConfig, HeroInstance } from "../../src/game/types";
import type { BattleEvent } from "../../src/types/events";

const NOW = 1_000_000;
const LIVE = DEFAULT_CONFIG.pvp.live;

// Numbers no measured config would hold, so an equality can only come from them.
const CFG: TurnAllowanceConfig = {
  atSpeed: 1, pollMs: 700, startMs: 1100, castMs: 1900, deathMs: 1300, tickMs: 300, skipMs: 500, capMs: 9100,
};

const ev = (type: BattleEvent["type"]) => ({ type }) as unknown as BattleEvent;

describe("turnAllowanceMs - the extra time, from the server's own events", () => {
  it("a cast that kills gets more than a cast that does not", () => {
    const plain = [ev("skill-used"), ev("damage"), ev("turn-start")];
    const kill = [ev("skill-used"), ev("damage"), ev("unit-defeated"), ev("turn-start")];
    expect(turnAllowanceMs(plain, CFG)).toBe(700 + 1900);
    expect(turnAllowanceMs(kill, CFG)).toBe(700 + 1900 + 1300);
  });

  it("deaths in one beat play together: an area kill of three costs one death", () => {
    const aoe = [ev("skill-used"), ev("damage"), ev("damage"), ev("damage"),
      ev("unit-defeated"), ev("unit-defeated"), ev("unit-defeated"), ev("turn-start")];
    expect(turnAllowanceMs(aoe, CFG)).toBe(700 + 1900 + 1300);
    // ...but a DoT that kills at the next turn's start is a beat of its own
    const twoBeats = [ev("skill-used"), ev("unit-defeated"), ev("turn-start"), ev("effect-tick"), ev("unit-defeated")];
    expect(turnAllowanceMs(twoBeats, CFG)).toBe(700 + 1900 + 1300 + 300 + 1300);
  });

  it("the cap holds whatever the log holds", () => {
    const long = Array.from({ length: 40 }, () => [ev("skill-used"), ev("unit-defeated"), ev("turn-skipped")]).flat();
    expect(turnAllowanceMs(long, CFG)).toBe(9100);
  });

  it("the speed paces the beats, not the poll", () => {
    const one = [ev("skill-used"), ev("turn-start")];
    expect(turnAllowanceMs(one, { ...CFG, atSpeed: 2 })).toBe(700 + 1900 / 2);
  });

  it("nothing to play leaves only the poll", () => {
    expect(turnAllowanceMs([ev("turn-start")], CFG)).toBe(700);
  });
});

// --- the live service ----------------------------------------------------------

function movableClock(start: number): Clock & { set(t: number): void } {
  let t = start;
  return { now: () => t, set: (v: number) => (t = v) };
}

const hero = (instanceId: string, heroId: string, level: number): HeroInstance => ({
  instanceId, heroId, level, xp: 0, unlockedSpells: 3,
});

function setup(cfg: TurnAllowanceConfig = CFG) {
  const config: GameConfig = {
    ...DEFAULT_CONFIG,
    // no minigames: this suite measures the turns' own allowance, from action to action
    pvp: { ...DEFAULT_CONFIG.pvp, live: { ...LIVE, pickMs: 0, turnAllowance: cfg }, minigame: { ...DEFAULT_CONFIG.pvp.minigame, enabled: false } },
  };
  const clock = movableClock(NOW);
  const accounts = new InMemoryAccountRepository();
  // four a side, one side stronger: units die while the fight goes on
  for (const [id, level] of [["p1", 14], ["p2", 6]] as const) {
    const heroes = ["mesna", "longbo", "hanca", "lena"].map((h, i) => hero(`${id}-h${i}`, h, level));
    const a = createAccount(id, NOW, config, heroes, id);
    a.activeTeam = heroes.map((h) => h.instanceId);
    a.tutorialDone = true;
    accounts.save(a);
  }
  const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock, config });
  svc.joinQueue("p1");
  const matchId = svc.joinQueue("p2").match!.matchId;
  // Both screens have built the fight: the time to load is pvp-load-grace.test.ts's.
  for (const p of ["p1", "p2"]) svc.loaded(matchId, p);
  return { svc, clock, matchId, config };
}

type View = NonNullable<ReturnType<LivePvpService["poll"]>["match"]>;
const onTurn = (v: View, me: string) => (v.yourTurn ? me : me === "p1" ? "p2" : "p1");

/**
 * Play the match on auto with the clock standing still, and note for every
 * turn the time left on it and whether the action that started it killed.
 */
function playThrough(svc: LivePvpService, matchId: string) {
  const turns: { endsInMs: number; killed: boolean; extra: boolean }[] = [];
  for (let i = 0; i < 400; i++) {
    const v = svc.poll("p1").match!;
    if (v.state!.status !== "awaiting") break;
    const before = v.state!.log.length;
    const after = svc.autoAct(matchId, onTurn(v, "p1"))!;
    if (after.state!.status !== "awaiting") break;
    const seg = after.state!.log.slice(before);
    const killed = seg.some((e) => e.type === "unit-defeated");
    // a DoT tick or a stunned turn plays too: those turns are neither plain nor a bare kill
    const extra = seg.some((e) => e.type === "effect-tick" || e.type === "turn-skipped");
    turns.push({ endsInMs: after.turnEndsInMs, killed, extra });
  }
  return turns;
}

describe("the live turn clock", () => {
  it("a turn after a kill gets more time than a turn after a plain cast, and none passes the cap", () => {
    const { svc, matchId } = setup();
    const turns = playThrough(svc, matchId);
    const kills = turns.filter((t) => t.killed);
    const plain = turns.filter((t) => !t.killed && !t.extra);
    expect(kills.length).toBeGreaterThan(0);
    expect(plain.length).toBeGreaterThan(0);
    // the clock stood still: what is left is the 20 s plus the allowance
    for (const t of plain) expect(t.endsInMs).toBe(LIVE.turnTimeoutMs + CFG.pollMs + CFG.castMs);
    for (const t of kills) expect(t.endsInMs).toBeGreaterThanOrEqual(LIVE.turnTimeoutMs + CFG.pollMs + CFG.castMs + CFG.deathMs);
    for (const t of turns) expect(t.endsInMs).toBeLessThanOrEqual(LIVE.turnTimeoutMs + CFG.capMs);
  });

  it("the cap holds in a match whose every beat would run past it", () => {
    const huge = { ...CFG, castMs: 60_000, capMs: 4321 };
    const { svc, matchId } = setup(huge);
    const turns = playThrough(svc, matchId);
    expect(turns.length).toBeGreaterThan(5);
    for (const t of turns) expect(t.endsInMs).toBe(LIVE.turnTimeoutMs + 4321);
  });

  it("an expired turn is still taken by the AI - once the allowance has run out too", () => {
    const { svc, clock, matchId } = setup();
    const v = svc.poll("p1").match!;
    const me = onTurn(v, "p1");
    const played = svc.autoAct(matchId, me)!;
    if (played.state!.status !== "awaiting") throw new Error("expected the fight to go on");
    const turn = played.state!.turn;
    const total = played.turnEndsInMs;
    expect(total).toBeGreaterThan(LIVE.turnTimeoutMs);

    // the bare 20 s have passed, the allowance has not: still the same turn
    clock.set(NOW + LIVE.turnTimeoutMs + 1);
    const waiting = svc.poll("p1").match!;
    if (waiting.state!.status !== "awaiting") throw new Error("expected the same turn to be waiting");
    expect(waiting.state!.turn).toBe(turn);
    expect(waiting.turnEndsInMs).toBe(total - LIVE.turnTimeoutMs - 1);

    // past the whole deadline the AI takes it
    clock.set(NOW + total + 1);
    const taken = svc.poll("p1").match!;
    if (taken.state!.status === "awaiting") expect(taken.state!.turn).toBeGreaterThan(turn);
    expect(taken.settlement).toBeUndefined();
  });
});
