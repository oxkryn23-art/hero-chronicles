/**
 * The launch event: the Champion's Trial (it replaced the Event window's
 * "Arena Clash", which had no server behind it).
 *
 * WHAT A MATCH IS. A live match of pvp-live.ts, kind "trial": both players
 * get a random four at the level cap with legendary gear (trialTeams.ts) and
 * see both fours for `previewMs` before the fight. Against another player
 * (the trial's own queue, the Agent after `queueAgentAfterMs` alone) or
 * against the Agent (trialAgent.ts) at a level the player picks. Every rule
 * of a ranked match holds: the turn clock, the AI on an absent player's turn,
 * the forfeit after three of those - and the Arena's minigames with their
 * human floor while `pvp.minigame.enabled` has them on (off since
 * 2026-11-11). A forfeit is a loss.
 *
 * WHAT THIS FILE OWNS. The event (when it runs, whether the operator has it
 * on), its own ladder, and what a match is worth on it: points for a win
 * (more for a streak), a small consolation for a loss that was fought, and
 * nothing for a match that was not. Not worth anything:
 *  - a match past `dailyRewardedMatches` this server day (farming);
 *  - a match between two accounts the anti-abuse review links (one address or
 *    one device within its retention, abuse.ts linkedVia): playing yourself;
 *  - a win in fewer than `minTurnsForReward` unit-turns, and a win over an
 *    opponent already beaten `maxRewardedWinsVsOpponentPerDay` times today;
 *  - anything of an account the operator excluded (admin).
 * A match always counts as a loss where it was one, so a streak breaks on a
 * forfeit whatever it paid - but it counts as PLAYED (`matches`, the
 * participation prize's count, the place on the ladder) only when it was
 * fought: `minTurnsForReward` unit-turns and ranked's `minFightMs` of fight.
 * Until 2026-11-10 five forfeits at once against the Agent earned the
 * participation gold and a ladder rank with 0 points.
 *
 * A draw does not become common: the fight is played under the Arena's own
 * rules (pvpFight.ts, config.pvp.fight) - sudden death from 300 unit-turns,
 * and at the cap the share of their HP each side has left decides
 * (src/engine/suddenDeath.ts capOutcome), a draw only on an exact tie.
 *
 * WHEN IT RUNS. One event at a time: `TRIAL_STARTS_AT` (and optionally
 * `TRIAL_ENDS_AT`, else `durationDays` later) in the server's env opens it on
 * boot (world.ts), or the operator starts it from the admin panel / CLI. The
 * operator can switch it off and on (no new matches while off, nothing is
 * lost), move its end, and exclude an account. When it is over, the first
 * request after the end pays the final ladder (`finalizeIfDue`) - Gold,
 * Premium Scrolls and a title by rank, a little Gold for everyone else who
 * played `participation.minMatches` - once, and keeps it.
 *
 * All time is the server's: the ladder's day is the server day,
 * the end is the server's clock.
 */
import type { Clock } from "./clock";
import type { NotificationStore } from "./notify";
import { fightUnrewarded } from "./pvpRewardGate";
import { TrackedStore, type AccountRepository, type Persistable } from "./repository";
import { RunError, type AgentDifficulty, type GameConfig } from "./types";

const DAY_MS = 86_400_000;

export interface TrialEvent {
  id: string;
  name: string;
  startsAt: number;
  endsAt: number;
  /** The operator's switch: off, no match starts (the clock runs on). */
  on: boolean;
  /** Set once the final ladder has been paid. */
  finalizedAt?: number;
  /** The final ladder as it was paid. */
  final?: TrialFinalRow[];
}

export interface TrialFinalRow {
  accountId: string;
  name: string;
  rank: number;
  points: number;
  gold: number;
  premiumScrolls: number;
  title?: string;
}

interface TrialEntry {
  name: string;
  points: number;
  wins: number;
  losses: number;
  /** Matches played, rewarded or not. */
  matches: number;
  streak: number;
  bestStreak: number;
  /** The server day `rewardedToday` and `winsVs` count. */
  day: number;
  rewardedToday: number;
  winsVs: Record<string, number>;
  /** When points last changed: the earlier of two equal scores ranks first. */
  scoredAt: number;
}

interface Exclusion {
  at: number;
  by: string;
  note: string;
}

/** Why a match paid nothing on the ladder. */
export type TrialUnrewarded = "daily-limit" | "linked-accounts" | "short-match" | "opponent-cap" | "excluded" | "event-over";

/** A trial match's result for one player, as the result panel shows it. */
export interface TrialSettlement {
  outcome: "win" | "lose" | "draw";
  points: number;
  /** The streak after this match. */
  streak: number;
  /** Total event points after it. */
  total: number;
  /** Rewarded matches left today after it. */
  rewardedLeft: number;
  /** How the fight was decided: on the field, by the HP left at the turn cap, or a forfeit / absence. */
  decidedBy: "battle" | "hp" | "forfeit";
  unrewarded?: TrialUnrewarded;
}

/** What pvp-live.ts tells this service when a trial match is over. */
export interface TrialMatchResult {
  matchId: string;
  /** "agent": the player chose the Agent, or the queue gave it to them. */
  mode: "pvp" | "agent";
  a: string;
  b: string;
  winner: string | null;
  /** Unit-turns the fight took (0 when it never left the preview). */
  turns: number;
  /** How long the fight lasted on the server's clock (0 when it never left the preview). */
  fightMs: number;
  /** Moves each player made themselves (pvp-live.ts ownTurns), by account id. */
  ownTurns: Record<string, number>;
  decidedBy: TrialSettlement["decidedBy"];
  /** The Agent's account id and level, when one played. */
  agent?: { id: string; difficulty: AgentDifficulty };
  /** When the match was made: a match the event's end overtook still counts. */
  startedAt: number;
}

export interface TrialLadderRow {
  rank: number;
  accountId: string;
  name: string;
  points: number;
  wins: number;
  losses: number;
  bestStreak: number;
}

/** The Event window's whole content (GET /api/trial). */
export interface TrialView {
  phase: "none" | "upcoming" | "running" | "paused" | "ended";
  name: string;
  startsAt: number | null;
  endsAt: number | null;
  /** The server's clock, for the countdown. */
  serverNow: number;
  ladder: TrialLadderRow[];
  me: {
    rank: number | null;
    points: number;
    wins: number;
    losses: number;
    streak: number;
    bestStreak: number;
    matches: number;
    rewardedToday: number;
    dailyLimit: number;
    excluded: boolean;
    /** What the final ladder paid this account, once the event is over. */
    final: TrialFinalRow | null;
  };
  prizes: GameConfig["trial"]["prizes"];
  participation: GameConfig["trial"]["participation"];
  points: GameConfig["trial"]["points"];
  agents: Array<{ difficulty: AgentDifficulty; name: string; portrait: string; winPoints: number }>;
}

export class TrialStore extends TrackedStore implements Persistable {
  event: TrialEvent | null = null;
  entries = new Map<string, TrialEntry>();
  excluded = new Map<string, Exclusion>();
  /** Past events, newest last, with their final ladders. */
  history: TrialEvent[] = [];

  changed(): void {
    this.touch();
  }

  serialize(): unknown {
    return {
      v: 1,
      event: this.event,
      entries: Object.fromEntries(this.entries),
      excluded: Object.fromEntries(this.excluded),
      history: this.history,
    };
  }

  hydrate(data: unknown): void {
    const d = (data ?? {}) as { event?: TrialEvent | null; entries?: Record<string, TrialEntry>; excluded?: Record<string, Exclusion>; history?: TrialEvent[] };
    this.event = d.event ?? null;
    this.entries = new Map(Object.entries(d.entries ?? {}));
    this.excluded = new Map(Object.entries(d.excluded ?? {}));
    this.history = Array.isArray(d.history) ? d.history : [];
    this.markClean();
  }
}

export interface TrialServiceDeps {
  store: TrialStore;
  accounts: AccountRepository;
  clock: Clock;
  config: GameConfig;
  notify: NotificationStore | null;
  /** The anti-abuse review's link (abuse.ts linkedVia): one address or one device. */
  linked: (a: string, b: string) => boolean;
  /** Each player's match goes on their activity log (activity.ts). */
  activity: (accountId: string, entry: { what: string; ok: boolean; detail: Record<string, unknown>; ref: string }) => void;
}

export class TrialService {
  constructor(private readonly deps: TrialServiceDeps) {}

  private get cfg(): GameConfig["trial"] {
    return this.deps.config.trial;
  }

  // --- the event ------------------------------------------------------------

  /**
   * The env's event (world.ts, on boot): `TRIAL_STARTS_AT` opens one unless
   * an event with that start is already the current or a past one. Returns
   * what it did, for the boot log.
   */
  openFromEnv(env: Record<string, string | undefined>): string {
    const raw = env.TRIAL_STARTS_AT?.trim();
    if (!raw) return "no TRIAL_STARTS_AT";
    const startsAt = Date.parse(raw);
    if (!Number.isFinite(startsAt)) return `TRIAL_STARTS_AT is not a date: ${raw}`;
    const endRaw = env.TRIAL_ENDS_AT?.trim();
    const endsAt = endRaw ? Date.parse(endRaw) : startsAt + this.cfg.durationDays * DAY_MS;
    if (!Number.isFinite(endsAt) || endsAt <= startsAt) return `TRIAL_ENDS_AT is not a date after the start: ${endRaw}`;
    const id = `trial-${new Date(startsAt).toISOString()}`;
    const { store } = this.deps;
    if (store.event?.id === id || store.history.some((e) => e.id === id)) return `event ${id} already exists`;
    this.open(id, startsAt, endsAt);
    return `opened ${id}, ends ${new Date(endsAt).toISOString()}`;
  }

  /** A new event; the one before it, if any, is paid first and put in the history. */
  private open(id: string, startsAt: number, endsAt: number): TrialEvent {
    const { store } = this.deps;
    if (store.event) {
      if (!store.event.finalizedAt) this.finalize(store.event, this.deps.clock.now());
      store.history.push(store.event);
    }
    store.event = { id, name: this.cfg.name, startsAt, endsAt, on: true };
    store.entries.clear();
    store.changed();
    return store.event;
  }

  phase(now: number = this.deps.clock.now()): TrialView["phase"] {
    const e = this.deps.store.event;
    if (!e) return "none";
    if (now >= e.endsAt) return "ended";
    if (now < e.startsAt) return "upcoming";
    return e.on ? "running" : "paused";
  }

  /** Throws unless a match may start now (the event runs, the account is not excluded). */
  requireOpen(accountId: string): void {
    const now = this.deps.clock.now();
    this.finalizeIfDue(now);
    const phase = this.phase(now);
    if (phase !== "running") {
      throw new RunError("TRIAL_NOT_RUNNING", phase === "paused" ? "the event is paused" : phase === "upcoming" ? "the event has not started yet" : "no event is running");
    }
    if (this.deps.store.excluded.has(accountId)) throw new RunError("TRIAL_EXCLUDED", "this account cannot take part in the event");
  }

  // --- a match's result -------------------------------------------------------

  /** Points for both players of a finished trial match; the Agent gets none. */
  settle(r: TrialMatchResult): Record<string, TrialSettlement> {
    const now = this.deps.clock.now();
    const out: Record<string, TrialSettlement> = {};
    for (const id of [r.a, r.b]) {
      if (r.agent?.id === id) continue;
      out[id] = this.settleOne(r, id, now);
    }
    this.deps.store.changed();
    return out;
  }

  private settleOne(r: TrialMatchResult, id: string, now: number): TrialSettlement {
    const { store } = this.deps;
    const cfg = this.cfg;
    const opponent = id === r.a ? r.b : r.a;
    const outcome: TrialSettlement["outcome"] = r.winner === null ? "draw" : r.winner === id ? "win" : "lose";
    const event = store.event;
    const entry = this.entryOf(id, now);

    let unrewarded: TrialUnrewarded | undefined;
    if (!event || event.finalizedAt || r.startedAt >= event.endsAt) unrewarded = "event-over";
    else if (store.excluded.has(id)) unrewarded = "excluded";
    else if (r.mode === "pvp" && this.deps.linked(r.a, r.b)) unrewarded = "linked-accounts";
    else if (entry.rewardedToday >= cfg.dailyRewardedMatches) unrewarded = "daily-limit";

    let points = 0;
    // Fought: as many unit-turns as a reward needs, and as long as ranked asks of a paid win.
    const fought = r.turns >= cfg.minTurnsForReward && r.fightMs >= this.deps.config.pvp.live.minFightMs;
    if (fought) entry.matches += 1;
    if (outcome === "win") {
      entry.wins += 1;
      const vs = entry.winsVs[opponent] ?? 0;
      // Ranked's own rule (pvpRewardGate.ts): an opponent who left a running
      // fight does not take the win's points with them.
      const fight = fightUnrewarded({
        started: r.fightMs > 0,
        fightMs: r.fightMs,
        unitTurns: r.turns,
        winnerOwnTurns: r.ownTurns[id] ?? 0,
        // The Agent's moves are its own (it never leaves); a player's are counted.
        loserOwnTurns: r.agent?.id === opponent ? Number.MAX_SAFE_INTEGER : (r.ownTurns[opponent] ?? 0),
        loserLeft: r.fightMs > 0 && r.decidedBy === "forfeit",
      }, { ...this.deps.config.pvp.live, minTurnsForReward: cfg.minTurnsForReward });
      if (!unrewarded && fight) unrewarded = "short-match";
      if (!unrewarded && r.mode === "pvp" && vs >= cfg.maxRewardedWinsVsOpponentPerDay) unrewarded = "opponent-cap";
      if (!unrewarded) {
        const base = r.agent ? cfg.points.agentWin[r.agent.difficulty] : cfg.points.pvpWin;
        points = base + Math.min(cfg.points.streakMax, cfg.points.streakStep * entry.streak);
        if (r.mode === "pvp") entry.winsVs[opponent] = vs + 1;
      }
      entry.streak += 1;
      entry.bestStreak = Math.max(entry.bestStreak, entry.streak);
    } else if (outcome === "lose") {
      entry.losses += 1;
      entry.streak = 0;
      // A consolation only for a loss that was fought: a forfeit at once is none.
      if (!unrewarded && fought) points = cfg.points.loss;
    }
    // A match the day's limit let through uses one of its places, whatever it paid.
    if (unrewarded === undefined || unrewarded === "short-match" || unrewarded === "opponent-cap") entry.rewardedToday += 1;
    if (points > 0) {
      entry.points += points;
      entry.scoredAt = now;
    }
    const account = this.deps.accounts.get(id);
    if (account) entry.name = account.name;
    store.entries.set(id, entry);

    const settlement: TrialSettlement = {
      outcome,
      points,
      streak: entry.streak,
      total: entry.points,
      rewardedLeft: Math.max(0, cfg.dailyRewardedMatches - entry.rewardedToday),
      decidedBy: r.decidedBy,
      ...(unrewarded ? { unrewarded } : {}),
    };
    try {
      this.deps.activity(id, {
        what: `${cfg.name} match`,
        ok: true,
        ref: `trial:${r.matchId}`,
        detail: {
          mode: r.agent ? `agent-${r.agent.difficulty}` : "pvp",
          opponent: r.agent ? cfg.agents[r.agent.difficulty].name : opponent,
          outcome,
          decidedBy: r.decidedBy,
          turns: r.turns,
          points,
          total: entry.points,
          ...(unrewarded ? { unrewarded } : {}),
        },
      });
    } catch (err) {
      console.warn(`[trial] activity not recorded for ${id}: ${(err as Error).message}`);
    }
    return settlement;
  }

  private entryOf(id: string, now: number): TrialEntry {
    const day = Math.floor(now / DAY_MS);
    const entry = this.deps.store.entries.get(id) ?? {
      name: this.deps.accounts.get(id)?.name ?? id,
      points: 0, wins: 0, losses: 0, matches: 0, streak: 0, bestStreak: 0,
      day, rewardedToday: 0, winsVs: {}, scoredAt: now,
    };
    if (entry.day !== day) {
      entry.day = day;
      entry.rewardedToday = 0;
      entry.winsVs = {};
    }
    return entry;
  }

  // --- the ladder ---------------------------------------------------------------

  /** Everyone with a fought match who is not excluded, best first (a forfeit at once is no place on it). */
  ladder(): TrialLadderRow[] {
    const { store } = this.deps;
    return [...store.entries.entries()]
      .filter(([id, e]) => !store.excluded.has(id) && e.matches > 0)
      .sort(([ai, a], [bi, b]) => b.points - a.points || a.scoredAt - b.scoredAt || ai.localeCompare(bi))
      .map(([accountId, e], i) => ({
        rank: i + 1, accountId, name: this.deps.accounts.get(accountId)?.name ?? e.name,
        points: e.points, wins: e.wins, losses: e.losses, bestStreak: e.bestStreak,
      }));
  }

  /** The Event window. Pays the final ladder first if the end has passed. */
  view(accountId: string): TrialView {
    const now = this.deps.clock.now();
    this.finalizeIfDue(now);
    const { store } = this.deps;
    const cfg = this.cfg;
    const event = store.event;
    const all = this.ladder();
    const mine = all.find((r) => r.accountId === accountId) ?? null;
    const entry = store.entries.get(accountId);
    const today = Math.floor(now / DAY_MS);
    return {
      phase: this.phase(now),
      name: event?.name ?? cfg.name,
      startsAt: event?.startsAt ?? null,
      endsAt: event?.endsAt ?? null,
      serverNow: now,
      ladder: all.slice(0, cfg.ladderSize),
      me: {
        rank: entry && entry.matches > 0 && mine ? mine.rank : null,
        points: entry?.points ?? 0,
        wins: entry?.wins ?? 0,
        losses: entry?.losses ?? 0,
        streak: entry?.streak ?? 0,
        bestStreak: entry?.bestStreak ?? 0,
        matches: entry?.matches ?? 0,
        rewardedToday: entry && entry.day === today ? entry.rewardedToday : 0,
        dailyLimit: cfg.dailyRewardedMatches,
        excluded: store.excluded.has(accountId),
        final: event?.final?.find((r) => r.accountId === accountId) ?? null,
      },
      prizes: cfg.prizes,
      participation: cfg.participation,
      points: cfg.points,
      agents: (["apprentice", "veteran", "champion"] as const).map((d) => ({
        difficulty: d, name: cfg.agents[d].name, portrait: cfg.agents[d].portrait, winPoints: cfg.points.agentWin[d],
      })),
    };
  }

  /**
   * What the Event badge is about (badges.ts): this event announced, or this
   * event started - one key each, so a player who opened the window while it
   * was announced is shown the badge again when it starts. Null when there is
   * nothing new to see (no event, paused, ended).
   */
  badgeKey(now: number = this.deps.clock.now()): string | null {
    const e = this.deps.store.event;
    const phase = this.phase(now);
    return e && (phase === "upcoming" || phase === "running") ? `${e.id}:${phase}` : null;
  }

  /**
   * The player opened the Event window (POST /api/trial/seen) while the badge
   * stood for `key`: it goes until the next key. A key that is no longer the
   * current one (the event started between the poll and the press) changes
   * nothing, so the start still shows. Returns whether anything changed.
   */
  markSeen(accountId: string, key: string): boolean {
    const current = this.badgeKey();
    if (current === null || key !== current) return false;
    const account = this.deps.accounts.get(accountId);
    if (!account || account.eventSeen === current) return false;
    account.eventSeen = current;
    this.deps.accounts.save(account);
    return true;
  }

  /** The village's notice: the running event's name and end, or null. */
  notice(): { name: string; endsAt: number } | null {
    const e = this.deps.store.event;
    return e && this.phase() === "running" ? { name: e.name, endsAt: e.endsAt } : null;
  }

  // --- the end ------------------------------------------------------------------

  /** Pays the final ladder once the end has passed. Idempotent. */
  finalizeIfDue(now: number = this.deps.clock.now()): boolean {
    const e = this.deps.store.event;
    if (!e || e.finalizedAt || now < e.endsAt) return false;
    this.finalize(e, now);
    return true;
  }

  private finalize(e: TrialEvent, now: number): void {
    const cfg = this.cfg;
    const final: TrialFinalRow[] = [];
    for (const row of this.ladder()) {
      const entry = this.deps.store.entries.get(row.accountId)!;
      if (entry.matches === 0) continue;
      const tier = cfg.prizes.find((t) => row.rank >= t.fromRank && row.rank <= t.toRank);
      const scored = row.points > 0;
      const gold = tier && scored ? tier.gold : entry.matches >= cfg.participation.minMatches ? cfg.participation.gold : 0;
      const premiumScrolls = tier && scored ? tier.premiumScrolls : 0;
      const title = tier && scored ? tier.title : undefined;
      const paid: TrialFinalRow = { accountId: row.accountId, name: row.name, rank: row.rank, points: row.points, gold, premiumScrolls, ...(title ? { title } : {}) };
      final.push(paid);
      const account = this.deps.accounts.get(row.accountId);
      if (!account || (gold === 0 && premiumScrolls === 0 && !title)) continue;
      account.gold += gold;
      account.inventory.premiumScrolls = (account.inventory.premiumScrolls ?? 0) + premiumScrolls;
      if (title) account.eventTitles = [...(account.eventTitles ?? []), { eventId: e.id, title, rank: row.rank, at: now }];
      this.deps.accounts.save(account);
      const parts = [gold ? `${gold.toLocaleString("en-US")} Gold` : "", premiumScrolls ? `${premiumScrolls} Premium Scroll${premiumScrolls === 1 ? "" : "s"}` : "", title ? `the title ${title}` : ""].filter(Boolean);
      this.deps.notify?.push(row.accountId, "info", `${e.name} is over: you finished #${row.rank} with ${row.points} points - ${parts.join(", ")}.`, now);
    }
    e.final = final;
    e.finalizedAt = now;
    this.deps.store.changed();
  }

  // --- the operator ---------------------------------------------------------------

  /** A new event from now (or `startsAt`), `days` long; the current one is paid and archived first. */
  adminStart(opts: { startsAt?: number; days?: number }): TrialEvent {
    const now = this.deps.clock.now();
    const startsAt = opts.startsAt ?? now;
    const days = opts.days ?? this.cfg.durationDays;
    if (!Number.isFinite(startsAt) || !Number.isFinite(days) || days <= 0 || days > 120) {
      throw new RunError("TRIAL_BAD_REQUEST", "startsAt must be a time and days 1..120");
    }
    return this.open(`trial-${new Date(startsAt).toISOString()}`, startsAt, startsAt + days * DAY_MS);
  }

  adminSetOn(on: boolean): TrialEvent {
    const e = this.requireEvent();
    e.on = on;
    this.deps.store.changed();
    return e;
  }

  /** Moves the end. An event already paid cannot be reopened. */
  adminSetEnd(endsAt: number): TrialEvent {
    const e = this.requireEvent();
    if (e.finalizedAt) throw new RunError("TRIAL_FINALIZED", "the event is over and paid");
    if (!Number.isFinite(endsAt) || endsAt <= e.startsAt) throw new RunError("TRIAL_BAD_REQUEST", "endsAt must be after the start");
    e.endsAt = endsAt;
    this.deps.store.changed();
    return e;
  }

  /** Takes an account off the ladder (and out of new matches), or puts it back. */
  adminExclude(accountId: string, excluded: boolean, note: string, by: string): { accountId: string; excluded: boolean } {
    if (!this.deps.accounts.get(accountId)) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);
    if (excluded) this.deps.store.excluded.set(accountId, { at: this.deps.clock.now(), by, note: note.slice(0, 300) });
    else this.deps.store.excluded.delete(accountId);
    this.deps.store.changed();
    return { accountId, excluded };
  }

  /** The admin panel's read: the event, the whole ladder, the exclusions. */
  adminView(): { phase: TrialView["phase"]; event: TrialEvent | null; ladder: TrialLadderRow[]; excluded: Array<{ accountId: string } & Exclusion>; history: Array<Omit<TrialEvent, "final">> } {
    const now = this.deps.clock.now();
    this.finalizeIfDue(now);
    const { store } = this.deps;
    return {
      phase: this.phase(now),
      event: store.event,
      ladder: this.ladder(),
      excluded: [...store.excluded.entries()].map(([accountId, x]) => ({ accountId, ...x })),
      history: store.history.map(({ final: _f, ...rest }) => rest),
    };
  }

  /**
   * Account deletion: its ladder row, its exclusion and its rows in every
   * paid final ladder (the current event's and the past ones') go with it.
   * Returns how many records.
   */
  forgetAccount(accountId: string): number {
    const { store } = this.deps;
    let n = Number(store.entries.delete(accountId)) + Number(store.excluded.delete(accountId));
    for (const e of [store.event, ...store.history]) {
      if (!e?.final) continue;
      const kept = e.final.filter((r) => r.accountId !== accountId);
      n += e.final.length - kept.length;
      e.final = kept;
    }
    if (n) store.changed();
    return n;
  }

  private requireEvent(): TrialEvent {
    const e = this.deps.store.event;
    if (!e) throw new RunError("TRIAL_NONE", "there is no event");
    return e;
  }
}
