/**
 * The Arena's minigames - the server's half (docs/GAME-DESIGN.md, PvP).
 *
 * Before the first turn of every 3rd round (src/engine/rounds.ts) both players
 * get the same minigame at the same moment. It is no race between them: each
 * passes or fails a fixed bar alone, and each who passes wins the blessing
 * announced for it (src/engine/blessings.ts) for their whole side. A fail is
 * nothing.
 *
 * What the server owns, so that a client can no longer INVENT a result:
 *  - the kind, the reward and the challenge, all drawn from the match's seed
 *    under the server's salt (`seedFor`), so nothing about them can be
 *    precomputed from anything a client sees;
 *  - when the challenge is revealed: it is in no response before `revealAt`
 *    (the countdown) - `revealTo` is the only way out, and it answers null
 *    until then;
 *  - the time: an answer is graded by when the SERVER got it, less the
 *    player's own measured latency (capped). The client's own clock is taken
 *    only for the fine-grained games and only within `clientToleranceMs` of
 *    the server's measure, so a lying client shaves at most that much.
 *
 * What it cannot stop, and says so: a modified client
 * that plays the game itself - solves the sum, presses at green + 150 ms. The
 * prize is bounded (a blessing for 16 unit-turns), and every result is kept
 * per account (`recordMinigameResult`) for the statistics that are the real
 * defence.
 *
 * What it does stop: a time no human makes. Each kind has a floor
 * (`humanFloorMs`; the reaction's is its own `minMs`) - an answer that would
 * pass under it is no pass (`inhuman`). The account is marked for review only
 * on a PATTERN (`minigameReviewPattern`: repeated times under the floor, or
 * times too even for a hand) - `Account.minigameReview`, a line in the admin
 * audit log and a reason in the anti-abuse review. Never a ban: a person looks.
 *
 * Bots never play: they roll, seeded, so the battle replays.
 */

import { BLESSING_IDS } from "../engine/blessings";
import type { BlessingGrant, MinigameRecord } from "../engine/blessings";
import { Rng } from "../engine/rng";
import type { BlessingId, Side } from "../types/entities";
import { seedFor } from "./seed";
import type { Account, MinigameConfig, MinigameLogEntry } from "./types";

export type MinigameKind = MinigameLogEntry["kind"];

/** Every kind, in a fixed order (the seeded draw indexes it). */
export const MINIGAME_KINDS: readonly MinigameKind[] = ["math", "reaction", "needle", "arrows"];

export type ArrowDir = "up" | "down" | "left" | "right";
const ARROW_DIRS: readonly ArrowDir[] = ["up", "down", "left", "right"];

/** What the client gets at the reveal - everything it needs to RUN the game, nothing graded. */
export type MinigameChallenge =
  | { kind: "math"; a: number; b: number; choices: number[]; limitMs: number }
  | { kind: "reaction"; greenAtMs: number; minMs: number; maxMs: number }
  | { kind: "needle"; center: number; passZone: number; sweepMs: number; limitMs: number }
  | { kind: "arrows"; seq: ArrowDir[]; perArrowMs: number };

/** What a client answers. Every field is checked on arrival; anything malformed fails. */
export interface MinigameAnswer {
  /** math: the index of the picked choice. */
  choice?: number;
  /** math / reaction / needle: when the press came, ms from the moment the client got the challenge. */
  clientMs?: number;
  /** arrows: the keys pressed, in order... */
  keys?: string[];
  /** ...and when, ms from the moment the client got the challenge. */
  times?: number[];
}

export interface MinigameResult {
  passed: boolean;
  /** The time the grade used (for `reaction`: ms after green), null when nothing was answered. */
  ms: number | null;
  /** Why it failed, for the screen. */
  reason?: "wrong" | "late" | "early" | "missed" | "absent" | "inhuman";
}

/** One minigame of one match, server-side. */
export interface MinigameRun {
  n: number;
  kind: MinigameKind;
  reward: BlessingId;
  /** The countdown ends and the challenge is out. */
  revealAt: number;
  /** How long the countdown before `revealAt` is (config countdownMs as it stood when the run opened). */
  countdownMs: number;
  /** Whoever has not answered by now fails. */
  deadlineAt: number;
  /** Server only until `revealAt`. */
  challenge: MinigameChallenge;
  /** When the challenge first went out to each side - the server's start of that side's clock. */
  revealedTo: Partial<Record<Side, number>>;
  /**
   * Each side's latency (LatencyTracker.rttOf) as it stood when the challenge
   * went out to it: the one its answer is measured with. Fixed there, so trips
   * made to look slow AFTER the challenge was seen buy that answer nothing.
   * Absent on a run from before 2026-10-18 (its answers use the latency of the moment).
   */
  revealRtt?: Partial<Record<Side, number | null>>;
  results: Partial<Record<Side, MinigameResult>>;
  /** Sides a bot plays, with their pass chance: they roll, they never answer. */
  bots: Partial<Record<Side, number>>;
  /** Set once both results are in or the deadline has passed. */
  resolvedAt?: number;
}

/** What a player's screen is shown about a minigame - never the challenge (that is `revealTo`'s). */
export interface MinigameView {
  n: number;
  /** The kind is known from the countdown on; the challenge only from `revealAt`. */
  kind: MinigameKind;
  reward: BlessingId;
  phase: "countdown" | "live" | "done";
  /** ms until the challenge is out (0 once it is). */
  revealInMs: number;
  /**
   * The countdown's length: the card is up by this long before the reveal at
   * the latest, even over a replay still playing, and never counts from more.
   */
  countdownMs: number;
  /** ms until it is graded for whoever has not answered. */
  deadlineInMs: number;
  yours: MinigameResult | null;
  /** The opponent's result - only once the minigame is over. */
  theirs: MinigameResult | null;
}

const SIDES: readonly Side[] = ["ally", "enemy"];

/** The reward minigame `n` is played for - known (and shown) before it starts. */
export function rewardFor(salt: string, mode: string, matchId: string, n: number): BlessingId {
  const rng = new Rng(seedFor(salt, mode, matchId, "mg", n, "reward"));
  return BLESSING_IDS[rng.int(BLESSING_IDS.length)]!;
}

/** The kind of minigame `n`: drawn from the seed, never the same twice in a row. */
export function kindFor(salt: string, mode: string, matchId: string, n: number): MinigameKind {
  let previous: MinigameKind | null = null;
  let kind: MinigameKind = MINIGAME_KINDS[0]!;
  for (let i = 1; i <= n; i++) {
    const pool = MINIGAME_KINDS.filter((k) => k !== previous);
    kind = pool[new Rng(seedFor(salt, mode, matchId, "mg", i, "kind")).int(pool.length)]!;
    previous = kind;
  }
  return kind;
}

/** The challenge of minigame `n`, from the seed. */
export function challengeFor(
  salt: string, mode: string, matchId: string, n: number, kind: MinigameKind, cfg: MinigameConfig,
): MinigameChallenge {
  const rng = new Rng(seedFor(salt, mode, matchId, "mg", n, "challenge"));
  const between = (lo: number, hi: number) => lo + rng.int(hi - lo + 1);
  switch (kind) {
    case "math": {
      const { minFactor, maxFactor, maxProduct, choices, limitMs } = cfg.math;
      let a = minFactor;
      let b = minFactor;
      do {
        a = between(minFactor, maxFactor);
        b = between(minFactor, maxFactor);
      } while (a * b > maxProduct);
      const right = a * b;
      // close decoys: a neighbour of either factor, then the digits swapped
      const decoys = [a * (b + 1), a * (b - 1), (a + 1) * b, (a - 1) * b, Number(String(right).split("").reverse().join("")), right + 10, right - 10]
        .filter((v, i, all) => v > 0 && v !== right && all.indexOf(v) === i);
      const picked: number[] = [];
      while (picked.length < choices - 1 && decoys.length > 0) picked.push(decoys.splice(rng.int(decoys.length), 1)[0]!);
      for (let k = 1; picked.length < choices - 1; k++) if (!picked.includes(right + k)) picked.push(right + k);
      const all = [right, ...picked];
      for (let i = all.length - 1; i > 0; i--) {
        const j = rng.int(i + 1);
        [all[i], all[j]] = [all[j]!, all[i]!];
      }
      return { kind, a, b, choices: all, limitMs };
    }
    case "reaction":
      return { kind, greenAtMs: between(cfg.reaction.delayMinMs, cfg.reaction.delayMaxMs), minMs: cfg.reaction.minMs, maxMs: cfg.reaction.maxMs };
    case "needle": {
      const { targetSpread, passZone, sweepMs, limitMs } = cfg.needle;
      const center = 0.5 - targetSpread / 2 + rng.nextFloat() * targetSpread;
      return { kind, center: Math.round(center * 10000) / 10000, passZone, sweepMs, limitMs };
    }
    case "arrows":
      return { kind, seq: Array.from({ length: cfg.arrows.count }, () => ARROW_DIRS[rng.int(ARROW_DIRS.length)]!), perArrowMs: cfg.arrows.perArrowMs };
  }
}

/** How long after its reveal a kind can still be answered at the latest (the deadline adds the latency on top). */
export function answerWindowMs(challenge: MinigameChallenge, cfg: MinigameConfig): number {
  switch (challenge.kind) {
    case "math": return challenge.limitMs;
    case "reaction": return challenge.greenAtMs + challenge.maxMs + 500;
    case "needle": return challenge.limitMs;
    case "arrows": return challenge.seq.length * challenge.perArrowMs + 500;
  }
  return cfg.countdownMs;
}

/**
 * The needle's place on the bar `ms` after the reveal, 0..1: it sweeps there
 * and back, `sweepMs` a way, eased in and out - the same function the
 * client draws (web/src/lib/arena/minigameMath.ts holds the copy to it).
 */
export function needleAt(ms: number, sweepMs: number): number {
  const phase = (Math.max(0, ms) / sweepMs) % 2;
  const t = phase <= 1 ? phase : 2 - phase;
  return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
}

/** A seeded bot roll: does `side` pass minigame `n` at chance `p`? */
export function botPasses(salt: string, mode: string, matchId: string, n: number, side: Side, p: number): boolean {
  return new Rng(seedFor(salt, mode, matchId, "mg", n, side)).nextFloat() < p;
}

/**
 * Start minigame `n` of a match: draw it, start the countdown, and roll the
 * bots' results now (they stay hidden until it is over).
 */
export function openRun(
  salt: string, mode: string, matchId: string, n: number, now: number, cfg: MinigameConfig,
  bots: Partial<Record<Side, number>> = {},
): MinigameRun {
  const kind = kindFor(salt, mode, matchId, n);
  const challenge = challengeFor(salt, mode, matchId, n, kind, cfg);
  const revealAt = now + cfg.countdownMs;
  const run: MinigameRun = {
    n, kind, reward: rewardFor(salt, mode, matchId, n), revealAt, countdownMs: cfg.countdownMs,
    deadlineAt: revealAt + answerWindowMs(challenge, cfg) + 2 * cfg.latencyCapMs,
    challenge, revealedTo: {}, results: {}, bots: { ...bots },
  };
  for (const side of SIDES) {
    const p = bots[side];
    if (p === undefined) continue;
    run.results[side] = { passed: botPasses(salt, mode, matchId, n, side, p), ms: null };
  }
  return run;
}

/**
 * The challenge for `side`, or null before `revealAt` - the ONLY place it
 * leaves the server. The first call at or after the reveal starts that side's
 * clock, and fixes the latency its answer will be measured with (`rttMs`,
 * the side's LatencyTracker.rttOf now); a later one (a reload) changes neither.
 */
export function revealTo(run: MinigameRun, side: Side, now: number, rttMs: number | null = null): MinigameChallenge | null {
  if (now < run.revealAt) return null;
  if (run.revealedTo[side] === undefined) {
    run.revealedTo[side] = now;
    run.revealRtt = { ...(run.revealRtt ?? {}), [side]: rttMs };
  }
  return run.challenge;
}

/**
 * A player's latency, from round trips the server timed itself: it hands out
 * `serverNow` (`issue`), the client sends it back with how long it held it,
 * and the difference is the trip. The median of the last few, so one slow
 * request moves nothing, and capped where it is used (serverMeasureMs).
 *
 * What a client can and cannot do to it:
 *  - it cannot NAME a time: an echo counts only if it is one of the last
 *    `kept` values the server issued to that account, and only once. Before,
 *    any `echo <= now` counted, so `echo = now - 500` bought the whole cap with
 *    one line of arithmetic, on every request;
 *  - reporting holding time too LONG only makes the trip shorter (less
 *    allowance, never more);
 *  - what is left: a client that really sits on a `serverNow` and says it did
 *    not looks exactly like a slow connection, up to the cap - 2 x
 *    latencyCapMs - which is the allowance a slow player is meant to get. And
 *    the latency an answer is measured with is the one at the challenge's
 *    reveal (revealTo), so slowing down after seeing a hard sum buys nothing.
 */
export class LatencyTracker {
  private readonly samples = new Map<string, number[]>();
  /** Per account, the `serverNow` values handed out and not yet echoed - newest last. */
  private readonly issued = new Map<string, number[]>();

  constructor(private readonly size: number, private readonly kept: number = 4) {}

  /** Hand `now` out to `accountId` as its `serverNow`, and remember it as a time it may echo. */
  issue(accountId: string, now: number): number {
    const list = this.issued.get(accountId) ?? [];
    list.push(now);
    if (list.length > this.kept) list.splice(0, list.length - this.kept);
    this.issued.set(accountId, list);
    return now;
  }

  /** A round trip seen at `now` for a `serverNow` of `echo`, which the client held `heldMs`. */
  note(accountId: string, echo: number, heldMs: number, now: number): void {
    if (!Number.isFinite(echo) || !Number.isFinite(heldMs) || echo > now || heldMs < 0) return;
    const issued = this.issued.get(accountId);
    const at = issued ? issued.indexOf(echo) : -1;
    if (at < 0) return; // never handed to this account, already echoed, or too old
    issued!.splice(at, 1);
    const rtt = now - echo - heldMs;
    if (rtt < 0 || rtt > 10_000) return;
    const list = this.samples.get(accountId) ?? [];
    list.push(rtt);
    if (list.length > this.size) list.shift();
    this.samples.set(accountId, list);
  }

  /** The median round trip, or null with no sample. */
  rttOf(accountId: string): number | null {
    const list = this.samples.get(accountId);
    if (!list || list.length === 0) return null;
    const sorted = [...list].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  }
}

/**
 * The server's measure of when a press came, ms from the moment the client
 * got the challenge: the time from sending it to receiving the answer, less
 * the round trip (each leg capped at `latencyCapMs`).
 */
export function serverMeasureMs(sentAt: number, receivedAt: number, rttMs: number | null, cfg: MinigameConfig): number {
  const latency = Math.min(Math.max(0, rttMs ?? 0), 2 * cfg.latencyCapMs);
  return Math.max(0, receivedAt - sentAt - latency);
}

/** The client's own time where it agrees with the server's, else the server's. */
export function trustedMs(clientMs: unknown, serverMs: number, cfg: MinigameConfig): number {
  const c = Number(clientMs);
  return Number.isFinite(c) && c >= 0 && Math.abs(c - serverMs) <= cfg.clientToleranceMs ? c : serverMs;
}

/**
 * Grade one answer. `serverMs` is the server's measure of the press (the last
 * one, for the arrows). Malformed answers fail - a broken or hostile client
 * gets the bad outcome, never a pass and never a 500.
 */
export function grade(challenge: MinigameChallenge, answer: MinigameAnswer | undefined, serverMs: number, cfg: MinigameConfig): MinigameResult {
  const a = answer ?? {};
  switch (challenge.kind) {
    case "math": {
      // a sum is no reflex: the client's clock buys nothing here
      const ms = serverMs;
      if (ms > challenge.limitMs) return { passed: false, ms, reason: "late" };
      const right = challenge.choices[Number(a.choice)] === challenge.a * challenge.b && Number.isInteger(a.choice);
      if (!right) return { passed: false, ms, reason: "wrong" };
      return ms < cfg.humanFloorMs.math ? { passed: false, ms, reason: "inhuman" } : { passed: true, ms };
    }
    case "reaction": {
      const pressed = trustedMs(a.clientMs, serverMs, cfg);
      const after = Math.round(pressed - challenge.greenAtMs);
      // before green is a guess; after it but under minMs nobody sees the green and presses
      if (after < 0) return { passed: false, ms: after, reason: "early" };
      if (after < challenge.minMs) return { passed: false, ms: after, reason: "inhuman" };
      if (after > challenge.maxMs) return { passed: false, ms: after, reason: "late" };
      return { passed: true, ms: after };
    }
    case "needle": {
      const pressed = trustedMs(a.clientMs, serverMs, cfg);
      if (pressed > challenge.limitMs) return { passed: false, ms: Math.round(pressed), reason: "late" };
      const off = Math.abs(needleAt(pressed, challenge.sweepMs) - challenge.center);
      if (off > challenge.passZone) return { passed: false, ms: Math.round(pressed), reason: "missed" };
      return pressed < cfg.humanFloorMs.needle ? { passed: false, ms: Math.round(pressed), reason: "inhuman" } : { passed: true, ms: Math.round(pressed) };
    }
    case "arrows": {
      const keys = Array.isArray(a.keys) ? a.keys : [];
      const times = Array.isArray(a.times) ? a.times.map(Number) : [];
      const count = challenge.seq.length;
      if (keys.length !== count || times.length !== count || times.some((t) => !Number.isFinite(t) || t < 0)) {
        return { passed: false, ms: null, reason: keys.length < count ? "late" : "wrong" };
      }
      // the last press on the server's clock; the gaps are the client's, held to the window
      const last = trustedMs(times[count - 1], serverMs, cfg);
      const ms = Math.round(last);
      for (let i = 0; i < count; i++) {
        if (keys[i] !== challenge.seq[i]) return { passed: false, ms, reason: "wrong" };
        const gap = times[i]! - (i === 0 ? 0 : times[i - 1]!);
        if (gap < 0 || gap > challenge.perArrowMs) return { passed: false, ms, reason: "late" };
      }
      if (last > count * challenge.perArrowMs) return { passed: false, ms, reason: "late" };
      return last < count * cfg.humanFloorMs.arrowEach ? { passed: false, ms, reason: "inhuman" } : { passed: true, ms };
    }
  }
}

/**
 * `side`'s answer, received at `now`. Refused (null) before its challenge
 * went out to it, after the deadline, for a bot's side, or a second time.
 */
export function submitAnswer(
  run: MinigameRun, side: Side, answer: MinigameAnswer | undefined, now: number, rttMs: number | null, cfg: MinigameConfig,
): MinigameResult | null {
  if (run.resolvedAt !== undefined || run.results[side] || run.bots[side] !== undefined) return null;
  const sentAt = run.revealedTo[side];
  if (sentAt === undefined) return null;
  if (now > run.deadlineAt) return null;
  // The latency fixed at the reveal (revealTo); `rttMs` only for a run that has none.
  const rtt = run.revealRtt && side in run.revealRtt ? (run.revealRtt[side] ?? null) : rttMs;
  const result = grade(run.challenge, answer, serverMeasureMs(sentAt, now, rtt, cfg), cfg);
  run.results[side] = result;
  return result;
}

/**
 * Close the minigame once both results are in, or at the deadline with an
 * absent side failed. Returns the battle's record of it (the winners'
 * blessings) the one time it closes, else null.
 */
export function closeIfDue(run: MinigameRun, now: number): MinigameRecord | null {
  if (run.resolvedAt !== undefined) return null;
  const both = SIDES.every((s) => run.results[s]);
  if (!both && now <= run.deadlineAt) return null;
  for (const side of SIDES) run.results[side] ??= { passed: false, ms: null, reason: "absent" };
  run.resolvedAt = now;
  return recordOf(run);
}

/** The battle's input for a closed minigame: what each passing side won. */
export function recordOf(run: MinigameRun): MinigameRecord {
  const grants: BlessingGrant[] = SIDES.filter((s) => run.results[s]?.passed).map((side) => ({ side, id: run.reward }));
  return { n: run.n, grants };
}

/** What `side`'s screen shows of a minigame. */
export function viewOf(run: MinigameRun, side: Side, now: number): MinigameView {
  const done = run.resolvedAt !== undefined;
  const other: Side = side === "ally" ? "enemy" : "ally";
  return {
    n: run.n,
    kind: run.kind,
    reward: run.reward,
    phase: done ? "done" : now < run.revealAt ? "countdown" : "live",
    revealInMs: Math.max(0, run.revealAt - now),
    countdownMs: run.countdownMs,
    deadlineInMs: Math.max(0, run.deadlineAt - now),
    // a bot's own roll is no answer of the player's
    yours: run.bots[side] === undefined ? run.results[side] ?? null : null,
    theirs: done ? run.results[other] ?? null : null,
  };
}

/** The fastest time a person makes at `kind` - under it, a would-be pass is `inhuman` (grade). */
export function humanFloorOf(kind: MinigameKind, cfg: MinigameConfig): number {
  switch (kind) {
    case "math": return cfg.humanFloorMs.math;
    case "reaction": return cfg.reaction.minMs;
    case "needle": return cfg.humanFloorMs.needle;
    case "arrows": return cfg.arrows.count * cfg.humanFloorMs.arrowEach;
  }
}

/** What a review mark rests on (minigameReviewPattern). */
export type MinigameReviewPattern =
  /** `under` results under the human floor among the account's last `of`. */
  | { type: "under-floor"; under: number; of: number }
  /** `samples` would-be passes of this kind, `meanMs` on average, spread `cv` (standard deviation / mean). */
  | { type: "steady"; samples: number; meanMs: number; cv: number };

/** A result that came in on a pattern no person makes: what the review sinks are told (world.ts). */
export interface MinigameReviewFlag {
  accountId: string;
  mode: "live" | "casual";
  matchId: string;
  n: number;
  kind: MinigameKind;
  /** The time the grade used. */
  ms: number | null;
  /** The kind's human floor. */
  floorMs: number;
  /** Why: the pattern this result completed or continued. */
  pattern: MinigameReviewPattern;
  /** How many such results the account has now, ever. */
  count: number;
  at: number;
}

/** Where a flag goes: the server's admin audit log and its anti-abuse review (world.ts). */
export type MinigameReviewSink = (flag: MinigameReviewFlag) => void;

/** The kinds whose time a perfect hand would repeat: not the needle, whose time follows where the zone is. */
const STEADY_KINDS: ReadonlySet<MinigameKind> = new Set(["math", "reaction", "arrows"]);

/**
 * The pattern no person makes in an account's minigame log (newest last), as
 * of its newest entry - or null. One time under the floor is never enough: a
 * person has a lucky reaction now and then, so it takes `minUnderFloor` of
 * them among the last `window` (the newest among them), or would-be passes of
 * the newest entry's kind so even that no hand makes them (`steady`).
 */
export function minigameReviewPattern(log: readonly MinigameLogEntry[], cfg: MinigameConfig): MinigameReviewPattern | null {
  const last = log.at(-1);
  if (!last) return null;
  const { window, minUnderFloor, steady } = cfg.review;
  if (last.reason === "inhuman") {
    const recent = log.slice(-window);
    const under = recent.filter((e) => e.reason === "inhuman").length;
    if (under >= minUnderFloor) return { type: "under-floor", under, of: recent.length };
  }
  const wouldPass = (e: MinigameLogEntry) => (e.passed || e.reason === "inhuman") && e.ms !== null && e.ms > 0;
  if (!STEADY_KINDS.has(last.kind) || !wouldPass(last)) return null;
  const times = log.slice(-steady.window).filter((e) => e.kind === last.kind && wouldPass(e)).map((e) => e.ms!);
  if (times.length < steady.minSamples) return null;
  const mean = times.reduce((s, x) => s + x, 0) / times.length;
  const sd = Math.sqrt(times.reduce((s, x) => s + (x - mean) ** 2, 0) / times.length);
  const cv = sd / mean;
  return cv < steady.maxCv ? { type: "steady", samples: times.length, meanMs: Math.round(mean), cv: Math.round(cv * 1000) / 1000 } : null;
}

/**
 * Keep a played minigame on the account: the result in the log (newest last,
 * at most `logSize`) and in the lifetime statistics per kind. A result that
 * completes or continues a pattern no person makes (minigameReviewPattern)
 * also marks the account for review and is returned, for the caller to hand
 * its review sink; null otherwise - a lone time under the floor is still no
 * pass, but marks nothing. Bots keep nothing.
 */
export function recordMinigameResult(
  account: Account, run: MinigameRun, side: Side, matchId: string, now: number, cfg: MinigameConfig, mode: "live" | "casual",
): MinigameReviewFlag | null {
  const result = run.results[side];
  if (!result || run.bots[side] !== undefined) return null;
  const inhuman = result.reason === "inhuman";
  const log = account.minigameLog ?? [];
  log.push({ kind: run.kind, passed: result.passed, ms: result.ms, matchId, at: now, ...(result.reason ? { reason: result.reason } : {}) });
  while (log.length > cfg.logSize) log.shift();
  account.minigameLog = log;

  const stats = (account.minigameStats ??= {});
  const s = (stats[run.kind] ??= { played: 0, passed: 0, answered: 0, totalMs: 0, fastestMs: null, inhuman: 0 });
  s.played += 1;
  if (result.passed) s.passed += 1;
  // the absent and the bad answer have no time; the reaction's early press is before green (negative)
  if (result.ms !== null && result.ms >= 0 && result.reason !== "absent") {
    s.answered += 1;
    s.totalMs += result.ms;
    s.fastestMs = s.fastestMs === null ? result.ms : Math.min(s.fastestMs, result.ms);
  }
  if (inhuman) s.inhuman += 1;
  const pattern = minigameReviewPattern(log, cfg);
  if (!pattern) return null;
  const review = (account.minigameReview ??= { firstAt: now, lastAt: now, count: 0 });
  review.lastAt = now;
  review.count += 1;
  return { accountId: account.id, mode, matchId, n: run.n, kind: run.kind, ms: result.ms, floorMs: humanFloorOf(run.kind, cfg), pattern, count: review.count, at: now };
}

/**
 * A guild member's chance to pass a minigame in a guild war, where nobody
 * plays live: their own pass rate over their last `window` results, pulled
 * toward the prior (a new account rolls at the prior itself), clamped.
 */
export function memberPassRate(account: Account | undefined, cfg: MinigameConfig): number {
  const { window, prior, priorWeight, min, max } = cfg.bots.guild;
  const recent = (account?.minigameLog ?? []).slice(-window);
  const passed = recent.filter((r) => r.passed).length;
  const rate = (passed + prior * priorWeight) / (recent.length + priorWeight);
  return Math.min(max, Math.max(min, rate));
}
