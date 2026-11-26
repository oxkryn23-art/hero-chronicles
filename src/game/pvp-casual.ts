/**
 * Casual PvP — a turn-by-turn match against an NPC team, at a difficulty the
 * player picks. The training/quest side of the Arena: it pays **Gold + player
 * XP**, never Elo, so it can't be used to climb or to farm the
 * competitive rewards.
 *
 * The opponent is a MIRROR of the player's own team (same hero templates, levels
 * scaled by the chosen difficulty). That's deliberate: it needs no new content,
 * it always fields something the player can read, and "the same team, better/
 * worse than yours" is exactly what a training mode wants to be.
 *
 * The difficulty also decides how often the NPC passes the Arena's minigames
 * (`minigamePass`, src/game/minigame.ts): it never plays one, it rolls - so
 * Hard does not just field higher levels, it holds more blessings too.
 *
 * Gold is minted here, so a match costs ENERGY (`pvp.casual.energyCost`) — the
 * same gate every other Gold source in the game goes through.
 */

import { randomUUID } from "node:crypto";
import type { ArenaOutcome } from "../engine/manual";
import { INSTAKILL_SKILL, INSTALOSE_SKILL, resolveArena, resolveManual, validTargetsFor } from "../engine/manual";
import type { MinigameRecord } from "../engine/blessings";
import type { BlessingId, HeroConfig } from "../types/entities";
import { MINIGAME_EVERY_ROUNDS } from "../engine/rounds";
import type { Action, BattleInput } from "../types/io";
import type { Clock } from "./clock";
import { skillNameIn, unitNameIn } from "./displayNames";
import { regenerate, spendEnergy } from "./energy";
import { buildPlayerTeam } from "./heroes";
import { arenaInput } from "./arenaRules";
import { reconcilePlayerLevel } from "./progression";
import type { ReplayStore } from "./replay";
import type { AccountRepository, IdempotencyStore } from "./repository";
import {
  LatencyTracker, closeIfDue, openRun, recordMinigameResult, revealTo, rewardFor, submitAnswer, viewOf,
  type MinigameAnswer, type MinigameChallenge, type MinigameReviewSink, type MinigameRun, type MinigameView,
} from "./minigame";
import { turnAllowanceMs } from "./turnAllowance";
import { RunError, type Account, type CasualDifficulty, type GameConfig, type PlayerLevelUp } from "./types";
import { seedFor } from "./seed";
import { requireArenaOpen } from "./arenaGate";
import { recordQuestProgress } from "./quest";
import { arenaMapPool, pickArenaMap, type ArenaSceneReader } from "./arenaMap";

export interface CasualPvpDeps {
  accounts: AccountRepository;
  /** Keyed `casual:<matchId>` so a finished match settles exactly once. */
  idempotency: IdempotencyStore<CasualSettlement>;
  clock: Clock;
  config: GameConfig;
  replays?: ReplayStore;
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
}

export interface CasualSettlement {
  outcome: "win" | "lose" | "draw";
  gold: number;
  playerXp: number;
  playerLevelUps: PlayerLevelUp[];
}

/** A casual match's live state (the engine state + settlement once finished); `status: "minigame"` while one runs. */
export type CasualState = ArenaOutcome & { rewards?: CasualSettlement };

export interface CasualMatchView {
  matchId: string;
  difficulty: CasualDifficulty["id"];
  opponentName: string;
  /** The published scene the match is fought on (arenaMap.ts); null = none. */
  arenaScene: string | null;
  state: CasualState;
  /** The minigame running now, or just over - never its challenge (`minigameChallenge` hands that out at its reveal). */
  minigame: MinigameView | null;
  /** The next minigame: the round it opens and its reward, for the turn order. */
  nextMinigame: { n: number; round: number; reward: BlessingId } | null;
  /** The server's clock: the client sends it back (`noteLatency`), and the trip is its latency. */
  serverNow: number;
}

interface CasualMatch {
  id: string;
  accountId: string;
  difficulty: CasualDifficulty;
  input: BattleInput;
  actions: Action[];
  team: string[];
  opponentName: string;
  /** The map, drawn from the match's seed (arenaMap.ts); null when no scene is published. */
  arenaScene: string | null;
  createdAt: number;
  /**
   * How much of the log the client had before the last action: what the
   * response to it still has to play, which a minigame's countdown waits for.
   */
  servedLog: number;
  /** The Arena's minigames are played (config); the NPC rolls its own. */
  arena: boolean;
  /** Every minigame played, the battle's input beside `actions`. */
  minigames: MinigameRecord[];
  /** The minigame running or last played (minigame.ts). */
  run: MinigameRun | null;
  settled: boolean;
  settlement?: CasualSettlement;
}

/**
 * Casual's NPC team: the player's own heroes at the difficulty's levels, with
 * the PLAYER's spells and no gear - built as a player team is (class mods
 * included), so the only differences are the level and the gear. Until
 * 2026-10-28 it was built as a dungeon's monsters, with an enemy's
 * level-gated spells (2 at level 5, 3 at 10) against a player's bought ones:
 * at the tutorial's level 5, Medium went 1 win to 25 losses on auto
 * (tools/draw_sim/arena.ts).
 */
export function casualMirror(account: Account, difficulty: CasualDifficulty, config: GameConfig): HeroConfig[] {
  const heroes = account.activeTeam.flatMap((id) => {
    const h = account.heroes.find((x) => x.instanceId === id);
    return h ? [{ ...h, level: Math.max(1, Math.round(h.level * difficulty.levelScale)), equipped: {} }] : [];
  });
  return buildPlayerTeam({ ...account, heroes }, heroes.map((h) => h.instanceId), config);
}

export class CasualPvpService {
  private readonly matches = new Map<string, CasualMatch>();
  /** Every player's round trip, timed by the server itself (minigame.ts). */
  private readonly latency: LatencyTracker;

  constructor(private readonly deps: CasualPvpDeps) {
    this.latency = new LatencyTracker(deps.config.pvp.minigame.rttSamples, deps.config.pvp.minigame.echoKept);
  }

  /** The difficulties a player can pick (config-driven, for the Arena popup). */
  difficulties(): CasualDifficulty[] {
    return this.deps.config.pvp.casual.difficulties;
  }

  /** Start a casual match. Spends energy up front (a loss still costs). */
  start(accountId: string, difficultyId: string): CasualMatchView {
    const account = this.getAccount(accountId);
    requireArenaOpen(account, this.deps.config);
    const difficulty = this.difficulties().find((d) => d.id === difficultyId);
    if (!difficulty) {
      throw new RunError("PVP_UNKNOWN_DIFFICULTY", `unknown casual difficulty ${difficultyId}`);
    }
    if (account.activeTeam.length === 0) {
      throw new RunError("PVP_NO_TEAM", "pick a team before entering the Arena");
    }

    // Build BOTH teams before committing anything (a bad team must not burn energy).
    const allies = buildPlayerTeam(account, account.activeTeam, this.deps.config);
    const enemies = casualMirror(account, difficulty, this.deps.config);

    // Reconcile regen on the SERVER clock first, then spend (client time is
    // never trusted anywhere in this game).
    regenerate(account, this.deps.clock.now(), this.deps.config);
    spendEnergy(account, this.deps.config.pvp.casual.energyCost);

    const nonce = account.runCounter;
    account.runCounter += 1;
    const seed = seedFor(this.deps.config.seedSalt, account.id, "casual", nonce);
    // The map, from the match's seed - never the one this player saw last.
    const arenaScene = this.deps.arenaScenes
      ? pickArenaMap(this.deps.config.seedSalt, seed, arenaMapPool(this.deps.arenaScenes), [account.lastArenaMap])
      : null;
    if (arenaScene) account.lastArenaMap = arenaScene;
    this.deps.accounts.save(account);

    const matchId = randomUUID();
    const match: CasualMatch = {
      id: matchId,
      accountId: account.id,
      difficulty,
      input: arenaInput(allies, enemies, seed, this.deps.config),
      actions: [],
      team: [...account.activeTeam],
      opponentName: `${difficulty.label} sparring team`,
      arenaScene,
      createdAt: this.deps.clock.now(),
      servedLog: 0,
      arena: this.deps.config.pvp.minigame.enabled,
      minigames: [],
      run: null,
      settled: false,
    };
    this.matches.set(matchId, match);
    return this.view(match);
  }

  /**
   * The account's newest casual match still being fought - what a reload
   * comes back to (GET /api/resume); null once each has settled. Its view is
   * the server's own state, the minigame running included.
   */
  openFor(accountId: string): CasualMatchView | null {
    let found: CasualMatch | null = null;
    // A Map keeps its insertion order: the last match is the newest start.
    for (const m of this.matches.values()) if (m.accountId === accountId && !m.settled) found = m;
    if (!found) return null;
    const view = this.view(found); // a fight that finished settles here, once
    return view.state.status === "finished" ? null : view;
  }

  /** Current state of a casual match (owner-scoped). */
  state(matchId: string, accountId: string): CasualMatchView {
    return this.view(this.require(matchId, accountId));
  }

  /** Take a turn: a skill and its target, nothing else (a cast is never scaled by the client). */
  act(matchId: string, accountId: string, action: Action): CasualMatchView {
    const match = this.require(matchId, accountId);
    // Settled is over, whatever the engine's state says (pvp-live.ts requireUnsettled).
    if (match.settled) throw new RunError("PVP_MATCH_OVER", "match is already finished");
    const current = this.current(match);
    if (current.status === "minigame") throw new RunError("PVP_MINIGAME", "a minigame is running");
    if (current.status !== "awaiting") throw new RunError("PVP_MATCH_OVER", "match is already finished");
    const skill = current.availableSkills.find((s) => s.id === action.skillId);
    if (!skill) throw new RunError("PVP_NOT_YOUR_TURN", `skill ${skillNameIn(match.input, action.skillId)} is not available`);
    // Reject an illegal target rather than let the engine silently substitute a
    // fallback move the player never chose.
    if (!validTargetsFor(current, skill).includes(action.targetId)) {
      throw new RunError("PVP_NOT_YOUR_TURN", `invalid target ${unitNameIn([...current.allies, ...current.enemies], action.targetId)}`);
    }

    match.servedLog = current.log.length;
    match.actions.push({ skillId: action.skillId, targetId: action.targetId });
    return this.view(match);
  }

  /** Minigame `n`'s challenge: `{ waitMs }` before its reveal, then the challenge (pvp-live.ts's twin). */
  minigameChallenge(matchId: string, accountId: string, n: number): { waitMs: number } | { challenge: MinigameChallenge | null; serverNow: number } {
    const match = this.require(matchId, accountId);
    const now = this.deps.clock.now();
    this.syncMinigame(match, now);
    const run = match.run;
    const serverNow = () => this.latency.issue(accountId, now);
    if (!run || run.n !== n || run.resolvedAt !== undefined) return { challenge: null, serverNow: serverNow() };
    if (now < run.revealAt) return { waitMs: run.revealAt - now };
    return { challenge: revealTo(run, "ally", now, this.latency.rttOf(accountId)), serverNow: serverNow() };
  }

  /** The player's answer to minigame `n`, graded on the server's clock (minigame.ts submitAnswer). */
  minigameAnswer(matchId: string, accountId: string, n: number, answer: MinigameAnswer): CasualMatchView {
    const match = this.require(matchId, accountId);
    const now = this.deps.clock.now();
    this.syncMinigame(match, now);
    if (match.settled) throw new RunError("PVP_MATCH_OVER", "match is already finished");
    const run = match.run;
    if (!run || run.n !== n) throw new RunError("PVP_NO_MINIGAME", `no minigame ${n} is running`);
    const result = submitAnswer(run, "ally", answer, now, this.latency.rttOf(accountId), this.deps.config.pvp.minigame);
    if (!result) throw new RunError("PVP_MINIGAME_CLOSED", "that minigame takes no answer from you now");
    return this.view(match);
  }

  /** A round trip: the client hands back a `serverNow` it got, and how long it held it. */
  noteLatency(accountId: string, echo: number, heldMs: number): void {
    this.latency.note(accountId, echo, heldMs, this.deps.clock.now());
  }

  /**
   * DEV ONLY (the route exists on a DEV_TOOLS server only): end the match now
   * as a win or a loss, to see its end screen. Recorded as a sentinel action
   * like the PvE instakill, so the match settles exactly as a played one does.
   */
  devEnd(matchId: string, accountId: string, outcome: "win" | "lose"): CasualMatchView {
    const match = this.require(matchId, accountId);
    const current = this.current(match);
    if (current.status === "minigame") throw new RunError("PVP_MINIGAME", "a minigame is running");
    if (current.status !== "awaiting") throw new RunError("PVP_MATCH_OVER", "match is already finished");
    // Casual waits only on the player's own turns, so the actor is the player.
    match.servedLog = current.log.length;
    match.actions.push({ skillId: outcome === "win" ? INSTAKILL_SKILL : INSTALOSE_SKILL, targetId: current.actorId });
    return this.view(match);
  }

  /** Give up: settles as a loss immediately (no rewards) and drops the match. */
  forfeit(matchId: string, accountId: string): CasualSettlement {
    const match = this.require(matchId, accountId);
    this.settle(match, "lose");
    this.matches.delete(matchId);
    return match.settlement!;
  }

  /** The battle as the recorded actions and minigames make it (the NPC plays auto-play's moves). */
  private current(match: CasualMatch): ArenaOutcome {
    return match.arena
      ? resolveArena(match.input, match.actions, { minigames: match.minigames })
      : resolveManual(match.input, match.actions);
  }

  /**
   * The minigame the battle waits for: started once (its countdown after what
   * the last response still has to play), and closed at its deadline or once
   * the player has answered - the NPC's roll is in from the start. Its record
   * joins the battle's input, and the player's result their account.
   */
  private syncMinigame(match: CasualMatch, now: number): void {
    const cfg = this.deps.config.pvp.minigame;
    const state = this.current(match);
    if (state.status === "minigame" && match.run?.n !== state.n) {
      const delay = turnAllowanceMs(state.log.slice(match.servedLog), this.deps.config.pvp.live.turnAllowance);
      match.run = openRun(this.deps.config.seedSalt, "casual", match.id, state.n, now + delay, cfg, { enemy: match.difficulty.minigamePass });
    }
    const run = match.run;
    if (!run || run.resolvedAt !== undefined) return;
    const record = closeIfDue(run, now);
    if (!record) return;
    match.servedLog = state.status === "finished" ? state.result.log.length : state.log.length;
    match.minigames.push(record);
    const account = this.deps.accounts.get(match.accountId);
    if (account) {
      const flag = recordMinigameResult(account, run, "ally", match.id, now, cfg, "casual");
      this.deps.accounts.save(account);
      if (flag) this.deps.minigameReview(flag);
    }
  }

  /** Player's team, mirrored at the difficulty's level scale. */
  private view(match: CasualMatch): CasualMatchView {
    const now = this.deps.clock.now();
    this.syncMinigame(match, now);
    const state = this.current(match);
    if (state.status === "finished" && !match.settled) {
      this.settle(match, state.result.outcome);
      this.deps.replays?.record({
        id: `casual-${match.id}`,
        accountId: match.accountId,
        kind: "arena",
        opponent: match.opponentName,
        outcome: state.result.outcome,
        turns: state.result.turns,
        createdAt: this.deps.clock.now(),
        battle: state.result,
      });
    }
    const rewards = match.settlement;
    return {
      matchId: match.id,
      difficulty: match.difficulty.id,
      opponentName: match.opponentName,
      arenaScene: match.arenaScene,
      state: state.status === "finished" && rewards ? { ...state, rewards } : state,
      minigame: match.run && (match.run.resolvedAt === undefined || now < match.run.resolvedAt + this.deps.config.pvp.minigame.resultMs)
        ? viewOf(match.run, "ally", now) : null,
      nextMinigame: match.arena && state.status === "awaiting" && state.nextMinigameRound !== null
        ? { n: state.nextMinigameRound / MINIGAME_EVERY_ROUNDS, round: state.nextMinigameRound, reward: rewardFor(this.deps.config.seedSalt, "casual", match.id, state.nextMinigameRound / MINIGAME_EVERY_ROUNDS) }
        : null,
      serverNow: this.latency.issue(match.accountId, now),
    };
  }

  /** Grant Gold + player XP on a win, exactly once (idempotent by match id). */
  private settle(match: CasualMatch, outcome: "win" | "lose" | "draw"): void {
    if (match.settled) return;
    match.settled = true;

    const key = `casual:${match.id}`;
    const cached = this.deps.idempotency.get(key);
    if (cached !== undefined) {
      match.settlement = cached;
      return;
    }

    const account = this.deps.accounts.get(match.accountId);
    const settlement: CasualSettlement = { outcome, gold: 0, playerXp: 0, playerLevelUps: [] };
    if (account) {
      if (outcome === "win") {
        const { gold, playerXp } = match.difficulty.reward;
        account.gold += gold;
        account.playerXp += playerXp;
        settlement.gold = gold;
        settlement.playerXp = playerXp;
        settlement.playerLevelUps = reconcilePlayerLevel(account, this.deps.config);
      }
      // Every finished match counts, a forfeit included: the energy was spent
      // at the start, so there is nothing free to farm.
      recordQuestProgress(account, { kind: "pvp", won: outcome === "win" }, this.deps.clock.now(), this.deps.config);
      this.deps.accounts.save(account);
    }
    match.settlement = settlement;
    this.deps.idempotency.record(key, settlement);
  }

  private require(matchId: string, accountId: string): CasualMatch {
    const match = this.matches.get(matchId);
    // Same opaque error for missing OR not-yours — never leak that a match exists.
    if (!match || match.accountId !== accountId) {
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
