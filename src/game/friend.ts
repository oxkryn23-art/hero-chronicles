/**
 * Friends — a request → accept/decline list. Friendship is symmetric and stored
 * as plain id arrays on each account (`friends`, `friendRequestsIn`,
 * `friendRequestsOut`). Every op loads BOTH sides, mutates, and saves both
 * (in-memory is atomic; a DB impl would use one transaction). Sending a request
 * to someone who already requested you auto-accepts (the natural mutual case).
 *
 * Requests can target an account by id or by display name (the web "add friend"
 * box) — names are unique among the seeded accounts.
 */

import { avatarUrlOf } from "./avatar";
import type { Clock } from "./clock";
import type { NotificationStore } from "./notify";
import { presenceOf, type Presence, type PresenceReader } from "./presence";
import type { AccountRepository } from "./repository";
import { RunError, type Account, type FriendRequest, type GameConfig } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface FriendServiceDeps {
  accounts: AccountRepository;
  clock: Clock;
  config: GameConfig;
  /**
   * The bell. REQUIRED, not optional: a friend request used to reach the
   * player only if they happened to open the Friends screen, which is the
   * defect this closes — and a service built without a bell would close it
   * silently for whoever built it that way.
   */
  notify: NotificationStore;
  /**
   * Who is online and when they were last seen: the session store
   * (presence.ts). REQUIRED: the friend list used to make this up from a hash
   * of the id, and a service built without it would put nothing in its place
   * silently.
   */
  presence: PresenceReader;
}

/** A friend / request row (resolved from an account). */
export interface FriendRow {
  id: string;
  name: string;
  level: number;
  /** Their uploaded photo, or null (avatarUrlOf). */
  avatarUrl: string | null;
  /**
   * How long a pending REQUEST has been waiting (ms). Absent on a friend row.
   * Requests expire silently, so this is how a sender sees theirs going stale
   * instead of being told about it a month later.
   */
  waitingMs?: number;
  /**
   * Online and last seen, from the server's sessions (presence.ts). Present
   * on a FRIEND row only - a stranger who sent a request is not told when
   * you were last online, and you are not told theirs.
   */
  presence?: Presence;
}

/** The account's social lists. */
export interface FriendsView {
  friends: FriendRow[];
  incoming: FriendRow[];
  outgoing: FriendRow[];
  /** The inbox ceiling, so the screen can show "12/50" rather than guess it. */
  maxIncoming: number;
}

export class FriendService {
  constructor(private readonly deps: FriendServiceDeps) {}

  /**
   * Drop requests that have timed out, on both of the account's lists.
   *
   * Called wherever a request list is read or written, and the account is
   * saved when something went - an expired request must never hold a seat in
   * an inbox of 50, nor show up on a screen. Silently, by the designer's call:
   * a "your request expired" notice thirty days later is noise.
   *
   * Returns true when something was dropped (the caller saves).
   */
  private sweep(account: Account): boolean {
    const ttl = this.deps.config.friends.requestTtlMs;
    const now = this.deps.clock.now();
    const live = (r: FriendRequest) => now - r.at < ttl;
    const before = account.friendRequestsIn.length + account.friendRequestsOut.length;
    account.friendRequestsIn = account.friendRequestsIn.filter(live);
    account.friendRequestsOut = account.friendRequestsOut.filter(live);
    return account.friendRequestsIn.length + account.friendRequestsOut.length !== before;
  }

  /** An account whose expired requests are already gone (and persisted). */
  private swept(id: string): Account {
    const account = this.getAccount(id);
    if (this.sweep(account)) this.deps.accounts.save(account);
    return account;
  }

  /** Send a request by display name (resolves to an id, then delegates). */
  sendRequestByName(req: { accountId: string; name: string }): { status: "requested" | "friends" } {
    const target = this.deps.accounts.findByName(req.name.trim());
    if (!target) throw new RunError("FRIEND_NOT_FOUND", `no player named "${req.name.trim()}"`);
    return this.sendRequest({ accountId: req.accountId, toId: target.id });
  }

  /** Send a friend request (or auto-accept if they already requested you). */
  sendRequest(req: { accountId: string; toId: string }): { status: "requested" | "friends" } {
    if (req.accountId === req.toId) throw new RunError("FRIEND_SELF", "you can't friend yourself");
    const me = this.swept(req.accountId);
    // The social gate chat and guilds already have: an account that has never
    // played cannot reach other players.
    if (me.runCounter < this.deps.config.account.minRunsForSocial) {
      throw new RunError("SOCIAL_LOCKED", "play a dungeon run before adding friends");
    }
    // Swept too, so "their inbox is full" means 50 LIVE requests - a month of
    // ignored ones no longer keeps a real one out.
    const them = this.getOther(req.toId);
    if (this.sweep(them)) this.deps.accounts.save(them);

    if (me.friends.includes(them.id)) {
      throw new RunError("ALREADY_FRIENDS", `you are already friends with ${them.name}`);
    }
    // Mutual shortcut: they already requested me -> accept now.
    if (me.friendRequestsIn.some((r) => r.id === them.id)) {
      this.linkFriends(me, them);
      return { status: "friends" };
    }
    if (me.friendRequestsOut.some((r) => r.id === them.id)) {
      throw new RunError("FRIEND_REQUEST_EXISTS", `you already requested ${them.name}`);
    }
    const { maxFriends, maxPendingOut, maxPendingIn, maxRequestsPerDay, maxRequestsPerTargetPerDay } = this.deps.config.friends;
    const now = this.deps.clock.now();
    const sentToday = (me.friendRequestsSent ?? []).filter((r) => r.at > now - DAY_MS);
    if (sentToday.length >= maxRequestsPerDay) {
      throw new RunError("FRIEND_DAILY_LIMIT", `you can send ${maxRequestsPerDay} friend requests a day - try again later`);
    }
    if (sentToday.filter((r) => r.id === them.id).length >= maxRequestsPerTargetPerDay) {
      throw new RunError("FRIEND_DAILY_LIMIT", `you have asked ${them.name} too often today - try again tomorrow`);
    }
    if (me.friendRequestsOut.length >= maxPendingOut) {
      throw new RunError("FRIEND_LIMIT", `too many pending requests (max ${maxPendingOut})`);
    }
    if (them.friendRequestsIn.length >= maxPendingIn) {
      // Its own code, not the sender's own FRIEND_LIMIT: this is somebody
      // else's inbox being full, which the sender can do nothing about and
      // which is not a refusal by that player.
      throw new RunError(
        "FRIEND_REQUEST_INBOX_FULL",
        `${them.name} cannot take more requests right now — try again later`,
      );
    }
    if (me.friends.length >= maxFriends || them.friends.length >= maxFriends) {
      throw new RunError("FRIEND_LIMIT", `friend list is full (max ${maxFriends})`);
    }

    const at = now;
    me.friendRequestsSent = [...sentToday, { id: them.id, at }];
    me.friendRequestsOut.push({ id: them.id, at });
    them.friendRequestsIn.push({ id: me.id, at });
    this.deps.accounts.save(me);
    this.deps.accounts.save(them);
    this.deps.notify.push(them.id, "info", `${me.name} sent you a friend request.`, at);
    return { status: "requested" };
  }

  /** Accept an incoming request → become friends. */
  accept(req: { accountId: string; fromId: string }): { status: "friends" } {
    const me = this.swept(req.accountId);
    if (!me.friendRequestsIn.some((r) => r.id === req.fromId)) {
      throw new RunError("FRIEND_REQUEST_NOT_FOUND", "no such pending request");
    }
    const them = this.getOther(req.fromId);
    this.linkFriends(me, them);
    return { status: "friends" };
  }

  /** Decline (or cancel) an incoming request. */
  decline(req: { accountId: string; fromId: string }): { status: "declined" } {
    const me = this.swept(req.accountId);
    if (!me.friendRequestsIn.some((r) => r.id === req.fromId)) {
      throw new RunError("FRIEND_REQUEST_NOT_FOUND", "no such pending request");
    }
    me.friendRequestsIn = me.friendRequestsIn.filter((r) => r.id !== req.fromId);
    this.deps.accounts.save(me);
    const them = this.deps.accounts.get(req.fromId);
    if (them) {
      them.friendRequestsOut = them.friendRequestsOut.filter((r) => r.id !== me.id);
      this.deps.accounts.save(them);
    }
    return { status: "declined" };
  }

  /**
   * Take back a request you sent. The receiver never had to do anything about
   * it, and until now the only way it left their inbox was for them to answer
   * it — a sender could not undo a mistaken request at all.
   */
  cancel(req: { accountId: string; toId: string }): { status: "cancelled" } {
    const me = this.swept(req.accountId);
    if (!me.friendRequestsOut.some((r) => r.id === req.toId)) {
      throw new RunError("FRIEND_REQUEST_NOT_FOUND", "no such pending request");
    }
    me.friendRequestsOut = me.friendRequestsOut.filter((r) => r.id !== req.toId);
    this.deps.accounts.save(me);
    const them = this.deps.accounts.get(req.toId);
    if (them) {
      them.friendRequestsIn = them.friendRequestsIn.filter((r) => r.id !== me.id);
      this.deps.accounts.save(them);
    }
    return { status: "cancelled" };
  }

  /**
   * Empty the incoming inbox in one go — the reason the cap used to be a wall:
   * clearing 50 requests one at a time is not something a player does, so a
   * full inbox stayed full.
   */
  clearIncoming(req: { accountId: string }): { cleared: number } {
    const me = this.swept(req.accountId);
    const senders = me.friendRequestsIn.map((r) => r.id);
    me.friendRequestsIn = [];
    this.deps.accounts.save(me);
    for (const id of senders) {
      const them = this.deps.accounts.get(id);
      if (!them) continue;
      them.friendRequestsOut = them.friendRequestsOut.filter((r) => r.id !== me.id);
      this.deps.accounts.save(them);
    }
    return { cleared: senders.length };
  }

  /** Remove an existing friend (both sides). */
  remove(req: { accountId: string; friendId: string }): { status: "removed" } {
    const me = this.getAccount(req.accountId);
    if (!me.friends.includes(req.friendId)) throw new RunError("NOT_FRIENDS", "not in your friends list");
    me.friends = me.friends.filter((id) => id !== req.friendId);
    this.deps.accounts.save(me);
    const them = this.deps.accounts.get(req.friendId);
    if (them) {
      them.friends = them.friends.filter((id) => id !== me.id);
      this.deps.accounts.save(them);
    }
    return { status: "removed" };
  }

  /** The account's friends + pending requests (resolved rows). */
  list(accountId: string): FriendsView {
    const me = this.swept(accountId);
    const now = this.deps.clock.now();
    const requestRow = (r: FriendRequest) => ({ ...this.row(r.id), waitingMs: Math.max(0, now - r.at) });
    return {
      // One pass over the sessions for the whole list, not one per friend.
      friends: ((seen) => me.friends.map((id) => ({ ...this.row(id), presence: presenceOf(seen.get(id), now) })))(
        this.deps.presence.lastSeenByAccount(),
      ),
      incoming: me.friendRequestsIn.map(requestRow),
      outgoing: me.friendRequestsOut.map(requestRow),
      maxIncoming: this.deps.config.friends.maxPendingIn,
    };
  }

  /** Make A and B friends, clearing any pending requests between them. */
  private linkFriends(me: Account, them: Account): void {
    const { maxFriends } = this.deps.config.friends;
    if (me.friends.length >= maxFriends || them.friends.length >= maxFriends) {
      throw new RunError("FRIEND_LIMIT", `friend list is full (max ${maxFriends})`);
    }
    me.friendRequestsIn = me.friendRequestsIn.filter((r) => r.id !== them.id);
    me.friendRequestsOut = me.friendRequestsOut.filter((r) => r.id !== them.id);
    them.friendRequestsIn = them.friendRequestsIn.filter((r) => r.id !== me.id);
    them.friendRequestsOut = them.friendRequestsOut.filter((r) => r.id !== me.id);
    if (!me.friends.includes(them.id)) me.friends.push(them.id);
    if (!them.friends.includes(me.id)) them.friends.push(me.id);
    this.deps.accounts.save(me);
    this.deps.accounts.save(them);
    // The mirror of the request notice: whoever asked learns they were taken
    // up on it. `me` is always the one acting - accepting, or sending the
    // request that completed a mutual pair - so `them` is the one who needs
    // telling. A DECLINE stays silent, like an expiry: being turned down is
    // not news anybody needs delivered.
    this.deps.notify.push(them.id, "info", `${me.name} is now your friend.`, this.deps.clock.now());
  }

  private row(id: string): FriendRow {
    const a = this.deps.accounts.get(id);
    return { id, name: a?.name ?? id, level: a?.playerLevel ?? 1, avatarUrl: avatarUrlOf(a) };
  }

  private getAccount(id: string): Account {
    const account = this.deps.accounts.get(id);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${id}`);
    return account;
  }

  private getOther(id: string): Account {
    const account = this.deps.accounts.get(id);
    if (!account) throw new RunError("FRIEND_NOT_FOUND", `unknown player ${id}`);
    return account;
  }
}
