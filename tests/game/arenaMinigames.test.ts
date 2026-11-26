/**
 * The Arena's minigames in the real modes (pvp-live.ts, pvp-casual.ts): ranked
 * stops for one before every 3rd round, the same one for both players at the
 * same moment, its challenge in no response before its reveal and its time
 * the server's; the turn clock waits for it; an absent player fails it without
 * it counting toward the forfeit; casual's NPC rolls.
 *
 * A minigame's kind, reward and challenge are drawn from the MATCH ID
 * (minigame.ts), and a match id is `randomUUID()`: every run of this file
 * used to play other minigames - a test waiting for a sum ran out of match
 * ("v.minigame null"), a needle could find no answer. The ids are this file's
 * own now (`matchIds` below), and a test that needs a kind or a reward picks
 * the id that gives it with the server's own `kindFor` / `rewardFor`
 * (2026-10-19).
 */
import { describe, expect, it, vi } from "vitest";

const matchIds = vi.hoisted(() => ({ queue: [] as string[], n: 0 }));
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:crypto")>();
  return { ...real, randomUUID: () => matchIds.queue.shift() ?? `arena-mg-${++matchIds.n}` };
});
import { LivePvpService, type LiveMatchView } from "../../src/game/pvp-live";
import { CasualPvpService, type CasualSettlement } from "../../src/game/pvp-casual";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { withMinigames } from "./minigamesOn.fixture";
import type { Clock } from "../../src/game/clock";
import type { GameConfig } from "../../src/game/types";
import type { MinigameAnswer, MinigameChallenge } from "../../src/game/minigame";
import { BLESSING_TURNS, type MinigameRecord } from "../../src/engine/blessings";
import { autoActionForManual } from "../../src/engine/manual";
import type { Action, BattleInput } from "../../src/types/io";
import type { BattleEvent } from "../../src/types/events";
import { turnAllowanceMs } from "../../src/game/turnAllowance";
import { kindFor, rewardFor } from "../../src/game/minigame";

const NOW = 1_000_000;
// The minigames' own tests: switched on here, off in the game (minigamesOn.fixture.ts).
const CONFIG: GameConfig = withMinigames({ ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 } } });
const MG = CONFIG.pvp.minigame;

/**
 * The next match the service makes gets the first id whose first minigame
 * `wants` - asked of the server's own draw, so the test cannot drift from it.
 */
function nextMatchWhere(mode: "live" | "casual", wants: (id: string) => boolean): void {
  for (let i = 0; i < 1000; i++) {
    const id = `arena-mg-pick-${mode}-${i}`;
    if (wants(id)) { matchIds.queue.push(id); return; }
  }
  throw new Error("no match id gives that minigame");
}
const firstKind = (mode: "live" | "casual", id: string) => kindFor(CONFIG.seedSalt, mode, id, 1);
const firstReward = (mode: "live" | "casual", id: string) => rewardFor(CONFIG.seedSalt, mode, id, 1);

function movableClock(start: number): Clock & { add(ms: number): void; at(t: number): void } {
  let t = start;
  return { now: () => t, add: (ms) => (t += ms), at: (v) => (t = v) };
}

function seed(accounts: InMemoryAccountRepository, id: string) {
  // two heroes a side: rounds of four turns, a long enough fight
  const heroes = ["mesna", "lena"].map((h, i) => ({ instanceId: `${id}-h${i}`, heroId: h, level: 12, xp: 0, unlockedSpells: 1 }));
  const a = createAccount(id, NOW, CONFIG, heroes, id);
  a.activeTeam = heroes.map((h) => h.instanceId);
  a.energy = 100;
  a.tutorialDone = true;
  accounts.save(a);
}

function ranked(config: GameConfig = CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const clock = movableClock(NOW);
  seed(accounts, "p1");
  seed(accounts, "p2");
  const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock, config });
  svc.joinQueue("p1");
  svc.joinQueue("p2");
  const id = svc.poll("p1").match!.matchId;
  return { accounts, clock, svc, id };
}

/** Both players take their turns at once (first skill, first living foe) until the match stops for something else. */
function playUntilStop(svc: LivePvpService, id: string, clock: { add(ms: number): void }): LiveMatchView {
  for (let i = 0; i < 300; i++) {
    const v1 = svc.poll("p1").match!;
    const s = v1.state!;
    if (s.status !== "awaiting") return v1;
    const who = v1.yourTurn ? "p1" : "p2";
    const foes = s.actorSide === "ally" ? s.enemies : s.allies;
    svc.act(id, who, { skillId: s.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id });
    clock.add(500);
  }
  throw new Error("no stop in 300 turns");
}

/** The right answer to a challenge, sent `ms` after its reveal - at a time a person makes (over every human floor). */
function rightAnswer(c: MinigameChallenge, ms: number): MinigameAnswer {
  switch (c.kind) {
    case "math": return { choice: c.choices.indexOf(c.a * c.b), clientMs: ms };
    case "reaction": return { clientMs: c.greenAtMs + 200 };
    case "needle": {
      // the needle's first pass over the centre a person can make, from the server's own function
      for (let t = MG.humanFloorMs.needle + 50; t < c.limitMs; t++) {
        const phase = (t / c.sweepMs) % 2; const x = phase <= 1 ? phase : 2 - phase;
        const at = x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
        if (Math.abs(at - c.center) < 0.01) return { clientMs: t };
      }
      return {};
    }
    case "arrows": return { keys: [...c.seq], times: c.seq.map((_, i) => 200 + i * 300) };
  }
}
/** How long after the reveal that answer must reach the server. */
const answerAt = (c: MinigameChallenge, a: MinigameAnswer) => (c.kind === "arrows" ? a.times![a.times!.length - 1]! : a.clientMs ?? 0);

describe("ranked: the minigame", () => {
  it("stops the match before round 3: the same minigame for both, its challenge in no view, no turn clock", () => {
    const { svc, id, clock } = ranked();
    const v = playUntilStop(svc, id, clock);
    expect(v.state!.status).toBe("minigame");
    const other = svc.poll("p2").match!;
    expect(v.minigame).not.toBeNull();
    expect(other.minigame!.n).toBe(v.minigame!.n);
    expect(other.minigame!.kind).toBe(v.minigame!.kind);
    expect(v.minigame!.phase).toBe("countdown");
    expect(v.yourTurn).toBe(false);
    expect(v.turnEndsInMs).toBe(0);
    // the challenge goes out in nothing before its reveal: not in a poll, not to the challenge route
    const run = (svc as unknown as { matches: Map<string, { run: { challenge: MinigameChallenge; revealAt: number } }> }).matches.get(id)!.run;
    const secret = JSON.stringify(run.challenge).slice(1, -1);
    expect(JSON.stringify(v)).not.toContain(secret);
    const early = svc.minigameChallenge(id, "p1", v.minigame!.n);
    expect(early).toEqual({ waitMs: run.revealAt - currentNow(svc) });
    expect("challenge" in early).toBe(false);
    // and an act is refused while it runs
    expect(() => svc.act(id, "p1", { skillId: "x", targetId: "y" })).toThrow(/minigame/);
  });

  it("at the reveal both get the same challenge; a pass wins the announced blessing for that side alone", () => {
    nextMatchWhere("live", (id) => firstKind("live", id) === "math"); // an answer that always passes
    const { svc, id, clock, accounts } = ranked();
    const v = playUntilStop(svc, id, clock);
    const n = v.minigame!.n;
    const reward = v.minigame!.reward;
    clock.add(v.minigame!.revealInMs);
    const c1 = svc.minigameChallenge(id, "p1", n) as { challenge: MinigameChallenge };
    const c2 = svc.minigameChallenge(id, "p2", n) as { challenge: MinigameChallenge };
    expect(c1.challenge).toEqual(c2.challenge);
    const ans = rightAnswer(c1.challenge, 900);
    clock.add(answerAt(c1.challenge, ans) + 20);
    const after1 = svc.minigameAnswer(id, "p1", n, ans);
    expect(after1.minigame!.yours!.passed).toBe(true);
    expect(after1.minigame!.theirs).toBeNull(); // the other's result only once it is over
    // p2 never answers: at the deadline it fails, absent
    const m = (svc as unknown as { matches: Map<string, { run: { deadlineAt: number } }> }).matches.get(id)!;
    clock.at(m.run.deadlineAt + 1);
    const done = svc.poll("p1").match!;
    expect(done.minigame!.phase).toBe("done");
    expect(done.minigame!.yours!.passed).toBe(true);
    expect(done.minigame!.theirs).toMatchObject({ passed: false, reason: "absent" });
    const s = svc.poll("p1").match!.state!;
    expect(s.status).toBe("awaiting");
    if (s.status !== "awaiting") return;
    expect(s.blessings).toEqual([{ side: "ally", id: reward, fromTurn: s.turn, untilTurn: s.turn - 1 + BLESSING_TURNS }]);
    expect(accounts.get("p1")!.minigameLog!.map((r) => r.passed)).toEqual([true]);
    expect(accounts.get("p2")!.minigameLog!.map((r) => r.passed)).toEqual([false]);
  });

  it("the server's clock grades: a right answer that reaches it after the limit fails, whatever the client says", () => {
    nextMatchWhere("live", (id) => firstKind("live", id) === "math");
    const { svc, id, clock } = ranked();
    const v = playUntilStop(svc, id, clock);
    expect(v.minigame!.kind).toBe("math");
    clock.add(v.minigame!.revealInMs);
    const c = (svc.minigameChallenge(id, "p1", v.minigame!.n) as { challenge: MinigameChallenge }).challenge;
    if (c.kind !== "math") throw new Error("not math");
    clock.add(c.limitMs + 200); // inside the deadline, past the limit
    const res = svc.minigameAnswer(id, "p1", v.minigame!.n, { choice: c.choices.indexOf(c.a * c.b), clientMs: 400 });
    expect(res.minigame!.yours).toMatchObject({ passed: false, reason: "late" });
  });

  it("an absent player fails it at the deadline, it counts nothing toward the forfeit, and the turn clock starts after the results", () => {
    const { svc, id, clock } = ranked();
    const v = playUntilStop(svc, id, clock);
    const m = (svc as unknown as { matches: Map<string, { run: { deadlineAt: number }; autoTurns: Record<string, number>; turnStartedAt: number }> }).matches.get(id)!;
    const autoBefore = { ...m.autoTurns };
    clock.at(m.run.deadlineAt + 1);
    const after = svc.poll("p1").match!;
    expect(after.state!.status).toBe("awaiting");
    expect(after.minigame!.yours).toMatchObject({ passed: false, reason: "absent" });
    expect(m.autoTurns).toEqual(autoBefore);
    expect(m.turnStartedAt).toBe(m.run.deadlineAt + 1 + MG.resultMs);
    void v;
  });

  it("an absent player's auto turns after a won blessing are the moves the battle awaits - every replay keeps the minigames", () => {
    // a match whose first minigame is played for haste: it moves the turn order, so a replay without it parts ways at once
    // (and is a sum, an answer that always passes)
    nextMatchWhere("live", (id) => firstReward("live", id) === "haste" && firstKind("live", id) === "math");
    // (nobody forfeits on auto turns here: haste needs some turns to move the order, and the three the rule allows end the match first)
    const { svc, id, clock } = ranked({ ...CONFIG, pvp: { ...CONFIG.pvp, live: { ...CONFIG.pvp.live, autoTurnsBeforeForfeit: 1000 } } });
    const v = playUntilStop(svc, id, clock);
    expect(v.minigame!.reward).toBe("haste");
    const n = v.minigame!.n;
    clock.add(v.minigame!.revealInMs);
    const c = (svc.minigameChallenge(id, "p1", n) as { challenge: MinigameChallenge }).challenge;
    const ans = rightAnswer(c, 900);
    clock.add(answerAt(c, ans) + 20);
    svc.minigameAnswer(id, "p1", n, ans); // p1 wins the blessing: the battle with it differs from one without
    type M = { run: { deadlineAt: number }; actions: Action[]; input: BattleInput; minigames: MinigameRecord[] };
    const m = (svc as unknown as { matches: Map<string, M> }).matches.get(id)!;
    clock.at(m.run.deadlineAt + 1);
    svc.poll("p1");
    expect(m.minigames[0]!.grants.length).toBe(1);
    // nobody moves for a while: every turn runs out and the AI takes it
    const opts = { controlled: ["ally", "enemy"] as ("ally" | "enemy")[] };
    let checked = 0;
    let differs = 0;
    for (let k = 0; k < 400; k++) {
      const before = m.actions.length;
      clock.add(MG.resultMs + CONFIG.pvp.live.turnTimeoutMs + CONFIG.pvp.live.turnAllowance.capMs + 10);
      svc.poll("p1");
      svc.poll("p2");
      for (let a = before; a < m.actions.length; a++) {
        const expected = autoActionForManual(m.input, m.actions.slice(0, a), { ...opts, minigames: m.minigames.filter(() => true) });
        expect(m.actions[a], `auto action ${a}`).toEqual(expected);
        // the same turn in a replay that forgets the minigames: what the bug would have played
        const forgetful = autoActionForManual(m.input, m.actions.slice(0, a), opts);
        if (JSON.stringify(forgetful) !== JSON.stringify(expected)) differs += 1;
        checked += 1;
      }
      if (svc.poll("p1").match!.settlement) break;
    }
    expect(checked).toBeGreaterThan(2);
    // the test means something only where the two replays part ways
    expect(differs).toBeGreaterThan(0);
  });

  it("the dev queue bot rolls its own at 0.55 and answers nothing", () => {
    const accounts = new InMemoryAccountRepository();
    const clock = movableClock(NOW);
    seed(accounts, "p1");
    const BOT = { afterMs: 1000, pickDelayMs: 500, moveDelayMs: 300 };
    const svc = new LivePvpService({ linked: () => false, minigameReview: () => {}, arenaScenes: null, accounts, clock, config: CONFIG, queueBot: BOT });
    svc.joinQueue("p1");
    clock.add(BOT.afterMs);
    const id = svc.poll("p1").match!.matchId;
    let v = svc.poll("p1").match!;
    for (let i = 0; i < 300 && v.state?.status !== "minigame"; i++) {
      if (v.yourTurn) v = svc.autoAct(id, "p1") ?? v;
      clock.add(BOT.moveDelayMs);
      v = svc.poll("p1").match!;
    }
    expect(v.state!.status).toBe("minigame");
    const run = (svc as unknown as { matches: Map<string, { run: { bots: Record<string, number>; results: Record<string, unknown> } }> }).matches.get(id)!.run;
    expect(run.bots).toEqual({ enemy: MG.bots.queue });
    expect(run.results.enemy).toBeDefined();
  });
});

describe("casual: the minigame", () => {
  function casual(pass: number) {
    const accounts = new InMemoryAccountRepository();
    const clock = movableClock(NOW);
    seed(accounts, "p1");
    const config: GameConfig = { ...CONFIG, pvp: { ...CONFIG.pvp, casual: { ...CONFIG.pvp.casual, difficulties: CONFIG.pvp.casual.difficulties.map((d) => ({ ...d, minigamePass: pass })) } } };
    const svc = new CasualPvpService({ minigameReview: () => {}, arenaScenes: null, accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock, config });
    const start = svc.start("p1", "medium");
    let v = start;
    for (let i = 0; i < 300 && v.state.status === "awaiting"; i++) {
      const s = v.state;
      v = svc.act(start.matchId, "p1", { skillId: s.availableSkills[0]!.id, targetId: s.enemies.find((u) => u.alive)!.id });
      clock.add(500);
    }
    return { svc, clock, v, id: start.matchId, accounts };
  }

  it("stops before round 3, refuses a move meanwhile, and the NPC's roll decides its side", () => {
    nextMatchWhere("casual", (id) => firstKind("casual", id) === "math"); // the player's answer passes too
    const { svc, clock, v, id, accounts } = casual(1);
    expect(v.state.status).toBe("minigame");
    expect(() => svc.act(id, "p1", { skillId: "x", targetId: "y" })).toThrow(/minigame/);
    clock.add(v.minigame!.revealInMs);
    const c = (svc.minigameChallenge(id, "p1", v.minigame!.n) as { challenge: MinigameChallenge }).challenge;
    const ans = rightAnswer(c, 900);
    clock.add(answerAt(c, ans) + 20);
    const done = svc.minigameAnswer(id, "p1", v.minigame!.n, ans);
    expect(done.minigame!.phase).toBe("done");
    expect(done.minigame!.theirs!.passed).toBe(true); // the NPC at chance 1
    if (done.state.status !== "awaiting") throw new Error("not awaiting");
    expect(done.state.blessings.map((b) => b.side).sort()).toEqual(["ally", "enemy"]);
    expect(accounts.get("p1")!.minigameLog).toHaveLength(1);
  });

  it("at chance 0 the NPC never passes", () => {
    const { svc, clock, v, id } = casual(0);
    clock.add(v.minigame!.revealInMs + 30_000);
    const after = svc.state(id, "p1");
    expect(after.minigame!.theirs!.passed).toBe(false);
    if (after.state.status !== "awaiting") throw new Error("not awaiting");
    expect(after.state.blessings).toEqual([]);
  });
});

describe("the countdown starts once the screen has played the turn before it", () => {
  // odd numbers only the config can give: the reserve is the turn clock's
  // allowance for the action's own events, then the countdown, both from here
  const ODD: GameConfig = {
    ...CONFIG,
    pvp: {
      ...CONFIG.pvp,
      live: { ...CONFIG.pvp.live, turnAllowance: { ...CONFIG.pvp.live.turnAllowance, castMs: 3330, pollMs: 1170 } },
      minigame: { ...CONFIG.pvp.minigame, countdownMs: 2750 },
    },
  };
  const allowance = (events: readonly BattleEvent[]) => turnAllowanceMs(events, ODD.pvp.live.turnAllowance);

  it("ranked: revealInMs is the allowance for the closing action's events plus the countdown, the same for both", () => {
    const { svc, id } = ranked(ODD);
    let seen = 0;
    for (let i = 0; i < 300; i++) {
      const v1 = svc.poll("p1").match!;
      const s = v1.state!;
      if (s.status === "minigame") {
        const events = s.log.slice(seen);
        expect(events.some((e) => e.type === "skill-used")).toBe(true);
        expect(v1.minigame!.revealInMs).toBe(allowance(events) + 2750);
        expect(svc.poll("p2").match!.minigame!.revealInMs).toBe(v1.minigame!.revealInMs);
        expect(v1.minigame!.countdownMs).toBe(2750);
        return;
      }
      if (s.status !== "awaiting") break;
      seen = s.log.length;
      const who = v1.yourTurn ? "p1" : "p2";
      const foes = s.actorSide === "ally" ? s.enemies : s.allies;
      svc.act(id, who, { skillId: s.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id });
    }
    throw new Error("no minigame");
  });

  it("casual: the same, over everything the player's last cast set off", () => {
    const accounts = new InMemoryAccountRepository();
    seed(accounts, "p1");
    const svc = new CasualPvpService({ minigameReview: () => {}, arenaScenes: null, accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock: movableClock(NOW), config: ODD });
    let v = svc.start("p1", "medium");
    let seen = 0;
    for (let i = 0; i < 300 && v.state.status === "awaiting"; i++) {
      const s = v.state;
      seen = s.log.length;
      v = svc.act(v.matchId, "p1", { skillId: s.availableSkills[0]!.id, targetId: s.enemies.find((u) => u.alive)!.id });
    }
    if (v.state.status !== "minigame") throw new Error("no minigame");
    const events = v.state.log.slice(seen);
    expect(events.some((e) => e.type === "skill-used")).toBe(true);
    expect(v.minigame!.revealInMs).toBe(allowance(events) + 2750);
    expect(v.minigame!.countdownMs).toBe(2750);
  });
});

function currentNow(svc: LivePvpService): number {
  return (svc as unknown as { deps: { clock: Clock } }).deps.clock.now();
}
