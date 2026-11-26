/**
 * The Arena's minigames are OFF in every PvP mode (the designer, 2026-11-11):
 * config.ts `pvp.minigame.enabled: false`. With the game's own config a
 * ranked match, a casual match and a Champion's Trial match play to their end
 * without stopping for one, without announcing one, and their log holds no
 * `round-start`, `minigame` or `blessing-*` event - the log of a battle with
 * no minigames (engine/rounds.ts). A guild war's is guildMinigames.test.ts's.
 *
 * Inverse, in the same file: the same matches on `withMinigames(...)` - the
 * one line that brings them back - stop before round 3. And a match reads the
 * switch once, when it is made: one that began under one setting ends under
 * it, whatever the switch says meanwhile.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { LivePvpService, type LiveMatchView } from "../../src/game/pvp-live";
import { CasualPvpService, type CasualSettlement } from "../../src/game/pvp-casual";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { TrialService, TrialStore } from "../../src/game/trial";
import { NotificationStore } from "../../src/game/notify";
import { rankMoves } from "../../src/game/trialAgent";
import type { ManualAwaiting } from "../../src/engine/manual";
import type { BattleEvent } from "../../src/types/events";
import type { Clock } from "../../src/game/clock";
import type { GameConfig } from "../../src/game/types";
import { withMinigames } from "./minigamesOn.fixture";

const NOW = Date.UTC(2026, 10, 11, 12);
/** The game's config; only the ranked pick is skipped, nothing about the minigames is touched. */
const GAME: GameConfig = { ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 } } };
const ARENA_ONLY = new Set(["round-start", "minigame", "blessing-applied", "blessing-expired"]);

function movableClock(start: number): Clock & { add(ms: number): void } {
  let t = start;
  return { now: () => t, add: (ms: number) => (t += ms) };
}

function seed(accounts: InMemoryAccountRepository, id: string, config: GameConfig) {
  const heroes = ["mesna", "lena"].map((h, i) => ({ instanceId: `${id}-h${i}`, heroId: h, level: 12, xp: 0, unlockedSpells: 1 }));
  const a = createAccount(id, NOW, config, heroes, id);
  a.activeTeam = heroes.map((h) => h.instanceId);
  a.energy = 100;
  a.tutorialDone = true;
  accounts.save(a);
}

function rankedMatch(config: GameConfig) {
  const accounts = new InMemoryAccountRepository();
  const clock = movableClock(NOW);
  seed(accounts, "p1", config);
  seed(accounts, "p2", config);
  const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock, config });
  svc.joinQueue("p1");
  svc.joinQueue("p2");
  const id = svc.poll("p1").match!.matchId;
  for (const p of ["p1", "p2"]) svc.loaded(id, p);
  return { svc, clock, id };
}

/**
 * Plays a live match by hand until it ends or first stops for anything but a
 * turn. Returns every view seen and what it stopped on.
 */
function playLive(svc: LivePvpService, clock: { add(ms: number): void }, id: string, players: string[]) {
  const views: LiveMatchView[] = [];
  for (let guard = 0; guard < 3000; guard++) {
    for (const p of players) views.push(svc.poll(p).match!);
    const v = views[views.length - players.length]!;
    if (v.settlement || v.state?.status === "finished") return { views, stoppedOn: "finished" as const, last: v };
    if (v.state?.status === "minigame") return { views, stoppedOn: "minigame" as const, last: v };
    const on = players.find((p) => svc.poll(p).match!.yourTurn);
    if (on && v.state?.status === "awaiting") {
      svc.act(id, on, rankMoves(svc.poll(on).match!.state as ManualAwaiting)[0]!.action);
    } else {
      clock.add(500);
    }
  }
  throw new Error("the match never ended");
}

/** The Arena-only events of a battle's whole log; a log of under a few turns proves nothing, so it throws. */
function arenaEvents(state: unknown): string[] {
  const s = state as { status: string; log?: readonly BattleEvent[]; result?: { log: readonly BattleEvent[] } };
  const log = s.status === "finished" ? s.result!.log : s.log!;
  // Round 3 opens once every unit has had two turns: a log shorter than that never reached the first minigame.
  const start = log.find((e) => e.type === "battle-start") as { units: unknown[] } | undefined;
  if (!start || log.filter((e) => e.type === "turn-start").length <= 2 * start.units.length) throw new Error("the log does not reach round 3");
  return log.filter((e) => ARENA_ONLY.has(e.type)).map((e) => e.type);
}

describe("PvP minigames: off by the game's own config", () => {
  it("the switch is off", () => {
    expect(DEFAULT_CONFIG.pvp.minigame.enabled).toBe(false);
  });

  it("ranked: played to its end with no minigame, none announced, none in the log", () => {
    const { svc, clock, id } = rankedMatch(GAME);
    const { views, stoppedOn, last } = playLive(svc, clock, id, ["p1", "p2"]);
    expect(stoppedOn).toBe("finished");
    expect(views.filter((v) => v.minigame !== null || v.nextMinigame !== null)).toEqual([]);
    expect(arenaEvents(last.state)).toEqual([]);
  });

  it("ranked with the switch on stops before round 3 - the same match, one line apart", () => {
    const { svc, clock, id } = rankedMatch(withMinigames(GAME));
    const { views, stoppedOn } = playLive(svc, clock, id, ["p1", "p2"]);
    expect(stoppedOn).toBe("minigame");
    expect(views.some((v) => v.nextMinigame !== null)).toBe(true);
  });

  function casual(config: GameConfig) {
    const accounts = new InMemoryAccountRepository();
    seed(accounts, "c1", config);
    const svc = new CasualPvpService({ minigameReview: () => {}, arenaScenes: null, accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock: movableClock(NOW), config });
    const { matchId } = svc.start("c1", "medium");
    const views = [];
    for (let i = 0; i < 1000; i++) {
      const v = svc.state(matchId, "c1");
      views.push(v);
      if (v.state.status !== "awaiting") return { views, last: v };
      svc.act(matchId, "c1", rankMoves(v.state as ManualAwaiting)[0]!.action);
    }
    throw new Error("the match never ended");
  }

  it("casual: played to its end with no minigame, none announced, none in the log", () => {
    const { views, last } = casual(GAME);
    expect(last.state.status).toBe("finished");
    expect(views.filter((v) => v.minigame !== null || v.nextMinigame !== null)).toEqual([]);
    expect(arenaEvents(last.state)).toEqual([]);
  });

  it("casual with the switch on stops for one", () => {
    const { views, last } = casual(withMinigames(GAME));
    expect(last.state.status).toBe("minigame");
    expect(views.some((v) => v.nextMinigame !== null)).toBe(true);
  });

  function trialVsAgent(config: GameConfig) {
    const accounts = new InMemoryAccountRepository();
    const clock = movableClock(NOW);
    const trial = new TrialService({ store: new TrialStore(), accounts, clock, config, notify: new NotificationStore(50), linked: () => false, activity: () => {} });
    const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock, config });
    svc.setTrial({ requireOpen: (id) => trial.requireOpen(id), settle: (r) => trial.settle(r), linked: () => false });
    trial.adminStart({});
    const a = createAccount("t1", NOW, config, [], "t1");
    a.tutorialDone = true;
    accounts.save(a);
    const m = svc.challengeAgent("t1", "apprentice").match!;
    svc.trialReady(m.matchId, "t1");
    return playLive(svc, clock, m.matchId, ["t1"]);
  }

  it("the Champion's Trial: played to its end against the Agent with no minigame", () => {
    const { views, stoppedOn, last } = trialVsAgent(GAME);
    expect(stoppedOn).toBe("finished");
    expect(views.filter((v) => v.minigame !== null || v.nextMinigame !== null)).toEqual([]);
    expect(arenaEvents(last.state)).toEqual([]);
  });

  it("the Champion's Trial with the switch on stops for one", () => {
    expect(trialVsAgent(withMinigames(GAME)).stoppedOn).toBe("minigame");
  });
});

describe("a match keeps the setting it was made under", () => {
  it("made with them on, the switch turned off meanwhile: it still stops for its minigame", () => {
    const config = withMinigames(GAME);
    const { svc, clock, id } = rankedMatch(config);
    (config.pvp.minigame as { enabled: boolean }).enabled = false;
    expect(playLive(svc, clock, id, ["p1", "p2"]).stoppedOn).toBe("minigame");
  });

  it("made with them off, the switch turned on meanwhile: it ends without one", () => {
    const config = withMinigames(GAME);
    (config.pvp.minigame as { enabled: boolean }).enabled = false;
    const { svc, clock, id } = rankedMatch(config);
    (config.pvp.minigame as { enabled: boolean }).enabled = true;
    const { stoppedOn, last } = playLive(svc, clock, id, ["p1", "p2"]);
    expect(stoppedOn).toBe("finished");
    expect(arenaEvents(last.state)).toEqual([]);
  });
});
