/**
 * What an account DID, for the admin routes (adminInspect.ts): its
 * fights, its purchases, the rewards it claimed, its renames and what the
 * operator did to it. Nothing in the game reads this back - it is a record for
 * a person looking at one account, the way the replays are a record for the
 * player.
 *
 * WHY A STORE OF ITS OWN. Before it, "what has this account been doing" had no
 * answer: the replays keep the last few manual and Arena fights only, an auto
 * run or a quick play leaves nothing behind, and a purchase is visible
 * only as the balance it changed. The admin audit is the operator's own
 * record and is read as a file, never over HTTP (src/server/audit.ts).
 *
 * WHAT IS KEPT, AND FOR HOW LONG. A capped list per account (newest last) of
 * small entries - a route's label and a few whitelisted fields of its request,
 * never a free text the player typed except a name they chose, never an
 * address. Entries older than `retentionMs` are dropped by `prune`; deleting
 * an account drops all of them (`forget`, a REQUIRED purge dependency).
 *
 * The times of a player's battle actions (`tick`) are kept in MEMORY only, for
 * the bot signals of the admin panel (src/server/adminInspect.ts): a restart
 * forgets them, which costs nothing - they only matter while somebody is
 * playing.
 */

import { TrackedStore, type Persistable } from "./repository";

export type ActivityKind = "battle" | "purchase" | "reward" | "name" | "moderation";

/** A value an entry may carry: a few scalars, never an object a client built. */
export type ActivityValue = string | number | boolean | null;

export interface ActivityEntry {
  at: number;
  kind: ActivityKind;
  /** What happened, in words ("Auto run", "Daily Shop buy"). */
  what: string;
  /** Whether the server accepted it. A refused purchase is worth seeing too. */
  ok: boolean;
  /** The HTTP status, when the entry was recorded from a request. */
  status?: number;
  detail?: Record<string, ActivityValue>;
  /** Dedupe key: an entry with a ref already on the account is not recorded again (a retried settle). */
  ref?: string;
}

export const ACTIVITY_DEFAULTS = {
  /**
   * Entries per account: about two days of a busy player's fights (~150 a
   * day). The store is written whole with the snapshot every few seconds while
   * it changes, so this is ~40 KB per such account - the replays keep ten
   * full battle logs each, several times that.
   */
  maxPerAccount: 300,
  /** Thirty days. */
  retentionMs: 30 * 24 * 60 * 60 * 1000,
  /** Battle-action times per account, in memory. */
  maxTicks: 300,
} as const;

/** The longest a detail string may be: a chosen name, an offer id. */
const MAX_DETAIL_STRING = 64;

/** Keep only scalars, cut long strings - whatever the caller handed in. */
export function cleanDetail(raw: Record<string, unknown> | undefined): Record<string, ActivityValue> | undefined {
  if (!raw) return undefined;
  const out: Record<string, ActivityValue> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === null || typeof v === "boolean") out[k] = v;
    else if (typeof v === "number") {
      if (Number.isFinite(v)) out[k] = v;
    } else if (typeof v === "string") out[k] = v.slice(0, MAX_DETAIL_STRING);
  }
  return Object.keys(out).length ? out : undefined;
}

export class ActivityStore extends TrackedStore implements Persistable {
  private byAccount = new Map<string, ActivityEntry[]>();
  /** In memory only - see the header. */
  private readonly ticks = new Map<string, number[]>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly opts: { maxPerAccount: number; retentionMs: number; maxTicks: number } = ACTIVITY_DEFAULTS,
    private readonly now: () => number = Date.now,
  ) {
    super();
  }

  /** `detail` may hold anything: only its scalars are kept (cleanDetail). */
  record(accountId: string, entry: Omit<ActivityEntry, "at" | "detail"> & { at?: number; detail?: Record<string, unknown> }): boolean {
    const list = this.byAccount.get(accountId) ?? [];
    if (entry.ref && list.some((e) => e.ref === entry.ref)) return false;
    const detail = cleanDetail(entry.detail);
    const clean: ActivityEntry = {
      at: entry.at ?? this.now(),
      kind: entry.kind,
      what: entry.what.slice(0, MAX_DETAIL_STRING),
      ok: entry.ok,
      ...(entry.status !== undefined ? { status: entry.status } : {}),
      ...(detail ? { detail } : {}),
      ...(entry.ref ? { ref: entry.ref.slice(0, 128) } : {}),
    };
    this.touch();
    list.push(clean);
    if (list.length > this.opts.maxPerAccount) list.splice(0, list.length - this.opts.maxPerAccount);
    this.byAccount.set(accountId, list);
    return true;
  }

  /** Newest first. */
  list(accountId: string, limit = this.opts.maxPerAccount): ActivityEntry[] {
    return [...(this.byAccount.get(accountId) ?? [])].reverse().slice(0, limit);
  }

  /** The newest entry's time, or null. */
  lastAt(accountId: string): number | null {
    return this.byAccount.get(accountId)?.at(-1)?.at ?? null;
  }

  /** The newest entry's time per account that has any. */
  lastAtByAccount(): Map<string, number> {
    const out = new Map<string, number>();
    for (const [id, list] of this.byAccount) {
      const last = list.at(-1);
      if (last) out.set(id, last.at);
    }
    return out;
  }

  /** One battle action of `accountId` happened at `at` (memory only). */
  tick(accountId: string, at: number = this.now()): void {
    const list = this.ticks.get(accountId) ?? [];
    list.push(at);
    if (list.length > this.opts.maxTicks) list.splice(0, list.length - this.opts.maxTicks);
    this.ticks.set(accountId, list);
  }

  /** The battle-action times kept for `accountId`, oldest first. */
  actionTimes(accountId: string): number[] {
    return [...(this.ticks.get(accountId) ?? [])];
  }

  /** Account deletion: drop everything about it. Returns how many entries. */
  forget(accountId: string): number {
    const n = this.byAccount.get(accountId)?.length ?? 0;
    this.ticks.delete(accountId);
    if (this.byAccount.delete(accountId)) this.touch();
    return n;
  }

  /** Drop entries past the retention. Runs on a timer, never inside a request. */
  prune(now: number = this.now()): number {
    const cutoff = now - this.opts.retentionMs;
    let dropped = 0;
    for (const [id, list] of this.byAccount) {
      const keep = list.filter((e) => e.at >= cutoff);
      if (keep.length === list.length) continue;
      dropped += list.length - keep.length;
      if (keep.length) this.byAccount.set(id, keep);
      else this.byAccount.delete(id);
    }
    if (dropped) this.touch();
    return dropped;
  }

  startPruning(everyMs = 3_600_000): void {
    this.stopPruning();
    this.timer = setInterval(() => this.prune(), everyMs);
    this.timer.unref?.();
  }

  stopPruning(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  serialize(): unknown {
    return { v: 1, accounts: Object.fromEntries(this.byAccount) };
  }

  hydrate(data: unknown): void {
    const d = (data ?? {}) as { accounts?: Record<string, ActivityEntry[]> };
    this.byAccount = new Map(
      Object.entries(d.accounts ?? {}).filter(([, list]) => Array.isArray(list)),
    );
    this.markClean();
  }
}
