/**
 * The two Arena modes.
 *
 * Casual: vs an NPC mirror team, costs energy, pays Gold + player XP on a win,
 * never Elo or ranked Gold. Ranked: a live realtime queue where BOTH players take real
 * turns; a win moves Elo both ways and credits Gold (capped per day). A move is a skill and a target: no client report scales a cast
 * (the per-spell reactions are gone since 2026-10-18; the Arena's minigames
 * are their own, tests/game/arenaMinigames.test.ts).
 */

import { describe, it, expect } from "vitest";
import { CasualPvpService, type CasualSettlement } from "../../src/game/pvp-casual";
import { LivePvpService } from "../../src/game/pvp-live";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock, type Clock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { resolveManual } from "../../src/engine/manual";
import { RunError, type Account, type HeroInstance } from "../../src/game/types";

/** These suites are about the fight: the ranked pick (pvp-pick.test.ts) ends
 *  at once, completed from each player's own heroes, and the Arena's
 *  minigames (arenaMinigames.test.ts) are off - a fixed clock never reaches a reveal. */
const NO_PICK = { ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 }, minigame: { ...DEFAULT_CONFIG.pvp.minigame, enabled: false } } };
/** Casual as these suites play it: the fight and its rewards, on a fixed clock - the Arena's minigames are arenaMinigames.test.ts's. */
const NO_MINIGAMES = { ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, minigame: { ...DEFAULT_CONFIG.pvp.minigame, enabled: false } } };

const NOW = 1_000_000;
const LIVE = DEFAULT_CONFIG.pvp.live;

const hero = (instanceId: string, heroId: string, level: number): HeroInstance => ({
  instanceId,
  heroId,
  level,
  xp: 0,
  unlockedSpells: 3,
});

/** A mutable clock so the live state machine's timeouts can be driven forward. */
function movableClock(start: number): Clock & { set(t: number): void } {
  let t = start;
  return { now: () => t, set: (v: number) => (t = v) };
}

function seed(
  accounts: InMemoryAccountRepository,
  id: string,
  name: string,
  level = 10,
): Account {
  // mesna, because his autoattack is plain damage — no DoT, no debuff — so a
  // mirror match played on autoattacks lasts long enough for the 20-unit-turn
  // reward boundary below (dagerna's autoattack bleeds since the 2026-10-05
  // kits, and her mirror ended before 20).
  const a = createAccount(id, NOW, DEFAULT_CONFIG, [hero(`${id}-h1`, "mesna", level)], name);
  a.activeTeam = [`${id}-h1`];
  a.energy = 100;
  a.tutorialDone = true; // the Arena's own gate (arenaGate.ts)
  accounts.save(a);
  return accounts.get(id)!;
}

const expectCode = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (err) {
    expect((err as RunError).code).toBe(code);
    return;
  }
  throw new Error(`expected RunError ${code}`);
};

// --- the engine's old power field ------------------------------------------

// Nothing sets `power` since the reactions went (2026-10-18); the engine keeps
// it so a battle recorded with one still replays exactly.
describe("Action.power — scales damage only, and keeps replays byte-identical", () => {
  // The ally is far faster, so it acts FIRST — the recorded action (and its
  // power) resolves before anything else can muddy the log.
  const build = (id: string, spd: number) => ({
    id,
    name: id,
    level: 1,
    stats: { hp: 4000, atk: 60, def: 20, spd, critRate: 0, critDmg: 50, acc: 0, res: 0 },
    skills: [{ id: "hit", name: "Hit", cooldown: 0, targetType: "enemy-single" as const, damageMultiplier: 100 }],
  });
  const input = (seed: string) => ({ allies: [build("a", 200)], enemies: [build("e", 10)], seed });

  const damageOf = (power?: number) => {
    const state = resolveManual(input("power-test"), [
      { skillId: "hit", targetId: "enemy-0", ...(power !== undefined ? { power } : {}) },
    ]);
    const dmg = (state.status === "awaiting" ? state.log : state.result.log).find(
      (e) => e.type === "damage" && e.sourceId === "ally-0",
    );
    return dmg && dmg.type === "damage" ? dmg.amount : 0;
  };

  it("a perfect check hits harder, a missed one softer, than an unchecked cast", () => {
    const base = damageOf(undefined);
    expect(damageOf(1)).toBe(base); // power 1 == no change
    expect(damageOf(1.6)).toBeGreaterThan(base);
    expect(damageOf(0.5)).toBeLessThan(base);
  });

  it("omits the key entirely when no check ran, so PvE logs are unchanged", () => {
    const plain = resolveManual(input("log-test"), [{ skillId: "hit", targetId: "enemy-0" }]);
    const used = (plain.status === "awaiting" ? plain.log : plain.result.log).find((e) => e.type === "skill-used");
    expect(used && "power" in used).toBe(false);

    const checked = resolveManual(input("log-test"), [{ skillId: "hit", targetId: "enemy-0", power: 1.6 }]);
    const used2 = (checked.status === "awaiting" ? checked.log : checked.result.log).find((e) => e.type === "skill-used");
    expect(used2 && used2.type === "skill-used" ? used2.power : null).toBe(1.6);
  });

  it("replays the same action list identically (the audit trail still holds)", () => {
    const actions = [{ skillId: "hit", targetId: "enemy-0", power: 1.6 }];
    expect(JSON.stringify(resolveManual(input("replay"), actions))).toBe(
      JSON.stringify(resolveManual(input("replay"), actions)),
    );
  });
});

// --- casual -----------------------------------------------------------------

function casualSetup() {
  const accounts = new InMemoryAccountRepository();
  const clock = movableClock(NOW);
  const svc = new CasualPvpService({
    minigameReview: () => {}, arenaScenes: null,
    accounts,
    idempotency: new InMemoryIdempotencyStore<CasualSettlement>(),
    clock,
    config: NO_MINIGAMES,
  });
  return { accounts, svc, clock };
}

describe("casual PvP (vs an NPC mirror team)", () => {
  it("lists the configured difficulties", () => {
    const { svc } = casualSetup();
    expect(svc.difficulties().map((d) => d.id)).toEqual(["easy", "medium", "hard"]);
  });

  it("spends energy up front and mirrors the player's team at the difficulty's level scale", () => {
    const { accounts, svc } = casualSetup();
    seed(accounts, "p1", "Player", 10);

    const before = accounts.get("p1")!.energy;
    const view = svc.start("p1", "hard");
    expect(accounts.get("p1")!.energy).toBe(before - DEFAULT_CONFIG.pvp.casual.energyCost);

    // Hard scales levels up: 10 * 1.25 = 13 (and the mirror fields the same hero).
    expect(view.state.status).toBe("awaiting");
    if (view.state.status !== "awaiting") throw new Error("expected awaiting");
    expect(view.state.enemies).toHaveLength(1);
    expect(view.state.allies).toHaveLength(1);
    // The mirror is stronger than the player's own copy of the same hero.
    expect(view.state.enemies[0]!.maxHp).toBeGreaterThan(view.state.allies[0]!.maxHp);
  });

  it("rejects an unknown difficulty and an empty team WITHOUT charging energy", () => {
    const { accounts, svc } = casualSetup();
    const a = seed(accounts, "p1", "Player");
    const before = a.energy;

    expectCode(() => svc.start("p1", "nightmare"), "PVP_UNKNOWN_DIFFICULTY");
    expect(accounts.get("p1")!.energy).toBe(before);

    const empty = accounts.get("p1")!;
    empty.activeTeam = [];
    accounts.save(empty);
    expectCode(() => svc.start("p1", "easy"), "PVP_NO_TEAM");
    expect(accounts.get("p1")!.energy).toBe(before);
  });

  it("records the move alone: a reported skill check, as an old client sends it, changes nothing", () => {
    const { accounts, svc } = casualSetup();
    seed(accounts, "p1", "Player", 10);
    const view = svc.start("p1", "easy");
    const s = view.state;
    if (s.status !== "awaiting") throw new Error("expected awaiting");
    // the 3rd spell, the one a "perfect" needle used to scale
    const third = s.availableSkills.find((sk) => sk.id === s.actorSkills[2]!.id)!;
    const target = third.targetType === "self" ? s.actorId : third.targetType.startsWith("ally") ? s.allies[0]!.id : s.enemies[0]!.id;
    const act = svc.act as unknown as (m: string, a: string, x: { skillId: string; targetId: string }, check: unknown) => typeof view;
    const after = act.call(svc, view.matchId, "p1", { skillId: third.id, targetId: target }, { kind: "needle", offset: 0 });
    const log = after.state.status === "finished" ? after.state.result.log : after.state.log;
    const used = log.find((e) => e.type === "skill-used" && e.skillId === third.id);
    expect(used && "power" in used).toBe(false);
  });

  it("rejects a skill aimed at an illegal target instead of silently substituting one", () => {
    const { accounts, svc } = casualSetup();
    seed(accounts, "p1", "Player", 10);
    const view = svc.start("p1", "easy");
    const s = view.state;
    if (s.status !== "awaiting") throw new Error("expected awaiting");

    // The basic attack is enemy-only — pointing it at your own hero is invalid.
    const basic = s.availableSkills[0]!;
    expect(basic.targetType).toBe("enemy-single");
    expectCode(
      () => svc.act(view.matchId, "p1", { skillId: basic.id, targetId: s.actorId }),
      "PVP_NOT_YOUR_TURN",
    );
  });

  // The refusal reaches the player word for word: it names the fighter, never
  // its unit id (src/game/displayNames.ts, 2026-10-10). A skill is named by
  // the same skillNameIn the PvE sessions use (tests/game/refusal-names.test.ts);
  // this mirror match has no real-but-uncastable skill to point at.
  it("names the fighter it refuses as a target, not its id", () => {
    const { accounts, svc } = casualSetup();
    seed(accounts, "p1", "Player", 10);
    const view = svc.start("p1", "easy");
    const s = view.state;
    if (s.status !== "awaiting") throw new Error("expected awaiting");
    const me = s.allies.find((u) => u.id === s.actorId)!;
    const message = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as Error).message; } return null; };

    const target = message(() => svc.act(view.matchId, "p1", { skillId: s.availableSkills[0]!.id, targetId: me.id }));
    expect(target).toBe(`invalid target ${me.name}`);
    expect(target).not.toContain(me.id);

  });

  it("is owner-scoped — another account can't see or drive the match", () => {
    const { accounts, svc } = casualSetup();
    seed(accounts, "p1", "Player");
    seed(accounts, "p2", "Other");
    const view = svc.start("p1", "easy");
    expectCode(() => svc.state(view.matchId, "p2"), "PVP_MATCH_NOT_FOUND");
  });

  it("pays Gold + player XP on a win, nothing on a forfeit", () => {
    const { accounts, svc } = casualSetup();
    // A level-20 player vs the "easy" 0.8-scaled mirror wins reliably.
    seed(accounts, "p1", "Player", 20);
    const goldBefore = accounts.get("p1")!.gold;

    let view = svc.start("p1", "easy");
    for (let i = 0; i < 200 && view.state.status === "awaiting"; i++) {
      const s = view.state;
      view = svc.act(view.matchId, "p1", { skillId: s.availableSkills[0]!.id, targetId: s.enemies[0]!.id });
    }
    expect(view.state.status).toBe("finished");
    if (view.state.status !== "finished") throw new Error("expected finished");

    const reward = DEFAULT_CONFIG.pvp.casual.difficulties[0]!.reward;
    if (view.state.result.outcome === "win") {
      expect(view.state.rewards?.gold).toBe(reward.gold);
      expect(accounts.get("p1")!.gold).toBe(goldBefore + reward.gold);
      expect(accounts.get("p1")!.playerXp).toBeGreaterThanOrEqual(reward.playerXp);
    }

    // A second, forfeited match pays nothing.
    const goldNow = accounts.get("p1")!.gold;
    const m2 = svc.start("p1", "easy");
    const settled = svc.forfeit(m2.matchId, "p1");
    expect(settled.outcome).toBe("lose");
    expect(settled.gold).toBe(0);
    expect(accounts.get("p1")!.gold).toBe(goldNow);
  });

  it("mints Gold ONLY through energy — casual never touches Elo or ranked's daily Gold", () => {
    const { accounts, svc } = casualSetup();
    seed(accounts, "p1", "Player", 20);
    const { pvpRating } = accounts.get("p1")!;

    let view = svc.start("p1", "easy");
    for (let i = 0; i < 200 && view.state.status === "awaiting"; i++) {
      const s = view.state;
      view = svc.act(view.matchId, "p1", { skillId: s.availableSkills[0]!.id, targetId: s.enemies[0]!.id });
    }
    expect(accounts.get("p1")!.pvpRating).toBe(pvpRating);
    expect(accounts.get("p1")!.rankedGoldToday ?? 0).toBe(0);
  });
});

// --- ranked (live) ----------------------------------------------------------

/** Each service's clock, so playTo can let the server's time pass with every move. */
const clocks = new WeakMap<LivePvpService, Clock & { set(t: number): void }>();

/** A move's worth of the server's time: a cast plays ~2.1 s at 2x; 5 s puts 12 unit-turns past `minFightMs`. */
const MOVE_MS = 5_000;

function liveSetup(clock = movableClock(NOW), linked: (a: string, b: string) => boolean = () => false, config = NO_PICK) {
  const accounts = new InMemoryAccountRepository();
  const svc = new LivePvpService({ linked, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock, config });
  clocks.set(svc, clock);
  return { accounts, svc, clock };
}

/** Queue both players and return the match view from A's side. */
function pairUp(svc: LivePvpService) {
  svc.joinQueue("p1");
  const q = svc.joinQueue("p2");
  return q;
}

type LiveView = NonNullable<ReturnType<LivePvpService["poll"]>["match"]>;
/** Unit-turns taken so far - an awaiting state's `turn` counts the pending one. */
const taken = (state: NonNullable<LiveView["state"]>) => (state.status === "finished" ? state.result.turns : state.turn - 1);

/**
 * Pair p and q and play until exactly `turns` unit-turns are taken; returns the
 * match id. A ranked win now pays only past config.pvp.live.minTurnsForReward,
 * so a test about what a win pays plays at least that far before a forfeit.
 */
function playTo(svc: LivePvpService, p: string, q: string, turns: number): string {
  svc.joinQueue(p);
  const matchId = svc.joinQueue(q).match!.matchId;
  for (let i = 0; i < 400; i++) {
    const view = svc.poll(p).match!;
    if (view.state!.status !== "awaiting" || taken(view.state!) >= turns) break;
    const actor = view.yourTurn ? p : q;
    const mine = svc.poll(actor).match!;
    if (mine.state!.status !== "awaiting") break;
    const foes = mine.youSide === "ally" ? mine.state!.enemies : mine.state!.allies;
    const target = foes.find((u) => u.alive) ?? foes[0]!;
    const clock = clocks.get(svc);
    clock?.set(clock.now() + MOVE_MS);
    svc.act(matchId, actor, { skillId: mine.state!.availableSkills[0]!.id, targetId: target.id });
  }
  return matchId;
}

describe("ranked PvP (live realtime queue)", () => {
  it("queues, then pairs two players into ONE match with both sides player-controlled", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");

    const first = svc.joinQueue("p1");
    expect(first.status).toBe("queued");

    const second = pairUp(svc);
    expect(second.status).toBe("matched");
    expect(second.match!.opponentName).toBe("One");

    const a = svc.poll("p1");
    expect(a.status).toBe("matched");
    expect(a.match!.matchId).toBe(second.match!.matchId);
    // Opposite sides of the same battle.
    expect(a.match!.youSide).not.toBe(second.match!.youSide);
    // Exactly one of them is on turn.
    expect(a.match!.yourTurn).not.toBe(second.match!.yourTurn);
  });

  it("rejects queueing without a team; queueing while in a match goes back into it", () => {
    const { accounts, svc } = liveSetup();
    const a = seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    a.activeTeam = [];
    accounts.save(a);
    expectCode(() => svc.joinQueue("p1"), "PVP_NO_TEAM");

    const fixed = accounts.get("p1")!;
    fixed.activeTeam = ["p1-h1"];
    accounts.save(fixed);
    const paired = pairUp(svc);
    // A reload forgot the match, the server did not: the press is a rejoin, never "already in a match".
    const again = svc.joinQueue("p1");
    expect(again.status).toBe("matched");
    expect(again.match!.matchId).toBe(paired.match!.matchId);
  });

  it("only the player whose turn it is may act", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    const q = pairUp(svc);
    const matchId = q.match!.matchId;

    const aView = svc.poll("p1").match!;
    const onTurn = aView.yourTurn ? "p1" : "p2";
    const offTurn = onTurn === "p1" ? "p2" : "p1";
    const view = svc.poll(onTurn).match!;
    if (view.state!.status !== "awaiting") throw new Error("expected awaiting");
    const skill = view.state!.availableSkills[0]!.id;
    const target = (view.youSide === "ally" ? view.state!.enemies : view.state!.allies)[0]!.id;

    expectCode(() => svc.act(matchId, offTurn, { skillId: skill, targetId: target }), "PVP_NOT_YOUR_TURN");
    const after = svc.act(matchId, onTurn, { skillId: skill, targetId: target });
    expect(after.state!.status).toBeDefined();
  });

  it("is match-scoped — a third party can't touch it", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    seed(accounts, "p3", "Three");
    const q = pairUp(svc);
    expectCode(() => svc.forfeit(q.match!.matchId, "p3"), "PVP_MATCH_NOT_FOUND");
  });

  it("takes the AI's turn when a player runs out of time, and forfeits after enough of them", () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    const matchId = pairUp(svc).match!.matchId;
    // Both screens have built the fight: the time to load is pvp-load-grace.test.ts's.
    for (const p of ["p1", "p2"]) svc.loaded(matchId, p);

    const before = svc.poll("p1").match!;
    if (before.state!.status !== "awaiting") throw new Error("expected awaiting");
    const turnBefore = before.state!.turn;

    // One expired turn: the AI takes it, the battle advances, nobody forfeits yet.
    // (A turn runs the 20 s plus its allowance for the screen - turnAllowance.test.ts.)
    clock.set(NOW + LIVE.turnTimeoutMs + LIVE.turnAllowance.capMs + 1);
    const after = svc.poll("p1").match!;
    expect(after.settlement).toBeUndefined();
    if (after.state!.status === "awaiting") expect(after.state!.turn).toBeGreaterThan(turnBefore);

    // Long enough with nobody polling and the absent side forfeits.
    clock.set(NOW + LIVE.matchStaleMs + LIVE.turnTimeoutMs * 10);
    const done = svc.poll("p1").match!;
    expect(done.settlement).toBeDefined();
  });

  it("moves Elo both ways on a real finish and pays the winner Gold + points", () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    const goldBefore = { p1: accounts.get("p1")!.gold, p2: accounts.get("p2")!.gold };
    const q = pairUp(svc);
    const matchId = q.match!.matchId;
    const eloBefore = accounts.get("p1")!.pvpRating;

    // Play it out: whoever is on turn takes their first available action.
    for (let i = 0; i < 400; i++) {
      const a = svc.poll("p1").match!;
      if (a.state!.status !== "awaiting") break;
      const actor = a.yourTurn ? "p1" : "p2";
      const view = svc.poll(actor).match!;
      if (view.state!.status !== "awaiting") break;
      const foes = view.youSide === "ally" ? view.state!.enemies : view.state!.allies;
      const target = foes.find((u) => u.alive) ?? foes[0]!;
      clock.set(clock.now() + MOVE_MS);
      svc.act(matchId, actor, { skillId: view.state!.availableSkills[0]!.id, targetId: target.id });
    }

    const a = svc.poll("p1").match!;
    const b = svc.poll("p2").match!;
    expect(a.settlement).toBeDefined();
    expect(b.settlement).toBeDefined();
    // Exactly one winner (or a mutual draw).
    const outcomes = [a.settlement!.outcome, b.settlement!.outcome].sort();
    expect(outcomes).not.toEqual(["win", "win"]);

    const winnerId = a.settlement!.outcome === "win" ? "p1" : "p2";
    const loserId = winnerId === "p1" ? "p2" : "p1";
    const winner = accounts.get(winnerId)!;
    const winnerView = a.settlement!.outcome === "win" ? a.settlement! : b.settlement!;
    const loserView = a.settlement!.outcome === "win" ? b.settlement! : a.settlement!;
    if (a.settlement!.outcome !== "draw") {
      expect(winner.arenaPoints).toBe(LIVE.winPoints);
      expect(winner.gold).toBe(goldBefore[winnerId] + LIVE.winGold);
      expect(winnerView.gold).toBe(LIVE.winGold);
      expect(accounts.get(loserId)!.gold).toBe(goldBefore[loserId]);
      expect(loserView.ratingAfter).toBeLessThan(loserView.ratingBefore);
      expect(accounts.get("p1")!.pvpRating).not.toBe(eloBefore);
    }
  });

  it("caps ranked Gold per server day", () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    const gold0 = accounts.get("p1")!.gold;

    // p1 wins repeatedly until the daily cap is reached, then stops earning.
    // Opponents rotate: one pair pays at most maxRewardedWinsPerPairPerDay.
    const rivals = ["r1", "r2", "r3"];
    for (const id of rivals) seed(accounts, id, id);
    const winsNeeded = Math.ceil(LIVE.dailyGoldCap / LIVE.winGold) + 2;
    expect(winsNeeded).toBeLessThanOrEqual(rivals.length * LIVE.maxRewardedWinsPerPairPerDay);
    for (let i = 0; i < winsNeeded; i++) {
      clock.set(clock.now() + 1000);
      const opponent = rivals[Math.floor(i / LIVE.maxRewardedWinsPerPairPerDay)]!;
      // Re-level the ladder each round, otherwise the winner climbs out of the
      // loser's matchmaking window after a few games (which is correct, but it
      // isn't what this test is about).
      for (const id of ["p1", opponent]) {
        const acc = accounts.get(id)!;
        acc.pvpRating = DEFAULT_CONFIG.pvp.startRating;
        accounts.save(acc);
      }
      svc.forfeit(playTo(svc, "p1", opponent, LIVE.minTurnsForReward), opponent); // the rival concedes -> p1 wins
    }
    expect(accounts.get("p1")!.gold).toBe(gold0 + LIVE.dailyGoldCap);
    expect(accounts.get("p1")!.rankedGoldToday).toBe(LIVE.dailyGoldCap);
  });

  it("leaving the queue puts the player back to idle", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "One");
    expect(svc.joinQueue("p1").status).toBe("queued");
    expect(svc.leaveQueue("p1").status).toBe("idle");
    expect(svc.poll("p1").status).toBe("idle");
  });

  it("drops a player who stops polling the queue", () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    svc.joinQueue("p1");

    clock.set(NOW + LIVE.queueStaleMs + 1);
    // p2 shows up long after p1 went quiet — p1 is gone, so nobody is paired.
    expect(svc.joinQueue("p2").status).toBe("queued");
    expect(svc.poll("p1").status).toBe("idle");
  });

  it("widens the matchmaking window the longer a player waits", () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    const far = seed(accounts, "p1", "One");
    far.pvpRating = 200;
    accounts.save(far);
    const other = seed(accounts, "p2", "Two");
    other.pvpRating = 2000; // way outside the starting window
    accounts.save(other);

    svc.joinQueue("p1");
    expect(svc.joinQueue("p2").status).toBe("queued"); // too far apart to pair

    // Both keep polling (as a real client does — going quiet drops you), and the
    // window widens each second until it covers the 1800-Elo gap.
    let matched = false;
    for (let step = 1; step <= 40 && !matched; step++) {
      clock.set(NOW + step * 5_000);
      svc.poll("p1");
      matched = svc.poll("p2").status === "matched";
    }
    expect(matched).toBe(true);
  });
});

// --- currentState() caching (2026-09-01) ------------------------------------
//
// Before this, poll()'s own tick() replayed EVERY live match's whole action
// history on EVERY poll from EVERY player - O(players x matches) work per
// poll, independent of whether anything had actually happened. These tests
// prove the fix's one load-bearing property: identical inputs (same
// match.input, same match.actions) must yield the SAME state object, not
// just an equal one - only that is proof resolveManual wasn't called again.
//
// A literal call-count spy was tried first and rejected: vi.spyOn on the
// resolveManual namespace export does not intercept calls made from inside
// pvp-live.ts's own already-resolved import binding in this repo's Vitest
// setup (verified directly - the spy's call count stayed flat across a real
// poll()). Object identity is used instead, and it is a STRONGER proof, not
// a weaker one: resolveManual constructs a brand-new object literal (with
// fresh .map()/.filter() arrays) on every real invocation - see manual.ts's
// NeedDecision branch - so two calls with byte-identical inputs are deep-
// equal but never `===`. `===` between two poll results is therefore only
// possible if the second call reused the cache instead of recomputing.
describe("ranked PvP - currentState() caching", () => {
  it("two polls with no action in between return the exact same state object", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    pairUp(svc);

    const first = svc.poll("p1").match!.state;
    const second = svc.poll("p1").match!.state;
    expect(second).toBe(first);
  });

  it("the cache is per-match, not per-account: both players' polls see the same object", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    pairUp(svc);

    // Prime the cache from p1's own poll, then read it again through p2 -
    // the underlying resolveManual result is symmetric (both sides play the
    // same engine state), so if the cache is keyed on the match (not the
    // account), the log/turn/wave portions of both views' state come from
    // the exact same computation.
    const a = svc.poll("p1").match!.state!;
    const b = svc.poll("p2").match!.state!;
    if (a.status !== "awaiting" || b.status !== "awaiting") throw new Error("expected awaiting");
    expect(b.log).toBe(a.log); // same array reference -> same cached object underneath
  });

  it("a real action invalidates the cache - the next poll reflects it, not a stale snapshot", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    const q = pairUp(svc);
    const matchId = q.match!.matchId;

    const aView = svc.poll("p1").match!;
    const onTurn = aView.yourTurn ? "p1" : "p2";
    const view = svc.poll(onTurn).match!;
    if (view.state!.status !== "awaiting") throw new Error("expected awaiting");
    const stateBefore = view.state!;
    const skill = stateBefore.availableSkills[0]!.id;
    const target = (view.youSide === "ally" ? stateBefore.enemies : stateBefore.allies)[0]!.id;

    svc.act(matchId, onTurn, { skillId: skill, targetId: target });

    const after = svc.poll(onTurn).match!.state;
    // A genuinely different object - the cache did NOT keep serving the
    // pre-action snapshot.
    expect(after).not.toBe(stateBefore);
  });

  it("tick()'s stale-match forfeit still settles correctly with caching in place", () => {
    // Not a caching-specific behavior on its own, but the exact regression
    // this whole fix could have introduced: settle()'s own replay-recording
    // call (settle() -> currentState()) must still see accurate state, not a
    // snapshot cached from before whatever triggered this settlement. Same
    // clock jump as the existing "takes the AI's turn..." test above (its
    // own second half), which already proves this exact forfeit path fires.
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    pairUp(svc);

    clock.set(NOW + LIVE.matchStaleMs + LIVE.turnTimeoutMs * 10);
    const done = svc.poll("p1").match!;
    expect(done.settlement).toBeDefined();
  });
});

// --- ranked win-trading ------
//
// A colluding pair - or one player and a throwaway account - could farm ranked:
// the loser forfeits at turn 0 and the winner collects Elo, Arena Points and
// Gold, as often as the queue pairs them. The rules (src/game/pvpRewardGate.ts):
//  - a fight that ends on the field pays only past minTurnsForReward (12)
//    unit-turns and minOwnTurns (3) moves of each player's own;
//  - any win pays only after minFightMs (30 s) of fight on the SERVER's clock
//    (two scripts played the 12 unit-turns in 2 s);
//  - a fight the loser LEFT (forfeit after the start, gone, turns auto-taken)
//    pays its winner as a win - he was there and moving;
//  - two accounts pay each other at most maxRewardedWinsPerPairPerDay (5)
//    wins a server day, both directions together; never when linked (one
//    address or device) - and then nobody's Elo moves.
describe("ranked PvP - win-trading does not pay", () => {
  function reset(accounts: InMemoryAccountRepository, ids: string[]) {
    for (const id of ids) {
      const acc = accounts.get(id)!;
      acc.pvpRating = DEFAULT_CONFIG.pvp.startRating;
      accounts.save(acc);
    }
  }
  const settlementOf = (svc: LivePvpService, id: string) => svc.poll(id).match!.settlement!;

  it("the numbers: 12 unit-turns, 30 s of fight, 3 own moves, 5 paid wins a pair a day", () => {
    expect(LIVE.minTurnsForReward).toBe(12);
    expect(LIVE.minFightMs).toBe(30_000);
    expect(LIVE.minOwnTurns).toBe(3);
    expect(LIVE.maxRewardedWinsPerPairPerDay).toBe(5);
  });

  it("a forfeit at turn 0 pays the winner nothing, and the loser still loses Elo", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    svc.joinQueue("p1");
    const matchId = svc.joinQueue("p2").match!.matchId;
    const gold0 = accounts.get("p1")!.gold;
    svc.forfeit(matchId, "p2");

    const winner = accounts.get("p1")!;
    expect(winner.arenaPoints).toBe(0);
    expect(winner.gold).toBe(gold0);
    expect(settlementOf(svc, "p1").gold).toBe(0);
    expect(winner.pvpRating).toBe(DEFAULT_CONFIG.pvp.startRating);
    expect(accounts.get("p2")!.pvpRating).toBeLessThan(DEFAULT_CONFIG.pvp.startRating);
    expect(settlementOf(svc, "p1").unrewarded).toBe("too-fast");
  });

  it("a fight that ends on the field: the boundary is exact at minTurnsForReward unit-turns", () => {
    const seen: Array<[number, number]> = [];
    for (const before of [LIVE.minTurnsForReward - 4, LIVE.minTurnsForReward - 3, LIVE.minTurnsForReward - 2, LIVE.minTurnsForReward - 1]) {
      const { accounts, svc, clock } = liveSetup();
      seed(accounts, "p1", "One");
      seed(accounts, "p2", "Two");
      const matchId = playTo(svc, "p1", "p2", before);
      clock.set(clock.now() + LIVE.minFightMs); // time is not what this one is about
      svc.devEnd(matchId, "p1", "win"); // the engine's own end: decided "battle", not a forfeit
      const view = svc.poll("p1").match!;
      if (view.state!.status !== "finished") throw new Error("expected finished");
      seen.push([view.state!.result.turns, accounts.get("p1")!.arenaPoints]);
    }
    for (const [turns, points] of seen) {
      expect(points, `${turns} unit-turns`).toBe(turns >= LIVE.minTurnsForReward ? LIVE.winPoints : 0);
    }
    // Both sides of the boundary were played, and its first turn pays.
    const turns = seen.map(([t]) => t);
    expect(turns.some((t) => t === LIVE.minTurnsForReward - 1), `${turns}`).toBe(true);
    expect(turns.some((t) => t === LIVE.minTurnsForReward), `${turns}`).toBe(true);
  });

  it("12 unit-turns in 2 s of the server's clock pay nothing; the same 12 over a minute pay (the audit's script)", () => {
    for (const [moveMs, paid] of [[150, false], [MOVE_MS, true]] as const) {
      const clock = movableClock(NOW);
      const { accounts, svc } = liveSetup(clock);
      // playTo moves the clock MOVE_MS a move; this one makes it moveMs.
      clocks.set(svc, { now: clock.now, set: (t: number) => clock.set(clock.now() + (t - clock.now()) * (moveMs / MOVE_MS)) });
      seed(accounts, "p1", "One");
      seed(accounts, "p2", "Two");
      svc.forfeit(playTo(svc, "p1", "p2", LIVE.minTurnsForReward), "p2");
      expect(accounts.get("p1")!.arenaPoints, `${moveMs} ms a move`).toBe(paid ? LIVE.winPoints : 0);
      if (!paid) expect(settlementOf(svc, "p1").unrewarded).toBe("too-fast");
    }
  });

  it("a fight that ends on the field needs the loser's own moves: turns the server took for him do not count", () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    svc.joinQueue("p1");
    const matchId = svc.joinQueue("p2").match!.matchId;
    // p1 plays; every p2 turn is the bot path (autoAct), never a move of p2's own.
    for (let i = 0; i < 400; i++) {
      const view = svc.poll("p1").match!;
      if (view.state!.status !== "awaiting" || taken(view.state!) >= LIVE.minTurnsForReward + 2) break;
      clock.set(clock.now() + MOVE_MS);
      svc.poll("p2");
      if (view.yourTurn) {
        const target = view.state!.enemies.find((u) => u.alive)!;
        svc.act(matchId, "p1", { skillId: view.state!.availableSkills[0]!.id, targetId: target.id });
      } else {
        svc.autoAct(matchId, "p2");
      }
    }
    svc.devEnd(matchId, "p1", "win");
    expect(accounts.get("p1")!.arenaPoints).toBe(0);
    expect(settlementOf(svc, "p1").unrewarded).toBe("short-match");
  });

  // P2 of the audit: the opponent closed the tab and the winner was told "short-match".
  it("the opponent leaves a running fight: the winner is paid as for any win", () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    const gold0 = accounts.get("p1")!.gold;
    playTo(svc, "p1", "p2", 4); // a few moves each, then p2 is gone
    for (let t = 0; t <= LIVE.matchStaleMs + LIVE.turnTimeoutMs * 6; t += 5_000) {
      clock.set(clock.now() + 5_000);
      const view = svc.poll("p1").match!;
      if (view.settlement) break;
      if (view.yourTurn && view.state!.status === "awaiting") {
        const target = view.state!.enemies.find((u) => u.alive)!;
        svc.act(view.matchId, "p1", { skillId: view.state!.availableSkills[0]!.id, targetId: target.id });
      }
    }
    const s = settlementOf(svc, "p1");
    expect(s.outcome).toBe("win");
    expect(s.unrewarded).toBeUndefined();
    expect(s.points).toBe(LIVE.winPoints);
    expect(s.gold).toBe(LIVE.winGold);
    expect(accounts.get("p1")!.gold).toBe(gold0 + LIVE.winGold);
  });

  it("the cap is the PAIR's: wins traded both ways count against one number - and a new day starts over", () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    seed(accounts, "p3", "Three");
    const cap = LIVE.maxRewardedWinsPerPairPerDay;
    // p1, p2, p1, p2, ... - the audit's alternating script: per winner it was 5 + 5.
    for (let i = 0; i < cap + 1; i++) {
      reset(accounts, ["p1", "p2"]);
      const loser = i % 2 ? "p1" : "p2";
      svc.forfeit(playTo(svc, "p1", "p2", LIVE.minTurnsForReward), loser);
    }
    const paid = accounts.get("p1")!.arenaPoints + accounts.get("p2")!.arenaPoints;
    expect(paid, "the sixth win between them is not paid, whoever took it").toBe(cap * LIVE.winPoints);
    expect(settlementOf(svc, "p2").unrewarded).toBe("pair-cap");

    reset(accounts, ["p1", "p3"]);
    const p1Before = accounts.get("p1")!.arenaPoints;
    svc.forfeit(playTo(svc, "p1", "p3", LIVE.minTurnsForReward), "p3");
    expect(accounts.get("p1")!.arenaPoints - p1Before, "another opponent still pays").toBe(LIVE.winPoints);

    clock.set(clock.now() + 86_400_000);
    reset(accounts, ["p1", "p2"]);
    const again = accounts.get("p1")!.arenaPoints;
    svc.forfeit(playTo(svc, "p1", "p2", LIVE.minTurnsForReward), "p2");
    expect(accounts.get("p1")!.arenaPoints - again, "p2 pays again the next server day").toBe(LIVE.winPoints);
  });

  it("linked accounts (one address or device): no reward, and neither side's Elo moves", () => {
    const { accounts, svc } = liveSetup(movableClock(NOW), (a, b) => [a, b].sort().join() === "p1,p2");
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    const gold0 = accounts.get("p1")!.gold;
    svc.forfeit(playTo(svc, "p1", "p2", LIVE.minTurnsForReward), "p2");
    for (const id of ["p1", "p2"]) {
      expect(accounts.get(id)!.pvpRating, id).toBe(DEFAULT_CONFIG.pvp.startRating);
      expect(settlementOf(svc, id).unrewarded, id).toBe("linked");
    }
    expect(accounts.get("p1")!.arenaPoints).toBe(0);
    expect(accounts.get("p1")!.gold).toBe(gold0);
  });

});

describe("ranked PvP - quick forfeits", () => {
  const { max, windowMs, cooldownMs } = LIVE.quickForfeit;

  it(`${max} forfeits before ${LIVE.minTurnsForReward} unit-turns within the window shut the queue for the cooldown`, () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    for (let i = 0; i < max; i++) {
      expect(() => svc.joinQueue("p1"), `forfeit ${i + 1}`).not.toThrow();
      const matchId = svc.joinQueue("p2").match!.matchId;
      const before = accounts.get("p1")!.pvpRating;
      svc.forfeit(matchId, "p1");
      expect(accounts.get("p1")!.pvpRating, "the Elo is lost as for any loss").toBeLessThan(before);
      clock.set(clock.now() + 60_000);
    }
    expectCode(() => svc.joinQueue("p1"), "PVP_COOLDOWN");
    expect(svc.joinQueue("p2").status, "the other player is not held").toBe("queued");
    svc.leaveQueue("p2");
    clock.set(clock.now() + cooldownMs);
    expect(svc.joinQueue("p1").status).toBe("queued");
  });

  it("forfeits spread past the window, or after a real fight, do not add up", () => {
    const clock = movableClock(NOW);
    const { accounts, svc } = liveSetup(clock);
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    for (let i = 0; i < max + 1; i++) {
      svc.joinQueue("p1");
      svc.forfeit(svc.joinQueue("p2").match!.matchId, "p1");
      clock.set(clock.now() + windowMs / (max - 1) + 1);
    }
    expect(svc.joinQueue("p1").status).toBe("queued");
    svc.leaveQueue("p1");
    for (let i = 0; i < max + 1; i++) {
      // Keep them in each other's Elo window: the losses moved p1 down.
      for (const id of ["p1", "p2"]) {
        const acc = accounts.get(id)!;
        acc.pvpRating = DEFAULT_CONFIG.pvp.startRating;
        accounts.save(acc);
      }
      svc.forfeit(playTo(svc, "p1", "p2", LIVE.minTurnsForReward), "p1");
    }
    expect(svc.joinQueue("p1").status, "fought matches are not quick forfeits").toBe("queued");
  });
});

describe("a settled match takes nothing more", () => {
  it("a forfeit ends it: no move, no pick, no minigame answer from either side", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "One");
    seed(accounts, "p2", "Two");
    const matchId = playTo(svc, "p1", "p2", 4);
    svc.forfeit(matchId, "p1");
    const turnsAtSettle = taken(svc.poll("p2").match!.state!);
    for (const id of ["p1", "p2"]) {
      const view = svc.poll(id).match!;
      const state = view.state!;
      if (state.status !== "awaiting") throw new Error("a forfeit leaves the engine's state awaiting");
      const foes = view.youSide === "ally" ? state.enemies : state.allies;
      const action = { skillId: state.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id };
      expectCode(() => svc.act(matchId, id, action), "PVP_MATCH_OVER");
      expectCode(() => svc.pick(matchId, id, [], true), "PVP_MATCH_OVER");
      expectCode(() => svc.minigameAnswer(matchId, id, 1, { kind: "math", choice: 0 } as never), "PVP_MATCH_OVER");
      expect(svc.autoAct(matchId, id), "the bot path takes nothing either").toBeNull();
    }
    expect(taken(svc.poll("p2").match!.state!), "the battle did not move").toBe(turnsAtSettle);
  });
});

// --- the Arena's gate --------------------------------------
//
// The world map used to be the only place the Arena's rule existed: POST
// /api/pvp/casual/start and /api/pvp/ranked/queue worked for anyone. Since
// 2026-10-11 the rule is the finished tutorial, not player level 10.
describe("Arena needs the tutorial finished, on the server", () => {
  const under = (accounts: InMemoryAccountRepository, id: string) => {
    const a = seed(accounts, id, id);
    a.tutorialDone = false;
    a.playerLevel = DEFAULT_CONFIG.player.maxLevel; // level opens nothing
    accounts.save(a);
  };
  const finish = (accounts: InMemoryAccountRepository, id: string) => {
    const a = accounts.get(id)!;
    a.tutorialDone = true;
    a.playerLevel = 1;
    accounts.save(a);
  };

  it("casual: refused before the tutorial at any level, spending no energy; allowed after it at level 1", () => {
    const { accounts, svc } = casualSetup();
    under(accounts, "p1");
    const energy = accounts.get("p1")!.energy;
    expectCode(() => svc.start("p1", "easy"), "PVP_LOCKED");
    expect(accounts.get("p1")!.energy).toBe(energy);
    finish(accounts, "p1");
    expect(() => svc.start("p1", "easy")).not.toThrow();
  });

  it("ranked: refused before the tutorial, never queued; allowed after it", () => {
    const { accounts, svc } = liveSetup();
    under(accounts, "p1");
    expectCode(() => svc.joinQueue("p1"), "PVP_LOCKED");
    expect(svc.poll("p1").status).toBe("idle");
    finish(accounts, "p1");
    expect(svc.joinQueue("p1").status).toBe("queued");
  });

  // The queue asked the gate only on entry: an account
  // whose Arena shut after that (the dev tutorial replay puts it back on step
  // 0) was still paired into a fight, mid-tutorial (2026-10-17).
  it("ranked: an account whose Arena shut while it waited is never paired, and leaves the queue", () => {
    const { accounts, svc } = liveSetup();
    seed(accounts, "p1", "p1");
    seed(accounts, "p2", "p2");
    expect(svc.joinQueue("p1").status).toBe("queued");
    under(accounts, "p1");
    expect(svc.joinQueue("p2").status, "p2 waits: there is nobody to pair with").toBe("queued");
    expect(svc.poll("p1").status).toBe("idle");
    // the honest one is still waiting, and is paired with the next who comes
    seed(accounts, "p3", "p3");
    expect(svc.joinQueue("p3").match).toBeTruthy();
  });

});
