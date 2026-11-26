/**
 * Persistence boundary. Domain logic never touches storage directly; it goes
 * through these interfaces. The in-memory implementations are for tests and
 * local play — a real DB (with transactions) is a drop-in replacement later.
 */

import { createHash, randomBytes } from "node:crypto";
import { legacyKindFromId } from "./accountKind";
import { migrateGear } from "./legacyGear";
import { migrateAccountIds } from "./legacyDungeonIds";
import { backfillStageClears } from "./stageGate";
import { repairTutorialGear } from "./tutorialGearRepair";
import { DEFAULT_CONFIG } from "./config";
import type { FriendRequest } from "./types";
import { generatePublicCode, normalizePublicCode } from "./publicCode";
import type { Account, Guild } from "./types";

/**
 * A view of stored state that cannot be written through.
 *
 * Arrays become `readonly T[]`, which genuinely has no `push`; properties
 * become `readonly`, which TypeScript enforces on direct assignment. It is not
 * a runtime freeze and it is not meant to be — the guarantee that matters is
 * that a projection's caller builds its OWN result and never keeps the argument.
 */
export type Immutable<T> = T extends (infer E)[]
  ? readonly Immutable<E>[]
  : T extends object
    ? { readonly [K in keyof T]: Immutable<T[K]> }
    : T;

export type ReadonlyAccount = Immutable<Account>;

export interface AccountRepository {
  get(id: string): Account | undefined;
  save(account: Account): void;
  /**
   * Read a few fields out of EVERY account without cloning any of them.
   *
   * `list()` hands back a deep clone per account so a caller can mutate what it
   * gets — which is right for the callers that do, and pure waste for the ones
   * that read six scalars and build a row. Measured at 8,001 accounts:
   * `/api/stats` and `/api/leaderboard/players` cost 7.3ms and 6.8ms against a
   * 0.49ms baseline, and both of them only ever read `kind`,
   * `id`, `name`, `playerLevel` and the three pvp counters.
   *
   * The account is passed as a read-only view and the caller returns a value it
   * built itself, so nothing aliases stored state past the callback.
   */
  project<T>(select: (account: ReadonlyAccount) => T): T[];
  /**
   * The same for ONE account — `get()` without the clone. Used where a lookup
   * happens per member of a list and the clone is paid over and over.
   */
  peek<T>(id: string, select: (account: ReadonlyAccount) => T): T | undefined;
  /** Find an account by case-insensitive display name (e.g. add-friend-by-name). */
  findByName(name: string): Account | undefined;
  /** Look an account up by the code the player can read off their own screen. */
  findByPublicCode(code: string): Account | undefined;
  /** All accounts (e.g. listing PvP opponents). */
  list(): Account[];
  /**
   * Remove an account entirely. Returns whether one was there.
   *
   * Only the pruner calls this (server/prune.ts), and only for an account that
   * has demonstrably never been played — see `isPruneCandidate` for the exact
   * bar. There is no undo.
   */
  delete(id: string): boolean;
}

/**
 * Maps an opaque session token to an account id. Issued on guest-create; the web sends it back as the `x-session` header so the server knows
 * which account a request belongs to. In-memory (cleared on restart, like the
 * rest of the demo state).
 */
/**
 * How long a session survives with NO use. Sliding, not absolute — every
 * `resolve` pushes it out again.
 *
 * 30 days, and the length is chosen by what a session actually IS here rather
 * than by a security default. A guest account is reachable ONLY through its
 * token: no password, no email. An absolute expiry would therefore
 * delete a player's whole account on a timer, which is a worse
 * outcome than the one the TTL exists to prevent. Sliding means someone who
 * plays is never signed out, while a token that leaks stops working 30 days
 * after its last legitimate use — and an abandoned account stops being counted
 * as a player who is here.
 */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The window "live players" means on the landing page. 15 minutes: long enough
 * to span a battle and a look at the shop, short enough that the number means
 * "now" rather than "this month".
 */
export const SESSION_ACTIVE_WINDOW_MS = 15 * 60 * 1000;

export interface SessionStore {
  create(accountId: string): string;
  resolve(token: string): string | undefined;
  drop(token: string): void;
  /**
   * Drop EVERY session of one account; returns how many were dropped.
   *
   * An account ban and an account deletion use it: a ban that leaves the
   * offender's session alive until their next request is not a ban.
   */
  dropByAccount(accountId: string): number;
  /** Sessions that have not expired. */
  count(): number;
  /**
   * Sessions used within `windowMs` — what "live players" means. `count()`
   * cannot answer that: a session is valid for a month, so it counts everyone
   * who has signed in recently rather than everyone who is here.
   */
  countActive(windowMs: number): number;
  /** Drop every expired session; returns how many. */
  prune(): number;
  /**
   * Does this account hold a session that has not expired?
   *
   * Nothing else answers it without a side effect: `dropByAccount` mutates,
   * and `countActive` is not keyed by account. The pruner needs to ask before
   * deleting — somebody sitting in the game right now is not abandoned, even
   * if their account looks untouched.
   */
  hasLiveSession(accountId: string): boolean;
}

/** Persistence boundary for guilds (their own store; accounts reference by id). */
export interface GuildStore {
  get(id: string): Guild | undefined;
  save(guild: Guild): void;
  /** Remove a guild (used when the last member leaves). */
  delete(id: string): void;
  /** All guilds (for the browse list). */
  list(): Guild[];
  /** Find a guild by case-insensitive name (uniqueness check). */
  findByName(name: string): Guild | undefined;
}

/**
 * Records the result of each processed request key so a retried/duplicated
 * request is applied exactly once (anti-abuse: no double reward grants).
 * Generic over the stored result type (runs, summons, ...).
 */
export interface IdempotencyStore<T> {
  get(key: string): T | undefined;
  record(key: string, result: T): void;
  /**
   * Forget one key. For a record whose key can never be presented again — a
   * `battleId` minted with randomUUID() inside the call that uses it, which
   * nothing outside ever holds — the record is unreachable from birth and
   * keeping it is pure memory. Exact key, not a prefix: the battleId is the
   * LAST segment, so prefix matching cannot address one battle, and doing it
   * by scan would be O(store) per battle swept.
   */
  remove(key: string): boolean;
}

/**
 * A store that can dump/restore its full state as a JSON-able value — used by the
 * file-snapshot persistence layer (`src/server/persistence.ts`). The real DB swap
 * makes this obsolete; until then it gives durability across restarts.
 */
export interface Persistable {
  serialize(): unknown;
  hydrate(data: unknown): void;
}

/**
 * A `Persistable` that can say whether it has been touched since it was last
 * written. Lets the flush skip re-serializing stores nothing has changed: the
 * snapshot is 5.3MB and one idle player used to make every 3s tick serialize
 * all of it to record a few kilobytes of session activity.
 *
 * Read `TrackedStore` below for the rules — in particular, why over-reporting
 * dirty is free and under-reporting is data loss.
 */
export interface DirtyTracked {
  isDirty(): boolean;
  /** Called by the persistence layer once this store's state has been captured. */
  markClean(): void;
}

/**
 * The dirty flag every snapshot store extends.
 *
 * GRANULARITY: per store, per mutating METHOD. Not "on save()" — `save()` is
 * one of some forty mutating methods across the thirteen store classes in the
 * snapshot, and `sessions.resolve()`, `chat.add()`, `notifications.push()` or
 * `bans.banAccount()` would all mark nothing. And not finer than a method
 * either: deciding whether a call REALLY changed the stored bytes means a deep
 * compare that costs about what serializing costs, which is the thing being
 * avoided. So any call that COULD change what `serialize()` returns marks the
 * whole store dirty, whether or not it actually did.
 *
 * That asymmetry is deliberate. A false positive costs one extra serialize. A
 * false negative is a change that never reaches disk — strictly worse than
 * serializing everything every time, which is what this replaces. When in
 * doubt, touch.
 *
 * Three things keep a missed `touch()` from becoming silent data loss:
 *   1. a store starts DIRTY, so one that never opts in is simply written every
 *      flush, exactly as before this existed;
 *   2. `Persistence` periodically ignores the flags entirely, re-serializes
 *      everything, and logs by name any store that claimed to be clean while
 *      its bytes had moved — see `auditIntervalMs` there;
 *   3. the shutdown flush never trusts a flag.
 *
 * The residual exposure is a missed mutation AND a hard kill inside one audit
 * interval. Several stores hand out live references (`ChatStore.list`,
 * `NotificationStore.list`, `ReportStore.getCaseFor`),
 * so a caller mutating one of those in place without going back through a
 * store method is exactly the case (2) exists to catch.
 */
export abstract class TrackedStore implements DirtyTracked {
  private dirtyFlag = true;

  /** Call from EVERY method that can change what `serialize()` returns. */
  protected touch(): void {
    this.dirtyFlag = true;
  }

  isDirty(): boolean {
    return this.dirtyFlag;
  }

  markClean(): void {
    this.dirtyFlag = false;
  }
}

/** Deep-ish clone so callers can mutate freely without aliasing stored state. */
/** Bare ids (pre-TTL saves) read as requests sent now; anything else is kept. */
function normalizeRequests(list: unknown): FriendRequest[] {
  if (!Array.isArray(list)) return [];
  const now = Date.now();
  return list.map((r) => (typeof r === "string" ? { id: r, at: now } : (r as FriendRequest)));
}

function cloneAccount(account: Account): Account {
  return {
    ...account,
    heroes: account.heroes.map((h) => ({
      ...h,
      ...(h.equipped ? { equipped: { ...h.equipped } } : {}),
    })),
    inventory: {
      scrolls: account.inventory.scrolls,
      premiumScrolls: account.inventory.premiumScrolls ?? 0, // back-compat: old saves lack this field
      items: { ...account.inventory.items },
    },
    gear: (account.gear ?? []).map((g) => ({ ...g })),
    dailyQuests: Object.fromEntries(
      Object.entries(account.dailyQuests).map(([id, q]) => [id, { ...q }]),
    ),
    // back-compat: old saves lack these four (weekly/monthly quests are new)
    // — defaulting the reset indices to -1 (config.ts's own "needs first
    // reset" sentinel) makes a loaded old account reconcile a fresh weekly/
    // monthly set on its very next quest interaction, same as a brand-new
    // account already does for daily.
    weeklyResetIndex: account.weeklyResetIndex ?? -1,
    weeklyQuests: Object.fromEntries(
      Object.entries(account.weeklyQuests ?? {}).map(([id, q]) => [id, { ...q }]),
    ),
    monthlyResetIndex: account.monthlyResetIndex ?? -1,
    monthlyQuests: Object.fromEntries(
      Object.entries(account.monthlyQuests ?? {}).map(([id, q]) => [id, { ...q }]),
    ),
    dungeonWins: { ...account.dungeonWins },
    // Cloned per island: recordStageClear mutates the inner objects.
    ...(account.stageClears
      ? { stageClears: Object.fromEntries(Object.entries(account.stageClears).map(([k, v]) => [k, { ...v }])) }
      : {}),
    // back-compat: old saves lack this field. Cloned per entry, not shared —
    // the caller mutates the copy and saves it back.
    openBattles: (account.openBattles ?? []).map((b) => ({ ...b })),
    unlockedRegions: [...(account.unlockedRegions ?? [])], // back-compat: old saves lack this field
    redeemedCodes: [...(account.redeemedCodes ?? [])], // back-compat: old saves lack this field
    activeTeam: [...account.activeTeam],
    defenseTeam: [...account.defenseTeam],
    // back-compat: old saves lack this field. Until the arena and guild-war
    // teams were split, `defenseTeam` WAS the guild-war team, so an old save
    // keeps defending its guild with the heroes it picked for that.
    guildDefenseTeam: [...(account.guildDefenseTeam ?? account.defenseTeam)],
    friends: [...account.friends],
    // Copied per ENTRY now that a request is an object: a spread of the array
    // alone would hand every caller the stored request objects themselves.
    friendRequestsIn: (account.friendRequestsIn ?? []).map((r) => ({ ...r })),
    friendRequestsOut: (account.friendRequestsOut ?? []).map((r) => ({ ...r })),
  };
}

export class InMemoryAccountRepository extends TrackedStore implements AccountRepository, Persistable {
  private readonly accounts = new Map<string, Account>();
  /** publicCode -> accountId. The uniqueness index; rebuilt on hydrate. */
  private readonly byCode = new Map<string, string>();

  get(id: string): Account | undefined {
    const stored = this.accounts.get(id);
    return stored ? cloneAccount(stored) : undefined;
  }

  /**
   * Assign a public code, unique across this repository.
   *
   * It lives HERE and not in `createAccount` for two reasons: `config.ts` is
   * imported by the web client and must not touch `node:crypto`, and the
   * repository is the only thing that knows every existing code — so it is the
   * only place uniqueness can actually be enforced rather than hoped for.
   *
   * A collision at 32^8 is vanishingly unlikely; the loop exists because
   * "unlikely" is not "impossible" and the cost of being wrong is two accounts
   * a support ticket cannot tell apart.
   */
  private assignPublicCode(): string {
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = generatePublicCode();
      if (!this.byCode.has(code)) return code;
    }
    // Ten collisions in a row is not luck, it is a broken RNG.
    throw new Error("could not generate a unique public account code");
  }

  save(account: Account): void {
    this.touch();
    if (!account.publicCode) {
      // Written back onto the CALLER'S object too, not just the stored copy:
      // a fresh account is usually returned straight to the client, and
      // re-reading it just to learn its own code would be a trap.
      account.publicCode = this.assignPublicCode();
    }
    const stored = cloneAccount(account);
    this.accounts.set(stored.id, stored);
    this.byCode.set(stored.publicCode!, stored.id);
  }

  findByName(name: string): Account | undefined {
    const needle = name.trim().toLowerCase();
    const found = [...this.accounts.values()].find((a) => a.name.toLowerCase() === needle);
    return found ? cloneAccount(found) : undefined;
  }

  findByPublicCode(code: string): Account | undefined {
    const id = this.byCode.get(normalizePublicCode(code));
    return id ? this.get(id) : undefined;
  }

  list(): Account[] {
    return [...this.accounts.values()].map(cloneAccount);
  }

  project<T>(select: (account: ReadonlyAccount) => T): T[] {
    const out: T[] = [];
    for (const a of this.accounts.values()) out.push(select(a as ReadonlyAccount));
    return out;
  }

  peek<T>(id: string, select: (account: ReadonlyAccount) => T): T | undefined {
    const a = this.accounts.get(id);
    return a === undefined ? undefined : select(a as ReadonlyAccount);
  }

  delete(id: string): boolean {
    const stored = this.accounts.get(id);
    if (!stored) return false;
    this.touch();
    this.accounts.delete(id);
    // Free the public code too, or the uniqueness index leaks a row per
    // deleted account and that code can never be issued again.
    if (stored.publicCode) this.byCode.delete(stored.publicCode);
    return true;
  }

  serialize(): unknown {
    return [...this.accounts.values()];
  }
  hydrate(data: unknown): void {
    this.touch();
    this.accounts.clear();
    this.byCode.clear();
    for (const a of (data as Account[] | undefined) ?? []) {
      // Backfill on load rather than lazily on first read: "first read" is
      // scattered across every route, and two of them racing would hand out
      // two codes for one account. Once here, deterministically.
      if (!a.publicCode) a.publicCode = this.assignPublicCode();
      // The id's shape is the only record a pre-`kind` snapshot has of what an
      // account is — the one place that is still allowed to read it, once.
      if (!a.kind) a.kind = legacyKindFromId(a.id);
      // Backfilled to NOW, not 0 — the same call `lastSeen` makes below. A
      // snapshot written before this field existed says nothing about age, and
      // reading it as "created at the epoch" would make every pre-existing
      // account instantly prunable on the deploy that ships this.
      if (!a.createdAt) a.createdAt = Date.now();
      // Saved before the tutorial grew past its single step. The old tutorial
      // was finished at `tutorialStep >= 1`, so that is what `done` means for
      // such a record; without this, every player who had finished it would
      // be dropped into the middle of the new one and paid again at its end.
      if (a.tutorialDone === undefined) a.tutorialDone = a.tutorialStep >= 1;
      // Gear saved before `cleric` / `itemId` existed (see legacyGear.ts).
      for (const g of a.gear ?? []) migrateGear(g);
      // Dungeon wins and quest progress saved under the ids before the
      // rename of 2026-10-03 (legacyDungeonIds.ts): without this every player
      // loses their wins - and with them the quick play unlock - and
      // their quest progress and claims.
      migrateAccountIds(a);
      // Rows reached by level before rows opened by clears (stageGate.ts):
      // AFTER the id migration, which is what puts old wins under the ids
      // the row table names.
      backfillStageClears(a, DEFAULT_CONFIG);
      // A player who sold the tutorial's ring before the sale was refused
      // (tutorialGear.ts) stands on `equip-ring` with nothing to wear and
      // could never pass it: a new ring, once, on the next load.
      repairTutorialGear(a, DEFAULT_CONFIG);
      // Friend requests were bare id strings before they could expire. Stamped
      // with NOW for the same reason `createdAt` is: a snapshot written before
      // the field says nothing about age, and reading it as the epoch would
      // expire every pending request on the deploy that ships this.
      a.friendRequestsIn = normalizeRequests(a.friendRequestsIn);
      a.friendRequestsOut = normalizeRequests(a.friendRequestsOut);
      this.accounts.set(a.id, a);
      this.byCode.set(a.publicCode, a.id);
    }
  }
}

interface SessionRecord {
  accountId: string;
  /** Last time this token was used — what the sliding TTL is measured from. */
  lastSeen: number;
}

/**
 * A token's SHA-256, which is what the store keeps.
 *
 * The token used to be the map key, so every live token went into the snapshot
 * and every backup in plain text - reading one of those files handed over
 * working sessions. A hash recognises the token a client presents and is
 * useless to a reader: the tokens are 24 random bytes, so there is nothing to
 * guess back. Sessions written before this change no longer resolve; they
 * expire on their own and a player simply signs in again.
 */
function sessionKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export class InMemorySessionStore extends TrackedStore implements SessionStore, Persistable {
  /** Keyed by `sessionKey(token)`, never by the token. */
  private readonly sessions = new Map<string, SessionRecord>();

  /**
   * `now` is injectable so a test can age a session without waiting a month.
   * It defaults to the real clock rather than taking a `Clock` dependency,
   * because every other store in this file is constructed with no arguments
   * and one of them growing a required one would be a change to eight call
   * sites for no gain.
   */
  constructor(private readonly now: () => number = Date.now) {
    super();
  }

  create(accountId: string): string {
    this.touch();
    const token = randomBytes(24).toString("hex");
    // Pruning here rather than on a timer: a session store with no traffic has
    // nothing to prune, and this is the only place the map grows.
    this.prune();
    this.sessions.set(sessionKey(token), { accountId, lastSeen: this.now() });
    return token;
  }

  /**
   * Resolve a token AND slide its expiry forward. The two are deliberately one
   * operation: the alternative is a separate "touch" call that some caller
   * eventually forgets, and a session that silently stops sliding expires
   * under an active player.
   */
  resolve(token: string): string | undefined {
    const key = sessionKey(token);
    const rec = this.sessions.get(key);
    if (!rec) return undefined;
    this.touch(); // slides lastSeen (or expires the row) either way
    const now = this.now();
    if (now - rec.lastSeen > SESSION_TTL_MS) {
      this.sessions.delete(key);
      return undefined;
    }
    rec.lastSeen = now;
    return rec.accountId;
  }

  drop(token: string): void {
    this.touch();
    this.sessions.delete(sessionKey(token));
  }

  dropByAccount(accountId: string): number {
    this.touch();
    let dropped = 0;
    for (const [key, rec] of [...this.sessions]) {
      if (rec.accountId !== accountId) continue;
      this.sessions.delete(key);
      dropped += 1;
    }
    return dropped;
  }

  count(): number {
    this.prune();
    return this.sessions.size;
  }

  countActive(windowMs: number): number {
    const cutoff = this.now() - windowMs;
    let n = 0;
    for (const rec of this.sessions.values()) if (rec.lastSeen >= cutoff) n += 1;
    return n;
  }

  /**
   * The newest use of any of an account's sessions, per account - what the
   * admin panel shows as "last seen" and sorts its recent list by. Read-only:
   * it neither slides nor prunes anything.
   */
  lastSeenByAccount(): Map<string, number> {
    const out = new Map<string, number>();
    for (const rec of this.sessions.values()) {
      if ((out.get(rec.accountId) ?? -1) < rec.lastSeen) out.set(rec.accountId, rec.lastSeen);
    }
    return out;
  }

  hasLiveSession(accountId: string): boolean {
    const cutoff = this.now() - SESSION_TTL_MS;
    for (const rec of this.sessions.values()) {
      if (rec.accountId === accountId && rec.lastSeen >= cutoff) return true;
    }
    return false;
  }

  prune(): number {
    const cutoff = this.now() - SESSION_TTL_MS;
    let dropped = 0;
    // Touching unconditionally rather than only when something was dropped:
    // `count()` and `create()` both prune, and the two callers that do not
    // (`countActive`, `hasLiveSession`) never reach here.
    this.touch();
    for (const [key, rec] of [...this.sessions]) {
      if (rec.lastSeen >= cutoff) continue;
      this.sessions.delete(key);
      dropped += 1;
    }
    return dropped;
  }

  serialize(): unknown {
    return [...this.sessions].map(([key, r]) => [key, r.accountId, r.lastSeen]);
  }
  hydrate(data: unknown): void {
    this.touch();
    this.sessions.clear();
    const now = this.now();
    for (const row of (data as unknown[] | undefined) ?? []) {
      const [key, id, lastSeen] = row as [string, string, number | undefined];
      // A snapshot written before `lastSeen` existed has no age to restore.
      // Treated as seen NOW rather than as expired: a restart must not sign
      // everyone out, and the alternative reading (age 0 = epoch) would.
      this.sessions.set(key, { accountId: id, lastSeen: typeof lastSeen === "number" ? lastSeen : now });
    }
    this.prune();
  }
}

/**
 * Banlist (operator-managed): banned account ids. A banned account's live
 * session is rejected at the door. Persisted with the snapshot.
 */
export interface BanStore {
  banAccount(id: string): void;
  unbanAccount(id: string): void;
  isAccountBanned(id: string): boolean;
  list(): { accounts: string[] };
}

export class InMemoryBanStore extends TrackedStore implements BanStore, Persistable {
  private readonly accounts = new Set<string>();

  banAccount(id: string): void {
    this.touch();
    this.accounts.add(id);
  }
  unbanAccount(id: string): void {
    this.touch();
    this.accounts.delete(id);
  }
  isAccountBanned(id: string): boolean {
    return this.accounts.has(id);
  }
  list(): { accounts: string[] } {
    return { accounts: [...this.accounts] };
  }

  serialize(): unknown {
    return { accounts: [...this.accounts] };
  }
  hydrate(data: unknown): void {
    this.touch();
    const d = (data as { accounts?: string[] } | undefined) ?? {};
    this.accounts.clear();
    for (const a of d.accounts ?? []) this.accounts.add(a);
  }
}

export class InMemoryIdempotencyStore<T> extends TrackedStore implements IdempotencyStore<T>, Persistable {
  private readonly entries = new Map<string, T>();

  get(key: string): T | undefined {
    return this.entries.get(key);
  }

  record(key: string, result: T): void {
    this.touch();
    this.entries.set(key, result);
  }

  remove(key: string): boolean {
    const had = this.entries.delete(key);
    if (had) this.touch();
    return had;
  }

  removeByPrefix(prefix: string): number {
    this.touch();
    let n = 0;
    for (const k of [...this.entries.keys()]) {
      if (k.startsWith(prefix)) {
        this.entries.delete(k);
        n += 1;
      }
    }
    return n;
  }

  serialize(): unknown {
    return [...this.entries.entries()];
  }
  hydrate(data: unknown): void {
    this.touch();
    this.entries.clear();
    for (const [k, v] of (data as [string, T][] | undefined) ?? []) this.entries.set(k, v);
  }
}

/** Clone a guild so callers can't mutate stored state via the returned object. */
/**
 * A guild the caller may mutate without touching the stored one.
 *
 * The spread alone is NOT enough: `kickedAt` is a record and `joinRequests`
 * and `invites` are arrays, so a shallow copy hands every caller the store's own objects —
 * a caller that pushed a request onto the copy would have written it into the
 * store without saving, and `save()` would then "record" what was already
 * there. Every mutable field is copied here.
 */
function cloneGuild(guild: Guild): Guild {
  return {
    ...guild,
    memberIds: [...guild.memberIds],
    ...(guild.kickedAt ? { kickedAt: { ...guild.kickedAt } } : {}),
    ...(guild.roles ? { roles: { ...guild.roles } } : {}),
    ...(guild.joinRequests ? { joinRequests: guild.joinRequests.map((r) => ({ ...r })) } : {}),
    ...(guild.invites ? { invites: guild.invites.map((r) => ({ ...r })) } : {}),
  };
}

export class InMemoryGuildStore extends TrackedStore implements GuildStore, Persistable {
  private readonly guilds = new Map<string, Guild>();

  get(id: string): Guild | undefined {
    const stored = this.guilds.get(id);
    return stored ? cloneGuild(stored) : undefined;
  }

  save(guild: Guild): void {
    this.touch();
    this.guilds.set(guild.id, cloneGuild(guild));
  }

  delete(id: string): void {
    this.touch();
    this.guilds.delete(id);
  }

  list(): Guild[] {
    return [...this.guilds.values()].map(cloneGuild);
  }

  findByName(name: string): Guild | undefined {
    const needle = name.trim().toLowerCase();
    const found = [...this.guilds.values()].find((g) => g.name.toLowerCase() === needle);
    return found ? cloneGuild(found) : undefined;
  }

  serialize(): unknown {
    return [...this.guilds.values()];
  }
  hydrate(data: unknown): void {
    this.touch();
    this.guilds.clear();
    for (const g of (data as Guild[] | undefined) ?? []) this.guilds.set(g.id, withoutStaleRoles(g));
  }
}

/**
 * A rank belongs to a member. alpha.3 knows no ranks: after a code-only
 * rollback (docs/RESTORE.md) it keeps `roles` in the file but
 * does not drop a rank when its holder leaves or is kicked, and `roleOf` reads
 * `roles` alone - so a deputy who left under alpha.3 would be a deputy again
 * the day they rejoined. Found 2026-10-18 rolling an alpha.4 data dir back.
 */
function withoutStaleRoles(guild: Guild): Guild {
  if (!guild.roles) return guild;
  const members = new Set(guild.memberIds);
  const kept = Object.entries(guild.roles).filter(([id]) => members.has(id) && id !== guild.leaderId);
  if (kept.length === Object.keys(guild.roles).length) return guild;
  return { ...guild, roles: Object.fromEntries(kept) };
}
