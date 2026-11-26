/**
 * Player-to-player reporting.
 *
 * Deliberately minimal and NON-punitive: reporting an account does nothing to
 * that account. All it does is count DISTINCT reporters, and once a target
 * crosses `reports.flagThreshold` the operator is told about it (a line appended
 * to a review file — see `ReportSink`) so a human can look at it by hand. There
 * is no auto-ban, no auto-hide, no shadow anything. That is the whole design:
 * the designer asked for "when someone has a lot of reports, write it somewhere
 * and I'll look at it manually".
 *
 * Guards:
 *  - you can never report yourself (`REPORT_SELF`)
 *  - one report per (reporter, target) EVER counts — a second is rejected
 *    (`REPORT_DUPLICATE`), so one griefer can't inflate a count on their own
 *  - a reporter is capped per rolling day (`REPORT_RATE_LIMITED`)
 *  - banned accounts can't report at all
 *
 * In-memory + `Persistable`, like every other store here.
 */

import type { Clock } from "./clock";
import { TrackedStore } from "./repository";
import type { AccountRepository, BanStore, Persistable } from "./repository";
import { RunError, type GameConfig } from "./types";

/** A reporter at or above this player level can hold a target's self-deletion (deletionBlockingCountFor). */
export const ESTABLISHED_REPORTER_LEVEL = 10;

/**
 * What a player can report.
 *
 * One per surface where a player writes content another player can see, plus
 * cheating. Those surfaces were enumerated rather than guessed, and there are
 * exactly four: `Account.name`, the uploaded avatar file, `Guild.name` + `tag`,
 * and chat messages. A guild has no description field, and there are no
 * direct messages — so this list is complete for
 * the game as it stands. A new one belongs here the day a new such surface does.
 *
 * There is deliberately NO "other". It becomes the default choice — it is the
 * one option that is never wrong — and the queue fills with items that cannot
 * be triaged, because nothing tells the operator what they are looking at.
 *
 * Ids are PERSISTED (in the snapshot, and in flagged-accounts.log). Renaming
 * one orphans every report already filed under it; add and deprecate instead.
 */
export const REPORT_CATEGORIES = [
  "inappropriate-profile",
  "chat-abuse",
  "inappropriate-name",
  "inappropriate-guild",
  "cheating",
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

/** Human labels, used by the client and by the review-file line. */
export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  // Says "picture" even though the id says "profile": the id predates the
  // split, and a player's NAME is now its own category. Not renamed -- see
  // above.
  "inappropriate-profile": "Inappropriate profile picture",
  "chat-abuse": "Abusive or offensive chat",
  "inappropriate-name": "Inappropriate player name",
  "inappropriate-guild": "Inappropriate guild name or tag",
  cheating: "Cheating or exploiting",
};

/**
 * WHAT is being reported, when it is a specific thing rather than the account.
 *
 * The message text is COPIED here at submit time, not referenced. ChatStore is a
 * ring buffer of `config.chat.max` (80) messages PER CHANNEL, and the admin's
 * own `GET /api/admin/chat` reads that same buffer — so on any active channel
 * the message is evicted long before anyone reviews the report, and a stored id
 * alone would resolve to nothing. A copy is what makes the report reviewable at
 * all.
 *
 * The copy is for JUDGING, not for deleting. By review time `chat.remove(id)`
 * usually returns null because the buffer already dropped it — which is fine:
 * it is gone from every player's view too. What the operator still needs to
 * decide is whether the AUTHOR should be muted or banned, and that needs the
 * words.
 */
export interface ReportSubject {
  kind: "chat";
  messageId: string;
  channel: string;
  /** Snapshot of the message as it was reported. */
  text: string;
  authoredAt: number;
}

export interface ReportRecord {
  id: string;
  reporterId: string;
  targetId: string;
  category: ReportCategory;
  createdAt: number;
  /** Present when the report is about one specific thing (a chat message). */
  subject?: ReportSubject;
}

/**
 * One thing the operator has to decide about: a (target, category) pair.
 *
 * NOT one case per account. "Their avatar is fine" and "they are abusive in
 * chat" are two different judgements, and folding them together means clearing
 * both with one keystroke — the one you did not actually look at is the one
 * that mattered.
 *
 * OPEN and RESOLVED are DERIVED, not stored as a flag: a case is open when it
 * holds a report newer than its last resolution. So a resolved case reopens by
 * itself the moment the same person does the same thing again, which the old
 * `flaggedOnce` set made impossible — it flagged an account once per lifetime,
 * so a repeat offender was announced exactly never.
 */
export interface ReportResolution {
  at: number;
  /** WHICH CREDENTIAL resolved it — the same caveat as the audit log's actor. */
  by: string;
  note: string;
  /** Distinct reporters at the moment it was resolved. */
  reporters: number;
}

export interface ReportCase {
  id: string;
  targetId: string;
  category: ReportCategory;
  /** Set when this case was announced to the operator; cleared on resolve. */
  flaggedAt?: number;
  /** Newest last. Kept so a case reopened three times still reads as a story. */
  resolutions: ReportResolution[];
}

/** A case as the operator reads it, with the derived state filled in. */
export interface CaseView {
  id: string;
  targetId: string;
  targetName: string;
  category: ReportCategory;
  categoryLabel: string;
  open: boolean;
  /** Distinct reporters SINCE the last resolution (i.e. what is outstanding). */
  reporters: number;
  firstAt: number;
  lastAt: number;
  /** Evidence attached to the outstanding reports (chat snapshots). */
  subjects: ReportSubject[];
  resolutions: ReportResolution[];
}

/** A target that has crossed the flag threshold, as handed to the operator. */
export interface FlaggedAccount {
  accountId: string;
  name: string;
  /** Number of DISTINCT reporters (not raw report count — they're equal here). */
  reporters: number;
  byCategory: Record<string, number>;
  firstAt: number;
  lastAt: number;
}

/**
 * Where a newly-flagged account gets written so the operator sees it. Kept as
 * an interface so the domain stays I/O-free and testable: the server passes a
 * file-appending implementation, tests pass a spy.
 */
export interface ReportSink {
  flagged(entry: FlaggedAccount): void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How many DIFFERENT people filed these reports.
 *
 * Not `reports.length`. Those were the same number only because one reporter
 * could file exactly one report per target, ever — the moment that rule went
 * per-category, a single person could contribute several rows. Counting rows
 * would let one person reach the flag threshold on their own, which is the one
 * thing the threshold exists to prevent.
 */
export function distinctReporters(reports: ReportRecord[]): number {
  return new Set(reports.map((r) => r.reporterId)).size;
}

/** How long a RESOLVED case keeps its individual report rows. */
export const RESOLVED_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export class ReportStore extends TrackedStore implements Persistable {
  private reports: ReportRecord[] = [];
  /** `${reporterId}->${targetId}` for every pair already counted. */
  private pairs = new Set<string>();
  private cases = new Map<string, ReportCase>();
  private seq = 0;
  private caseSeq = 0;

  constructor(private readonly max: number) {
    super();
  }

  static caseKey(targetId: string, category: string): string {
    return `${targetId}::${category}`;
  }

  /**
   * What counts as "already reported by this person".
   *
   * Used to be one pair per (reporter, target) FOREVER, which was right while
   * there was one category and the only thing you could report was an account.
   * With five categories it is wrong in two directions at once: somebody who
   * flagged a bad avatar could never afterwards report the same person for what
   * they said in chat, and somebody who said something vile twice a week apart
   * could only be reported for the first one.
   *
   * So: per CATEGORY, and for chat per MESSAGE. Reporting the same message
   * twice is still refused; reporting two different messages is not.
   *
   * Note what this does NOT weaken. The flag threshold counts DISTINCT
   * REPORTERS per case, so one person filing five reports across five
   * categories still counts once in each — they cannot manufacture a flag
   * alone. `maxPerReporterPerDay` bounds the rest.
   */
  static pairKey(reporterId: string, targetId: string, category: string, subject?: ReportSubject): string {
    if (subject) return `${reporterId}->msg:${subject.messageId}`;
    return `${reporterId}->${targetId}:${category}`;
  }

  has(reporterId: string, targetId: string, category: string, subject?: ReportSubject): boolean {
    if (this.pairs.has(ReportStore.pairKey(reporterId, targetId, category, subject))) return true;
    // Pairs written before categories existed carry no ":category" suffix, and
    // the only category then was inappropriate-profile. Honoured so the upgrade
    // does not hand everyone a fresh report against someone they already
    // flagged.
    if (category === "inappropriate-profile" && !subject) {
      return this.pairs.has(`${reporterId}->${targetId}`);
    }
    return false;
  }

  add(
    reporterId: string,
    targetId: string,
    category: ReportCategory,
    now: number,
    subject?: ReportSubject,
  ): ReportRecord {
    this.touch();
    const rec: ReportRecord = { id: `r-${this.seq++}`, reporterId, targetId, category, createdAt: now, ...(subject ? { subject } : {}) };
    this.reports.push(rec);
    this.pairs.add(ReportStore.pairKey(reporterId, targetId, category, subject));
    // Opening the case is what puts it in the operator's queue.
    const key = ReportStore.caseKey(targetId, category);
    if (!this.cases.has(key)) {
      this.cases.set(key, { id: `rc-${this.caseSeq++}`, targetId, category, resolutions: [] });
    }
    this.evict(now);
    return rec;
  }

  /**
   * Keep the store bounded WITHOUT ever dropping a report that is still
   * outstanding.
   *
   * The old rule was "oldest first, always", justified by the review file being
   * the durable record. That was true when the file was the only thing there
   * was — it is not true now that this store IS the queue: evicting an open
   * case's rows would silently lower its reporter count, and evicting all of
   * them would make the case vanish mid-triage.
   *
   * So two rules, in order:
   *  - a resolved case's rows go once they are older than RESOLVED_RETENTION_MS
   *    (the case row itself, which is what "what happened to it" needs, is kept
   *    for ever — it is a few hundred bytes)
   *  - only then, if still over the cap, the oldest RESOLVED rows go
   *
   * An outstanding report is never dropped. If everything is outstanding the
   * store grows past `max`, which is the right failure: a queue that quietly
   * throws away its own backlog is worse than one that gets big.
   */
  private evict(now: number): void {
    const resolvedAt = new Map<string, number>();
    for (const [key, c] of this.cases) {
      const last = c.resolutions[c.resolutions.length - 1];
      if (last) resolvedAt.set(key, last.at);
    }
    const isOutstanding = (r: ReportRecord) => {
      const at = resolvedAt.get(ReportStore.caseKey(r.targetId, r.category));
      return at === undefined || r.createdAt > at;
    };

    this.reports = this.reports.filter(
      (r) => isOutstanding(r) || now - r.createdAt < RESOLVED_RETENTION_MS,
    );
    if (this.reports.length <= this.max) return;

    let over = this.reports.length - this.max;
    const keep: ReportRecord[] = [];
    for (const r of this.reports) {
      if (over > 0 && !isOutstanding(r)) {
        over -= 1;
        continue;
      }
      keep.push(r);
    }
    this.reports = keep;
  }

  /** Every report filed against a target. */
  forTarget(targetId: string): ReportRecord[] {
    return this.reports.filter((r) => r.targetId === targetId);
  }

  /** How many reports this account filed since `since` (rolling-window rate limit). */
  countBy(reporterId: string, since: number): number {
    return this.reports.filter((r) => r.reporterId === reporterId && r.createdAt >= since).length;
  }

  getCaseFor(targetId: string, category: string): ReportCase | undefined {
    return this.cases.get(ReportStore.caseKey(targetId, category));
  }

  /** Every report on this case, resolved spells included. */
  forCase(c: ReportCase): ReportRecord[] {
    return this.reports.filter((r) => r.targetId === c.targetId && r.category === c.category);
  }

  getCase(id: string): ReportCase | undefined {
    for (const c of this.cases.values()) if (c.id === id) return c;
    return undefined;
  }

  allCases(): ReportCase[] {
    return [...this.cases.values()];
  }

  /** Reports on this case filed AFTER its last resolution — i.e. outstanding. */
  outstanding(c: ReportCase): ReportRecord[] {
    const since = c.resolutions[c.resolutions.length - 1]?.at ?? -Infinity;
    return this.reports.filter(
      (r) => r.targetId === c.targetId && r.category === c.category && r.createdAt > since,
    );
  }

  /**
   * Announce this case once per open spell. Resolving clears the mark, so the
   * same case crossing the threshold again after a resolution IS announced
   * again — the repeat offender the old per-account, once-ever set missed.
   */
  markFlagged(c: ReportCase, now: number): boolean {
    if (c.flaggedAt !== undefined) return false;
    this.touch();
    c.flaggedAt = now;
    return true;
  }

  resolve(c: ReportCase, resolution: ReportResolution): void {
    this.touch();
    c.resolutions.push(resolution);
    delete c.flaggedAt;
    this.evict(resolution.at);
  }

  serialize(): unknown {
    return {
      seq: this.seq,
      caseSeq: this.caseSeq,
      reports: this.reports,
      pairs: [...this.pairs],
      cases: [...this.cases.values()],
    };
  }
  hydrate(data: unknown): void {
    this.touch();
    const d =
      (data as
        | {
            seq?: number;
            caseSeq?: number;
            reports?: ReportRecord[];
            pairs?: string[];
            cases?: ReportCase[];
            flaggedOnce?: string[];
          }
        | undefined) ?? {};
    this.seq = d.seq ?? 0;
    this.reports = d.reports ?? [];
    this.pairs = new Set(d.pairs ?? []);
    this.cases = new Map();
    for (const c of d.cases ?? []) this.cases.set(ReportStore.caseKey(c.targetId, c.category), c);
    this.caseSeq = d.caseSeq ?? this.cases.size;
    // A snapshot written before cases existed has reports but no cases. Rebuild
    // them from the reports so an upgrade does not lose the backlog — that
    // backlog is exactly the thing the queue was built to work through.
    if (!d.cases) {
      for (const r of this.reports) {
        const key = ReportStore.caseKey(r.targetId, r.category);
        if (!this.cases.has(key)) {
          this.cases.set(key, { id: `rc-${this.caseSeq++}`, targetId: r.targetId, category: r.category, resolutions: [] });
        }
      }
    }
  }
}

export interface ReportServiceDeps {
  accounts: AccountRepository;
  bans: BanStore;
  store: ReportStore;
  clock: Clock;
  config: GameConfig;
  /** Optional — without it a crossed threshold is simply not written anywhere. */
  sink?: ReportSink;
}

export class ReportService {
  constructor(private readonly deps: ReportServiceDeps) {}

  /**
   * File a report against ANOTHER account. Returns the resulting distinct-reporter
   * count for that target and whether this report is what crossed the threshold.
   */
  submit(input: {
    reporterId: string;
    targetId: string;
    category: string;
    /** Set when reporting one specific chat message rather than the account. */
    subject?: ReportSubject;
  }): {
    reports: number;
    flagged: boolean;
  } {
    const { accounts, bans, store, clock, config } = this.deps;
    const { reporterId, targetId } = input;

    if (reporterId === targetId) throw new RunError("REPORT_SELF", "you can't report yourself");
    if (!REPORT_CATEGORIES.includes(input.category as ReportCategory)) {
      throw new RunError("REPORT_UNKNOWN_CATEGORY", `unknown report category ${input.category}`);
    }
    const category = input.category as ReportCategory;

    const reporter = accounts.get(reporterId);
    if (!reporter) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${reporterId}`);
    const target = accounts.get(targetId);
    if (!target) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${targetId}`);
    if (bans.isAccountBanned(reporterId)) throw new RunError("BANNED", "your account is banned");

    if (store.has(reporterId, targetId, category, input.subject)) {
      throw new RunError(
        "REPORT_DUPLICATE",
        input.subject ? "you already reported this message" : "you already reported this player",
      );
    }

    const now = clock.now();
    if (store.countBy(reporterId, now - DAY_MS) >= config.reports.maxPerReporterPerDay) {
      throw new RunError("REPORT_RATE_LIMITED", "you've filed too many reports today");
    }

    store.add(reporterId, targetId, category, now, input.subject);

    // The threshold is per CASE, not per account: three people objecting to a
    // name and three to chat are two separate things to look at, and summing
    // them would announce a case nobody actually reached the bar on.
    const kase = store.getCaseFor(targetId, category)!;
    const outstanding = store.outstanding(kase);
    const reports = distinctReporters(outstanding);
    let flagged = false;
    if (reports >= config.reports.flagThreshold && store.markFlagged(kase, now)) {
      flagged = true;
      this.deps.sink?.flagged({
        accountId: targetId,
        name: target.name,
        reporters: reports,
        byCategory: { [category]: outstanding.length },
        firstAt: Math.min(...outstanding.map((r) => r.createdAt)),
        lastAt: Math.max(...outstanding.map((r) => r.createdAt)),
      });
    }
    return { reports, flagged };
  }

  /** One case, as the operator reads it. */
  private view(c: ReportCase): CaseView {
    const { store, accounts } = this.deps;
    const outstanding = store.outstanding(c);
    const all = outstanding.length ? outstanding : store.forCase(c);
    return {
      id: c.id,
      targetId: c.targetId,
      targetName: accounts.get(c.targetId)?.name ?? "(deleted)",
      category: c.category,
      categoryLabel: REPORT_CATEGORY_LABELS[c.category],
      open: outstanding.length > 0,
      reporters: distinctReporters(outstanding),
      firstAt: all.length ? Math.min(...all.map((r) => r.createdAt)) : 0,
      lastAt: all.length ? Math.max(...all.map((r) => r.createdAt)) : 0,
      // One PIECE of evidence per message, however many people reported it.
      // Three reports of the same line are three reporters, not three things
      // to read — and the operator would otherwise get the same quote and the
      // same "delete message" command printed three times.
      subjects: [
        ...new Map(
          outstanding.flatMap((r) => (r.subject ? [[r.subject.messageId, r.subject] as const] : [])),
        ).values(),
      ],
      resolutions: c.resolutions,
    };
  }

  /**
   * The queue. Open cases only unless `all`, most-reported first with the
   * oldest breaking ties — the order you triage in, since a case three people
   * hit is more urgent than one that has sat around.
   */
  listCases(opts: { all?: boolean; targetId?: string; sort?: "reporters" | "age" } = {}): CaseView[] {
    const views = this.deps.store
      .allCases()
      .map((c) => this.view(c))
      .filter((v) => (opts.all ? true : v.open))
      .filter((v) => (opts.targetId ? v.targetId === opts.targetId : true));
    if (opts.sort === "age") return views.sort((a, b) => a.firstAt - b.firstAt);
    return views.sort((a, b) => b.reporters - a.reporters || a.firstAt - b.firstAt);
  }

  getCase(id: string): CaseView | undefined {
    const c = this.deps.store.getCase(id);
    return c ? this.view(c) : undefined;
  }

  /**
   * Every report this account FILED (still kept), newest first - the other
   * half of an account's report history in the admin panel: someone who
   * reports everybody is a pattern too.
   */
  filedBy(reporterId: string): Array<{ caseId: string; targetId: string; targetName: string; category: ReportCategory; categoryLabel: string; createdAt: number; open: boolean }> {
    const out: Array<{ caseId: string; targetId: string; targetName: string; category: ReportCategory; categoryLabel: string; createdAt: number; open: boolean }> = [];
    for (const c of this.deps.store.allCases()) {
      const mine = this.deps.store.forCase(c).filter((r) => r.reporterId === reporterId);
      if (mine.length === 0) continue;
      const view = this.view(c);
      for (const r of mine) {
        out.push({ caseId: c.id, targetId: c.targetId, targetName: view.targetName, category: c.category, categoryLabel: view.categoryLabel, createdAt: r.createdAt, open: view.open });
      }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  /** How many open cases this account currently has against it. */
  openCountFor(targetId: string): number {
    return this.listCases({ targetId }).length;
  }

  /**
   * Open cases against this account that hold its deletion: those with an
   * outstanding report from an ESTABLISHED reporter (player level >=
   * ESTABLISHED_REPORTER_LEVEL).
   *
   * Any account can report, a fresh guest included, and every report still goes
   * into the queue. But a report used to be enough to stop the target deleting
   * their account until the operator got to it - three throwaway guests could
   * do that to anyone, again and again. An account that has
   * played its way to a level costs time to make, so only those reporters keep
   * the account (and the evidence) around.
   */
  deletionBlockingCountFor(targetId: string): number {
    return this.deps.store
      .allCases()
      .filter((c) => c.targetId === targetId && this.view(c).open)
      .filter((c) =>
        this.deps.store.outstanding(c).some((r) => (this.deps.accounts.get(r.reporterId)?.playerLevel ?? 0) >= ESTABLISHED_REPORTER_LEVEL),
      ).length;
  }

  /** How many open cases there are in total (the "you have mail" number). */
  openCount(): number {
    return this.listCases().length;
  }

  /**
   * Mark a case dealt with. The note is REQUIRED: a resolution with no reason
   * is indistinguishable from someone clearing the queue without reading it,
   * and this record is what the operator reads back in six months.
   *
   * Deliberately does NOT act on the target. Banning, muting and clearing an
   * avatar stay separate commands — the same split `rmchat` already makes when
   * it prints the `chatban` line instead of running it.
   */
  resolve(input: { caseId: string; by: string; note: string }): CaseView {
    const c = this.deps.store.getCase(input.caseId);
    if (!c) throw new RunError("UNKNOWN_REPORT_CASE", `unknown report case ${input.caseId}`);
    const note = input.note.trim();
    if (!note) throw new RunError("REPORT_NOTE_REQUIRED", "a resolution needs a note saying why");
    const outstanding = this.deps.store.outstanding(c);
    this.deps.store.resolve(c, {
      at: this.deps.clock.now(),
      by: input.by,
      note,
      reporters: distinctReporters(outstanding),
    });
    return this.view(c);
  }
}
