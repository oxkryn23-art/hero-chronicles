/**
 * The admin routes' READ side: finding an account, its whole
 * profile, its chat, what it did, and the signals that tell a person from a
 * script. Mounted by the admin router (src/server/admin.ts) behind the same
 * secret, lockout and limits; nothing here changes anything, so - like every
 * read there - it is not audited.
 *
 * THE BOT SIGNALS ONLY DESCRIBE. Each one says what it measured, what a
 * person usually shows, and where this account stands - "ok", "watch" or
 * "unusual" - and nothing anywhere acts on that word. A fast, steady player
 * exists; a household shares a router. The levers stay the existing routes,
 * pressed by a person.
 */

import type { AbuseService } from "../game/abuse";
import { ABUSE_REASON_LABELS } from "../game/abuse";
import type { ActivityEntry, ActivityStore } from "../game/activity";
import { avatarUrlOf } from "../game/avatar";
import type { ChatService } from "../game/chat";
import type { Clock } from "../game/clock";
import { energyCap, regenerate } from "../game/energy";
import { ITEM_NAMES } from "../game/itemNames";
import { humanFloorOf, minigameReviewPattern } from "../game/minigame";
import { looksLikePublicCode } from "../game/publicCode";
import type { ReportService } from "../game/report";
import type { ReplaySummary } from "../game/replay";
import type { AccountRepository, BanStore } from "../game/repository";
import type { GameConfig, MinigameLogEntry } from "../game/types";

export interface InspectDeps {
  accounts: AccountRepository;
  sessions: { lastSeenByAccount(): Map<string, number> };
  bans: Pick<BanStore, "isAccountBanned">;
  chat: Pick<ChatService, "recent" | "isMuted">;
  reports: Pick<ReportService, "listCases" | "filedBy" | "openCountFor">;
  abuse: Pick<AbuseService, "account">;
  replays: { list(accountId: string): ReplaySummary[] };
  activity: Pick<ActivityStore, "list" | "lastAt" | "lastAtByAccount" | "actionTimes">;
  guilds: { get(guildId: string): { id: string; name: string; tag: string; leaderId: string; members: Array<{ id: string; role: string }> } };
  config: GameConfig;
  clock: Clock;
}

/** One row of a search or of the recent list. */
export interface AccountRow {
  accountId: string;
  name: string;
  publicCode: string | null;
  playerLevel: number;
  kind: string | null;
  banned: boolean;
  lastSeen: number | null;
}

export type SignalLevel = "ok" | "watch" | "unusual" | "no-data";

export interface Signal {
  id: string;
  title: string;
  level: SignalLevel;
  /** What was measured, in a line. */
  value: string;
  /** What a person usually shows, and why this reads the way it does. */
  explain: string;
  /** The numbers behind `value`, for the panel's detail rows. */
  data?: Record<string, unknown>;
}

const HOUR = 3_600_000;
const SEARCH_LIMIT = 50;
/** Gaps longer than this are a break, not the rhythm of play. */
const ACTION_GAP_MAX_MS = 120_000;

/**
 * Bot-signal thresholds. Named here so the panel's explanation and the
 * judgement cannot drift apart; every one is a guess to be tuned on real
 * players.
 */
export const SIGNAL_THRESHOLDS = {
  /** PvE battles in one rolling hour. Energy alone limits a person to far fewer on manual play. */
  battlesPerHourWatch: 30,
  battlesPerHourUnusual: 60,
  /** Hours of the last 24 with at least one battle. A person sleeps. */
  activeHoursWatch: 16,
  activeHoursUnusual: 21,
  /** Battle actions needed before the rhythm says anything. */
  minActionSamples: 30,
  /** Spread of the time between actions (standard deviation / mean). People are uneven. */
  actionCvWatch: 0.3,
  actionCvUnusual: 0.15,
  /** The quickest a person turns a result into the next press, in ms. */
  actionMinHumanMs: 250,
} as const;

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function meanSd(xs: number[]): { mean: number; sd: number } {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
  return { mean, sd };
}

const worst = (a: SignalLevel, b: SignalLevel): SignalLevel => {
  const order: SignalLevel[] = ["no-data", "ok", "watch", "unusual"];
  return order.indexOf(a) >= order.indexOf(b) ? a : b;
};

/** The battles-per-hour signal from an account's battle entries (newest first or not - order is not assumed). */
export function battleRateSignal(battles: Array<Pick<ActivityEntry, "at">>, now: number): Signal {
  const day = battles.map((b) => b.at).filter((t) => t > now - 24 * HOUR && t <= now).sort((a, b) => a - b);
  const lastHour = day.filter((t) => t > now - HOUR).length;
  let peak = 0;
  for (let i = 0, j = 0; j < day.length; j++) {
    while (day[j]! - day[i]! >= HOUR) i++;
    peak = Math.max(peak, j - i + 1);
  }
  const hours = new Set(day.map((t) => Math.floor((now - t) / HOUR))).size;
  const T = SIGNAL_THRESHOLDS;
  let level: SignalLevel = day.length === 0 ? "no-data" : "ok";
  if (peak >= T.battlesPerHourWatch || hours >= T.activeHoursWatch) level = "watch";
  if (peak >= T.battlesPerHourUnusual || hours >= T.activeHoursUnusual) level = "unusual";
  return {
    id: "battle-rate",
    title: "Battles per hour",
    level,
    value: `${lastHour} in the last hour, peak ${peak} in one hour, ${day.length} in 24 h, active in ${hours} of the last 24 hours`,
    explain:
      `Counts every PvE fight the server settled (manual, auto, quick play). Energy limits a person; ` +
      `${T.battlesPerHourWatch}+ in one hour is a lot, ${T.battlesPerHourUnusual}+ is more than energy normally allows without refills. ` +
      `Playing in ${T.activeHoursUnusual}+ of 24 hours means nobody slept. Check the activity list for which kind they were.`,
    data: { lastHour, peakPerHour: peak, last24h: day.length, activeHours: hours },
  };
}

/** The rhythm of battle actions: how even the time between presses is. */
export function actionRhythmSignal(times: number[]): Signal {
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const g = times[i]! - times[i - 1]!;
    if (g > 0 && g <= ACTION_GAP_MAX_MS) gaps.push(g);
  }
  const T = SIGNAL_THRESHOLDS;
  if (gaps.length < T.minActionSamples) {
    return {
      id: "action-rhythm",
      title: "Time between battle actions",
      level: "no-data",
      value: `${gaps.length} intervals measured (needs ${T.minActionSamples})`,
      explain:
        "Kept in the server's memory only since its last restart, from manual battle actions and PvP turns (auto play is not counted). Too few to say anything yet.",
      data: { samples: gaps.length },
    };
  }
  const { mean, sd } = meanSd(gaps);
  const cv = sd / mean;
  const min = Math.min(...gaps);
  const fast = gaps.filter((g) => g < T.actionMinHumanMs).length;
  let level: SignalLevel = "ok";
  if (cv < T.actionCvWatch || fast > 0) level = "watch";
  if (cv < T.actionCvUnusual || fast >= 3) level = "unusual";
  return {
    id: "action-rhythm",
    title: "Time between battle actions",
    level,
    value: `${gaps.length} intervals, median ${Math.round(median(gaps)!)} ms, mean ${Math.round(mean)} ms, spread ${cv.toFixed(2)}, fastest ${min} ms`,
    explain:
      `A person's presses are uneven: they read the board, think, get distracted - a spread (standard deviation / mean) above ${T.actionCvWatch} is normal. ` +
      `Under ${T.actionCvUnusual} the presses come like a clock. Under ${T.actionMinHumanMs} ms from one answer to the next press nobody reads the result. ` +
      `${fast} interval(s) were under that. Breaks longer than ${ACTION_GAP_MAX_MS / 1000} s are left out.`,
    data: { samples: gaps.length, medianMs: median(gaps), meanMs: Math.round(mean), cv: Math.round(cv * 1000) / 1000, minMs: min, underHumanMin: fast },
  };
}

/** Arena minigame answer times against each kind's human floor. */
export function minigameSignal(log: readonly MinigameLogEntry[], review: { firstAt: number; lastAt: number; count: number } | undefined, config: GameConfig): Signal {
  const cfg = config.pvp.minigame;
  if (log.length === 0 && !review) {
    return {
      id: "minigame",
      title: "Arena minigame reaction times",
      level: "no-data",
      value: "no minigames played",
      explain: "The Arena's minigames grade every answer against the fastest time a person makes at that kind (the human floor).",
    };
  }
  const kinds = [...new Set(log.map((e) => e.kind))];
  const perKind = kinds.map((kind) => {
    const of = log.filter((e) => e.kind === kind);
    const times = of.map((e) => e.ms).filter((ms): ms is number => typeof ms === "number" && ms > 0);
    return {
      kind,
      played: of.length,
      passed: of.filter((e) => e.passed).length,
      floorMs: humanFloorOf(kind, cfg),
      underFloor: of.filter((e) => e.reason === "inhuman").length,
      medianMs: median(times),
      fastestMs: times.length ? Math.min(...times) : null,
    };
  });
  const pattern = minigameReviewPattern(log, cfg);
  const under = perKind.reduce((s, k) => s + k.underFloor, 0);
  let level: SignalLevel = "ok";
  if (under > 0) level = "watch";
  if (pattern || review) level = "unusual";
  return {
    id: "minigame",
    title: "Arena minigame reaction times",
    level,
    value:
      perKind.map((k) => `${k.kind}: median ${k.medianMs ?? "-"} ms, fastest ${k.fastestMs ?? "-"} ms, floor ${k.floorMs} ms, ${k.underFloor} under`).join("; ") +
      (review ? ` - marked for review ${review.count}x` : ""),
    explain:
      `Each kind has a human floor; an answer under it counts as no pass. One fast answer is luck - ${cfg.review.minUnderFloor} under the floor among the last ${cfg.review.window}, ` +
      `or ${cfg.review.steady.minSamples}+ answers so even (spread under ${cfg.review.steady.maxCv}) that no hand makes them, is the pattern the server marks for review. ` +
      (pattern ? `The newest answers show it now (${pattern.type}).` : "The newest answers do not show it."),
    data: { perKind, pattern, review: review ?? null, logged: log.length },
  };
}

export class AdminInspector {
  constructor(private readonly deps: InspectDeps) {}

  private lastSeen(accountId: string, sessions?: Map<string, number>): number | null {
    const s = (sessions ?? this.deps.sessions.lastSeenByAccount()).get(accountId);
    const a = this.deps.activity.lastAt(accountId);
    if (s === undefined && a === null) return null;
    return Math.max(s ?? 0, a ?? 0);
  }

  private row(a: { id: string; name: string; publicCode?: string | undefined; playerLevel: number; kind?: string | undefined }, seen: number | null): AccountRow {
    return {
      accountId: a.id,
      name: a.name,
      publicCode: a.publicCode ?? null,
      playerLevel: a.playerLevel,
      kind: a.kind ?? null,
      banned: this.deps.bans.isAccountBanned(a.id),
      lastSeen: seen,
    };
  }

  /**
   * Accounts matching `q`: the exact id, the public code, a name, or a name
   * or an id containing it. Exact hits
   * first; at most SEARCH_LIMIT rows.
   */
  search(q: string): AccountRow[] {
    const needle = q.trim();
    if (!needle) return [];
    const low = needle.toLowerCase();
    const code = looksLikePublicCode(needle) ? this.deps.accounts.findByPublicCode(needle)?.id : undefined;
    const sessions = this.deps.sessions.lastSeenByAccount();
    const hits = this.deps.accounts.project((a) => {
      let score = 0;
      if (a.id === needle) score = 100;
      else if (a.id === code) score = 90;
      else if (a.name.toLowerCase() === low) score = 70;
      else if (a.name.toLowerCase().includes(low)) score = 40;
      else if (needle.length >= 4 && a.id.toLowerCase().includes(low)) score = 30;
      return score ? { score, a: { id: a.id, name: a.name, publicCode: a.publicCode, playerLevel: a.playerLevel, kind: a.kind } } : null;
    });
    return hits
      .filter((h): h is NonNullable<typeof h> => h !== null)
      .sort((x, y) => y.score - x.score || x.a.name.localeCompare(y.a.name))
      .slice(0, SEARCH_LIMIT)
      .map((h) => this.row(h.a, this.lastSeen(h.a.id, sessions)));
  }

  /** The accounts seen most recently (a session used, or anything recorded in the activity log). */
  recent(limit: number): AccountRow[] {
    const seen = this.deps.sessions.lastSeenByAccount();
    for (const [id, at] of this.deps.activity.lastAtByAccount()) {
      if ((seen.get(id) ?? -1) < at) seen.set(id, at);
    }
    const out: AccountRow[] = [];
    for (const [id, at] of [...seen].sort((x, y) => y[1] - x[1])) {
      if (out.length >= limit) break;
      const a = this.deps.accounts.peek(id, (x) => ({ id: x.id, name: x.name, publicCode: x.publicCode, playerLevel: x.playerLevel, kind: x.kind }));
      if (a) out.push(this.row(a, at));
    }
    return out;
  }

  /** One account in full, or null. */
  profile(accountId: string) {
    const account = this.deps.accounts.get(accountId); // a clone: regenerate below changes nothing stored
    if (!account) return null;
    const { config } = this.deps;
    const now = this.deps.clock.now();
    regenerate(account, now, config);
    const gearById = new Map(account.gear.map((g) => [g.id, g]));
    let guild: { id: string; name: string; tag: string; role: string } | null = null;
    if (account.guildId) {
      try {
        const g = this.deps.guilds.get(account.guildId);
        guild = { id: g.id, name: g.name, tag: g.tag, role: g.leaderId === accountId ? "leader" : (g.members.find((m) => m.id === accountId)?.role ?? "member") };
      } catch {
        guild = { id: account.guildId, name: "(guild not found)", tag: "", role: "" };
      }
    }
    const heroes = account.heroes.map((h) => ({
      instanceId: h.instanceId,
      heroId: h.heroId,
      name: config.heroes[h.heroId]?.name ?? h.heroId,
      level: h.level,
      unlockedSpells: h.unlockedSpells,
      favorite: h.favorite === true,
      inTeam: account.activeTeam.includes(h.instanceId),
      gear: Object.entries(h.equipped ?? {}).flatMap(([slot, gearId]) => {
        const g = gearById.get(gearId as string);
        return g ? [{ slot, gearId: g.id, item: ITEM_NAMES[g.itemId] ?? g.itemId, rarity: g.rarity, level: g.level ?? 0 }] : [];
      }),
    }));
    return {
      accountId: account.id,
      name: account.name,
      publicCode: account.publicCode ?? null,
      kind: account.kind ?? null,
      playerLevel: account.playerLevel,
      playerXp: account.playerXp,
      avatarUrl: avatarUrlOf(account),
      banned: this.deps.bans.isAccountBanned(account.id),
      chatMuted: this.deps.chat.isMuted(account.id),
      nameForced: account.nameForced === true,
      refusedNames: account.refusedNames ?? [],
      nameSetAt: account.nameSetAt ?? null,
      createdAt: account.createdAt ?? null,
      lastSeen: this.lastSeen(account.id),
      guild,
      currencies: {
        gold: account.gold,
        energy: account.energy,
        energyCap: energyCap(account, config),
        scrolls: account.inventory.scrolls,
        premiumScrolls: account.inventory.premiumScrolls,
        arenaPoints: account.arenaPoints,
      },
      pvp: { rating: account.pvpRating, wins: account.pvpWins, losses: account.pvpLosses },
      progress: {
        tutorialDone: account.tutorialDone,
        towerFloor: account.towerFloor,
        dungeonWins: Object.values(account.dungeonWins).reduce((s, n) => s + n, 0),
        runCounter: account.runCounter,
      },
      team: { active: account.activeTeam, defense: account.defenseTeam },
      heroes,
      gearOwned: account.gear.length,
      openReports: this.deps.reports.openCountFor(account.id),
    };
  }

  /** Every chat message of the account still kept, every channel, newest first. */
  chat(accountId: string) {
    return this.deps.chat
      .recent(Number.MAX_SAFE_INTEGER)
      .filter((m) => m.accountId === accountId)
      .map((m) => ({ id: m.id, channel: m.channel, text: m.text, name: m.name, createdAt: m.createdAt }));
  }

  /** What the account did, every source merged, newest first. */
  activity(accountId: string, limit: number) {
    type Row = { at: number; kind: string; what: string; ok: boolean; detail: Record<string, unknown> };
    const rows: Row[] = [];
    for (const e of this.deps.activity.list(accountId)) rows.push({ at: e.at, kind: e.kind, what: e.what, ok: e.ok, detail: { ...(e.detail ?? {}), ...(e.status !== undefined ? { status: e.status } : {}) } });
    for (const r of this.deps.replays.list(accountId)) {
      if (r.kind !== "arena") continue; // manual ones are in the activity log already, with their location
      rows.push({ at: r.createdAt, kind: "battle", what: "PvP fight", ok: true, detail: { opponent: r.opponent, outcome: r.outcome, turns: r.turns } });
    }
    const account = this.deps.accounts.get(accountId);
    for (const s of account?.goldSpends ?? []) rows.push({ at: s.at, kind: "purchase", what: "Gold spent in the shop", ok: true, detail: { what: s.what, gold: s.gold } });
    for (const c of this.deps.reports.listCases({ all: true, targetId: accountId })) {
      rows.push({ at: c.lastAt, kind: "report-against", what: `Reported: ${c.categoryLabel}`, ok: !c.open, detail: { caseId: c.id, reporters: c.reporters, open: c.open } });
    }
    for (const f of this.deps.reports.filedBy(accountId)) {
      rows.push({ at: f.createdAt, kind: "report-by", what: `Reported ${f.targetName}: ${f.categoryLabel}`, ok: true, detail: { caseId: f.caseId, targetId: f.targetId, open: f.open } });
    }
    return rows.sort((a, b) => b.at - a.at).slice(0, limit);
  }

  /** The bot / abuse signals for one account. */
  signals(accountId: string) {
    const account = this.deps.accounts.get(accountId);
    if (!account) return null;
    const now = this.deps.clock.now();
    const battles = this.deps.activity.list(accountId).filter((e) => e.kind === "battle");
    const flags = this.deps.abuse.account(accountId);
    const shared: Signal = {
      id: "shared",
      title: "Shared address or device",
      level: flags.reasons.length ? "unusual" : flags.linked.length ? "watch" : "ok",
      value: flags.linked.length
        ? `${flags.linked.length} other account(s): ${flags.linked.map((l) => `${l.name ?? l.accountId} (${l.via.join(" + ")})`).join(", ")}`
        : "no other account seen on its address or device",
      explain:
        "Addresses and the browser's device id are kept only as keyed hashes, so the panel compares hashes, never addresses. One address is often a household, a school or a phone carrier; " +
        "one DEVICE is one browser. The server's own marks (the reasons below) are its patterns for alts: many accounts on one address, a signup burst, one-sided PvP, value moved between linked accounts.",
      data: { linked: flags.linked, reasons: flags.reasons.map((r) => ({ ...r, label: ABUSE_REASON_LABELS[r.reason] ?? r.reason })), reviewed: flags.reviewed },
    };
    const signals = [
      battleRateSignal(battles, now),
      actionRhythmSignal(this.deps.activity.actionTimes(accountId)),
      minigameSignal(account.minigameLog ?? [], account.minigameReview, this.deps.config),
      shared,
    ];
    return {
      accountId,
      overall: signals.reduce<SignalLevel>((w, s) => worst(w, s.level), "no-data"),
      signals,
      note: "Nothing here acts on the account. Every lever is a separate action, pressed by a person.",
    };
  }
}
