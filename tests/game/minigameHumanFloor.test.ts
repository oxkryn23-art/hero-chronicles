/**
 * TIMES NO HUMAN MAKES (2026-10-18). Each kind of the Arena's minigames has a
 * floor (minigame.ts humanFloorOf; config pvp.minigame.humanFloorMs, the
 * reaction's own minMs): an answer that would pass under it is no pass
 * (`inhuman`) and the account keeps it in its statistics. Only a PATTERN
 * marks the account for review (minigameReviewPattern, config
 * pvp.minigame.review): repeated times under the floor, or times too even for
 * a hand - one lucky reaction marks nothing. A mark is a line in the server's
 * admin audit log and a reason in the anti-abuse review. Nothing more - no ban.
 *
 * The floors are read from the config handed in, never a number of their own:
 * the tests move a floor and watch the same answer change its verdict.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { withMinigames } from "./minigamesOn.fixture";
import {
  challengeFor, grade, humanFloorOf, minigameReviewPattern, needleAt, openRun, recordMinigameResult, revealTo, submitAnswer,
  type MinigameAnswer, type MinigameChallenge, type MinigameReviewFlag,
} from "../../src/game/minigame";
import { LivePvpService } from "../../src/game/pvp-live";
import { CasualPvpService, type CasualSettlement } from "../../src/game/pvp-casual";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import type { Clock } from "../../src/game/clock";
import type { GameConfig, MinigameConfig, MinigameLogEntry } from "../../src/game/types";
import { AbuseService, AbuseStore, type RaisedFlag } from "../../src/game/abuse";
import { AdminAuditLog } from "../../src/server/audit";
import { auditMinigameReview, MINIGAME_REVIEW_ACTION } from "../../src/server/minigameReview";

const CFG = DEFAULT_CONFIG.pvp.minigame;
const NOW = 1_000_000;
const withFloors = (f: Partial<MinigameConfig["humanFloorMs"]>, reactionMin = CFG.reaction.minMs): MinigameConfig =>
  ({ ...CFG, humanFloorMs: { ...CFG.humanFloorMs, ...f }, reaction: { ...CFG.reaction, minMs: reactionMin } });

describe("the human floors", () => {
  it("are the developer-tunable numbers of the config, per kind", () => {
    expect(humanFloorOf("math", CFG)).toBe(CFG.humanFloorMs.math);
    expect(humanFloorOf("reaction", CFG)).toBe(CFG.reaction.minMs);
    expect(humanFloorOf("needle", CFG)).toBe(CFG.humanFloorMs.needle);
    expect(humanFloorOf("arrows", CFG)).toBe(CFG.arrows.count * CFG.humanFloorMs.arrowEach);
    // the decision of 2026-10-18
    expect([CFG.humanFloorMs.math, CFG.reaction.minMs, CFG.humanFloorMs.needle, humanFloorOf("arrows", CFG)]).toEqual([450, 120, 450, 600]);
  });

  it("math: the right answer under the floor is inhuman, over it a pass; a wrong one is only wrong", () => {
    const c = challengeFor("salt", "live", "hf", 1, "math", CFG) as Extract<MinigameChallenge, { kind: "math" }>;
    const right = c.choices.indexOf(c.a * c.b);
    expect(grade(c, { choice: right }, 449, CFG)).toEqual({ passed: false, ms: 449, reason: "inhuman" });
    expect(grade(c, { choice: right }, 450, CFG)).toEqual({ passed: true, ms: 450 });
    expect(grade(c, { choice: (right + 1) % c.choices.length }, 100, CFG).reason).toBe("wrong");
    // the floor is the config's: moved, the same answer changes its verdict
    expect(grade(c, { choice: right }, 449, withFloors({ math: 400 })).passed).toBe(true);
    expect(grade(c, { choice: right }, 900, withFloors({ math: 1000 })).reason).toBe("inhuman");
  });

  it("reaction: after green but under minMs is inhuman; before green is a guess (early)", () => {
    const c = challengeFor("salt", "live", "hf", 1, "reaction", CFG) as Extract<MinigameChallenge, { kind: "reaction" }>;
    const at = (ms: number) => grade(c, { clientMs: c.greenAtMs + ms }, c.greenAtMs + ms, CFG);
    expect(at(119)).toEqual({ passed: false, ms: 119, reason: "inhuman" });
    expect(at(120)).toEqual({ passed: true, ms: 120 });
    expect(at(-10).reason).toBe("early");
  });

  it("needle: a hit under the floor is inhuman, a hit over it a pass, a miss only a miss", () => {
    const needle = (pressAt: number): Extract<MinigameChallenge, { kind: "needle" }> =>
      ({ kind: "needle", center: needleAt(pressAt, CFG.needle.sweepMs), passZone: CFG.needle.passZone, sweepMs: CFG.needle.sweepMs, limitMs: CFG.needle.limitMs });
    // the first sweep crosses every zone by ~420 ms: a hit on it is inhuman, the way back (from 780 ms) a pass
    expect(grade(needle(200), { clientMs: 200 }, 200, CFG)).toEqual({ passed: false, ms: 200, reason: "inhuman" });
    expect(grade(needle(410), { clientMs: 410 }, 410, CFG)).toEqual({ passed: false, ms: 410, reason: "inhuman" });
    expect(grade(needle(800), { clientMs: 800 }, 800, CFG)).toEqual({ passed: true, ms: 800 });
    expect(grade(needle(200), { clientMs: 200 }, 200, withFloors({ needle: 150 })).passed).toBe(true);
    const far = { ...needle(200), center: needleAt(200, CFG.needle.sweepMs) > 0.5 ? 0.1 : 0.9 };
    expect(grade(far, { clientMs: 200 }, 200, CFG).reason).toBe("missed");
  });

  it("arrows: all five right faster than the floor is inhuman; at it a pass", () => {
    const c = challengeFor("salt", "live", "hf", 1, "arrows", CFG) as Extract<MinigameChallenge, { kind: "arrows" }>;
    const press = (each: number): MinigameAnswer => ({ keys: [...c.seq], times: c.seq.map((_, i) => (i + 1) * each) });
    const fast = press(118);
    expect(grade(c, fast, 590, CFG)).toEqual({ passed: false, ms: 590, reason: "inhuman" });
    expect(grade(c, press(120), 600, CFG)).toEqual({ passed: true, ms: 600 });
    expect(grade(c, fast, 590, withFloors({ arrowEach: 100 })).passed).toBe(true);
  });
});

describe("an account's minigame statistics and the review mark", () => {
  function played(kind: "math" | "reaction", answer: (c: MinigameChallenge) => { a: MinigameAnswer; ms: number }) {
    const run = openRun("salt", "live", "st", 1, NOW, CFG);
    // force the kind: the draw is the seed's
    const c = challengeFor("salt", "live", "st", 1, kind, CFG);
    Object.assign(run, { kind, challenge: c });
    revealTo(run, "ally", run.revealAt);
    const { a, ms } = answer(c);
    submitAnswer(run, "ally", a, run.revealAt + ms, 0, CFG);
    return run;
  }
  const mathRight = (ms: number) => (c: MinigameChallenge) => ({ a: { choice: c.kind === "math" ? c.choices.indexOf(c.a * c.b) : 0 }, ms });

  it("keeps every result per kind - played, passed, times, the fastest - and a human pass flags nothing", () => {
    const acc = createAccount("p1", NOW, DEFAULT_CONFIG);
    expect(recordMinigameResult(acc, played("math", mathRight(900)), "ally", "m1", NOW, CFG, "live")).toBeNull();
    expect(recordMinigameResult(acc, played("math", mathRight(700)), "ally", "m2", NOW, CFG, "live")).toBeNull();
    expect(acc.minigameStats!.math).toEqual({ played: 2, passed: 2, answered: 2, totalMs: 1600, fastestMs: 700, inhuman: 0 });
    expect(acc.minigameReview).toBeUndefined();
    expect(acc.minigameLog!.map((e) => e.passed)).toEqual([true, true]);
  });

  const react = (ms: number) => (c: MinigameChallenge) => ({ a: { clientMs: (c as { greenAtMs: number }).greenAtMs + ms }, ms: (c as { greenAtMs: number }).greenAtMs + ms });
  /** A person's reaction times after green: 180..330 ms, as uneven as people are. */
  const HUMAN_REACTIONS = [242, 198, 287, 231, 315, 205, 264, 222, 301, 188, 276, 249, 213, 329, 236, 258, 194, 284, 227, 270];

  it("a lone time under the floor is no pass and is kept, but marks nothing: an honest player with one lucky reaction is not flagged", () => {
    const acc = createAccount("p1", NOW, DEFAULT_CONFIG);
    HUMAN_REACTIONS.forEach((ms, i) => {
      // one lucky press under the floor in every ten, the rest a person's
      const flag = recordMinigameResult(acc, played("reaction", react(i % 10 === 4 ? 105 : ms)), "ally", `m${i}`, NOW + i, CFG, "live");
      expect(flag, `result ${i}`).toBeNull();
    });
    expect(acc.minigameLog!.filter((e) => e.reason === "inhuman")).toHaveLength(2);
    expect(acc.minigameStats!.reaction).toMatchObject({ played: 20, inhuman: 2 });
    expect(acc.minigameReview).toBeUndefined();
  });

  it("a script's times under the floor mark the account on the third in ten, and every one after it is returned for the audit", () => {
    const acc = createAccount("p1", NOW, DEFAULT_CONFIG);
    expect(recordMinigameResult(acc, played("math", mathRight(200)), "ally", "m1", NOW + 1, CFG, "casual")).toBeNull();
    expect(recordMinigameResult(acc, played("reaction", react(250)), "ally", "m2", NOW + 2, CFG, "casual")).toBeNull();
    expect(recordMinigameResult(acc, played("reaction", react(40)), "ally", "m3", NOW + 3, CFG, "casual")).toBeNull();
    expect(acc.minigameReview).toBeUndefined();
    const flag = recordMinigameResult(acc, played("math", mathRight(210)), "ally", "m4", NOW + 5, CFG, "casual");
    expect(flag).toEqual({
      accountId: "p1", mode: "casual", matchId: "m4", n: 1, kind: "math", ms: 210, floorMs: 450,
      pattern: { type: "under-floor", under: 3, of: 4 }, count: 1, at: NOW + 5,
    });
    expect(acc.minigameLog!.at(-1)).toMatchObject({ kind: "math", passed: false, ms: 210, reason: "inhuman" });
    expect(acc.minigameStats!.math).toMatchObject({ played: 2, passed: 0, inhuman: 2 });
    expect(acc.minigameReview).toEqual({ firstAt: NOW + 5, lastAt: NOW + 5, count: 1 });
    const second = recordMinigameResult(acc, played("reaction", react(40)), "ally", "m5", NOW + 9, CFG, "live");
    expect(second).toMatchObject({ kind: "reaction", ms: 40, floorMs: 120, pattern: { type: "under-floor", under: 4 }, count: 2 });
    expect(acc.minigameReview).toEqual({ firstAt: NOW + 5, lastAt: NOW + 9, count: 2 });
  });

  it("a script pressing at the same time every time is marked even over the floor - a person's times are never that even", () => {
    const script = createAccount("bot-ish", NOW, DEFAULT_CONFIG);
    const person = createAccount("person", NOW, DEFAULT_CONFIG);
    const steadyAt = (i: number) => 160 + (i % 2); // 160/161 ms after green: a pass, every one of them
    for (let i = 0; i < CFG.review.steady.minSamples; i++) {
      const s = recordMinigameResult(script, played("reaction", react(steadyAt(i))), "ally", `s${i}`, NOW + i, CFG, "live");
      const p = recordMinigameResult(person, played("reaction", react(HUMAN_REACTIONS[i]!)), "ally", `p${i}`, NOW + i, CFG, "live");
      expect(p).toBeNull();
      if (i < CFG.review.steady.minSamples - 1) expect(s, `script result ${i}`).toBeNull();
      else expect(s).toMatchObject({ kind: "reaction", pattern: { type: "steady", samples: 6, meanMs: 161 }, count: 1 });
    }
    expect(script.minigameLog!.every((e) => e.passed)).toBe(true);
    expect(script.minigameReview).toMatchObject({ count: 1 });
    expect(person.minigameReview).toBeUndefined();
  });

  it("the pattern's numbers are the config's, and the needle's times never count as even", () => {
    const entry = (kind: MinigameLogEntry["kind"], ms: number, inhuman = false): MinigameLogEntry =>
      ({ kind, passed: !inhuman, ms, matchId: "m", at: NOW, ...(inhuman ? { reason: "inhuman" as const } : {}) });
    const twoUnder = [entry("math", 200, true), entry("math", 900), entry("math", 210, true)];
    expect(minigameReviewPattern(twoUnder, CFG)).toBeNull();
    expect(minigameReviewPattern(twoUnder, { ...CFG, review: { ...CFG.review, minUnderFloor: 2 } })).toEqual({ type: "under-floor", under: 2, of: 3 });
    // the window: the first under-floor result falls out of a window of 2
    const three = [entry("math", 200, true), entry("math", 210, true), entry("math", 220, true)];
    expect(minigameReviewPattern(three, CFG)).toMatchObject({ type: "under-floor", under: 3 });
    expect(minigameReviewPattern(three, { ...CFG, review: { ...CFG.review, window: 2 } })).toBeNull();
    const even = (kind: MinigameLogEntry["kind"]) => Array.from({ length: 6 }, () => entry(kind, 500));
    expect(minigameReviewPattern(even("math"), CFG)).toMatchObject({ type: "steady", cv: 0 });
    expect(minigameReviewPattern(even("arrows"), CFG)).toMatchObject({ type: "steady" });
    expect(minigameReviewPattern(even("needle"), CFG)).toBeNull();
    expect(minigameReviewPattern(even("math"), { ...CFG, review: { ...CFG.review, steady: { ...CFG.review.steady, minSamples: 7 } } })).toBeNull();
    // a spread of 5 % is under a bar of 6 %, over the default
    const spread = [475, 525, 475, 525, 475, 525].map((ms) => entry("math", ms));
    expect(minigameReviewPattern(spread, CFG)).toBeNull();
    expect(minigameReviewPattern(spread, { ...CFG, review: { ...CFG.review, steady: { ...CFG.review.steady, maxCv: 0.06 } } })).toMatchObject({ type: "steady", cv: 0.05 });
  });
});

// --- the real modes ----------------------------------------------------------

// The minigames' own tests: switched on here, off in the game (minigamesOn.fixture.ts).
const LIVE: GameConfig = withMinigames({ ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 } } });

function movableClock(start: number): Clock & { add(ms: number): void; at(t: number): void } {
  let t = start;
  return { now: () => t, add: (ms) => (t += ms), at: (v) => (t = v) };
}

function seed(accounts: InMemoryAccountRepository, id: string, config: GameConfig) {
  const heroes = ["mesna", "lena"].map((h, i) => ({ instanceId: `${id}-h${i}`, heroId: h, level: 12, xp: 0, unlockedSpells: 1 }));
  const a = createAccount(id, NOW, config, heroes, id);
  a.activeTeam = heroes.map((h) => h.instanceId);
  a.energy = 100;
  a.tutorialDone = true;
  accounts.save(a);
}

/** A bot's answer: right, at once (the needle's floor is lifted to its limit in these matches, so any hit is under it). */
function botAnswer(c: MinigameChallenge): { a: MinigameAnswer; ms: number } {
  switch (c.kind) {
    case "math": return { a: { choice: c.choices.indexOf(c.a * c.b), clientMs: 60 }, ms: 60 };
    case "reaction": return { a: { clientMs: c.greenAtMs + 30 }, ms: c.greenAtMs + 30 };
    case "needle": {
      for (let t = 0; t < c.limitMs; t++) if (Math.abs(needleAt(t, c.sweepMs) - c.center) < 0.01) return { a: { clientMs: t }, ms: t };
      throw new Error("no hit");
    }
    case "arrows": return { a: { keys: [...c.seq], times: c.seq.map((_, i) => 20 + i * 20) }, ms: 20 + (c.seq.length - 1) * 20 };
  }
}
/** A person's answer: right, at a human pace. */
function humanAnswer(c: MinigameChallenge): { a: MinigameAnswer; ms: number } {
  switch (c.kind) {
    case "math": return { a: { choice: c.choices.indexOf(c.a * c.b), clientMs: 1200 }, ms: 1200 };
    case "reaction": return { a: { clientMs: c.greenAtMs + 250 }, ms: c.greenAtMs + 250 };
    case "needle": return botAnswer(c); // unused: the needle's floor is at its limit here
    case "arrows": return { a: { keys: [...c.seq], times: c.seq.map((_, i) => 300 + i * 250) }, ms: 300 + (c.seq.length - 1) * 250 };
  }
}
/** `count` earlier results under the floor in the account's log, as if from earlier matches. */
function underFloorBefore(accounts: InMemoryAccountRepository, id: string, count: number) {
  const a = accounts.get(id)!;
  a.minigameLog = Array.from({ length: count }, (_, i) => ({ kind: "math" as const, passed: false, ms: 100, matchId: `earlier-${i}`, at: NOW - 1000 + i, reason: "inhuman" as const }));
  accounts.save(a);
}
const NEEDLE_ALL_INHUMAN = (config: GameConfig): GameConfig =>
  ({ ...config, pvp: { ...config.pvp, minigame: { ...config.pvp.minigame, humanFloorMs: { ...config.pvp.minigame.humanFloorMs, needle: config.pvp.minigame.needle.limitMs } } } });

describe("ranked: a time no human makes", () => {
  it("is no pass, its blessing goes to nobody for it, the account is flagged once to the sink, the other player not at all", () => {
    const config = NEEDLE_ALL_INHUMAN(LIVE);
    const accounts = new InMemoryAccountRepository();
    const clock = movableClock(NOW);
    seed(accounts, "p1", config);
    seed(accounts, "p2", config);
    const flags: MinigameReviewFlag[] = [];
    // p1 has two times under the floor already: this match's is the third, the pattern (p2 has one: no pattern)
    underFloorBefore(accounts, "p1", 2);
    underFloorBefore(accounts, "p2", 1);
    const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: (f) => flags.push(f), arenaScenes: null, accounts, clock, config });
    svc.joinQueue("p1");
    svc.joinQueue("p2");
    const id = svc.poll("p1").match!.matchId;
    let v = svc.poll("p1").match!;
    for (let i = 0; i < 300 && v.state!.status === "awaiting"; i++) {
      const s = v.state!;
      if (s.status !== "awaiting") break;
      const who = v.yourTurn ? "p1" : "p2";
      const foes = s.actorSide === "ally" ? s.enemies : s.allies;
      svc.act(id, who, { skillId: s.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id });
      clock.add(500);
      v = svc.poll("p1").match!;
    }
    expect(v.state!.status).toBe("minigame");
    const n = v.minigame!.n;
    clock.add(v.minigame!.revealInMs);
    const c = (svc.minigameChallenge(id, "p1", n) as { challenge: MinigameChallenge }).challenge;
    (svc.minigameChallenge(id, "p2", n) as { challenge: MinigameChallenge }).challenge;
    // p1 answers like a bot, p2 like a person (when the needle came up, p2 sends nothing: absent)
    const bot = botAnswer(c);
    const human = humanAnswer(c);
    const [first, second] = bot.ms <= human.ms ? [["p1", bot], ["p2", human]] as const : [["p2", human], ["p1", bot]] as const;
    clock.add(first[1].ms + 5);
    svc.minigameAnswer(id, first[0], n, first[1].a);
    if (c.kind !== "needle") {
      clock.add(second[1].ms - first[1].ms);
      svc.minigameAnswer(id, second[0], n, second[1].a);
    } else {
      clock.add(60_000);
      svc.poll("p1");
    }
    const done = svc.poll("p1").match!;
    expect(done.minigame!.yours).toMatchObject({ passed: false, reason: "inhuman" });
    expect(done.minigame!.theirs!.passed).toBe(c.kind !== "needle");
    // the blessing: p2's side alone (or nobody's), never p1's
    const s = done.state!;
    if (s.status !== "awaiting") throw new Error("not awaiting");
    expect(s.blessings.filter((b) => b.side === "ally")).toEqual([]);
    expect(s.blessings.filter((b) => b.side === "enemy").length).toBe(c.kind === "needle" ? 0 : 1);
    expect(flags).toEqual([expect.objectContaining({ accountId: "p1", mode: "live", matchId: id, n, kind: c.kind, pattern: { type: "under-floor", under: 3, of: 3 }, count: 1 })]);
    expect(accounts.get("p1")!.minigameReview).toMatchObject({ count: 1 });
    expect(accounts.get("p2")!.minigameReview).toBeUndefined();
    expect(accounts.get("p1")!.minigameStats![c.kind]).toMatchObject({ played: 1, passed: 0, inhuman: 1 });
  });

  it("one such time alone is no pass, but flags nobody", () => {
    const config = NEEDLE_ALL_INHUMAN(LIVE);
    const accounts = new InMemoryAccountRepository();
    const clock = movableClock(NOW);
    seed(accounts, "p1", config);
    seed(accounts, "p2", config);
    const flags: MinigameReviewFlag[] = [];
    const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: (f) => flags.push(f), arenaScenes: null, accounts, clock, config });
    svc.joinQueue("p1");
    svc.joinQueue("p2");
    const id = svc.poll("p1").match!.matchId;
    let v = svc.poll("p1").match!;
    for (let i = 0; i < 300 && v.state!.status === "awaiting"; i++) {
      const s = v.state!;
      if (s.status !== "awaiting") break;
      const who = v.yourTurn ? "p1" : "p2";
      const foes = s.actorSide === "ally" ? s.enemies : s.allies;
      svc.act(id, who, { skillId: s.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id });
      clock.add(500);
      v = svc.poll("p1").match!;
    }
    const n = v.minigame!.n;
    clock.add(v.minigame!.revealInMs);
    const c = (svc.minigameChallenge(id, "p1", n) as { challenge: MinigameChallenge }).challenge;
    const bot = botAnswer(c);
    clock.add(bot.ms + 5);
    svc.minigameAnswer(id, "p1", n, bot.a);
    clock.add(60_000);
    expect(svc.poll("p1").match!.minigame!.yours).toMatchObject({ passed: false, reason: "inhuman" });
    expect(flags).toEqual([]);
    expect(accounts.get("p1")!.minigameReview).toBeUndefined();
  });
});

describe("casual: a time no human makes", () => {
  it("is flagged as well, through the casual service's own sink", () => {
    const config = NEEDLE_ALL_INHUMAN(LIVE);
    const accounts = new InMemoryAccountRepository();
    const clock = movableClock(NOW);
    seed(accounts, "p1", config);
    const flags: MinigameReviewFlag[] = [];
    underFloorBefore(accounts, "p1", 2);
    const svc = new CasualPvpService({ minigameReview: (f) => flags.push(f), arenaScenes: null, accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock, config });
    const start = svc.start("p1", "medium");
    let v = start;
    for (let i = 0; i < 300 && v.state.status === "awaiting"; i++) {
      const s = v.state;
      v = svc.act(start.matchId, "p1", { skillId: s.availableSkills[0]!.id, targetId: s.enemies.find((u) => u.alive)!.id });
      clock.add(500);
    }
    expect(v.state.status).toBe("minigame");
    clock.add(v.minigame!.revealInMs);
    const c = (svc.minigameChallenge(start.matchId, "p1", v.minigame!.n) as { challenge: MinigameChallenge }).challenge;
    const bot = botAnswer(c);
    clock.add(bot.ms + 5);
    const after = svc.minigameAnswer(start.matchId, "p1", v.minigame!.n, bot.a);
    expect(after.minigame!.yours).toMatchObject({ passed: false, reason: "inhuman" });
    expect(flags).toEqual([expect.objectContaining({ accountId: "p1", mode: "casual", kind: c.kind, pattern: expect.objectContaining({ type: "under-floor", under: 3 }) })]);
    expect(accounts.get("p1")!.minigameReview).toMatchObject({ count: 1 });
  });
});

describe("the server's sink: the admin audit log and the anti-abuse review", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  function sinkSetup() {
    const dir = mkdtempSync(join(tmpdir(), "mg-review-"));
    dirs.push(dir);
    const log = new AdminAuditLog({ dir, now: () => NOW, rid: () => "r1" });
    const accounts = new InMemoryAccountRepository();
    accounts.save(createAccount("acc-9", NOW, DEFAULT_CONFIG, undefined, "acc-9"));
    const raised: RaisedFlag[] = [];
    const abuse = new AbuseService({ store: new AbuseStore(), clock: { now: () => NOW }, config: DEFAULT_CONFIG, accounts, salt: "s", sink: { raised: (f) => raised.push(f) } });
    const warned: string[] = [];
    return { log, abuse, raised, warned, sink: auditMinigameReview(log, abuse, (m) => warned.push(m)) };
  }
  const FLAG: MinigameReviewFlag = {
    accountId: "acc-9", mode: "live", matchId: "m1", n: 2, kind: "arrows", ms: 140, floorMs: 600,
    pattern: { type: "under-floor", under: 3, of: 10 }, count: 3, at: NOW,
  };

  it("writes one minigame-review line per flag, the account as its target and the flag as its detail", () => {
    const { log, sink, warned } = sinkSetup();
    sink(FLAG);
    const lines = log.read({ action: MINIGAME_REVIEW_ACTION });
    expect(lines).toEqual([{ at: new Date(NOW).toISOString(), rid: "r1", phase: "result", actor: "system", action: "minigame-review", target: "acc-9", ok: true, detail: FLAG }]);
    expect(warned).toHaveLength(1);
    expect(warned[0]).toContain("acc-9");
    expect(warned[0]).toContain("3 of the last 10");
  });

  it("marks the account in the anti-abuse review, its only reason, written to the review log once a day", () => {
    const { abuse, sink, raised } = sinkSetup();
    expect(abuse.flagged()).toEqual([]);
    sink(FLAG);
    sink({ ...FLAG, count: 4, pattern: { type: "steady", samples: 6, meanMs: 161, cv: 0.003 } });
    const flagged = abuse.flagged();
    expect(flagged.map((v) => v.accountId)).toEqual(["acc-9"]);
    expect(flagged[0]!.reasons.map((r) => r.reason)).toEqual(["minigame-inhuman"]);
    expect(raised).toEqual([expect.objectContaining({ reason: "minigame-inhuman", accounts: ["acc-9"] })]);
  });
});
