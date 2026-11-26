/**
 * Global village chat. A single capped message ring buffer everyone reads/writes.
 * Posts are rate-limited per account, run through a basic profanity censor, and
 * rejected if the account is chat-muted or banned. In-memory +
 * `Persistable` (survives restart; the real target is a DB/pubsub later).
 */

import type { Clock } from "./clock";
import { TrackedStore } from "./repository";
import type { AccountRepository, BanStore, Persistable } from "./repository";
import { censor } from "./profanity";
import { DELETED_PLAYER_NAME } from "./reservedNames";
export { censor } from "./profanity";
import { RunError, type GameConfig } from "./types";

export interface ChatMessage {
  id: string;
  /**
   * The author, or `null` once that account has been deleted.
   *
   * The message SURVIVES the account: a channel is an 80-message ring buffer,
   * so it empties itself within the hour anyway, and deleting one side of a
   * conversation leaves the other half of it unreadable for everyone who was
   * also in it.
   *
   * What has to go is the LINK, and specifically the id: an account id can
   * carry an identifier from outside the game (older saves hold such ids), so
   * leaving it here would leave it in the log of a deleted account. `name` is a
   * snapshot of the display name they chose and is deliberately kept — it is
   * what makes the remaining conversation readable.
   *
   * Nothing may report a message with a null author (see the report route):
   * a case needs a target, and there is no longer one.
   */
  accountId: string | null;
  name: string;
  text: string;
  createdAt: number;
}

/** Default channel for the global village chat. Guild chats use `guild:<id>`. */
export const VILLAGE_CHANNEL = "village";

/**
 * What a polling client gets back.
 *
 * `full` means "start over from this": either the caller asked for no cursor,
 * or the server could not PROVE the caller's position is still covered. The
 * client has to be able to take that at any moment, not just on its first
 * request — see `delta` for every reason it happens.
 */
export interface ChatDelta {
  full: boolean;
  /** The channel's revision. Send it back next time; a mismatch forces `full`. */
  rev: number;
  /**
   * The first sequence the caller has NOT seen — send it back as `since`.
   *
   * Exclusive, not "the last id I hold", because those two are the same number
   * for an empty channel and for a channel holding exactly `c-0`, and a client
   * that confuses them silently skips the first message a channel ever gets.
   * Its own test found that.
   */
  cursor: number;
  messages: ChatMessage[];
}

/**
 * The number inside a message id (`c-41` -> 41). NaN for anything else, which
 * `delta` treats as "cannot prove coverage" and answers with the whole buffer.
 */
function seqOf(id: string): number {
  return Number(id.slice(2));
}

export class ChatStore extends TrackedStore implements Persistable {
  /** channel → its own capped message ring buffer (village + per-guild). */
  private channels = new Map<string, ChatMessage[]>();
  /**
   * channel → how many times something happened to it that ADDING cannot
   * describe: a message deleted, an author anonymised.
   *
   * A polling client is sent only what is new, which carries a new message
   * perfectly well and cannot carry "one you already have is gone". So those
   * mutations bump this instead, the client sends the number back, and a
   * mismatch costs it one whole buffer — which is the only way a deletion
   * reaches somebody who already had the message.
   *
   * Eviction deliberately does NOT bump it. The client trims its own list to
   * the same cap, in the same order, so it lands on the same messages; bumping
   * here would mean a full reload on every 81st message, which is exactly when
   * the channel is busy and the saving matters most.
   *
   * Persisted, so a restart does not silently undo a deletion for anyone still
   * holding the old revision.
   */
  private revisions = new Map<string, number>();
  private readonly muted = new Set<string>();
  private seq = 0;

  constructor(private readonly max: number) {
    super();
  }

  add(channel: string, accountId: string, name: string, text: string, now: number): ChatMessage {
    this.touch();
    const msg: ChatMessage = { id: `c-${this.seq++}`, accountId, name, text, createdAt: now };
    const arr = this.channels.get(channel) ?? [];
    arr.push(msg);
    if (arr.length > this.max) arr.splice(0, arr.length - this.max);
    this.channels.set(channel, arr);
    return msg;
  }
  list(channel: string): ChatMessage[] {
    return this.channels.get(channel) ?? [];
  }
  /**
   * Delete one message by id, from whichever channel holds it.
   *
   * No channel parameter on purpose: `seq` is store-wide, so an id is unique
   * across channels, and an operator reading a report has the id but not
   * necessarily the channel. Returns the message so the caller can record WHAT
   * was deleted — an audit line saying only "c-41 removed" is unreadable a
   * week later, and the text is gone by then.
   */
  /**
   * Look one message up by id WITHOUT removing it. Same store-wide-id argument
   * as `remove` below: an id is unique across channels, so no channel is needed.
   *
   * Exists so a report about a chat message can be built from the SERVER's own
   * copy — the author and the text both come from here, never from the client,
   * or a report could name a message somebody else never wrote.
   */
  find(id: string): { channel: string; message: ChatMessage } | null {
    for (const [channel, msgs] of this.channels) {
      const m = msgs.find((x) => x.id === id);
      if (m) return { channel, message: m };
    }
    return null;
  }

  remove(id: string): { channel: string; message: ChatMessage } | null {
    this.touch();
    for (const [channel, msgs] of this.channels) {
      const i = msgs.findIndex((m) => m.id === id);
      if (i < 0) continue;
      const [message] = msgs.splice(i, 1);
      // Without this the message stays on the screen of everyone who already
      // polled it: a delta says what arrived, never what left.
      this.bump(channel);
      return { channel, message: message! };
    }
    return null;
  }

  /** Next revision for one channel. */
  private bump(channel: string): void {
    this.revisions.set(channel, (this.revisions.get(channel) ?? 0) + 1);
  }

  /** This channel's revision (0 if nothing has ever been removed from it). */
  revisionOf(channel: string): number {
    return this.revisions.get(channel) ?? 0;
  }

  /**
   * Everything the caller has not seen — or the whole buffer, whenever that
   * cannot be PROVEN.
   *
   * ONE RULE, and it is worth stating as a sentence because every alternative
   * turned out to have a hole in it: a caller is covered when its `since` sits
   * exactly one past a message THIS CHANNEL STILL HOLDS. That is a boundary
   * inside the window, which is precisely "everything you are missing is still
   * here for me to send you".
   *
   * What that one rule rules out, each of which is a way a player never sees a
   * message:
   *
   *   - away longer than the buffer — the message their cursor pointed at has
   *     been evicted, so it is no longer a boundary and they get the window
   *   - the world was reset (`resetAllAccounts` hydrates every store with
   *     undefined, putting the id counter back to 0) — their cursor is ahead of
   *     everything and matches no boundary
   *   - a cursor belonging to a DIFFERENT channel — ids come from one
   *     store-wide counter, so such a number is meaningful here, and only the
   *     boundary test makes it fail closed. A cursor belongs to the channel it
   *     was issued for; the client keeps one per channel, and this is the
   *     backstop rather than the contract.
   *   - never polled before: `since` 0 against a channel that holds anything
   *     is answered `full`, so a client cannot APPEND a whole window onto a
   *     list it already has
   *
   * And separately from all of it, the revision: a deletion cannot be
   * described by a delta at all, so a moved revision is always `full`.
   *
   * The asymmetry throughout: a needless `full` costs 11.6KB once, a wrong
   * delta means the message is simply never seen.
   */
  delta(channel: string, since: number, rev: number): ChatDelta {
    const msgs = this.channels.get(channel) ?? [];
    const current = this.revisionOf(channel);
    const cursor = msgs.length > 0 ? seqOf(msgs[msgs.length - 1]!.id) + 1 : 0;

    const atBoundary = msgs.some((m) => seqOf(m.id) + 1 === since);
    const covered =
      Number.isFinite(since) &&
      Number.isFinite(cursor) &&
      rev === current &&
      // An empty channel has no boundary to stand on, so `since` 0 — "I hold
      // nothing" — is the one cursor it can honour.
      (atBoundary || (since === 0 && msgs.length === 0));

    if (!covered) return { full: true, rev: current, cursor, messages: [...msgs] };
    return { full: false, rev: current, cursor, messages: msgs.filter((m) => seqOf(m.id) >= since) };
  }
  /** Every channel that currently holds a message — for the admin read view. */
  channelNames(): string[] {
    return [...this.channels.keys()];
  }
  mute(accountId: string, muted: boolean): void {
    this.touch();
    if (muted) this.muted.add(accountId);
    else this.muted.delete(accountId);
  }
  isMuted(accountId: string): boolean {
    return this.muted.has(accountId);
  }

  /**
   * Unlink every message of one author, keeping the text. Returns how many.
   *
   * Also drops their mute, which is keyed by the same id — a mute outliving
   * its account is a row nothing can ever clear.
   */
  anonymizeAuthor(accountId: string): number {
    this.touch();
    let n = 0;
    for (const [channel, msgs] of this.channels) {
      let touched = false;
      for (const m of msgs) {
        if (m.accountId === accountId) {
          m.accountId = null;
          // Shown as a deleted player: the name goes too, or
          // whoever takes it later would appear to have said these lines.
          m.name = DELETED_PLAYER_NAME;
          touched = true;
          n += 1;
        }
      }
      // Only the channels that actually changed: a client reading a channel
      // this account never posted in has nothing stale to correct, and making
      // it reload anyway would be a full buffer for nothing.
      if (touched) this.bump(channel);
    }
    this.muted.delete(accountId);
    return n;
  }

  serialize(): unknown {
    return {
      seq: this.seq,
      channels: Object.fromEntries(this.channels),
      revisions: Object.fromEntries(this.revisions),
      muted: [...this.muted],
    };
  }
  hydrate(data: unknown): void {
    this.touch();
    const d =
      (data as
        | {
            seq?: number;
            channels?: Record<string, ChatMessage[]>;
            messages?: ChatMessage[];
            revisions?: Record<string, number>;
            muted?: string[];
          }
        | undefined) ?? {};
    this.seq = d.seq ?? 0;
    this.channels.clear();
    // back-compat: an older snapshot stored a flat `messages` array (the village).
    if (d.channels) for (const [k, v] of Object.entries(d.channels)) this.channels.set(k, v);
    else if (d.messages) this.channels.set(VILLAGE_CHANNEL, d.messages);
    // Restored, not reset. A deletion that happened before the snapshot was
    // written must not be undone for a client still holding the old revision —
    // and a snapshot from before this field existed reads as 0, which every
    // client with a real revision then fails to match, so they reload once.
    this.revisions.clear();
    for (const [k, v] of Object.entries(d.revisions ?? {})) this.revisions.set(k, v);
    this.muted.clear();
    for (const id of d.muted ?? []) this.muted.add(id);
  }
}

export interface ChatServiceDeps {
  accounts: AccountRepository;
  bans: BanStore;
  store: ChatStore;
  clock: Clock;
  config: GameConfig;
  /**
   * Told when an account is put on a temporary mute, so the anti-abuse review
   * marks it (abuse.ts `chatMuted`). Optional because the chat's own unit
   * tests genuinely do without; world.ts wires it, and
   * tests/server/abuse-route.test.ts proves that through the real app.
   */
  onTempMute?: (accountId: string) => void;
}

/** What makes two posts "the same message": case and spacing ignored. */
const sameText = (text: string) => text.toLowerCase().replace(/\s+/g, " ");

export class ChatService {
  /** Per-account last-post timestamp for the rate limit (in-memory, not persisted). */
  private readonly lastPost = new Map<string, number>();
  /**
   * The anti-spam state, per account, in memory only: the posts of the last
   * minute (for `maxPerMinute` and the repeat check), the refused posts that
   * count towards a temporary mute, and when that mute ends. A restart forgets
   * all of it, which is the right failure: a mute is minutes long, and
   * forgetting it lets someone talk again rather than silencing anyone.
   */
  private readonly spam = new Map<string, { posts: Array<{ at: number; text: string }>; strikes: number[]; mutedUntil: number }>();

  constructor(private readonly deps: ChatServiceDeps) {}

  /** Recent messages (oldest → newest) on a channel (default = village). */
  list(channel: string = VILLAGE_CHANNEL): ChatMessage[] {
    return this.deps.store.list(channel);
  }

  /** Only what the caller has not seen — see `ChatStore.delta`. */
  delta(channel: string, since: number, rev: number): ChatDelta {
    return this.deps.store.delta(channel, since, rev);
  }

  /** Post a message: ban/mute-gated, rate-limited, length-bounded, profanity-censored. */
  post(accountId: string, raw: string, channel: string = VILLAGE_CHANNEL): ChatMessage {
    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);
    if (this.deps.bans.isAccountBanned(accountId) || this.deps.store.isMuted(accountId)) {
      throw new RunError("CHAT_BANNED", "you can't post to chat");
    }
    // Chat is where a flood of throwaway accounts is actually spent, so it is
    // gated on having PLAYED, not on having waited — see AccountConfig.
    if (account.runCounter < this.deps.config.account.minRunsForSocial) {
      throw new RunError("SOCIAL_LOCKED", "play a dungeon run before you can chat");
    }
    const { maxLen, minIntervalMs } = this.deps.config.chat;
    const text = raw.trim();
    if (!text) throw new RunError("CHAT_EMPTY", "message is empty");
    if (text.length > maxLen) throw new RunError("CHAT_EMPTY", `message too long (max ${maxLen})`);

    const now = this.deps.clock.now();
    const cfg = this.deps.config.chat;
    const spam = this.spamState(accountId, now);
    if (spam.mutedUntil > now) {
      const s = Math.ceil((spam.mutedUntil - now) / 1000);
      throw new RunError("CHAT_MUTED", `you are muted for spamming - try again in ${s} s`);
    }
    const last = this.lastPost.get(accountId) ?? 0;
    if (now - last < minIntervalMs) this.strike(accountId, spam, now, "CHAT_RATE_LIMITED", "slow down — you're posting too fast");
    if (spam.posts.length >= cfg.maxPerMinute) this.strike(accountId, spam, now, "CHAT_RATE_LIMITED", "slow down — that is a lot of messages in a minute");
    const key = sameText(text);
    if (spam.posts.some((p) => p.text === key && now - p.at <= cfg.repeatWindowMs)) {
      this.strike(accountId, spam, now, "CHAT_REPEAT", "you just said that");
    }
    this.lastPost.set(accountId, now);
    spam.posts.push({ at: now, text: key });

    return this.deps.store.add(channel, accountId, account.name, censor(text), now);
  }

  /** The account's anti-spam state with everything older than its window dropped. */
  private spamState(accountId: string, now: number) {
    const cfg = this.deps.config.chat;
    let s = this.spam.get(accountId);
    if (!s) {
      s = { posts: [], strikes: [], mutedUntil: 0 };
      this.spam.set(accountId, s);
    }
    const keep = Math.max(60_000, cfg.repeatWindowMs);
    s.posts = s.posts.filter((p) => now - p.at < keep);
    s.strikes = s.strikes.filter((at) => now - at < cfg.strikeWindowMs);
    // Bounded: an account that has gone quiet holds nothing.
    if (s.posts.length === 0 && s.strikes.length === 0 && s.mutedUntil <= now && this.spam.size > 5_000) this.spam.delete(accountId);
    return s;
  }

  /** Refuse this post, and count it; enough of them start a temporary mute. */
  private strike(accountId: string, s: { strikes: number[]; mutedUntil: number }, now: number, code: "CHAT_RATE_LIMITED" | "CHAT_REPEAT", message: string): never {
    const cfg = this.deps.config.chat;
    s.strikes.push(now);
    if (s.strikes.length >= cfg.strikesToMute) {
      s.strikes = [];
      s.mutedUntil = now + cfg.muteMs;
      this.deps.onTempMute?.(accountId);
      throw new RunError("CHAT_MUTED", `you are muted for spamming for ${Math.round(cfg.muteMs / 60_000)} min`);
    }
    throw new RunError(code, message);
  }

  /** Is this account chat-muted? (For the admin lookup's "already actioned?".) */
  isMuted(accountId: string): boolean {
    return this.deps.store.isMuted(accountId);
  }

  /** Operator chat mute/unmute by account id. */
  setMute(accountId: string, muted: boolean): void {
    this.deps.store.mute(accountId, muted);
  }

  /**
   * Operator: delete one message. Muting the author leaves what they said on
   * everyone's screen, which is the wrong half of the job for the case this
   * exists for.
   */
  remove(id: string): { channel: string; message: ChatMessage } | null {
    return this.deps.store.remove(id);
  }

  /** Look one message up by id, without removing it (see ChatStore.find). */
  find(id: string): { channel: string; message: ChatMessage } | null {
    return this.deps.store.find(id);
  }

  /**
   * Operator: recent messages across every channel, newest first, each with
   * the author's account id.
   *
   * The id is on every message already and always has been — `GET /api/chat`
   * returns it to players — but nothing SHOWS it, so an operator looking at a
   * report had no way to get from "this message" to "this account" and then to
   * chatban/ban. This is that step, and it is deliberately admin-only rather
   * than a change to the player-facing view.
   */
  recent(limit = 100): Array<ChatMessage & { channel: string }> {
    const all: Array<ChatMessage & { channel: string }> = [];
    for (const channel of this.deps.store.channelNames()) {
      for (const m of this.deps.store.list(channel)) all.push({ ...m, channel });
    }
    all.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
    return all.slice(0, limit);
  }
}
