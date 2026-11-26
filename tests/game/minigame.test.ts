/**
 * The Arena's minigames, the server's half (src/game/minigame.ts): the
 * challenge is the server's and nowhere before its reveal, the time is the
 * server's own measure, a client's clock counts only near it, bots roll
 * seeded, and a guild member rolls at their own measured rate.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import {
  LatencyTracker, MINIGAME_KINDS, botPasses, challengeFor, closeIfDue, grade, kindFor, memberPassRate,
  needleAt, openRun, recordMinigameResult, revealTo, rewardFor, serverMeasureMs, submitAnswer, viewOf,
  type MinigameChallenge, type MinigameRun,
} from "../../src/game/minigame";

const CFG = DEFAULT_CONFIG.pvp.minigame;
const SALT = "test-salt";
const NOW = 1_000_000;

/** A run of a given kind: the first n whose seeded kind it is. */
function runOf(kind: string, match = "m1", bots = {}): MinigameRun {
  for (let n = 1; n < 200; n++) if (kindFor(SALT, "live", match, n) === kind) return openRun(SALT, "live", match, n, NOW, CFG, bots);
  throw new Error(`no ${kind} in 200`);
}

describe("the challenge is the server's", () => {
  it("is in no view before the reveal, and revealTo answers null until revealAt", () => {
    for (const kind of MINIGAME_KINDS) {
      const run = runOf(kind);
      const secret = JSON.stringify(run.challenge);
      for (const t of [NOW, NOW + 1000, run.revealAt - 1]) {
        expect(revealTo(run, "ally", t)).toBeNull();
        const view = JSON.stringify(viewOf(run, "ally", t));
        expect(view).not.toContain(secret.slice(1, -1));
        for (const field of ["choices", "greenAtMs", "center", "seq"]) expect(view).not.toContain(field);
      }
      expect(revealTo(run, "ally", run.revealAt)).toEqual(run.challenge);
    }
  });

  it("comes from the salt: another salt draws another sequence of games and challenges", () => {
    const kinds = (salt: string) => Array.from({ length: 12 }, (_, i) => kindFor(salt, "live", "m1", i + 1)).join();
    expect(kinds(SALT)).toBe(kinds(SALT));
    expect(kinds(SALT)).not.toBe(kinds("other-salt"));
    const a = challengeFor(SALT, "live", "m1", 1, "math", CFG);
    const b = challengeFor("other-salt", "live", "m1", 1, "math", CFG);
    expect(a).toEqual(challengeFor(SALT, "live", "m1", 1, "math", CFG));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it("never plays the same game twice in a row in one match", () => {
    for (const match of ["m1", "m2", "m3", "m4"]) {
      for (let n = 2; n <= 30; n++) expect(kindFor(SALT, "live", match, n)).not.toBe(kindFor(SALT, "live", match, n - 1));
    }
    const seen = new Set(Array.from({ length: 30 }, (_, i) => kindFor(SALT, "live", "m1", i + 1)));
    expect(seen).toEqual(new Set(MINIGAME_KINDS));
  });

  it("draws its reward from the blessings, the same for both players and known up front", () => {
    const rewards = new Set(Array.from({ length: 40 }, (_, i) => rewardFor(SALT, "live", "m1", i + 1)));
    expect(rewards).toEqual(new Set(["fury", "bulwark", "haste"]));
    const run = openRun(SALT, "live", "m1", 3, NOW, CFG);
    expect(run.reward).toBe(rewardFor(SALT, "live", "m1", 3));
  });

  it("a sum: a x b in the 2..10 tables at most 100, the answer among four different choices", () => {
    for (let n = 1; n <= 300; n++) {
      const c = challengeFor(SALT, "live", `m${n}`, n, "math", CFG);
      if (c.kind !== "math") throw new Error("not math");
      expect(c.a).toBeGreaterThanOrEqual(2);
      expect(c.b).toBeLessThanOrEqual(10);
      expect(c.a * c.b).toBeLessThanOrEqual(100);
      expect(c.choices).toHaveLength(4);
      expect(new Set(c.choices).size).toBe(4);
      expect(c.choices.filter((v) => v === c.a * c.b)).toHaveLength(1);
    }
  });
});

describe("the time is the server's", () => {
  const math = runOf("math");
  const ch = math.challenge as Extract<MinigameChallenge, { kind: "math" }>;
  const right = ch.choices.indexOf(ch.a * ch.b);

  it("a late answer fails, whatever the client says its time was", () => {
    const run = runOf("math");
    revealTo(run, "ally", run.revealAt);
    const res = submitAnswer(run, "ally", { choice: right, clientMs: 400 }, run.revealAt + ch.limitMs + 200, 0, CFG);
    expect(res).toEqual({ passed: false, ms: ch.limitMs + 200, reason: "late" });
  });

  it("an answer in time passes; a wrong one fails", () => {
    const run = runOf("math");
    revealTo(run, "ally", run.revealAt);
    revealTo(run, "enemy", run.revealAt);
    expect(submitAnswer(run, "ally", { choice: right }, run.revealAt + 900, 0, CFG)?.passed).toBe(true);
    expect(submitAnswer(run, "enemy", { choice: (right + 1) % 4 }, run.revealAt + 900, 0, CFG)).toMatchObject({ passed: false, reason: "wrong" });
  });

  it("refuses an answer before the challenge went out, a second answer, and one past the deadline", () => {
    const run = runOf("math");
    expect(submitAnswer(run, "ally", { choice: right }, run.revealAt - 10, 0, CFG)).toBeNull();
    revealTo(run, "ally", run.revealAt);
    expect(submitAnswer(run, "ally", { choice: right }, run.revealAt + 500, 0, CFG)).not.toBeNull();
    expect(submitAnswer(run, "ally", { choice: right }, run.revealAt + 600, 0, CFG)).toBeNull();
    revealTo(run, "enemy", run.revealAt);
    expect(submitAnswer(run, "enemy", { choice: right }, run.deadlineAt + 1, 0, CFG)).toBeNull();
  });

  it("a reload does not restart the clock: the first reveal to a side is its start", () => {
    const run = runOf("math");
    revealTo(run, "ally", run.revealAt + 100);
    revealTo(run, "ally", run.revealAt + 2500);
    expect(run.revealedTo.ally).toBe(run.revealAt + 100);
  });

  it("a client's time 300 ms off the server's is replaced by the server's; 100 ms off it is taken", () => {
    const run = runOf("reaction");
    const c = run.challenge as Extract<MinigameChallenge, { kind: "reaction" }>;
    // the server got the press 500 ms after green; the client claims 200 ms
    const lying = grade(c, { clientMs: c.greenAtMs + 200 }, c.greenAtMs + 500, CFG);
    expect(lying).toEqual({ passed: false, ms: 500, reason: "late" });
    // 100 ms apart: within the tolerance, the client's finer time counts
    const honest = grade(c, { clientMs: c.greenAtMs + 300 }, c.greenAtMs + 400, CFG);
    expect(honest).toEqual({ passed: true, ms: 300 });
  });

  it("a press before green is too early; under 120 ms after it is faster than a person (inhuman)", () => {
    const run = runOf("reaction");
    const c = run.challenge as Extract<MinigameChallenge, { kind: "reaction" }>;
    expect(grade(c, { clientMs: c.greenAtMs - 50 }, c.greenAtMs - 50, CFG).reason).toBe("early");
    expect(grade(c, { clientMs: c.greenAtMs + 90 }, c.greenAtMs + 90, CFG)).toEqual({ passed: false, ms: 90, reason: "inhuman" });
    expect(grade(c, { clientMs: c.greenAtMs + 200 }, c.greenAtMs + 200, CFG).passed).toBe(true);
  });

  it("takes the player's latency off its measure, each leg capped at 250 ms", () => {
    expect(serverMeasureMs(1000, 2000, 120, CFG)).toBe(880);
    expect(serverMeasureMs(1000, 2000, 2000, CFG)).toBe(500);
    expect(serverMeasureMs(1000, 2000, null, CFG)).toBe(1000);
  });

  it("the latency is the median of the trips the server timed; a lie about holding time only shortens it", () => {
    const t = new LatencyTracker(10);
    for (const rtt of [100, 110, 90, 2000, 105]) t.note("p", t.issue("p", 50_000 - rtt - 40), 40, 50_000);
    expect(t.rttOf("p")).toBe(105);
    t.note("q", t.issue("q", 50_000 - 300), 1000, 50_000); // held "1000 ms" of a 300 ms trip: refused
    expect(t.rttOf("q")).toBeNull();
    expect(t.rttOf("nobody")).toBeNull();
  });

  // Until 2026-10-18 `echo` was any number <= now, so a client
  // sending echo = now - 500 was credited the whole cap on every request.
  it("an echo the server never handed out counts for nothing", () => {
    const t = new LatencyTracker(10);
    t.issue("p", 49_900);
    for (let i = 0; i < 10; i++) t.note("p", 50_000 - 500, 0, 50_000);
    expect(t.rttOf("p")).toBeNull();
    t.note("p", 49_900, 0, 50_000);
    expect(t.rttOf("p")).toBe(100);
  });

  it("an echo of another account's serverNow counts for nothing", () => {
    const t = new LatencyTracker(10);
    t.issue("other", 49_500);
    t.note("p", 49_500, 0, 50_000);
    expect(t.rttOf("p")).toBeNull();
  });

  it("each serverNow counts once, and only the last few handed out count at all", () => {
    const t = new LatencyTracker(10, 4);
    const old = t.issue("p", 40_000);
    for (const at of [49_000, 49_100, 49_200, 49_300]) t.issue("p", at);
    t.note("p", old, 0, 50_000); // pushed out by four newer ones
    expect(t.rttOf("p")).toBeNull();
    for (let i = 0; i < 5; i++) t.note("p", 49_300, 0, 50_000); // one sample, not five
    t.note("p", 49_200, 0, 50_000);
    t.note("p", 49_200, 0, 50_000);
    // samples 700 and 800 only: the repeats were refused
    expect(t.rttOf("p")).toBe(750);
  });

  it("an answer is measured with the latency the server knew at the reveal, not a later one", () => {
    const run = runOf("math");
    const ch = run.challenge as Extract<MinigameChallenge, { kind: "math" }>;
    const right = ch.choices.indexOf(ch.a * ch.b);
    revealTo(run, "ally", run.revealAt, 40);
    // after seeing the sum the client made its trips look 500 ms long: the answer, 3.3 s after the reveal, is late
    const res = submitAnswer(run, "ally", { choice: right }, run.revealAt + ch.limitMs + 300, 500, CFG);
    expect(res).toMatchObject({ passed: false, reason: "late" });
    // a reload does not fix it again
    const again = runOf("math");
    revealTo(again, "ally", again.revealAt, 40);
    revealTo(again, "ally", again.revealAt + 100, 500);
    expect(again.revealRtt?.ally).toBe(40);
  });

  it("the needle passes where the needle is on the zone, on the server's clock", () => {
    const run = runOf("needle");
    const c = run.challenge as Extract<MinigameChallenge, { kind: "needle" }>;
    let hit = -1;
    // on the way back: a hit on the first sweep is faster than a person (minigameHumanFloor.test.ts)
    for (let ms = CFG.humanFloorMs.needle; ms < 3 * c.sweepMs; ms++) if (Math.abs(needleAt(ms, c.sweepMs) - c.center) < 0.01) { hit = ms; break; }
    expect(hit).toBeGreaterThan(0);
    expect(grade(c, { clientMs: hit }, hit + 40, CFG).passed).toBe(true);
    // the client says it hit the zone; the server got the press half a sweep later
    expect(grade(c, { clientMs: hit }, hit + c.sweepMs / 2, CFG).passed).toBe(false);
  });

  it("the arrows: all five right, each within 400 ms of the one before, the last on the server's clock", () => {
    const run = runOf("arrows");
    const c = run.challenge as Extract<MinigameChallenge, { kind: "arrows" }>;
    const times = [300, 650, 1000, 1350, 1700];
    expect(grade(c, { keys: [...c.seq], times }, 1750, CFG).passed).toBe(true);
    expect(grade(c, { keys: [...c.seq].reverse().map((k, i) => (i === 0 ? (k === "up" ? "down" : "up") : k)), times }, 1750, CFG).passed).toBe(false);
    expect(grade(c, { keys: [...c.seq], times: [300, 650, 1100, 1350, 1700] }, 1750, CFG)).toMatchObject({ passed: false, reason: "late" });
    // tight gaps claimed, but the last press reached the server after the whole window
    expect(grade(c, { keys: [...c.seq], times }, 2600, CFG)).toMatchObject({ passed: false, reason: "late" });
    expect(grade(c, { keys: c.seq.slice(0, 3), times: times.slice(0, 3) }, 1000, CFG).passed).toBe(false);
  });

  it("anything malformed fails, never throws", () => {
    for (const kind of MINIGAME_KINDS) {
      const c = runOf(kind).challenge;
      for (const bad of [undefined, {}, { choice: "x" as unknown as number }, { clientMs: Number.NaN }, { keys: "up" as unknown as string[] }]) {
        expect(grade(c, bad, 99_999, CFG).passed).toBe(false);
      }
    }
  });
});

describe("closing a minigame", () => {
  it("closes once both have answered, and gives the reward to each side that passed", () => {
    const run = runOf("math");
    const c = run.challenge as Extract<MinigameChallenge, { kind: "math" }>;
    revealTo(run, "ally", run.revealAt);
    revealTo(run, "enemy", run.revealAt);
    submitAnswer(run, "ally", { choice: c.choices.indexOf(c.a * c.b) }, run.revealAt + 800, 0, CFG);
    expect(closeIfDue(run, run.revealAt + 800)).toBeNull();
    submitAnswer(run, "enemy", { choice: 9 }, run.revealAt + 900, 0, CFG);
    expect(closeIfDue(run, run.revealAt + 900)).toEqual({ n: run.n, grants: [{ side: "ally", id: run.reward }] });
    expect(closeIfDue(run, run.revealAt + 901)).toBeNull(); // once
    expect(viewOf(run, "enemy", run.revealAt + 901).theirs?.passed).toBe(true);
  });

  it("an absent player fails at the deadline - and the other's result stays hidden until then", () => {
    const run = runOf("needle");
    revealTo(run, "ally", run.revealAt);
    submitAnswer(run, "ally", { clientMs: 10 }, run.revealAt + 10, 0, CFG);
    expect(viewOf(run, "enemy", run.revealAt + 20).theirs).toBeNull();
    expect(closeIfDue(run, run.deadlineAt)).toBeNull();
    const record = closeIfDue(run, run.deadlineAt + 1);
    expect(record).not.toBeNull();
    expect(run.results.enemy).toEqual({ passed: false, ms: null, reason: "absent" });
  });

  it("a bot side has its roll from the start and takes no answer", () => {
    const run = runOf("math", "m9", { enemy: 1 });
    expect(run.results.enemy?.passed).toBe(true);
    revealTo(run, "enemy", run.revealAt);
    expect(submitAnswer(run, "enemy", { choice: 0 }, run.revealAt + 100, 0, CFG)).toBeNull();
    expect(viewOf(run, "enemy", run.revealAt).yours).toBeNull();
  });
});

describe("bots and the guild war", () => {
  it("a bot's roll is seeded: the same match and minigame give the same result", () => {
    for (let n = 1; n < 20; n++) expect(botPasses(SALT, "casual", "c1", n, "enemy", 0.55)).toBe(botPasses(SALT, "casual", "c1", n, "enemy", 0.55));
  });

  it("passes at its chance over many minigames: 0.30, 0.55, 0.80 by the casual difficulty", () => {
    const diffs = DEFAULT_CONFIG.pvp.casual.difficulties.map((d) => d.minigamePass);
    expect(diffs).toEqual([0.3, 0.55, 0.8]);
    for (const p of diffs) {
      let passed = 0;
      for (let i = 0; i < 4000; i++) if (botPasses(SALT, "casual", `c${i}`, 1, "enemy", p)) passed += 1;
      expect(Math.abs(passed / 4000 - p)).toBeLessThan(0.03);
    }
  });

  it("a guild member who passed 50 of 50 rolls at 0.85, one who failed them all at 0.25, a new account at 0.5", () => {
    const make = (passed: boolean | null) => {
      const a = createAccount("g", NOW, DEFAULT_CONFIG, referenceTeam(), "G");
      if (passed !== null) a.minigameLog = Array.from({ length: 50 }, (_, i) => ({ kind: "math" as const, passed, ms: 500, matchId: `m${i}`, at: i }));
      return a;
    };
    expect(memberPassRate(make(true), CFG)).toBe(0.85);
    expect(memberPassRate(make(false), CFG)).toBe(0.25);
    expect(memberPassRate(make(null), CFG)).toBe(0.5);
    // 30 of 50: (30 + 5) / 60, inside the clamp
    const mixed = make(true);
    mixed.minigameLog!.forEach((r, i) => (r.passed = i < 30));
    expect(memberPassRate(mixed, CFG)).toBeCloseTo(35 / 60, 10);
  });

  it("an account keeps its last 50 results, a bot's roll none", () => {
    const a = createAccount("p", NOW, DEFAULT_CONFIG, referenceTeam(), "P");
    for (let n = 1; n <= 60; n++) {
      const run = openRun(SALT, "live", "m1", n, NOW, CFG, { enemy: 0.5 });
      run.results.ally = { passed: n % 2 === 0, ms: 300 };
      recordMinigameResult(a, run, "ally", "m1", NOW + n, CFG, "live");
      recordMinigameResult(a, run, "enemy", "m1", NOW + n, CFG, "live");
    }
    expect(a.minigameLog).toHaveLength(50);
    expect(a.minigameLog![0]!.at).toBe(NOW + 11);
  });
});
