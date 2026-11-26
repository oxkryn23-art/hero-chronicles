/**
 * Deleting one account, on the player's own request or an operator's.
 *
 * TWO ENTRY POINTS, ONE PURGE. `pruneAccount` is the purge and nothing else:
 * it asks no questions, refuses nothing, and is what BOTH the abandoned-account
 * pruner (server/prune.ts) and `deleteAccount` below call. The pruner used to
 * do its own two-line version — drop the sessions, delete the row — which left
 * every other store's rows behind. Two paths that delete an account and only
 * one of them cleaning up is how a store gets forgotten.
 *
 * `deleteAccount` is the checks plus that purge. It REFUSES rather than tidies,
 * because an operation that quietly decides something on the player's behalf
 * on the way through is one nobody can audit afterwards.
 *
 * WHAT IS NOT PURGED, and why each one is deliberate:
 *
 *  - Chat messages. Anonymised, never deleted: a channel is a ring buffer that
 *    empties itself within the hour, and removing one side of a conversation
 *    leaves the other half unreadable for everyone else who was in it. See
 *    `ChatMessage.accountId` for what the anonymisation actually removes.
 *    Private messages (dm.ts) are the opposite case and ARE deleted: said to
 *    one person, with nobody left to answer them.
 *  - Reports naming this account. Kept whole — deletion is refused while a case
 *    is open, so an operator has already looked at anything still here, and the
 *    snapshot in `ReportSubject` is the evidence.
 *
 * The avatar FILE is not deleted here. This module owns no filesystem — the
 * caller unlinks it, exactly as `POST /admin/clear-avatar` already does, and
 * `PurgeResult.avatarFile` is what it needs to do that.
 */

import { kindOf } from "./accountKind";
import { RunError, type Account } from "./types";
import type { AccountRepository, BanStore, SessionStore } from "./repository";

/** Narrow slices, so every one of these is trivial to fake in a test. */
export interface PurgeDeps {
  accounts: AccountRepository;
  sessions: Pick<SessionStore, "dropByAccount">;
  /** The main idempotency store. Its keys are `${accountId}:...` — see `applyOnce`. */
  idempotency: { removeByPrefix(prefix: string): number };
  replays: { clear(accountId: string): number };
  notifications: { clear(accountId: string): number };
  chat: { anonymizeAuthor(accountId: string): number };
  /**
   * Private messages. Required, not optional: a purge wired without it would
   * leave every conversation of a deleted account in the snapshot, and
   * nothing would say so.
   */
  dm: { removeAccount(accountId: string): number };
  /**
   * The anti-abuse traces (hashed addresses, devices, PvP pairs). Required for
   * the same reason as `dm`: a purge without it would keep the account's
   * address hashes for the whole retention after it asked to be forgotten.
   */
  abuse: { forgetAccount(accountId: string): number };
  /**
   * The activity log the admin panel reads (activity.ts). Required for the
   * same reason as `abuse`: a purge without it would keep what the account
   * did, and the names it chose, for the whole retention.
   */
  activity: { forget(accountId: string): number };
  /**
   * The launch event's ladder (trial.ts): its row keeps the account's name
   * and points. Required for the same reason as `activity`.
   */
  trial: { forgetAccount(accountId: string): number };
  bans: Pick<BanStore, "unbanAccount" | "isAccountBanned">;
  /**
   * Holds a deleted account's chosen name for a while (releasedNames.ts).
   * Required for the same reason as `dm`: a purge without it
   * would free the name for anyone at once, and nothing would say so.
   */
  releasedNames: { hold(name: string): void };
  /**
   * Leaving a guild is NOT open-coded here. `GuildService.leaveForDeletion`
   * already passes a leader's guild to its highest-ranked member and disbands
   * an empty guild; a second implementation of that would be a second set of
   * rules to keep in step. (Not `leave`: a leader with members may not leave,
   * and that refusal must never block deleting an account.) Optional only because the pruner's own candidates can never
   * be in a guild (`isPruneCandidate` refuses one that is).
   */
  guilds?: { leaveForDeletion(req: { accountId: string }): { disbanded: boolean } };
}

export interface PurgeResult {
  accountId: string;
  /** Set when the account had an uploaded photo — the caller unlinks it. */
  avatarFile: string | null;
  guildLeft: boolean;
  guildDisbanded: boolean;
  friendsCleared: number;
  chatAnonymized: number;
  dmConversationsCleared: number;
  abuseRecordsCleared: number;
  activityCleared: number;
  trialCleared: number;
  replaysCleared: number;
  notificationsCleared: number;
  idempotencyCleared: number;
  sessionsDropped: number;
}

/**
 * Remove one account and everything scoped to it. No checks — see the header.
 *
 * ORDER MATTERS in one place: the guild has to be left, and the friend lists
 * unpicked, while the account still exists. `GuildService.leave` loads the
 * account and saves it, so calling it afterwards would throw UNKNOWN_ACCOUNT.
 */
export function pruneAccount(deps: PurgeDeps, accountId: string): PurgeResult {
  const account = deps.accounts.get(accountId);
  const result: PurgeResult = {
    accountId,
    avatarFile: account?.avatarFile ?? null,
    guildLeft: false,
    guildDisbanded: false,
    friendsCleared: 0,
    chatAnonymized: 0,
    dmConversationsCleared: 0,
    abuseRecordsCleared: 0,
    activityCleared: 0,
    trialCleared: 0,
    replaysCleared: 0,
    notificationsCleared: 0,
    idempotencyCleared: 0,
    sessionsDropped: 0,
  };
  if (!account) return result;

  if (account.guildId && deps.guilds) {
    const left = deps.guilds.leaveForDeletion({ accountId });
    result.guildLeft = true;
    result.guildDisbanded = left.disbanded;
  }

  // Friendship is stored on BOTH accounts, so the other half is a dangling id
  // unless it is taken out here. Requests count too — an unanswered one names
  // this account on somebody else's screen for ever otherwise.
  for (const other of deps.accounts.list()) {
    if (other.id === accountId) continue;
    const before =
      other.friends.length + other.friendRequestsIn.length + other.friendRequestsOut.length;
    other.friends = other.friends.filter((id) => id !== accountId);
    other.friendRequestsIn = other.friendRequestsIn.filter((r) => r.id !== accountId);
    other.friendRequestsOut = other.friendRequestsOut.filter((r) => r.id !== accountId);
    const after =
      other.friends.length + other.friendRequestsIn.length + other.friendRequestsOut.length;
    if (after !== before) {
      result.friendsCleared += before - after;
      deps.accounts.save(other);
    }
  }

  result.chatAnonymized = deps.chat.anonymizeAuthor(accountId);
  // Deleted, not anonymised - see DmStore.removeAccount.
  result.dmConversationsCleared = deps.dm.removeAccount(accountId);
  result.abuseRecordsCleared = deps.abuse.forgetAccount(accountId);
  result.activityCleared = deps.activity.forget(accountId);
  result.trialCleared = deps.trial.forgetAccount(accountId);
  result.replaysCleared = deps.replays.clear(accountId);
  result.notificationsCleared = deps.notifications.clear(accountId);
  // Every key made by `GameService.applyOnce` starts with the account id.
  // Left behind, a later account that happened to reuse this id would be handed
  // this one's cached results instead of doing the work.
  result.idempotencyCleared = deps.idempotency.removeByPrefix(`${accountId}:`);
  // An account-level ban row outlives the account it names and nothing else
  // would ever clear it. (Self-service deletion refuses while banned; the
  // pruner does not check, so this is the path that can actually hit one.)
  if (deps.bans.isAccountBanned(accountId)) deps.bans.unbanAccount(accountId);
  result.sessionsDropped = deps.sessions.dropByAccount(accountId);
  // Only a name the player chose: an unnamed account's placeholder is nobody's.
  if (account.nameSet && account.name.trim()) deps.releasedNames.hold(account.name);
  deps.accounts.delete(accountId);
  return result;
}

/** The extra things `deleteAccount` has to ask before it is allowed to purge. */
export interface DeleteDeps extends PurgeDeps {
  reports: { deletionBlockingCountFor(targetId: string): number };
  /** `undefined` when the live-PvP service is not wired (tests). */
  livePvp?: { hasOpenMatch(accountId: string): boolean; leaveQueue(accountId: string): unknown };
}

/**
 * The phrase the player has to type back.
 *
 * Their own display name, because it is the only thing they both know and
 * recognise as theirs — "DELETE" is too easy to type past. An account that has
 * never been named falls back to `publicCode`, which every account has (the
 * repository assigns one on create and backfills on load).
 */
export function deleteConfirmPhrase(account: Account): string {
  if (account.nameSet && account.name.trim()) return account.name.trim();
  if (account.publicCode) return account.publicCode;
  // Unreachable through the repository, which always assigns a code. Kept as a
  // real branch rather than a `!` so a hand-built account cannot make the
  // confirmation an empty string, which would match anything.
  throw new RunError("DELETE_NO_PHRASE", "this account has no name and no public code");
}

/**
 * Delete an account on request. Irreversible, on purpose: a grace period means
 * holding exactly the data the request is asking to remove, and every surface
 * that forgets to hide a "pending deletion" account is a leak after the fact.
 *
 * `confirm` is required for the player's own path and skipped for the
 * operator's — the admin router is secret-gated and audited, and an operator
 * acting on a support request does not know the phrase.
 */
export function deleteAccount(
  deps: DeleteDeps,
  params: { accountId: string; confirm?: string; requirePhrase: boolean },
): PurgeResult {
  const account = deps.accounts.get(params.accountId);
  if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${params.accountId}`);

  // Bots are seeded content and `demo`/`dev` are server plumbing, not people.
  // This is not defensive habit: the session middleware falls back to the DEMO
  // account whenever no `x-session` header is present, so an unauthenticated
  // POST to the player's own delete route lands on it. Asked via `kindOf`, not
  // by sniffing the id — see accountKind.ts for the bug that convention
  // replaces.
  if (kindOf(account) !== "player") {
    throw new RunError("DELETE_NOT_A_PLAYER", `${account.id} is not a player account`);
  }

  if (params.requirePhrase) {
    const expected = deleteConfirmPhrase(account);
    if ((params.confirm ?? "").trim() !== expected) {
      throw new RunError("DELETE_CONFIRM_MISMATCH", `type "${expected}" to confirm`);
    }
  }

  // Banned. Deleting would shed an account-level ban and take the account the
  // evidence points at with it.
  if (deps.bans.isAccountBanned(account.id)) {
    throw new RunError("DELETE_BANNED", "this account is banned");
  }

  // An open case is somebody's report that nobody has looked at yet. The
  // abandoned-account pruner already refuses one for the same reason. Only a
  // case that counts as blocking does (deletionBlockingCountFor).
  if (deps.reports.deletionBlockingCountFor(account.id) > 0) {
    throw new RunError("DELETE_OPEN_REPORT", "a report about this account is still open");
  }

  // Somebody else is sitting in that match. Forfeiting on this player's behalf
  // would decide their opponent's result inside a deletion.
  if (deps.livePvp?.hasOpenMatch(account.id)) {
    throw new RunError("DELETE_LIVE_MATCH", "finish or forfeit your PvP match first");
  }
  // The QUEUE is not a refusal: nobody is waiting on a specific opponent yet,
  // so leaving it is cleanup, not a decision.
  deps.livePvp?.leaveQueue(account.id);

  return pruneAccount(deps, params.accountId);
}
