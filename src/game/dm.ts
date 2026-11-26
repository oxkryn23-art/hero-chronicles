/**
 * Private messages between two FRIENDS — the chat panel's third tab.
 *
 * One conversation per pair of accounts, a capped ring buffer like a chat
 * channel, plus how far each side has read. Only friends can write to each
 * other or read the conversation: friendship is checked on every call, from
 * BOTH accounts' own lists, so removing a friend closes the conversation at
 * once for both of them. Its history is kept (capped like any other) and
 * comes back if they become friends again; it is deleted with either account.
 *
 * The anti-spam limits are all per SENDER (DmConfig): a minimum gap between
 * two messages, a ceiling per rolling minute, and a cap on messages in a row
 * to a friend who has not written back. Mutes and bans are the village
 * chat's own: an operator who silenced someone in chat silenced them here
 * too. Text goes through the same profanity censor.
 *
 * In memory + `Persistable`, like the chat store. The rate-limit memory is
 * not persisted (a restart forgives a minute of history, as chat's does).
 */

import type { Clock } from "./clock";
import { censor } from "./profanity";
import { TrackedStore } from "./repository";
import type { AccountRepository, BanStore, Persistable } from "./repository";
import { RunError, type Account, type GameConfig } from "./types";

/**
 * Friends on BOTH lists. The one test every call makes, in one place: a row
 * on one side only (a half-finished removal) opens nothing.
 */
function mutualFriends(me: Account, them: Account | undefined): them is Account {
  return !!them && me.friends.includes(them.id) && them.friends.includes(me.id);
}

/**
 * One private message. The same shape as a chat message on purpose, so the
 * chat panel draws a conversation with the code that draws a channel.
 */
export interface DmMessage {
  id: string;
  /** The sender. Never null: a conversation is deleted with either account. */
  accountId: string;
  /** The sender's display name when it was sent. */
  name: string;
  text: string;
  createdAt: number;
}

/** What a poll of one conversation gets back. `full` means "start over". */
export interface DmDelta {
  full: boolean;
  /** The first sequence the caller has NOT seen — send it back as `since`. */
  cursor: number;
  messages: DmMessage[];
}

/** One row of the caller's conversation list. */
export interface DmConversationRow {
  /** The friend on the other side. */
  id: string;
  name: string;
  /** Messages from them the caller has not read yet. */
  unread: number;
  /** When the last message (either way) was sent. */
  lastAt: number;
}

export interface DmListView {
  conversations: DmConversationRow[];
  /** Sum of `unread` over every row. */
  unread: number;
}

interface Conversation {
  /** The two participants, sorted. */
  a: string;
  b: string;
  messages: DmMessage[];
  /** participant -> the first sequence they have NOT read. */
  read: Record<string, number>;
}

/** The number inside a message id (`d-41` -> 41). */
function seqOf(id: string): number {
  return Number(id.slice(2));
}

/** One key per unordered pair. Account ids never contain a newline. */
function pairKey(x: string, y: string): string {
  return x < y ? `${x}\n${y}` : `${y}\n${x}`;
}

export class DmStore extends TrackedStore implements Persistable {
  private conversations = new Map<string, Conversation>();
  /** account -> the keys of every conversation it is in (rebuilt on hydrate). */
  private byAccount = new Map<string, Set<string>>();
  private seq = 0;

  constructor(private readonly max: number) {
    super();
  }

  private index(key: string, c: Conversation): void {
    for (const id of [c.a, c.b]) {
      const set = this.byAccount.get(id) ?? new Set<string>();
      set.add(key);
      this.byAccount.set(id, set);
    }
  }

  /** Append a message from `from` to `to`. The sender has read their own. */
  add(from: string, to: string, name: string, text: string, now: number): DmMessage {
    this.touch();
    const key = pairKey(from, to);
    let c = this.conversations.get(key);
    if (!c) {
      const [a, b] = from < to ? [from, to] : [to, from];
      c = { a, b, messages: [], read: {} };
      this.conversations.set(key, c);
      this.index(key, c);
    }
    const msg: DmMessage = { id: `d-${this.seq++}`, accountId: from, name, text, createdAt: now };
    c.messages.push(msg);
    if (c.messages.length > this.max) c.messages.splice(0, c.messages.length - this.max);
    c.read[from] = seqOf(msg.id) + 1;
    return msg;
  }

  /** The conversation between two accounts, oldest first (empty if none). */
  messages(x: string, y: string): DmMessage[] {
    return this.conversations.get(pairKey(x, y))?.messages ?? [];
  }

  /**
   * Everything the caller has not seen, or the whole conversation whenever
   * that cannot be PROVEN — the village chat's rule (`ChatStore.delta`): a
   * caller is covered only when `since` sits one past a message the
   * conversation still holds, or is 0 against an empty one.
   */
  delta(x: string, y: string, since: number): DmDelta {
    const msgs = this.messages(x, y);
    const cursor = msgs.length > 0 ? seqOf(msgs[msgs.length - 1]!.id) + 1 : 0;
    const covered =
      Number.isFinite(since) &&
      (msgs.some((m) => seqOf(m.id) + 1 === since) || (since === 0 && msgs.length === 0));
    if (!covered) return { full: true, cursor, messages: [...msgs] };
    return { full: false, cursor, messages: msgs.filter((m) => seqOf(m.id) >= since) };
  }

  /** Mark everything in the conversation read for `me`. */
  markRead(me: string, other: string): void {
    const c = this.conversations.get(pairKey(me, other));
    if (!c || c.messages.length === 0) return;
    const end = seqOf(c.messages[c.messages.length - 1]!.id) + 1;
    if (c.read[me] === end) return;
    this.touch();
    c.read[me] = end;
  }

  /** Messages from `other` that `me` has not read. */
  unread(me: string, other: string): number {
    const c = this.conversations.get(pairKey(me, other));
    if (!c) return 0;
    const from = c.read[me] ?? 0;
    return c.messages.filter((m) => m.accountId !== me && seqOf(m.id) >= from).length;
  }

  /** How many messages in a row, at the end, `from` has sent without an answer. */
  unanswered(from: string, to: string): number {
    const msgs = this.messages(from, to);
    let n = 0;
    for (let i = msgs.length - 1; i >= 0 && msgs[i]!.accountId === from; i--) n += 1;
    return n;
  }

  /** Everyone `me` has a conversation with, and when its last message was sent. */
  partnersOf(me: string): Array<{ other: string; lastAt: number }> {
    const out: Array<{ other: string; lastAt: number }> = [];
    for (const key of this.byAccount.get(me) ?? []) {
      const c = this.conversations.get(key);
      if (!c || c.messages.length === 0) continue;
      out.push({ other: c.a === me ? c.b : c.a, lastAt: c.messages[c.messages.length - 1]!.createdAt });
    }
    return out;
  }

  /**
   * Look one message up by id, with both participants — so a report about it
   * can be built from the server's own copy, and only by someone who was in
   * the conversation.
   */
  find(id: string): { a: string; b: string; message: DmMessage } | null {
    for (const c of this.conversations.values()) {
      const m = c.messages.find((x) => x.id === id);
      if (m) return { a: c.a, b: c.b, message: m };
    }
    return null;
  }

  /**
   * Delete every conversation the account is in. Returns how many.
   *
   * Deleted, not anonymised as village chat is: a village message is said in
   * front of everyone and the rest of the channel still reads around it, a
   * private one was said to one person, and with the account gone nobody can
   * answer it any more.
   */
  removeAccount(accountId: string): number {
    const keys = [...(this.byAccount.get(accountId) ?? [])];
    if (keys.length === 0) return 0;
    this.touch();
    for (const key of keys) {
      const c = this.conversations.get(key);
      this.conversations.delete(key);
      if (!c) continue;
      const other = c.a === accountId ? c.b : c.a;
      this.byAccount.get(other)?.delete(key);
    }
    this.byAccount.delete(accountId);
    return keys.length;
  }

  serialize(): unknown {
    return { seq: this.seq, conversations: [...this.conversations.values()] };
  }

  hydrate(data: unknown): void {
    this.touch();
    const d = (data as { seq?: number; conversations?: Conversation[] } | undefined) ?? {};
    this.seq = d.seq ?? 0;
    this.conversations.clear();
    this.byAccount.clear();
    for (const c of d.conversations ?? []) {
      const key = pairKey(c.a, c.b);
      this.conversations.set(key, c);
      this.index(key, c);
    }
  }
}

export interface DmServiceDeps {
  accounts: AccountRepository;
  bans: BanStore;
  store: DmStore;
  /**
   * The village chat's mute list. Required: an operator's chat mute that a
   * private message walks around is not a mute.
   */
  chatMutes: { isMuted(accountId: string): boolean };
  clock: Clock;
  config: GameConfig;
}

export class DmService {
  /** sender -> when they sent each message in the last minute (not persisted). */
  private readonly sent = new Map<string, number[]>();

  constructor(private readonly deps: DmServiceDeps) {}

  /**
   * Both accounts, once each has the other on its friends list. Refused
   * the same way whether the other id is a stranger or does not exist, so
   * this cannot be used to probe for account ids.
   */
  private pair(accountId: string, friendId: string) {
    const me = this.deps.accounts.get(accountId);
    if (!me) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);
    const them = this.deps.accounts.get(friendId);
    if (!mutualFriends(me, them)) {
      throw new RunError("NOT_FRIENDS", "you can only message your friends");
    }
    return { me, them };
  }

  /** Send a private message to a friend. */
  send(accountId: string, friendId: string, raw: string): DmMessage {
    const { me, them } = this.pair(accountId, friendId);
    if (this.deps.bans.isAccountBanned(accountId) || this.deps.chatMutes.isMuted(accountId)) {
      throw new RunError("CHAT_BANNED", "you can't send messages");
    }
    if (me.runCounter < this.deps.config.account.minRunsForSocial) {
      throw new RunError("SOCIAL_LOCKED", "play a dungeon run before you can send messages");
    }
    const { maxLen, minIntervalMs, maxPerMinute, maxUnanswered } = this.deps.config.dm;
    const text = raw.trim();
    if (!text) throw new RunError("DM_EMPTY", "message is empty");
    if (text.length > maxLen) throw new RunError("DM_TOO_LONG", `message too long (max ${maxLen})`);

    const now = this.deps.clock.now();
    const recent = (this.sent.get(accountId) ?? []).filter((t) => now - t < 60_000);
    const last = recent[recent.length - 1];
    if (last !== undefined && now - last < minIntervalMs) {
      throw new RunError("DM_RATE_LIMITED", "slow down — you're sending too fast");
    }
    if (recent.length >= maxPerMinute) {
      throw new RunError("DM_RATE_LIMITED", "too many messages — wait a minute");
    }
    if (this.deps.store.unanswered(accountId, them.id) >= maxUnanswered) {
      throw new RunError("DM_UNANSWERED", `wait for ${them.name} to answer`);
    }
    recent.push(now);
    this.sent.set(accountId, recent);

    return this.deps.store.add(accountId, them.id, me.name, censor(text), now);
  }

  /** Poll one conversation (see `DmStore.delta`). */
  conversation(accountId: string, friendId: string, since: number): DmDelta {
    this.pair(accountId, friendId);
    return this.deps.store.delta(accountId, friendId, since);
  }

  /** Mark one conversation read. */
  read(accountId: string, friendId: string): { unread: number } {
    this.pair(accountId, friendId);
    this.deps.store.markRead(accountId, friendId);
    return { unread: 0 };
  }

  /**
   * The caller's conversations with their CURRENT friends, newest first.
   * A conversation with someone no longer a friend is kept in the store but
   * not listed: it cannot be opened, so listing it would only be a dead tab.
   */
  list(accountId: string): DmListView {
    const me = this.deps.accounts.get(accountId);
    if (!me) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);
    const conversations: DmConversationRow[] = [];
    for (const { other, lastAt } of this.deps.store.partnersOf(accountId)) {
      const them = this.deps.accounts.get(other);
      if (!mutualFriends(me, them)) continue;
      conversations.push({ id: other, name: them.name, unread: this.deps.store.unread(accountId, other), lastAt });
    }
    conversations.sort((x, y) => y.lastAt - x.lastAt || x.id.localeCompare(y.id));
    return { conversations, unread: conversations.reduce((n, c) => n + c.unread, 0) };
  }

  /** Look one message up by id (see `DmStore.find`). */
  find(id: string): { a: string; b: string; message: DmMessage } | null {
    return this.deps.store.find(id);
  }
}
