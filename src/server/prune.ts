import type { Account } from "../game/types";
import type { AccountRepository, SessionStore } from "../game/repository";
import { pruneAccount, type PurgeDeps } from "../game/account-delete";

/**
 * How long an untouched account is kept before it is removed.
 *
 * 3 days. Too short risks deleting somebody who made an account, was
 * interrupted before their first run, and comes back "in a day or two"; 3 gives
 * a full extra day over that. Too long does not actually help against a flood —
 * containing one is the rate limiter's job (see server/rateLimiter.ts); this is
 * hygiene for the ordinary trickle of "tried it once, never came back".
 *
 * NOT related to SESSION_TTL_MS (30 days), which answers a different question:
 * how long a token with real account value behind it stays good. This one asks
 * how long a ZERO-value account is presumed abandoned.
 *
 * Lives here, not in GameConfig: it is a server-side operational knob, not a
 * balance number the web client has any reason to read.
 */
export const PRUNE_AGE_MS = 3 * 24 * 60 * 60 * 1000;

/** Default sweep interval. The 3-day threshold needs no finer granularity. */
export const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Is this account safe to delete?
 *
 * The bar is "created and then genuinely never touched". Every clause can only
 * ever SPARE an account — none of them can cause a deletion on its own — so the
 * failure mode of a wrong guess here is keeping junk, not losing a player.
 *
 * Three of them go beyond the literal four-field criterion, and each closes a
 * real reachable hole rather than being defensive habit:
 *
 *  - `guildId == null`. join() has no gate at all, so a completely untouched
 *    account CAN already be in a guild. Nothing anywhere cleans a dead id out
 *    of `memberIds`/`leaderId` — every read falls back to `?? id` and a war
 *    round silently skips a missing side — so deleting a member would leave
 *    that guild a permanently dangling row, an inflated memberCount and a
 *    wasted memberCap slot, for ever.
 *  - `heroes.length <= 4` and `gear.length === 0`. Summoning moves NONE of the
 *    four fields above (it only touches pity/heroes/summonCounter), so an
 *    account can have pulled real heroes and still look untouched. `pity` is no
 *    help — it resets to 0 on a legendary — but the starter count is fixed at
 *    4, so anything above it was earned. Gear is the same argument one step on.
 */
export function isPruneCandidate(
  a: Account,
  now: number,
  hasLiveSession: boolean,
  hasOpenReports = false,
): boolean {
  // Bots and infra are seeded content and server plumbing, not players. `kind`
  // exists precisely so this is not answered by sniffing the id's shape.
  if ((a.kind ?? "player") !== "player") return false;
  if (hasLiveSession) return false;
  // Somebody has reported this account and nobody has looked yet. Deleting it
  // is reachable: an account whose only act was uploading an offensive photo
  // never runs, never names itself, and ages into a candidate in three days --
  // taking the evidence with it before the operator ever sees the case.
  if (hasOpenReports) return false;
  if (a.runCounter !== 0) return false;
  if (a.playerXp !== 0) return false;
  if (a.nameSet) return false;
  if (a.guildId != null) return false;
  if (a.heroes.length > 4) return false;
  if ((a.gear ?? []).length > 0) return false;
  // `createdAt` is backfilled to NOW on hydrate, so a missing one reads as
  // brand new — a snapshot that predates the field must not mass-prune.
  if (now - (a.createdAt ?? now) < PRUNE_AGE_MS) return false;
  return true;
}

/**
 * Everything the shared purge needs, plus what the pruner itself asks.
 *
 * The purge is NOT re-implemented here. This used to drop the sessions and
 * delete the row and stop, which left every other store's rows behind — see
 * `game/account-delete.ts`'s header for why the two deletion paths have to be
 * one path. The candidates this sweep picks own almost nothing, so in practice
 * the extra work removes nothing; that is exactly the argument that let the
 * gap sit unnoticed, and is not a reason to keep two versions of it.
 */
export interface AccountPrunerDeps extends PurgeDeps {
  accounts: AccountRepository;
  sessions: SessionStore;
  clock: { now(): number };
  /**
   * REQUIRED, not optional, even though the pruner could technically run
   * without it. Optional, this dependency can be dropped from the real wiring
   * in world.ts and NOTHING notices: the clause below still exists, still has
   * its tests, and simply never fires in production. Verified — removing it
   * from world.ts left both `tsc` and all 20 prune tests green. Required, that
   * mistake is a compile error.
   */
  reports: { openCountFor(targetId: string): number };
}

/**
 * Deletes accounts that were created and never used.
 *
 * The `start`/`stop`/unref'd-timer shape follows SnapshotBackups. There is no
 * boot-time sweep (unlike a backup's boot copy): pruning is not a money path,
 * so the first periodic sweep within the interval is soon enough.
 */
export class AccountPruner {
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly deps: AccountPrunerDeps) {}

  /** Delete every candidate right now; returns the ids removed. */
  pruneNow(): string[] {
    const now = this.deps.clock.now();
    const removed: string[] = [];
    // `list()` clones every account. Real but bounded: this is a 6-hourly job,
    // not a per-request one. Not worth a lighter repository method for one
    // caller.
    for (const a of this.deps.accounts.list()) {
      const openReports = this.deps.reports.openCountFor(a.id) > 0;
      if (!isPruneCandidate(a, now, this.deps.sessions.hasLiveSession(a.id), openReports)) continue;
      // The SAME purge the on-request deletion runs — it drops the sessions
      // too (belt and braces: the candidate check already refused a live one,
      // but an expired token pointing at a deleted account is still garbage).
      pruneAccount(this.deps, a.id);
      removed.push(a.id);
    }
    return removed;
  }

  start(intervalMs = PRUNE_INTERVAL_MS): void {
    this.timer = setInterval(() => {
      const removed = this.pruneNow();
      if (removed.length) console.log(`[prune] removed ${removed.length} untouched account(s)`);
    }, intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
