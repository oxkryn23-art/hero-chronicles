/**
 * Ranked PvP — a LIVE realtime queue. Two connected players take real turns
 * against each other through the same deterministic engine as everything else;
 * unlike the async Arena, nobody is fighting an AI-run defense snapshot.
 *
 * Transport is POLLING, not websockets. For a turn-based game the two are
 * indistinguishable to the player, reconnect is free, and it works anywhere
 * plain HTTP does without adding an infra layer. The one moment that needs
 * better than a poll's 800 ms - the reveal of a minigame's challenge - is a
 * single request the server holds until then (`minigameChallenge`). Everything below is transport-agnostic on purpose, so a
 * websocket can be dropped in later without touching the state machine.
 *
 * That polling model is also the clock: `tick()` runs on EVERY call, and it is
 * the only thing that advances time — no timers, no intervals, nothing to leak.
 * A turn that runs out is taken by the AI; enough of those in a row and the
 * absent player forfeits.
 *
 * Economy: a ranked win credits `live.winGold` Gold, capped per account per
 * server day (`live.dailyGoldCap`) — that cap is the ceiling on what a pair of
 * colluding accounts trading wins can extract.
 */

import { pvpFightRules } from "./pvpFight";
import { randomUUID } from "node:crypto";
import { autoActionForManual, INSTAKILL_SKILL, INSTALOSE_SKILL, resolveArena, resolveManual, validTargetsFor, type ArenaOpts, type ArenaOutcome, type ManualOpts } from "../engine/manual";
import type { MinigameRecord } from "../engine/blessings";
import { minigameRound, MINIGAME_EVERY_ROUNDS } from "../engine/rounds";
import { Rng } from "../engine/rng";
import type { Side } from "../types/entities";
import type { Action, BattleInput } from "../types/io";
import type { Clock } from "./clock";
import { skillNameIn, unitNameIn } from "./displayNames";
import { buildPlayerTeam } from "./heroes";
import { arenaInput } from "./arenaRules";
import type { NotificationStore } from "./notify";
import type { ReplayStore } from "./replay";
import { fightUnrewarded, freezesElo, pairUnrewarded, type FightUnrewarded, type PairUnrewarded } from "./pvpRewardGate";
import type { AccountRepository } from "./repository";
import {
  LatencyTracker, closeIfDue, openRun, recordMinigameResult, revealTo, rewardFor, submitAnswer, viewOf,
  type MinigameAnswer, type MinigameReviewSink, type MinigameChallenge, type MinigameRun, type MinigameView,
} from "./minigame";
import { RunError, type Account, type GameConfig } from "./types";
import { seedFor } from "./seed";
import { recordQuestProgress } from "./quest";
import { isArenaOpen, requireArenaOpen } from "./arenaGate";
import { createAccount } from "./config";
import { turnAllowanceMs } from "./turnAllowance";
import { avatarUrlOf } from "./avatar";
import type { BlessingId } from "../types/entities";
import { arenaMapPool, pickArenaMap, type ArenaSceneReader } from "./arenaMap";
import { drawTrialTeams, type TrialSide } from "./trialTeams";
import { agentMove } from "./trialAgent";
import type { TrialMatchResult, TrialSettlement } from "./trial";
import type { AgentDifficulty, Rarity } from "./types";
import type { Element, HeroConfig } from "../types/entities";
import { skillView } from "../server/skillView";

/** Both sides are player-controlled — that's what makes this "live". */
const LIVE_OPTS: ManualOpts = { controlled: ["ally", "enemy"] };

/** The most heroes a team takes (buildPlayerTeam's own limit). */
export const PICK_SIZE = 4;

/** The queue bot's account ids (`makeBot`). */
const BOT_PREFIX = "bot:queue:";

/** The launch event's Agent's account ids (`makeAgent`): `agent:<level>:<player>`. */
const AGENT_PREFIX = "agent:";

/**
 * What a trial match (the launch event, trial.ts) needs from the event:
 * registered once at boot by world.ts. Without it no trial match starts
 * (`trialHooks`).
 */
export interface TrialHooks {
  /** Throws unless this account may start a trial match now. */
  requireOpen(accountId: string): void;
  /** The ladder's points for a finished match, per player. */
  settle(r: TrialMatchResult): Record<string, TrialSettlement>;
  /** One address or device (abuse.ts linkedVia): the queue does not pair them. */
  linked(a: string, b: string): boolean;
}

/** One hero of a trial four, as the preview before the fight shows it. */
export interface TrialHeroView {
  heroId: string;
  name: string;
  element: Element;
  cls: string;
  rarity: Rarity;
  level: number;
  stats: { hp: number; atk: number; def: number; spd: number };
  skills: ReturnType<typeof skillView>;
}

/**
 * The queue bot, "Training Bot" (config.pvp.live.queueBot; every server since
 * 2026-10-28, the designer's call - until then DEV_TOOLS
 * only). A player nobody pairs with gets it after `afterMs`: a mirror of the
 * player's final pick without gear (mirrorPick), so the fight is even. It locks its pick
 * `pickDelayMs` into the pick and plays auto-play's move `moveDelayMs` into
 * each of its turns. Its matches are TRAINING: no Elo, Gold or Arena Points
 * either way (`settle`, unrewarded "training") - a beatable AI must not be a
 * Gold faucet or lift anyone up the ladder. PvP
 * quests count, as they do for casual.
 */
export type QueueBotConfig = GameConfig["pvp"]["live"]["queueBot"];

export interface LivePvpDeps {
  accounts: AccountRepository;
  clock: Clock;
  config: GameConfig;
  replays?: ReplayStore;
  notify?: NotificationStore;
  /**
   * The queue bot (QueueBotConfig): world.ts passes the config's, a DEV_TOOLS
   * server a quicker one. Not optional - null says out loud that a lone
   * player waits for ever.
   */
  queueBot: QueueBotConfig | null;
  /**
   * The published scenes a match's map is drawn from (arenaMap.ts). Not
   * optional: null is said out loud, and means every match has no map.
   */
  arenaScenes: ArenaSceneReader | null;
  /**
   * Where a minigame result under the human floor is reported (minigame.ts
   * MinigameReviewFlag): the server's admin audit log. Not optional - a
   * service without it would flag the account and tell nobody.
   */
  minigameReview: MinigameReviewSink;
  /**
   * Two accounts seen on one address or device (abuse.ts linkedVia): a
   * ranked win between them pays nothing and moves no Elo (pvpRewardGate.ts).
   * Not optional - without it a pair of alts on one machine trades paid wins.
   */
  linked: (a: string, b: string) => boolean;
}

/** Per-account outcome of a ranked match. */
export interface LiveSettlement {
  outcome: "win" | "lose" | "draw";
  ratingBefore: number;
  ratingAfter: number;
  /** Gold credited for the win (0 for a loss or over the daily cap). */
  gold: number;
  /** Arena Points granted (0 unless it's a win). */
  points: number;
  /**
   * Why a win paid nothing (pvpRewardGate.ts): "short-match" - no fight, or
   * under `minTurnsForReward` unit-turns / `minOwnTurns` moves of each player;
   * "too-fast" - under `minFightMs` of fight; "pair-cap" - these two accounts
   * already had their paid wins today. Absent on a paid win, a loss and a
   * draw - except the verdicts that freeze BOTH sides' Elo and so stand on
   * either outcome: "linked" (one address or device), and "training", a
   * match against the queue bot
   * (QueueBotConfig).
   */
  unrewarded?: FightUnrewarded | PairUnrewarded | "training";
  /** A trial match (the launch event): its points on the event's ladder. */
  trial?: TrialSettlement;
}

/** The pick before a ranked fight, as the CALLER sees it. */
export interface LivePickView {
  /** ms left before the server completes whatever is not picked. */
  endsInMs: number;
  /** How many heroes a team takes. */
  size: number;
  /** The caller's own pick so far (instance ids). */
  yours: string[];
  locked: boolean;
  /** Only WHETHER the opponent has locked - never what they picked. */
  opponentLocked: boolean;
}

export interface LiveMatchView {
  matchId: string;
  /**
   * "trial" = the launch event (trial.ts): random equal fours, its own ladder.
   */
  kind: "ranked" | "trial";
  /** "picking" until both teams are set; `state` is null until then. */
  phase: "picking" | "fighting";
  /**
   * A trial match: both fours (shown in the preview and kept for the result),
   * against whom, and the Agent's level and portrait (a hero id) when it plays.
   */
  trial?: {
    mode: "pvp" | "agent";
    difficulty: AgentDifficulty | null;
    portrait: string | null;
    yours: TrialHeroView[];
    theirs: TrialHeroView[];
  };
  /** Present while picking. */
  pick?: LivePickView;
  /** Which engine side the CALLER is. The client mirrors the arena when "enemy". */
  youSide: Side;
  opponentName: string;
  opponentRating: number;
  /** The opponent's uploaded profile photo, if any (the pick shows it). */
  opponentId: string;
  opponentAvatarUrl: string | null;
  /** True when the pending actor belongs to the caller. */
  yourTurn: boolean;
  /**
   * ms left on the current turn before the AI takes it (0 when not awaiting) -
   * the 20 s plus the turn's allowance for the screen to play what started it
   * (turnAllowance.ts), counted from the server's own clock.
   */
  turnEndsInMs: number;
  /**
   * True while the opponent has not been heard from for `awayAfterMs` (a
   * reload, a closed tab, a lost connection): the screen says they are
   * disconnected and counts down `opponentForfeitInMs`.
   */
  opponentAway: boolean;
  /**
   * While `opponentAway`: ms until the server settles the match as their
   * forfeit for being gone (`matchStaleMs` since they were last heard from).
   * Null while they are here. Their missed turns can end it sooner
   * (`opponentMissedTurns` of `missedTurnsBeforeForfeit`).
   */
  opponentForfeitInMs: number | null;
  /** The opponent's turns in a row the AI took for them; at `missedTurnsBeforeForfeit` they forfeit. */
  opponentMissedTurns: number;
  /**
   * The opponent's screen is still building the fight (no POST .../loaded yet,
   * and inside `loadGraceMs` of its start): their turns wait for them.
   */
  opponentLoading: boolean;
  missedTurnsBeforeForfeit: number;
  /** The published scene the match is fought on (arenaMap.ts), the same for both players; null = none. */
  arenaScene: string | null;
  /**
   * Null while the match is still in its pick. `status: "minigame"` while the
   * Arena's minigame runs (resolveArena): nobody's turn, and no turn clock.
   */
  state: ArenaOutcome | null;
  /**
   * The minigame running now, or just over (its results stay on screen for
   * `pvp.minigame.resultMs`) - never its challenge, which only
   * `minigameChallenge` hands out, at its reveal. Null while minigames are off.
   */
  minigame: MinigameView | null;
  /** The next minigame: its number, the round it opens and its reward - shown in the turn order before it comes. */
  nextMinigame: { n: number; round: number; reward: BlessingId } | null;
  /** The server's clock: the client sends it back (`noteLatency`), and the trip is its latency. */
  serverNow: number;
  /** Present once the match is over — the CALLER's own result. */
  settlement?: LiveSettlement;
}

export interface QueueView {
  status: "idle" | "queued" | "matched";
  /** queued: which queue - ranked or the launch event's. */
  mode?: "ranked" | "trial";
  /** queued: how long they've waited + the Elo window that has opened up. */
  waitedMs?: number;
  range?: number;
  match?: LiveMatchView;
}

interface QueueEntry {
  accountId: string;
  /** Which queue: ranked, or the launch event's (paired only with its own). */
  mode: "ranked" | "trial";
  rating: number;
  joinedAt: number;
  lastSeen: number;
}

interface LiveMatch {
  id: string;
  /**
   * "trial": the launch event (trial.ts) - see `trial`.
   */
  kind: "ranked" | "trial";
  /**
   * A trial match: both fours as drawn at pairing from `seed`
   * (trialTeams.ts; `sides[0]` plays the ally side, `a`), against another
   * player or the Agent, and when it was made. Nothing of either account's
   * own heroes or gear is read.
   */
  trial?: {
    mode: "pvp" | "agent";
    agent: { id: string; difficulty: AgentDifficulty } | null;
    sides: [TrialSide, TrialSide];
    startedAt: number;
  };
  /** `a` plays the engine's "ally" side, `b` plays "enemy". */
  a: string;
  b: string;
  names: Record<string, string>;
  ratingsBefore: Record<string, number>;
  /**
   * "picking" until both teams are set (ranked only; a trial match starts
   * fighting). `input` is null until then, and nothing reads the battle.
   */
  phase: "picking" | "fighting";
  /** When the pick ends whatever the players did. */
  pickDeadline: number;
  /** Each player's pick so far, and whether they locked it. */
  picks: Record<string, { heroes: string[]; locked: boolean }>;
  /** Fixed at pairing from both run counters, so the pick cannot reroll it. */
  seed: string;
  /** The map, drawn from `seed` at pairing (arenaMap.ts); null when no scene is published. */
  arenaScene: string | null;
  /**
   * Set ONCE, in begin(), frozen there, never reassigned or mutated anywhere
   * else — `LivePvpService.currentState()`'s cache is only correct because of
   * that; null while the match is still picking. `Object.freeze()` (in
   * begin) catches a
   * field-level mutation (`match.input.seed = ...`) at RUNTIME (the field
   * itself cannot be `readonly` since the pick: begin() sets it once, late).
   * Verified safe to freeze: the engine
   * (`initState`, `engine/state.ts`) never mutates its own `allies`/
   * `enemies`/`enemyWaves` inputs — it only reads them to build fresh `Unit`
   * objects — and `resolveBattle`'s own doc comment states the engine is
   * pure/deterministic, which requires this to already hold regardless of
   * this cache.
   */
  input: BattleInput | null;
  /**
   * The ONLY legitimate mutation is `push()`, below — nowhere else in this
   * file may call `.push()`/`.splice()`/reassign this array. That is the
   * entire correctness argument for `currentState()`'s cache: it is keyed on
   * `actions.length`, so if this array is ever mutated in a second place,
   * the cache can silently serve a stale state to a live match.
   */
  actions: Action[];
  teams: Record<string, string[]>;
  createdAt: number;
  /** When the currently-pending turn started (the auto-take countdown anchor). */
  turnStartedAt: number;
  /**
   * The Arena's minigames are played: a ranked match with them on in the
   * config.
   */
  arena: boolean;
  /**
   * Every minigame played, the battle's input beside `actions`. Mutated ONLY
   * by `finishMinigame` - `currentState()`'s cache is keyed on its length too.
   */
  minigames: MinigameRecord[];
  /** The minigame running or last played (minigame.ts), server-side: its challenge never leaves but through revealTo. */
  run: MinigameRun | null;
  /**
   * The extra time this turn gets on top of `turnTimeoutMs`, for the client to
   * play the action that started it (turnAllowance.ts). Set with
   * `turnStartedAt`, from the events that action appended - never from
   * anything a client reports.
   */
  turnAllowanceMs: number;
  lastSeen: Record<string, number>;
  autoTurns: Record<string, number>;
  /**
   * Moves each player made themselves (act), never one the server, a bot or
   * the Agent took (pvpRewardGate.ts minOwnTurns). Counted from the fight's start.
   */
  ownTurns: Record<string, number>;
  /** When the fight started (the pick's end), on the server's clock; absent while picking. */
  fightStartedAt?: number;
  /**
   * Whose screen has built the fight (POST .../loaded). A bot and the Agent
   * are loaded from the start. A player who is not has no turn auto-taken
   * until `loadGraceMs` after the fight's start (turnDeadline).
   */
  loaded: Record<string, boolean>;
  settled: boolean;
  /** When it settled — the grace window before the match is reaped. */
  settledAt?: number;
  settlements: Record<string, LiveSettlement>;
}

export class LivePvpService {
  private readonly queue: QueueEntry[] = [];
  private readonly matches = new Map<string, LiveMatch>();
  /** accountId -> the match they're currently in (one at a time). */
  private readonly byAccount = new Map<string, string>();
  /**
   * Memoizes `resolveManual(match.input, match.actions, LIVE_OPTS)` per
   * match, keyed by how many actions were recorded when it was computed.
   *
   * `poll()` runs `tick()` on EVERY request from EVERY player, and `tick()`
   * used to call `resolveManual` — a full from-scratch replay of the match —
   * for every unsettled match, every time, regardless of whether anything
   * had actually happened since the last check. With P polling players and
   * M live matches (M ~ P/2), that was ~2M+1 replays per poll: O(P x M),
   * i.e. quadratic in player count. Measured (2026-09-01): 100 players / 50
   * matches saturated a full CPU core.
   *
   * `resolveManual` is a pure function of exactly two things: `match.input`
   * (frozen + readonly, see LiveMatch — never changes after createMatch) and
   * `match.actions` (mutated in exactly one place, `push()` — see its own
   * doc comment). So `actions.length` is not a heuristic — it is a complete
   * and exact cache-validity signal: the result can only be stale if one of
   * those two invariants breaks, which is exactly what the `readonly` +
   * `Object.freeze` on `input` and the "push() is the only mutator" comment
   * on `actions` exist to prevent.
   *
   * A WeakMap (not a field on LiveMatch) so the cache can never be read or
   * written from anywhere except `currentState()` below, and so a reaped
   * match (deleted from `this.matches`) is free to be garbage-collected
   * along with its cache entry — no manual cleanup needed.
   */
  private readonly stateCache = new WeakMap<LiveMatch, { len: string; state: ArenaOutcome }>();

  /** Every player's round trip, from the polls the server timed itself (minigame.ts). */
  private readonly latency: LatencyTracker;

  /** Who hears every settled match between two players (the anti-abuse review, abuse.ts). */
  private resultObserver: ((r: { kind: "ranked" | "trial"; a: string; b: string; winner: string | null }) => void) | null = null;
  /** The launch event (trial.ts), registered at boot; null = no trial match can start. */
  private trialHooks: TrialHooks | null = null;

  constructor(private readonly deps: LivePvpDeps) {
    this.latency = new LatencyTracker(deps.config.pvp.minigame.rttSamples, deps.config.pvp.minigame.echoKept);
  }

  /**
   * world.ts registers the anti-abuse review here once, at boot. It only
   * watches: a throw inside it is swallowed, so it can never stop a match
   * from settling.
   */
  setResultObserver(fn: (r: { kind: "ranked" | "trial"; a: string; b: string; winner: string | null }) => void): void {
    this.resultObserver = fn;
  }

  /** world.ts registers the launch event here once, at boot (TrialHooks). */
  setTrial(hooks: TrialHooks): void {
    this.trialHooks = hooks;
  }

  private requireTrial(accountId: string): TrialHooks {
    if (!this.trialHooks) throw new RunError("TRIAL_NOT_RUNNING", "no event is running");
    this.trialHooks.requireOpen(accountId);
    return this.trialHooks;
  }

  /**
   * Join the launch event's queue (trial.ts). Any two players are paired -
   * the teams are drawn, so a rating window means nothing - unless the
   * anti-abuse review links them; alone for `queueAgentAfterMs`, the Agent
   * takes the player. Returns the match if one is already running.
   */
  joinTrialQueue(accountId: string): QueueView {
    const account = this.getAccount(accountId);
    requireArenaOpen(account, this.deps.config);
    this.requireTrial(accountId);
    const now = this.deps.clock.now();
    this.tick(now);
    if (this.hasOpenMatch(accountId)) return this.poll(accountId); // back into it, never an error
    this.freeForQueue(accountId);
    const existing = this.queue.find((q) => q.accountId === accountId);
    if (existing && existing.mode === "trial") {
      existing.lastSeen = now;
    } else {
      if (existing) this.queue.splice(this.queue.indexOf(existing), 1);
      this.queue.push({ accountId, mode: "trial", rating: account.pvpRating, joinedAt: now, lastSeen: now });
    }
    this.pair(now);
    return this.poll(accountId);
  }

  /** A trial match against the Agent at `difficulty`, at once (it never waits in a queue). */
  challengeAgent(accountId: string, difficulty: AgentDifficulty): QueueView {
    if (!["apprentice", "veteran", "champion"].includes(difficulty)) {
      throw new RunError("TRIAL_BAD_REQUEST", "difficulty must be apprentice, veteran or champion");
    }
    const account = this.getAccount(accountId);
    requireArenaOpen(account, this.deps.config);
    this.requireTrial(accountId);
    const now = this.deps.clock.now();
    this.tick(now);
    if (this.hasOpenMatch(accountId)) return this.poll(accountId); // back into it, never an error
    this.freeForQueue(accountId);
    const i = this.queue.findIndex((q) => q.accountId === accountId);
    if (i >= 0) this.queue.splice(i, 1);
    const agentId = this.makeAgent(accountId, difficulty, now);
    if (!agentId || !this.createTrialMatch(accountId, agentId, now, difficulty)) {
      throw new RunError("PVP_NO_TEAM", "the Agent cannot be fielded now");
    }
    return this.poll(accountId);
  }

  /**
   * The trial's preview is over for the caller ("Ready"): the fight starts
   * once both are, or at the preview's end. A trial has no pick - the teams
   * were drawn at pairing.
   */
  trialReady(matchId: string, accountId: string): LiveMatchView {
    const now = this.deps.clock.now();
    this.tick(now);
    const match = this.require(matchId, accountId);
    match.lastSeen[accountId] = now;
    if (!match.trial) throw new RunError("PVP_NOT_TRIAL", "not an event match");
    if (match.phase === "picking" && !match.settled) {
      match.picks[accountId]!.locked = true;
      this.beginIfPicked(match, now);
    }
    return this.view(match, accountId, now);
  }

  /** A finished match does not block a new one; a live one does. */
  private freeForQueue(accountId: string): void {
    const current = this.byAccount.get(accountId);
    if (!current) return;
    if (!this.matches.get(current)?.settled) throw new RunError("PVP_ALREADY_IN_MATCH", "you're already in a match");
    this.byAccount.delete(accountId);
  }

  /** The match exists and has not settled. */
  isLive(matchId: string): boolean {
    const m = this.matches.get(matchId);
    return !!m && !m.settled;
  }

  /** Join the ranked queue (or return the match if one is already running). */
  joinQueue(accountId: string): QueueView {
    const account = this.getAccount(accountId);
    requireArenaOpen(account, this.deps.config);
    if (account.activeTeam.length === 0) {
      throw new RunError("PVP_NO_TEAM", "pick a team before queueing for ranked");
    }
    // Fail fast on an unfieldable team rather than at pairing time, where it
    // would take the opponent's queue slot down with it.
    buildPlayerTeam(account, account.activeTeam, this.deps.config);

    const now = this.deps.clock.now();
    this.tick(now);

    // A FINISHED match doesn't block a requeue — the player has seen the result
    // and wants another game. A live one (ranked, the event's) is
    // where the player goes back to: a reload forgot it, the server did not -
    // until 2026-11-10 this said "you're already in a ranked match" and left
    // them outside it while its clock ran.
    if (this.hasOpenMatch(accountId)) return this.poll(accountId);
    // Quick forfeits shut the queue for a while (config.pvp.live.quickForfeit) -
    // asked after the way back into a live match, which a cooldown never blocks.
    const until = account.rankedCooldownUntil ?? 0;
    if (until > now) {
      const min = Math.ceil((until - now) / 60_000);
      throw new RunError("PVP_COOLDOWN", `you left too many ranked matches early - ranked opens again in ${min} min`);
    }
    if (this.byAccount.has(accountId)) this.byAccount.delete(accountId);
    const existing = this.queue.find((q) => q.accountId === accountId);
    if (existing && existing.mode === "ranked") {
      existing.lastSeen = now;
    } else {
      // Queued for the event instead: one queue at a time, the latest wins.
      if (existing) this.queue.splice(this.queue.indexOf(existing), 1);
      this.queue.push({ accountId, mode: "ranked", rating: account.pvpRating, joinedAt: now, lastSeen: now });
    }

    this.pair(now);
    return this.poll(accountId);
  }

  /**
   * Is this account in a match that has NOT settled yet?
   *
   * Account deletion asks, because forfeiting on the player's behalf would
   * decide their OPPONENT's result inside an unrelated operation. A settled
   * match is not open — the result is already both players' — and the queue is
   * not a match at all, so leaving it is cleanup rather than a decision.
   *
   * Does not tick: this is a question, and the caller is not the player.
   */
  hasOpenMatch(accountId: string): boolean {
    const matchId = this.byAccount.get(accountId);
    if (!matchId) return false;
    return this.matches.get(matchId)?.settled === false;
  }

  /**
   * The account's live match that has not settled, as the poll shows it -
   * what a reload, a closed tab or another window comes back to (GET
   * /api/resume). Null when there is none: a finished match is not one to
   * come back to (its result was settled once and is the player's already).
   */
  openFor(accountId: string): LiveMatchView | null {
    this.tick(this.deps.clock.now());
    if (!this.hasOpenMatch(accountId)) return null;
    const q = this.poll(accountId);
    return q.status === "matched" && q.match ? q.match : null;
  }

  /** The id of the account's current match, settled or not (the poll route's tab claim). */
  matchIdOf(accountId: string): string | null {
    return this.byAccount.get(accountId) ?? null;
  }

  /** Leave the queue (a no-op if not queued). */
  leaveQueue(accountId: string): QueueView {
    const i = this.queue.findIndex((q) => q.accountId === accountId);
    if (i >= 0) this.queue.splice(i, 1);
    return this.poll(accountId);
  }

  /**
   * The one endpoint the client hits on a timer. It reports where the player is
   * (idle / queued / in a match) AND drives the whole state machine forward —
   * stale queue entries, expired turns, disconnect forfeits, settlement.
   */
  poll(accountId: string): QueueView {
    const now = this.deps.clock.now();
    this.tick(now);

    const entry = this.queue.find((q) => q.accountId === accountId);
    if (entry) {
      entry.lastSeen = now;
      // Pair opportunistically: a poll from a waiting player is the natural
      // moment to check whether anyone matchable has shown up.
      this.pair(now);
    }

    const matchId = this.byAccount.get(accountId);
    if (matchId) {
      const match = this.matches.get(matchId)!;
      match.lastSeen[accountId] = now;
      return { status: "matched", match: this.view(match, accountId, now) };
    }
    const still = this.queue.find((q) => q.accountId === accountId);
    if (still) {
      return { status: "queued", mode: still.mode, waitedMs: now - still.joinedAt, range: this.rangeFor(still, now) };
    }
    return { status: "idle" };
  }

  /**
   * A BOT's turn: plays the move auto-play would for `accountId`, as if they
   * had made it themselves (a real move, not an absence - it does not count
   * towards the forfeit). Used by the queue bot and by tests;
   * a player's own client never calls it (no route). Returns null when it is
   * not this account's turn.
   */
  autoAct(matchId: string, accountId: string): LiveMatchView | null {
    const now = this.deps.clock.now();
    this.tick(now);
    const match = this.require(matchId, accountId);
    match.lastSeen[accountId] = now;
    if (match.settled || match.phase !== "fighting") return null;
    const current = this.currentState(match);
    if (current.status !== "awaiting" || this.accountForSide(match, current.actorSide) !== accountId) return null;
    const auto = autoActionForManual(match.input!, match.actions, this.optsOf(match));
    if (!auto) return null;
    this.push(match, auto, now);
    match.autoTurns[accountId] = 0;
    this.settleIfOver(match, now);
    return this.view(match, accountId, now);
  }

  /** Take your turn: a skill and its target, nothing else (a cast is never scaled by the client). */
  act(matchId: string, accountId: string, action: Action): LiveMatchView {
    const now = this.deps.clock.now();
    this.tick(now);

    const match = this.require(matchId, accountId);
    match.lastSeen[accountId] = now;
    this.requireUnsettled(match);
    if (match.phase !== "fighting") throw new RunError("PVP_PICKING", "the match is still picking its teams");

    const current = this.currentState(match);
    if (current.status === "minigame") throw new RunError("PVP_MINIGAME", "a minigame is running");
    if (current.status !== "awaiting") throw new RunError("PVP_MATCH_OVER", "match is already finished");
    if (this.accountForSide(match, current.actorSide) !== accountId) {
      throw new RunError("PVP_NOT_YOUR_TURN", "it's not your turn");
    }
    const skill = current.availableSkills.find((s) => s.id === action.skillId);
    if (!skill) throw new RunError("PVP_NOT_YOUR_TURN", `skill ${skillNameIn(match.input!, action.skillId)} is not available`);
    // Reject an illegal target rather than let the engine silently substitute a
    // fallback move the player never chose.
    if (!validTargetsFor(current, skill).includes(action.targetId)) {
      throw new RunError("PVP_NOT_YOUR_TURN", `invalid target ${unitNameIn([...current.allies, ...current.enemies], action.targetId)}`);
    }

    this.push(match, { skillId: action.skillId, targetId: action.targetId }, now);
    // A real move clears the absence counter — they're clearly still here.
    match.autoTurns[accountId] = 0;
    match.ownTurns[accountId] = (match.ownTurns[accountId] ?? 0) + 1;

    this.settleIfOver(match, now);
    return this.view(match, accountId, now);
  }

  /**
   * Minigame `n`'s challenge for the caller: `{ waitMs }` before its reveal
   * (the route holds the request that long and asks again), then the
   * challenge - the first time it goes out to a side is that side's start on
   * the server's clock. Null once the minigame is over or for another `n`.
   */
  minigameChallenge(matchId: string, accountId: string, n: number): { waitMs: number } | { challenge: MinigameChallenge | null; serverNow: number } {
    const now = this.deps.clock.now();
    this.tick(now);
    const match = this.require(matchId, accountId);
    match.lastSeen[accountId] = now;
    const run = match.run;
    const serverNow = () => this.latency.issue(accountId, now);
    if (!run || run.n !== n || run.resolvedAt !== undefined) return { challenge: null, serverNow: serverNow() };
    if (now < run.revealAt) return { waitMs: run.revealAt - now };
    return { challenge: revealTo(run, this.sideOf(match, accountId), now, this.latency.rttOf(accountId)), serverNow: serverNow() };
  }

  /**
   * The caller's answer to minigame `n`, graded on the server's clock less the
   * caller's measured latency (minigame.ts submitAnswer). The minigame closes
   * once both sides have answered, or at its deadline.
   */
  minigameAnswer(matchId: string, accountId: string, n: number, answer: MinigameAnswer): LiveMatchView {
    const now = this.deps.clock.now();
    this.tick(now);
    const match = this.require(matchId, accountId);
    match.lastSeen[accountId] = now;
    this.requireUnsettled(match);
    const run = match.run;
    if (!run || run.n !== n) throw new RunError("PVP_NO_MINIGAME", `no minigame ${n} is running`);
    const result = submitAnswer(run, this.sideOf(match, accountId), answer, now, this.latency.rttOf(accountId), this.deps.config.pvp.minigame);
    if (!result) throw new RunError("PVP_MINIGAME_CLOSED", "that minigame takes no answer from you now");
    const record = closeIfDue(run, now);
    if (record) this.finishMinigame(match, record, now);
    this.settleIfOver(match, now);
    return this.view(match, accountId, now);
  }

  /** A round trip: the client hands back a `serverNow` it got, and how long it held it (minigame.ts LatencyTracker). */
  noteLatency(accountId: string, echo: number, heldMs: number): void {
    this.latency.note(accountId, echo, heldMs, this.deps.clock.now());
  }

  /**
   * The caller's pick: up to PICK_SIZE of their own heroes. Sent as it
   * changes (`lock` false) and once more to confirm it (`lock` true); a locked
   * pick is final. The fight starts as soon as both are locked, or at the
   * deadline with whatever is missing completed (completePick).
   */
  pick(matchId: string, accountId: string, heroIds: string[], lock: boolean): LiveMatchView {
    const now = this.deps.clock.now();
    this.tick(now);
    const match = this.require(matchId, accountId);
    match.lastSeen[accountId] = now;
    this.requireUnsettled(match);
    if (match.phase !== "picking") throw new RunError("PVP_PICK_OVER", "the pick is over");
    if (match.trial) throw new RunError("PVP_NOT_TRIAL", "an event match has no pick - its teams are drawn");
    const mine = match.picks[accountId]!;
    if (mine.locked) throw new RunError("PVP_PICK_LOCKED", "your pick is already locked");
    const account = this.getAccount(accountId);
    if (new Set(heroIds).size !== heroIds.length) throw new RunError("DUPLICATE_HERO", "a hero can only be picked once");
    if (heroIds.length > PICK_SIZE) throw new RunError("TEAM_TOO_LARGE", `max team size is ${PICK_SIZE}`);
    if (lock && heroIds.length === 0) throw new RunError("EMPTY_TEAM", "pick at least one hero");
    for (const id of heroIds) {
      if (!account.heroes.some((h) => h.instanceId === id)) throw new RunError("UNOWNED_HERO", `hero ${id} is not yours`);
    }
    mine.heroes = [...heroIds];
    mine.locked = lock;
    this.beginIfPicked(match, now);
    return this.view(match, accountId, now);
  }

  /**
   * DEV ONLY (the route exists on a DEV_TOOLS server only): end the match now
   * as the CALLER's win or loss, to see its end screen - whoever's turn it is.
   * The engine's sentinels act from the actor's side, so on the opponent's
   * turn a win is the actor's own side falling and a loss is the actor's kill.
   */
  devEnd(matchId: string, accountId: string, outcome: "win" | "lose"): LiveMatchView {
    const now = this.deps.clock.now();
    this.tick(now);
    const match = this.require(matchId, accountId);
    this.requireUnsettled(match);
    if (match.phase !== "fighting") throw new RunError("PVP_PICKING", "the match is still picking its teams");
    const current = this.currentState(match);
    if (current.status === "minigame") throw new RunError("PVP_MINIGAME", "a minigame is running");
    if (current.status !== "awaiting") throw new RunError("PVP_MATCH_OVER", "match is already finished");
    const actorIsCaller = this.accountForSide(match, current.actorSide) === accountId;
    const killActorsFoes = (outcome === "win") === actorIsCaller;
    this.push(match, { skillId: killActorsFoes ? INSTAKILL_SKILL : INSTALOSE_SKILL, targetId: current.actorId }, now);
    this.settleIfOver(match, now);
    return this.view(match, accountId, now);
  }

  /**
   * The caller's screen has built the fight (its loading cover is gone): from
   * now on their turns run on the normal clock. Before this, and for at most
   * `loadGraceMs` from the fight's start, a turn of theirs waits for them.
   * Said once; again is a no-op, and so is a settled match.
   */
  loaded(matchId: string, accountId: string): LiveMatchView {
    const now = this.deps.clock.now();
    this.tick(now);
    const match = this.require(matchId, accountId);
    match.lastSeen[accountId] = now;
    if (!match.settled && !match.loaded[accountId]) {
      match.loaded[accountId] = true;
      // A turn that was waiting for this screen starts its clock now - the
      // player sees the fight for the first time. Bounded: `loaded` counts
      // only inside the grace (tick takes the turn once it is over).
      const state = match.input ? this.currentState(match) : null;
      if (state?.status === "awaiting" && this.accountForSide(match, state.actorSide) === accountId) {
        match.turnStartedAt = Math.max(match.turnStartedAt, now);
      }
    }
    return this.view(match, accountId, now);
  }

  /** Concede. Settles immediately as a loss for the caller. */
  forfeit(matchId: string, accountId: string): LiveMatchView {
    const now = this.deps.clock.now();
    const match = this.require(matchId, accountId);
    this.settle(match, this.other(match, accountId), now);
    return this.view(match, accountId, now);
  }

  // --- state machine --------------------------------------------------------

  /**
   * Advance everything to `now`. Called at the top of every public method, so
   * the system needs no timers: whoever polls next does the work.
   */
  private tick(now: number): void {
    const { queueStaleMs, matchStaleMs, autoTurnsBeforeForfeit } = this.deps.config.pvp.live;

    // 1) Drop players who stopped polling the queue (closed the tab).
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (now - this.queue[i]!.lastSeen > queueStaleMs) this.queue.splice(i, 1);
    }

    // 2) Advance every live match.
    for (const match of this.matches.values()) {
      if (match.settled) continue;

      // The queue bot and the Agent are always present: they never go stale.
      for (const id of [match.a, match.b]) if (this.isBot(id) || this.isAgent(id)) match.lastSeen[id] = now;

      if (match.phase === "picking") {
        // The bot locks its own team a beat into the pick.
        const bot = this.deps.queueBot;
        if (bot && now - (match.pickDeadline - this.deps.config.pvp.live.pickMs) >= bot.pickDelayMs) {
          for (const id of [match.a, match.b]) {
            if (!this.isBot(id) || match.picks[id]!.locked) continue;
            match.picks[id] = { heroes: [...(this.deps.accounts.get(id)?.activeTeam ?? [])], locked: true };
          }
        }
        this.beginIfPicked(match, now);
        if (match.phase === "picking") {
          // Still picking: only a player gone long enough can end it.
          for (const id of [match.a, match.b]) {
            if (now - (match.lastSeen[id] ?? match.createdAt) > matchStaleMs) {
              this.settle(match, this.other(match, id), now);
              break;
            }
          }
          continue;
        }
      }

      // A player gone long enough forfeits — the other shouldn't be held hostage.
      for (const id of [match.a, match.b]) {
        if (now - (match.lastSeen[id] ?? match.createdAt) > matchStaleMs) {
          this.settle(match, this.other(match, id), now);
          break;
        }
      }
      if (match.settled) continue;

      // A minigame closes at its deadline, an absent side failed (never a forfeit's count).
      if (match.run && match.run.resolvedAt === undefined) {
        const record = closeIfDue(match.run, now);
        if (record) this.finishMinigame(match, record, now);
      }

      // The Agent plays its move once the screen has played the last one and it has "thought".
      this.agentTurn(match, now);

      // The queue bot plays auto-play's move a beat into its own turn.
      const bot = this.deps.queueBot;
      if (bot && !match.trial) {
        const pending = this.currentState(match);
        if (
          pending.status === "awaiting" &&
          this.isBot(this.accountForSide(match, pending.actorSide)) &&
          now - match.turnStartedAt >= bot.moveDelayMs
        ) {
          const auto = autoActionForManual(match.input!, match.actions, this.optsOf(match));
          if (auto) this.push(match, auto, now);
        }
      }

      // An expired turn is taken by the AI (repeatedly, if they stay away).
      // Bounded by the action count so a long stall can't spin here forever.
      for (let guard = 0; guard < 64; guard++) {
        const state = this.currentState(match);
        if (state.status !== "awaiting") break;
        const deadline = this.turnDeadline(match);
        if (now <= deadline) break;

        const absent = this.accountForSide(match, state.actorSide);
        const auto = autoActionForManual(match.input!, match.actions, this.optsOf(match));
        if (!auto) break;
        this.push(match, auto, deadline);
        match.autoTurns[absent] = (match.autoTurns[absent] ?? 0) + 1;

        if (match.autoTurns[absent]! >= autoTurnsBeforeForfeit) {
          this.settle(match, this.other(match, absent), now);
          break;
        }
      }

      this.settleIfOver(match, now);
    }

    // 3) Reap settled matches once both players have had time to see the result.
    for (const [id, match] of this.matches) {
      if (match.settled && now - (match.settledAt ?? match.createdAt) > matchStaleMs) {
        this.matches.delete(id);
        for (const p of [match.a, match.b]) if (this.byAccount.get(p) === id) this.byAccount.delete(p);
      }
    }
  }

  /** How long a lone player waits for the queue bot; null when this server has none. */
  queueBotAfterMs(): number | null {
    return this.deps.queueBot?.afterMs ?? null;
  }

  /** Live + settled-but-unreaped matches — for the crash report. */
  matchCount(): number {
    return this.matches.size;
  }

  /** The Elo window a queued player currently accepts (widens while waiting). */
  private rangeFor(entry: QueueEntry, now: number): number {
    const { queueRange, queueWidenPerSec, queueRangeMax } = this.deps.config.pvp.live;
    const waitedSec = Math.max(0, (now - entry.joinedAt) / 1000);
    return Math.min(queueRangeMax, queueRange + waitedSec * queueWidenPerSec);
  }

  /** Pair the longest-waiting compatible players (both windows must accept). */
  private pair(now: number): void {
    // An account whose Arena shut after it queued (the dev tutorial replay
    // puts a finished account back on step 0) leaves the queue unpaired: the
    // queue was the one way into a fight that asked the gate only on entry.
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (!isArenaOpen(this.deps.accounts.get(this.queue[i]!.accountId))) this.queue.splice(i, 1);
    }
    // The event's queue drops whoever the event no longer takes (it ended, it
    // was switched off, the account was excluded) - the same reason as above.
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i]!;
      if (q.mode !== "trial") continue;
      try {
        this.requireTrial(q.accountId);
      } catch {
        this.queue.splice(i, 1);
      }
    }
    const waiting = [...this.queue].sort((x, y) => x.joinedAt - y.joinedAt);
    const taken = new Set<string>();

    for (const first of waiting) {
      if (taken.has(first.accountId)) continue;
      const partner = waiting.find(
        (o) =>
          o.accountId !== first.accountId &&
          !taken.has(o.accountId) &&
          o.mode === first.mode &&
          (first.mode === "trial"
            // The teams are drawn, so any two meet - but never two accounts on one address or device.
            ? !this.trialHooks!.linked(first.accountId, o.accountId)
            : Math.abs(o.rating - first.rating) <= Math.min(this.rangeFor(first, now), this.rangeFor(o, now))),
      );
      if (!partner) continue;

      taken.add(first.accountId);
      taken.add(partner.accountId);
      if (first.mode === "trial") this.createTrialMatch(first.accountId, partner.accountId, now, null);
      else this.createMatch(first.accountId, partner.accountId, now);
    }

    // The event: nobody came - the Agent takes whoever has waited long enough.
    const trial = this.deps.config.trial;
    for (const entry of waiting) {
      if (entry.mode !== "trial" || taken.has(entry.accountId) || now - entry.joinedAt < trial.queueAgentAfterMs) continue;
      const agentId = this.makeAgent(entry.accountId, trial.queueAgentDifficulty, now);
      if (agentId && this.createTrialMatch(entry.accountId, agentId, now, trial.queueAgentDifficulty)) taken.add(entry.accountId);
    }

    // Nobody came: the queue bot takes whoever has waited long enough.
    const bot = this.deps.queueBot;
    if (bot) {
      for (const entry of waiting) {
        if (entry.mode !== "ranked" || taken.has(entry.accountId) || now - entry.joinedAt < bot.afterMs) continue;
        const botId = this.makeBot(entry.accountId, now);
        if (botId && this.createMatch(entry.accountId, botId, now)) taken.add(entry.accountId);
      }
    }

    if (taken.size) {
      for (let i = this.queue.length - 1; i >= 0; i--) {
        if (taken.has(this.queue[i]!.accountId)) this.queue.splice(i, 1);
      }
    }
  }

  private createMatch(aId: string, bId: string, now: number, kind: LiveMatch["kind"] = "ranked"): string | null {
    const a = this.deps.accounts.get(aId);
    const b = this.deps.accounts.get(bId);
    if (!a || !b) return null; // account vanished mid-queue; the survivor keeps waiting

    // Both teams must be fieldable now, pick or not: an unfieldable team drops
    // the pairing here, never crashes the queue or strands a pick.
    try {
      buildPlayerTeam(a, a.activeTeam, this.deps.config);
      buildPlayerTeam(b, b.activeTeam, this.deps.config);
    } catch {
      return null;
    }

    const id = randomUUID();
    // Seeded from BOTH accounts' monotonic nonces, so neither can reroll a match
    // by re-queueing (the same anti-reroll rule the async Arena uses) - and
    // fixed here, at pairing, so the pick cannot reroll it either.
    const seed = seedFor(this.deps.config.seedSalt, "live", a.id, a.runCounter, b.id, b.runCounter);
    a.runCounter += 1;
    b.runCounter += 1;
    // The map, from the same seed - neither map either player saw last (a trial's too: a map is cosmetic).
    const arenaScene = this.deps.arenaScenes
      ? pickArenaMap(this.deps.config.seedSalt, seed, arenaMapPool(this.deps.arenaScenes), [a.lastArenaMap, b.lastArenaMap])
      : null;
    if (arenaScene) {
      a.lastArenaMap = arenaScene;
      b.lastArenaMap = arenaScene;
    }
    this.deps.accounts.save(a);
    this.deps.accounts.save(b);

    const match: LiveMatch = {
      id,
      kind,
      a: aId,
      b: bId,
      names: { [aId]: a.name, [bId]: b.name },
      ratingsBefore: { [aId]: a.pvpRating, [bId]: b.pvpRating },
      // A trial match starts at once: its teams are drawn, not picked.
      phase: kind === "ranked" ? "picking" : "fighting",
      pickDeadline: now + (kind === "ranked" ? this.deps.config.pvp.live.pickMs : 0),
      picks: { [aId]: { heroes: [], locked: false }, [bId]: { heroes: [], locked: false } },
      seed,
      arenaScene,
      input: null,
      actions: [],
      teams: {},
      createdAt: now,
      turnStartedAt: now,
      turnAllowanceMs: 0,
      arena: kind === "ranked" && this.deps.config.pvp.minigame.enabled,
      minigames: [],
      run: null,
      lastSeen: { [aId]: now, [bId]: now },
      autoTurns: { [aId]: 0, [bId]: 0 },
      ownTurns: { [aId]: 0, [bId]: 0 },
      loaded: { [aId]: this.isBot(aId) || this.isAgent(aId), [bId]: this.isBot(bId) || this.isAgent(bId) },
      settled: false,
      settlements: {},
    };
    if (kind !== "ranked") {
      match.picks[aId] = { heroes: [...a.activeTeam], locked: true };
      match.picks[bId] = { heroes: [...b.activeTeam], locked: true };
      this.begin(match, now);
      if (!match.input) return null;
    }
    this.matches.set(id, match);
    this.byAccount.set(aId, id);
    this.byAccount.set(bId, id);
    return id;
  }

  /**
   * A trial match (the launch event): both fours drawn from the match's seed
   * (trialTeams.ts), a preview of `trial.previewMs` instead of a pick, the
   * Arena's minigames as in ranked. `difficulty` set = `b` is the Agent.
   */
  private createTrialMatch(aId: string, bId: string, now: number, difficulty: AgentDifficulty | null): string | null {
    const a = this.deps.accounts.get(aId);
    const b = this.deps.accounts.get(bId);
    if (!a || !b) return null;
    // Seeded from both accounts' monotonic nonces, as ranked: re-queueing cannot reroll the draw.
    const seed = seedFor(this.deps.config.seedSalt, "trial", a.id, a.runCounter, b.id, b.runCounter);
    let sides: [TrialSide, TrialSide];
    try {
      sides = drawTrialTeams(this.deps.config, seed).sides;
    } catch (err) {
      console.warn(`[trial] no teams for ${aId} vs ${bId}: ${(err as Error).message}`);
      return null;
    }
    a.runCounter += 1;
    b.runCounter += 1;
    const arenaScene = this.deps.arenaScenes
      ? pickArenaMap(this.deps.config.seedSalt, seed, arenaMapPool(this.deps.arenaScenes), [a.lastArenaMap, b.lastArenaMap])
      : null;
    if (arenaScene) {
      a.lastArenaMap = arenaScene;
      b.lastArenaMap = arenaScene;
    }
    this.deps.accounts.save(a);
    this.deps.accounts.save(b);

    const id = randomUUID();
    const match: LiveMatch = {
      id,
      kind: "trial",
      trial: {
        mode: difficulty ? "agent" : "pvp",
        agent: difficulty ? { id: bId, difficulty } : null,
        sides,
        startedAt: now,
      },
      a: aId,
      b: bId,
      names: { [aId]: a.name, [bId]: b.name },
      ratingsBefore: { [aId]: a.pvpRating, [bId]: b.pvpRating },
      phase: "picking",
      pickDeadline: now + this.deps.config.trial.previewMs,
      // The Agent is ready at once; a player says so, or the preview runs out.
      picks: { [aId]: { heroes: [], locked: false }, [bId]: { heroes: [], locked: !!difficulty } },
      seed,
      arenaScene,
      input: null,
      actions: [],
      teams: { [aId]: sides[0].heroIds, [bId]: sides[1].heroIds },
      createdAt: now,
      turnStartedAt: now,
      turnAllowanceMs: 0,
      arena: this.deps.config.pvp.minigame.enabled,
      minigames: [],
      run: null,
      lastSeen: { [aId]: now, [bId]: now },
      autoTurns: { [aId]: 0, [bId]: 0 },
      ownTurns: { [aId]: 0, [bId]: 0 },
      loaded: { [aId]: this.isBot(aId) || this.isAgent(aId), [bId]: this.isBot(bId) || this.isAgent(bId) },
      settled: false,
      settlements: {},
    };
    this.matches.set(id, match);
    this.byAccount.set(aId, id);
    this.byAccount.set(bId, id);
    return id;
  }

  /** The launch event's Agent? */
  private isAgent(accountId: string): boolean {
    return accountId.startsWith(AGENT_PREFIX);
  }

  /**
   * The Agent for `playerId` at `difficulty`: an `infra` account (never on a
   * ladder, never reviewed by the anti-abuse sweep), one per player and level
   * so two players can face it at once. Its heroes are none of its own - a
   * trial fields the drawn four. Null while it is still in a match.
   */
  private makeAgent(playerId: string, difficulty: AgentDifficulty, now: number): string | null {
    const id = `${AGENT_PREFIX}${difficulty}:${playerId}`;
    const current = this.byAccount.get(id);
    if (current && this.matches.get(current)?.settled === false) return null;
    if (current) this.byAccount.delete(id);
    const existing = this.deps.accounts.get(id);
    if (existing) return id;
    const agent = createAccount(id, now, this.deps.config, [], this.deps.config.trial.agents[difficulty].name);
    agent.kind = "infra";
    agent.tutorialDone = true;
    agent.nameSet = true;
    this.deps.accounts.save(agent);
    return id;
  }

  /**
   * The Agent's turn: once the screen has had its allowance to play what
   * started the turn, and the Agent its `thinkMs`, it plays the move it
   * ranks from the awaiting state - the view a player's screen gets. Its own
   * seed (the match id and the action count) only decides its mistakes.
   */
  private agentTurn(match: LiveMatch, now: number): void {
    const agent = match.trial?.agent;
    if (!agent || match.phase !== "fighting" || match.settled) return;
    const state = this.currentState(match);
    if (state.status !== "awaiting" || this.accountForSide(match, state.actorSide) !== agent.id) return;
    const level = this.deps.config.trial.agents[agent.difficulty];
    if (now < match.turnStartedAt + match.turnAllowanceMs + level.thinkMs) return;
    const move = agentMove(state, level, seedFor(this.deps.config.seedSalt, "agent", match.id, match.actions.length));
    if (!move) return;
    this.push(match, move, now);
    match.autoTurns[agent.id] = 0;
  }

  /** The fight starts once both picks are locked, or at the deadline whatever they are. */
  private beginIfPicked(match: LiveMatch, now: number): void {
    if (match.phase !== "picking") return;
    const both = match.picks[match.a]!.locked && match.picks[match.b]!.locked;
    if (both || now >= match.pickDeadline) this.begin(match, now);
  }

  /**
   * Build both teams from the picks and start the fight. The ONLY place
   * `match.input` is set - see LiveMatch.input.
   */
  private begin(match: LiveMatch, now: number): void {
    if (match.trial) {
      this.beginTrial(match, now);
      return;
    }
    const teams: Record<string, string[]> = {};
    // A locked pick is the player's word, however short; only one the
    // deadline cut off is completed.
    const finalPick = (id: string, account: Account) => {
      const pick = match.picks[id]!;
      return pick.locked && pick.heroes.length > 0 ? [...pick.heroes] : this.completePick(account, pick.heroes, match.seed);
    };
    const built = [match.a, match.b].map((id) => {
      let account = this.deps.accounts.get(id);
      if (!account) return null;
      let picked: string[];
      const human = this.isBot(id) ? this.deps.accounts.get(this.other(match, id)) : undefined;
      if (human) {
        // The Training Bot fields the player's PICK, not their active team
        // (the designer, 2026-10-28): the player's final pick, mirrored.
        account = this.mirrorPick(account, human, finalPick(human.id, human));
        picked = [...account.activeTeam];
      } else {
        picked = finalPick(id, account);
      }
      try {
        teams[id] = picked;
        return buildPlayerTeam(account, picked, this.deps.config);
      } catch {
        // A hero sold mid-pick: the team the queue accepted still stands.
        teams[id] = [...account.activeTeam];
        try { return buildPlayerTeam(account, account.activeTeam, this.deps.config); } catch { return null; }
      }
    });
    const [allies, enemies] = built;
    if (!allies || !enemies) {
      // Nothing to field on one side: the side that can field wins, as a forfeit.
      this.settle(match, allies ? match.a : enemies ? match.b : null, now);
      return;
    }
    // Frozen: currentState()'s cache is only correct as long as this object's
    // OWN fields never change after this point. See LiveMatch.input.
    match.input = Object.freeze(arenaInput(allies, enemies, match.seed, this.deps.config));
    match.teams = teams;
    match.phase = "fighting";
    match.fightStartedAt = now;
    match.turnStartedAt = now;
    match.turnAllowanceMs = this.allowanceAfter(match, 0);
  }

  /** A trial's fight: the two drawn fours, nothing of either account. Sets `match.input` (see LiveMatch.input). */
  private beginTrial(match: LiveMatch, now: number): void {
    const [allies, enemies] = match.trial!.sides;
    // The Arena's own rules (pvpFight.ts): sudden death, then the HP left decides at the cap.
    match.input = Object.freeze({ allies: allies.team, enemies: enemies.team, seed: match.seed, ...pvpFightRules(this.deps.config) });
    match.phase = "fighting";
    match.fightStartedAt = now;
    match.turnStartedAt = now;
    match.turnAllowanceMs = this.allowanceAfter(match, 0);
  }

  /**
   * A pick the deadline cut off, made whole:
   * what the player picked,
   * then their favourites, then the active team, then the rest of the roster,
   * each group in a seeded order, up to PICK_SIZE. Deterministic, so the
   * replay of a match whose pick ran out is still reproducible.
   */
  private completePick(account: Account, picked: readonly string[], seed: string): string[] {
    const owned = new Set(account.heroes.map((h) => h.instanceId));
    const out = picked.filter((id) => owned.has(id)).slice(0, PICK_SIZE);
    const rng = new Rng(seedFor(this.deps.config.seedSalt, "pick", seed, account.id));
    const shuffled = (ids: string[]) => {
      const list = [...ids];
      for (let i = list.length - 1; i > 0; i--) {
        const j = rng.int(i + 1);
        [list[i], list[j]] = [list[j]!, list[i]!];
      }
      return list;
    };
    const groups = [
      account.heroes.filter((h) => h.favorite).map((h) => h.instanceId),
      account.activeTeam.filter((id) => owned.has(id)),
      account.heroes.map((h) => h.instanceId),
    ];
    for (const group of groups) {
      for (const id of shuffled(group)) {
        if (out.length >= PICK_SIZE) return out;
        if (!out.includes(id)) out.push(id);
      }
    }
    return out;
  }

  /** A queue bot's account id? */
  private isBot(accountId: string): boolean {
    return accountId.startsWith(BOT_PREFIX);
  }

  /**
   * The queue bot for `playerId`: a copy of the player's own active team
   * (same heroes, same levels, no gear), so the fight is even. Remade every
   * time; `infra`, so it never stands on the ladder. The team it FIGHTS with
   * is made at the pick's end (mirrorPick): the active team is only what it
   * locks a beat into the pick, which the player never sees.
   */
  private makeBot(playerId: string, now: number): string | null {
    const player = this.deps.accounts.get(playerId);
    if (!player || player.activeTeam.length === 0) return null;
    const id = `${BOT_PREFIX}${playerId}`;
    const current = this.byAccount.get(id);
    if (current && this.matches.get(current)?.settled === false) return null;
    const heroes = player.heroes
      .filter((h) => player.activeTeam.includes(h.instanceId))
      .map((h, i) => ({ ...h, instanceId: `${id}-h${i}`, equipped: {}, favorite: false }));
    const bot = createAccount(id, now, this.deps.config, heroes, "Training Bot");
    bot.kind = "infra";
    bot.tutorialDone = true;
    bot.activeTeam = heroes.map((h) => h.instanceId);
    bot.pvpRating = player.pvpRating;
    this.deps.accounts.save(bot);
    return id;
  }

  /**
   * The bot's heroes made a copy of `picked`, the player's final pick, in its
   * order: same heroes, levels and spells, no gear (makeBot's terms). The
   * bot's pick follows, so the match's teams record what it fielded.
   */
  private mirrorPick(bot: Account, player: Account, picked: readonly string[]): Account {
    const heroes = picked
      .map((pid) => player.heroes.find((h) => h.instanceId === pid))
      .filter((h): h is NonNullable<typeof h> => !!h)
      .map((h, i) => ({ ...h, instanceId: `${bot.id}-h${i}`, equipped: {}, favorite: false }));
    if (heroes.length === 0) return bot;
    bot.heroes = heroes;
    bot.activeTeam = heroes.map((h) => h.instanceId);
    this.deps.accounts.save(bot);
    return bot;
  }

  /**
   * Record an action and restart the turn clock.
   *
   * This is the ONLY place `match.actions` may be mutated — anywhere else in
   * this file, treat it as read-only. `currentState()`'s cache is keyed on
   * `actions.length`; a second mutation site would let the cache go stale
   * without any way to detect it.
   */
  private push(match: LiveMatch, action: Action, at: number): void {
    const before = this.currentState(match);
    const seen = before.status === "awaiting" ? before.log.length : 0;
    match.actions.push(action);
    match.turnStartedAt = at;
    match.turnAllowanceMs = this.allowanceAfter(match, seen);
    this.openMinigameIfDue(match, at, seen);
  }

  /**
   * The action just recorded closed a round before a minigame (the engine
   * stopped: `status: "minigame"`): start it. Its countdown starts once both
   * screens have played that action - the same allowance a turn gets - so
   * nobody's 3-2-1 runs under the last cast.
   */
  private openMinigameIfDue(match: LiveMatch, at: number, seen: number): void {
    const state = this.currentState(match);
    if (state.status !== "minigame" || match.run?.n === state.n) return;
    const cfg = this.deps.config.pvp.minigame;
    const delay = turnAllowanceMs(state.log.slice(seen), this.deps.config.pvp.live.turnAllowance);
    // The Agent passes at its own level's rate; the dev bot at casual medium's.
    const agent = match.trial?.agent;
    const machine = (id: string) =>
      agent?.id === id ? this.deps.config.trial.agents[agent.difficulty].minigamePass : this.isBot(id) ? cfg.bots.queue : undefined;
    const ally = machine(match.a);
    const enemy = machine(match.b);
    const bots = {
      ...(ally !== undefined ? { ally } : {}),
      ...(enemy !== undefined ? { enemy } : {}),
    };
    match.run = openRun(this.deps.config.seedSalt, "live", match.id, state.n, at + delay, cfg, bots);
  }

  /**
   * A minigame is over: its record joins the battle's input - the ONLY place
   * `match.minigames` grows - each player's result is kept on their account,
   * and the turn that follows starts its clock after the results' time on
   * screen.
   */
  private finishMinigame(match: LiveMatch, record: MinigameRecord, now: number): void {
    const run = match.run!;
    const before = this.currentState(match);
    const seen = before.status === "finished" ? before.result.log.length : before.log.length;
    match.minigames.push(record);
    for (const [id, side] of [[match.a, "ally"], [match.b, "enemy"]] as const) {
      const account = this.deps.accounts.get(id);
      if (!account || this.isBot(id) || this.isAgent(id)) continue;
      const flag = recordMinigameResult(account, run, side, match.id, now, this.deps.config.pvp.minigame, "live");
      this.deps.accounts.save(account);
      if (flag) this.deps.minigameReview(flag);
    }
    match.turnStartedAt = now + this.deps.config.pvp.minigame.resultMs;
    match.turnAllowanceMs = this.allowanceAfter(match, seen);
  }

  /**
   * The allowance of the turn now pending: what the screen must play before
   * that player can act, read off the log the server itself just produced -
   * everything after the first `seen` events.
   */
  private allowanceAfter(match: LiveMatch, seen: number): number {
    const state = this.currentState(match);
    if (state.status !== "awaiting") return 0;
    return turnAllowanceMs(state.log.slice(seen), this.deps.config.pvp.live.turnAllowance);
  }

  /**
   * When the pending turn runs out and the AI takes it: the turn clock plus its
   * allowance - and for a player whose screen is still building the fight, no
   * sooner than `loadGraceMs` after its start.
   */
  private turnDeadline(match: LiveMatch): number {
    const normal = match.turnStartedAt + this.deps.config.pvp.live.turnTimeoutMs + match.turnAllowanceMs;
    const state = match.input ? this.currentState(match) : null;
    if (state?.status !== "awaiting") return normal;
    const actor = this.accountForSide(match, state.actorSide);
    return match.loaded[actor] ? normal : Math.max(normal, this.loadGraceEnd(match));
  }

  /** The end of the time a screen has to build the fight: `loadGraceMs` after its start. */
  private loadGraceEnd(match: LiveMatch): number {
    return (match.fightStartedAt ?? match.createdAt) + this.deps.config.pvp.live.loadGraceMs;
  }

  /**
   * The ONLY place `resolveManual` may be called for a live match — every
   * other call site in this file routes through here instead. See
   * `stateCache`'s own doc comment for the full correctness argument; in
   * short, it's safe because `match.input` is frozen/readonly and
   * `match.actions` is mutated in exactly one place (`push()`, above).
   */
  private currentState(match: LiveMatch): ArenaOutcome {
    const len = `${match.actions.length}:${match.minigames.length}`;
    const cached = this.stateCache.get(match);
    if (cached && cached.len === len) return cached.state;
    if (!match.input) throw new Error(`live match ${match.id} has no battle yet (still picking)`);
    const opts = this.optsOf(match);
    const state = "minigames" in opts
      ? resolveArena(match.input, match.actions, opts)
      : resolveManual(match.input, match.actions, opts);
    this.stateCache.set(match, { len, state });
    return state;
  }

  private settleIfOver(match: LiveMatch, now: number): void {
    if (match.settled || match.phase !== "fighting") return;
    const state = this.currentState(match);
    if (state.status !== "finished") return;
    // The engine reports from the ALLY side's point of view. A fight that
    // reached the cap was decided by the HP left (suddenDeath.ts capOutcome).
    const { outcome, turns } = state.result;
    const winner = outcome === "win" ? match.a : outcome === "lose" ? match.b : null;
    const capped = match.input!.maxTurns !== undefined && turns >= match.input!.maxTurns;
    this.settle(match, winner, now, capped ? "hp" : "battle");
  }

  /**
   * Apply Elo + rewards for both players exactly once. `winner: null` = draw.
   * `decidedBy`: the fight's end, the HP at its cap, or else a forfeit (a
   * player gone, three turns auto-taken, a press of FORFEIT).
   */
  private settle(match: LiveMatch, winner: string | null, now: number, decidedBy: TrialSettlement["decidedBy"] = "forfeit"): void {
    if (match.settled) return;
    match.settled = true;
    match.settledAt = now;
    try {
      // The Agent is no player: a match against it tells the review nothing.
      if (!match.trial?.agent) this.resultObserver?.({ kind: match.kind, a: match.a, b: match.b, winner });
    } catch (err) {
      console.warn(`[pvp] result observer failed for ${match.id}: ${(err as Error).message}`);
    }

    if (match.kind === "trial") {
      this.settleTrial(match, winner, now, decidedBy);
      return;
    }
    const { eloMaxDelta, eloHigher, eloLower, live } = this.deps.config.pvp;
    // Deterministic swing (no clock, no Math.random) — same rule as the Arena.
    const rng = new Rng(seedFor(this.deps.config.seedSalt, "live", match.id, "elo"));
    // Unit-turns actually taken, whichever way the match ended. An awaiting
    // state's `turn` already counts the pending turn (runTurn increments before
    // it asks for a decision), so one less.
    // A match that never left its pick took no turns.
    const endState = match.input ? this.currentState(match) : null;
    const turnsTaken = !endState ? 0
      : endState.status === "finished" ? endState.result.turns
      : endState.status === "minigame" ? endState.turn
      : endState.turn - 1;
    const day = Math.floor(now / 86_400_000);
    // A match against the queue bot is training (QueueBotConfig): no Elo,
    // points or Gold either way.
    const training = this.isBot(match.a) || this.isBot(match.b);
    // The facts the reward rules read (pvpRewardGate.ts), all the server's own.
    const started = !!match.input;
    const fightMs = started ? now - (match.fightStartedAt ?? now) : 0;
    const accounts: Record<string, Account | undefined> = {
      [match.a]: this.deps.accounts.get(match.a),
      [match.b]: this.deps.accounts.get(match.b),
    };
    // May these two pay each other at all? The same answer for both sides.
    const pairOf = (winnerId: string, loserId: string): PairUnrewarded | null => {
      const w = accounts[winnerId];
      const l = accounts[loserId];
      if (!w || !l) return null;
      const ledger = w.rankedWinsVs?.day === day ? w.rankedWinsVs.counts : {};
      return pairUnrewarded(
        { linked: this.deps.linked(match.a, match.b), paidToday: ledger[loserId] ?? 0 },
        live,
      );
    };
    const pair = training ? null : winner === null ? pairOf(match.a, match.b) : pairOf(winner, this.other(match, winner));
    const frozen = freezesElo(pair);
    // Was it a fight? Asked from the winner's side; null for a draw.
    const fight = training || winner === null ? null : fightUnrewarded({
      started,
      fightMs,
      unitTurns: turnsTaken,
      winnerOwnTurns: match.ownTurns[winner] ?? 0,
      loserOwnTurns: match.ownTurns[this.other(match, winner)] ?? 0,
      // A forfeit of any kind after the pick: the loser pressed it, went quiet or let the AI play.
      loserLeft: started && decidedBy === "forfeit",
    }, live);
    // A fight for the quests: the rewards' floor, and not between two accounts that pay each other nothing.
    const fought = started && turnsTaken >= live.minTurnsForReward && fightMs >= live.minFightMs && !frozen;

    for (const id of [match.a, match.b]) {
      const account = accounts[id];
      const before = match.ratingsBefore[id] ?? this.deps.config.pvp.startRating;
      const outcome: LiveSettlement["outcome"] = winner === null ? "draw" : winner === id ? "win" : "lose";
      if (training && this.isBot(id)) {
        match.settlements[id] = { outcome, ratingBefore: before, ratingAfter: before, gold: 0, points: 0, unrewarded: "training" };
        continue;
      }

      if (!account) {
        match.settlements[id] = { outcome, ratingBefore: before, ratingAfter: before, gold: 0, points: 0 };
        continue;
      }

      let after = before;
      let gold = 0;
      let points = 0;
      let unrewarded: LiveSettlement["unrewarded"];
      if (training) {
        unrewarded = "training";
      } else if (frozen) {
        // Linked accounts: nothing moves on either side.
        unrewarded = pair!;
      } else if (outcome !== "draw") {
        const opponent = this.other(match, id);
        const opponentRating = match.ratingsBefore[opponent] ?? before;
        const tier = before >= opponentRating ? eloHigher : eloLower;
        const delta = Math.min(eloMaxDelta, tier.min + rng.int(Math.max(1, tier.max - tier.min + 1)));
        if (outcome === "win") {
          // Win trading (pvpRewardGate.ts): a win pays nothing - no Elo,
          // points, Gold or win count - unless it was a fight and these two
          // may still pay each other today.
          unrewarded = fight ?? pair ?? undefined;
          if (!unrewarded) {
            // Counted on BOTH accounts: the cap is the pair's, either way.
            for (const [holder, other] of [[account, opponent], [accounts[opponent], id]] as const) {
              if (!holder) continue;
              if (holder.rankedWinsVs?.day !== day) holder.rankedWinsVs = { day, counts: {} };
              holder.rankedWinsVs.counts[other] = (holder.rankedWinsVs.counts[other] ?? 0) + 1;
            }
            after = before + delta;
            account.pvpWins += 1;
            points = live.winPoints;
            account.arenaPoints += points;
            gold = this.creditRankedGold(account, now);
          }
        } else {
          after = Math.max(0, before - delta);
          account.pvpLosses += 1;
          // Lost by a forfeit before the floor - pressed, gone, or turns auto-taken: a quick one.
          if (decidedBy === "forfeit" && turnsTaken < live.minTurnsForReward) this.noteQuickForfeit(account, now);
        }
        account.pvpRating = after;
      }
      // Quests read the same anti-win-trading verdict as the rewards: a match
      // cut short counts for nothing, and a win counts as a win only when it
      // was paid as one. Otherwise two accounts trading forfeits would farm
      // every PvP quest with no fight. A training match counts by its turns.
      if (training ? turnsTaken >= live.minTurnsForReward : fought) {
        const paidWin = outcome === "win" && (!unrewarded || unrewarded === "training");
        recordQuestProgress(account, { kind: "pvp", won: paidWin }, now, this.deps.config);
      }

      this.deps.accounts.save(account);
      match.settlements[id] = {
        outcome, ratingBefore: before, ratingAfter: after, gold, points,
        ...(unrewarded ? { unrewarded } : {}),
      };

      this.deps.notify?.push(
        id,
        "arena-attacked",
        training
          ? `Training match vs ${match.names[this.other(match, id)] ?? "opponent"} — you ${outcome === "win" ? "won" : outcome === "lose" ? "lost" : "drew"}.`
          : `Ranked match vs ${match.names[this.other(match, id)] ?? "opponent"} — you ${outcome === "win" ? "won" : outcome === "lose" ? "lost" : "drew"} (${before} → ${after} Elo).`,
        now,
      );
    }
    // A paid win wrote the pair's count onto the OTHER account too, perhaps after it was saved above.
    for (const id of [match.a, match.b]) {
      const account = accounts[id];
      if (account && !(training && this.isBot(id))) this.deps.accounts.save(account);
    }

    // One replay per player, each labelled with the other's name. Safe to read
    // from the cache here: every push() that could affect this replay (a real
    // act(), or an auto-play inside tick()'s guard loop) has already happened
    // earlier in this SAME synchronous call — settle() is only ever reached
    // (a) right after settleIfOver()'s own currentState() call already saw
    // "finished" with these exact actions, (b) right after the guard loop's
    // own push() for an auto-turns-exceeded forfeit, or (c) with no new push
    // at all for a stale-match forfeit (nothing to be stale relative to).
    // See currentState()'s own doc comment for the full invariant this relies
    // on. Verified 2026-09-01 — see the settlement-ordering check in that
    // slice's own notes before changing any of these three call paths.
    const state = match.input ? this.currentState(match) : null;
    if (state?.status === "finished") {
      for (const id of [match.a, match.b]) {
        this.deps.replays?.record({
          id: `ranked-${match.id}-${id}`,
          accountId: id,
          kind: "arena",
          opponent: match.names[this.other(match, id)] ?? "opponent",
          outcome: match.settlements[id]?.outcome ?? "draw",
          turns: state.result.turns,
          createdAt: now,
          battle: state.result,
        });
      }
    }
  }

  /**
   * A trial match ends: no Elo, Arena Points, Gold or quest - its worth is
   * the event's ladder (trial.ts), which the hooks settle for each player.
   * The replay is kept as a ranked one is.
   */
  private settleTrial(match: LiveMatch, winner: string | null, now: number, decidedBy: TrialSettlement["decidedBy"]): void {
    const trial = match.trial!;
    const endState = match.input ? this.currentState(match) : null;
    const turns = !endState ? 0
      : endState.status === "finished" ? endState.result.turns
      : endState.status === "minigame" ? endState.turn
      : endState.turn - 1;
    let points: Record<string, TrialSettlement> = {};
    try {
      points = this.trialHooks?.settle({
        matchId: match.id, mode: trial.mode, a: match.a, b: match.b, winner, turns, decidedBy,
        fightMs: match.input ? now - (match.fightStartedAt ?? now) : 0,
        ownTurns: { ...match.ownTurns },
        ...(trial.agent ? { agent: trial.agent } : {}), startedAt: trial.startedAt,
      }) ?? {};
    } catch (err) {
      console.error(`[trial] the ladder did not take match ${match.id}: ${(err as Error).message}`);
    }
    const name = this.deps.config.trial.name;
    for (const id of [match.a, match.b]) {
      const before = match.ratingsBefore[id] ?? this.deps.config.pvp.startRating;
      const outcome: LiveSettlement["outcome"] = winner === null ? "draw" : winner === id ? "win" : "lose";
      const ts = points[id];
      match.settlements[id] = { outcome, ratingBefore: before, ratingAfter: before, gold: 0, points: 0, ...(ts ? { trial: ts } : {}) };
      if (this.isAgent(id)) continue;
      const pts = ts?.points ? ` (+${ts.points} points)` : "";
      this.deps.notify?.push(
        id,
        "arena-attacked",
        `${name} vs ${match.names[this.other(match, id)] ?? "opponent"} - you ${outcome === "win" ? "won" : outcome === "lose" ? "lost" : "drew"}${pts}.`,
        now,
      );
    }
    if (endState?.status === "finished") {
      for (const id of [match.a, match.b]) {
        if (this.isAgent(id)) continue;
        this.deps.replays?.record({
          id: `trial-${match.id}-${id}`,
          accountId: id,
          kind: "arena",
          opponent: match.names[this.other(match, id)] ?? "opponent",
          outcome: match.settlements[id]?.outcome ?? "draw",
          turns: endState.result.turns,
          createdAt: now,
          battle: endState.result,
        });
      }
    }
  }

  /**
   * A ranked match lost by a forfeit before `minTurnsForReward` unit-turns
   * (config.pvp.live.quickForfeit): kept on the account for the window, and
   * `max` of them shut the ranked queue for `cooldownMs` (joinQueue). The Elo
   * was lost as for any loss; this is what makes a habit of it cost time.
   */
  private noteQuickForfeit(account: Account, now: number): void {
    const { max, windowMs, cooldownMs } = this.deps.config.pvp.live.quickForfeit;
    const recent = [...(account.rankedQuickForfeits ?? []).filter((t) => now - t < windowMs), now].slice(-max);
    account.rankedQuickForfeits = recent;
    if (recent.length >= max) {
      account.rankedCooldownUntil = now + cooldownMs;
      account.rankedQuickForfeits = [];
    }
  }

  /**
   * Credit the ranked win's Gold, capped per server day. Returns what was
   * actually credited (0 once the cap is hit).
   */
  private creditRankedGold(account: Account, now: number): number {
    const { winGold, dailyGoldCap } = this.deps.config.pvp.live;
    const day = Math.floor(now / 86_400_000);
    if (account.rankedGoldDay !== day) {
      account.rankedGoldDay = day;
      account.rankedGoldToday = 0;
    }
    const already = account.rankedGoldToday ?? 0;
    const grant = Math.max(0, Math.min(winGold, dailyGoldCap - already));
    if (grant > 0) {
      account.rankedGoldToday = already + grant;
      account.gold += grant;
    }
    return grant;
  }

  // --- views / helpers ------------------------------------------------------

  private view(match: LiveMatch, accountId: string, now: number): LiveMatchView {
    const state = match.input ? this.currentState(match) : null;
    const youSide: Side = accountId === match.a ? "ally" : "enemy";
    const opponent = this.other(match, accountId);
    const yourTurn =
      state?.status === "awaiting" && this.accountForSide(match, state.actorSide) === accountId;
    const { awayAfterMs, matchStaleMs, autoTurnsBeforeForfeit } = this.deps.config.pvp.live;
    const unheard = now - (match.lastSeen[opponent] ?? now);
    const away = !match.settled && unheard > awayAfterMs;
    const mine = match.picks[accountId]!;
    return {
      matchId: match.id,
      kind: match.kind,
      phase: match.phase,
      ...(match.phase === "picking"
        ? {
            pick: {
              endsInMs: Math.max(0, match.pickDeadline - now),
              size: PICK_SIZE,
              yours: [...mine.heroes],
              locked: mine.locked,
              opponentLocked: match.picks[opponent]!.locked,
            },
          }
        : {}),
      ...(match.trial ? { trial: this.trialView(match, accountId) } : {}),
      youSide,
      opponentName: match.names[opponent] ?? "opponent",
      opponentRating: match.ratingsBefore[opponent] ?? 0,
      opponentId: opponent,
      opponentAvatarUrl: avatarUrlOf(this.deps.accounts.get(opponent)),
      yourTurn,
      turnEndsInMs:
        state?.status === "awaiting" ? Math.max(0, this.turnDeadline(match) - now) : 0,
      opponentAway: away,
      opponentForfeitInMs: away ? Math.max(0, matchStaleMs - unheard) : null,
      opponentMissedTurns: match.autoTurns[opponent] ?? 0,
      opponentLoading: match.phase === "fighting" && !match.settled && !match.loaded[opponent] && now < this.loadGraceEnd(match),
      missedTurnsBeforeForfeit: autoTurnsBeforeForfeit,
      arenaScene: match.arenaScene,
      state,
      minigame: this.minigameView(match, youSide, now),
      nextMinigame: this.nextMinigameOf(match, state),
      serverNow: this.latency.issue(accountId, now),
      ...(match.settlements[accountId] ? { settlement: match.settlements[accountId] } : {}),
    };
  }

  /** A trial's fours as the preview shows them: the caller's first, both drawn at pairing. */
  private trialView(match: LiveMatch, accountId: string): NonNullable<LiveMatchView["trial"]> {
    const trial = match.trial!;
    const mineAt = accountId === match.a ? 0 : 1;
    const heroes = (side: TrialSide): TrialHeroView[] =>
      side.heroIds.map((heroId, i) => {
        const t = this.deps.config.heroes[heroId]!;
        const built: HeroConfig = side.team[i]!;
        return {
          heroId,
          name: t.name,
          element: t.element,
          cls: t.class ?? "",
          rarity: t.rarity,
          level: this.deps.config.heroLevel.maxLevel,
          stats: { hp: built.stats.hp, atk: built.stats.atk, def: built.stats.def, spd: built.stats.spd },
          skills: skillView({ skills: built.skills, element: t.element }, built.skills.length),
        };
      });
    const agent = trial.agent;
    return {
      mode: trial.mode,
      difficulty: agent?.difficulty ?? null,
      portrait: agent ? this.deps.config.trial.agents[agent.difficulty].portrait : null,
      yours: heroes(trial.sides[mineAt]!),
      theirs: heroes(trial.sides[1 - mineAt]!),
    };
  }

  /** The running minigame, or the last one while its results are still on screen. */
  private minigameView(match: LiveMatch, side: Side, now: number): MinigameView | null {
    const run = match.run;
    if (!run) return null;
    if (run.resolvedAt !== undefined && now >= run.resolvedAt + this.deps.config.pvp.minigame.resultMs) return null;
    return viewOf(run, side, now);
  }

  /** The coming minigame: the timeline shows it with its reward (the same for both players, known up front). */
  private nextMinigameOf(match: LiveMatch, state: ArenaOutcome | null): LiveMatchView["nextMinigame"] {
    if (!match.arena || state?.status !== "awaiting" || state.nextMinigameRound === null) return null;
    const round = state.nextMinigameRound;
    const n = round / MINIGAME_EVERY_ROUNDS;
    return { n, round: minigameRound(n), reward: rewardFor(this.deps.config.seedSalt, "live", match.id, n) };
  }

  /**
   * The replay's knobs for this match - the ONE place they are made: every
   * replay of it (the state, a bot's move, an absent player's auto turn) must
   * see the same minigames, or an auto move is chosen for another battle.
   */
  private optsOf(match: LiveMatch): ManualOpts | ArenaOpts {
    return match.arena ? { ...LIVE_OPTS, minigames: match.minigames } : LIVE_OPTS;
  }

  private sideOf(match: LiveMatch, accountId: string): Side {
    return accountId === match.a ? "ally" : "enemy";
  }

  private accountForSide(match: LiveMatch, side: Side): string {
    return side === "ally" ? match.a : match.b;
  }

  private other(match: LiveMatch, accountId: string): string {
    return accountId === match.a ? match.b : match.a;
  }

  /**
   * A settled match takes nothing more: no move, pick or minigame answer (the
   * seven moves were taken after a forfeit had
   * settled the match, because a forfeit ends it without the engine's state
   * ever reaching "finished"). Its result is already both players'.
   */
  private requireUnsettled(match: LiveMatch): void {
    if (match.settled) throw new RunError("PVP_MATCH_OVER", "match is already finished");
  }

  private require(matchId: string, accountId: string): LiveMatch {
    const match = this.matches.get(matchId);
    // Same opaque error for missing OR not-yours — never leak that a match exists.
    if (!match || (match.a !== accountId && match.b !== accountId)) {
      throw new RunError("PVP_MATCH_NOT_FOUND", `match ${matchId} not found`);
    }
    return match;
  }

  private getAccount(id: string): Account {
    const account = this.deps.accounts.get(id);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${id}`);
    return account;
  }
}
