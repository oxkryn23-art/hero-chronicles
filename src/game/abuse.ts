/**
 * Anti-abuse: what the server remembers about WHERE an account plays from, and
 * the patterns it marks for a person to review.
 *
 * IT NEVER ACTS. Nothing here bans, mutes, refuses a request or changes an
 * account. A household, a school or a cafe is several real players behind one
 * address, and a family shares a laptop; every pattern below has an innocent
 * reading, so the only thing the server does with one is write it down (the
 * review log, `GET /api/admin/abuse`) for the operator to look at by hand. The
 * rate limits that DO refuse requests live in `src/server/index.ts`, "RATE
 * LIMITS", and they answer 429 for a minute - they never mark anything.
 *
 * WHAT IS STORED, AND FOR HOW LONG.
 *  - Addresses only as a keyed hash (HMAC-SHA256 with a server-only salt,
 *    truncated), never readable: the address itself is in no file and no
 *    response. The /24 (IPv4) or /48 (IPv6) network the same way.
 *  - The device id the web client sends in `x-device` (a random id it keeps in
 *    localStorage - it says "the same browser", nothing about the person), also
 *    hashed.
 *  - Every sighting is dropped `retentionDays` after it was last seen, and the
 *    PvP results on the same clock; deleting an account forgets
 *    everything about it (`forgetAccount`).
 * The hash is only as private as the salt: the IPv4 space is small enough to
 * try every address against a known salt. The salt is therefore derived from
 * SEED_SALT, the server-only secret (src/server/world.ts), and never sent.
 *
 * WHAT IS MARKED (reasons, `AbuseReason`):
 *  - many accounts on one address, or on one network
 *  - many accounts CREATED from one address in a short window
 *  - several accounts on one device
 *  - two accounts that keep meeting in PvP with one of them always losing
 *    (Elo farming through an alt), stricter when the two are linked
 *  - a chat account the chat put on a temporary mute for spamming
 *  - an account whose Arena minigame times show a pattern no person makes
 *    (minigame.ts minigameReviewPattern), as the minigame's own review marks it
 * "Linked" means: seen on the same address or the same device within the
 * retention. A shared network alone is not a link - it is too broad.
 */

import { createHmac } from "node:crypto";
import type { Clock } from "./clock";
import type { MinigameReviewFlag } from "./minigame";
import { TrackedStore, type AccountRepository, type Persistable } from "./repository";
import type { Account, GameConfig } from "./types";

export type AbuseReason =
  | "shared-address"
  | "shared-network"
  | "signup-burst"
  | "shared-device"
  | "pvp-one-sided"
  | "pvp-trading"
  | "pvp-repeated-pair"
  | "chat-spam"
  | "minigame-inhuman";

export const ABUSE_REASON_LABELS: Record<AbuseReason, string> = {
  "shared-address": "Many accounts on one address",
  "shared-network": "Many accounts on one network",
  "signup-burst": "Many accounts created from one address in a short time",
  "shared-device": "Several accounts on one device",
  "pvp-one-sided": "Keeps meeting the same opponent in PvP, one side always loses",
  "pvp-trading": "Trades PvP wins with the same opponent, the winner swapping each time",
  "pvp-repeated-pair": "Meets the same PvP opponent far more often in a day than a queue would pair them",
  "chat-spam": "Temporarily muted in chat for spamming",
  "minigame-inhuman": "Arena minigame times no person makes, again and again",
};

/** One sighting of an address (or network, or device) hash on an account. */
interface Sighting {
  h: string;
  /** The network hash, for an address sighting. */
  net?: string;
  first: number;
  last: number;
}

interface Trace {
  addrs: Sighting[];
  devices: Sighting[];
  /** Where and when the account was created - kept only while it is in retention. */
  signup?: { addr: string; at: number };
  /** Temporary chat mutes, newest last. */
  chatMutes?: number[];
  /** Arena minigame results that came in on a pattern no person makes (minigame.ts), newest last. */
  minigameMarks?: number[];
}

export type PvpKind = "ranked" | "trial";

interface PairResult {
  at: number;
  kind: PvpKind;
  winner: string | null;
}

interface Pair {
  a: string;
  b: string;
  results: PairResult[];
}

export interface AbuseReview {
  at: number;
  by: string;
  note: string;
}

export interface FlagReason {
  reason: AbuseReason;
  label: string;
  detail: string;
  /** The other accounts this reason is about (capped). */
  related: string[];
}

/** A pattern crossing its threshold for the first time in the retention - one line of the review log. */
export interface RaisedFlag {
  reason: AbuseReason;
  accounts: string[];
  detail: string;
  at: number;
}

const RELATED_CAP = 50;
/** A sighting's `last` is refreshed at most this often: it is touched on every request. */
const LAST_SEEN_RESOLUTION_MS = 10 * 60_000;
const DAY_MS = 86_400_000;

// ── addresses ───────────────────────────────────────────────────────────────

/**
 * An address in one canonical spelling, or null for one there is nothing to
 * learn from: none at all ("anon", the test harness), loopback (every request
 * of a server whose proxy setting is wrong, and every local tool - recording
 * it would link every account on the server to every other), or unparseable.
 */
export function canonicalAddress(raw: string): string | null {
  let ip = raw.trim().toLowerCase();
  if (!ip || ip === "anon") return null;
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped) ip = mapped[1]!;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.some((p) => p > 255)) return null;
    if (parts[0] === 127 || parts[0] === 0) return null;
    return parts.join(".");
  }
  const groups = expandIpv6(ip);
  if (!groups) return null;
  if (groups.every((g, i) => (i < 7 ? g === 0 : g === 1)) || groups.every((g) => g === 0)) return null;
  return groups.map((g) => g.toString(16)).join(":");
}

function expandIpv6(ip: string): number[] | null {
  if (!/^[0-9a-f:]+$/.test(ip) || !ip.includes(":")) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parse = (s: string) => (s ? s.split(":") : []);
  const head = parse(halves[0]!);
  const tail = halves.length === 2 ? parse(halves[1]!) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  const nums = all.map((g) => (g.length >= 1 && g.length <= 4 ? parseInt(g, 16) : NaN));
  return nums.some((n) => Number.isNaN(n)) ? null : nums;
}

/** The network an address belongs to: the /24 of an IPv4 address, the /48 of an IPv6 one. */
export function networkOf(canonical: string): string {
  if (canonical.includes(".")) return `${canonical.split(".").slice(0, 3).join(".")}.0/24`;
  return `${canonical.split(":").slice(0, 3).join(":")}::/48`;
}

/** What `x-device` may be: the web client's random id. Anything else is ignored. */
export const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

// ── the store ──────────────────────────────────────────────────────────────

export class AbuseStore extends TrackedStore implements Persistable {
  traces = new Map<string, Trace>();
  pairs = new Map<string, Pair>();
  /** `${reason}:${group}` -> when it was written to the review log. */
  raised = new Map<string, number>();
  reviews = new Map<string, AbuseReview>();

  /** hash -> accounts, rebuilt from `traces`; never serialized. */
  readonly byAddr = new Map<string, Set<string>>();
  readonly byNet = new Map<string, Set<string>>();
  readonly byDevice = new Map<string, Set<string>>();

  changed(): void {
    this.touch();
  }

  trace(accountId: string): Trace {
    let t = this.traces.get(accountId);
    if (!t) {
      t = { addrs: [], devices: [] };
      this.traces.set(accountId, t);
    }
    return t;
  }

  rebuildIndexes(): void {
    this.byAddr.clear();
    this.byNet.clear();
    this.byDevice.clear();
    for (const [id, t] of this.traces) {
      for (const s of t.addrs) {
        add(this.byAddr, s.h, id);
        if (s.net) add(this.byNet, s.net, id);
      }
      for (const s of t.devices) add(this.byDevice, s.h, id);
    }
  }

  serialize(): unknown {
    return {
      v: 1,
      traces: Object.fromEntries(this.traces),
      pairs: [...this.pairs.values()],
      raised: Object.fromEntries(this.raised),
      reviews: Object.fromEntries(this.reviews),
    };
  }

  hydrate(data: unknown): void {
    const d = (data ?? {}) as {
      traces?: Record<string, Trace>;
      pairs?: Pair[];
      raised?: Record<string, number>;
      reviews?: Record<string, AbuseReview>;
    };
    this.traces = new Map(
      Object.entries(d.traces ?? {}).map(([id, t]) => [id, { ...t, addrs: t.addrs ?? [], devices: t.devices ?? [] }]),
    );
    this.pairs = new Map((d.pairs ?? []).map((p) => [pairKey(p.a, p.b), p]));
    this.raised = new Map(Object.entries(d.raised ?? {}));
    this.reviews = new Map(Object.entries(d.reviews ?? {}));
    this.rebuildIndexes();
    this.markClean();
  }
}

function add(index: Map<string, Set<string>>, key: string, id: string): void {
  let set = index.get(key);
  if (!set) {
    set = new Set();
    index.set(key, set);
  }
  set.add(id);
}

function remove(index: Map<string, Set<string>>, key: string, id: string): void {
  const set = index.get(key);
  if (!set) return;
  set.delete(id);
  if (set.size === 0) index.delete(key);
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

// ── the service ────────────────────────────────────────────────────────────

export interface AbuseSink {
  raised(flag: RaisedFlag): void;
}

export interface AbuseServiceDeps {
  store: AbuseStore;
  clock: Clock;
  config: GameConfig;
  accounts: AccountRepository;
  /** The hashing key. Server-only; see the header. */
  salt: string;
  /** Where a newly raised flag is written for the operator (world.ts: a log file + console). */
  sink: AbuseSink;
}

export interface FlaggedAccountView {
  accountId: string;
  name: string | null;
  publicCode: string | null;
  kind: string | null;
  createdAt: number | null;
  reasons: FlagReason[];
  linked: Array<{ accountId: string; name: string | null; via: Array<"address" | "device"> }>;
  reviewed: AbuseReview | null;
  minigame: { played: number; passRate: number | null; medianMs: number | null } | null;
}

export class AbuseService {
  /** raw address -> its hashes. In memory only, bounded; the hot path hashes each address once. */
  private readonly addrCache = new Map<string, { addr: string; net: string } | null>();
  private readonly deviceCache = new Map<string, string>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: AbuseServiceDeps) {}

  private get cfg() {
    return this.deps.config.abuse;
  }

  private hash(kind: string, value: string): string {
    return createHmac("sha256", this.deps.salt).update(`${kind}:${value}`).digest("hex").slice(0, 24);
  }

  /** The address's hashes, or null when there is nothing to record (see `canonicalAddress`). */
  hashAddress(raw: string): { addr: string; net: string } | null {
    const cached = this.addrCache.get(raw);
    if (cached !== undefined) return cached;
    const ip = canonicalAddress(raw);
    const out = ip ? { addr: this.hash("a", ip), net: this.hash("n", networkOf(ip)) } : null;
    if (this.addrCache.size >= 10_000) this.addrCache.clear();
    this.addrCache.set(raw, out);
    return out;
  }

  hashDevice(raw: string | undefined): string | null {
    if (!raw || !DEVICE_ID_PATTERN.test(raw)) return null;
    let h = this.deviceCache.get(raw);
    if (!h) {
      h = this.hash("d", raw);
      if (this.deviceCache.size >= 10_000) this.deviceCache.clear();
      this.deviceCache.set(raw, h);
    }
    return h;
  }

  private isBot(accountId: string): boolean {
    const a = this.deps.accounts.get(accountId);
    return accountId.startsWith("bot:") || a?.kind === "bot" || a?.kind === "infra";
  }

  /**
   * An authenticated request from `accountId`. Runs on every request, so it
   * does the least it can: two cached hashes, and a store write only when the
   * sighting is new or its `last` is over ten minutes old.
   */
  seen(accountId: string, address: string, device?: string): void {
    if (this.isBot(accountId)) return;
    const now = this.deps.clock.now();
    const a = this.hashAddress(address);
    const d = this.hashDevice(device);
    if (!a && !d) return;
    const { store } = this.deps;
    const t = store.trace(accountId);
    if (a) {
      const s = t.addrs.find((x) => x.h === a.addr);
      if (s) {
        if (now - s.last >= LAST_SEEN_RESOLUTION_MS) {
          s.last = now;
          store.changed();
        }
      } else {
        t.addrs.push({ h: a.addr, net: a.net, first: now, last: now });
        add(store.byAddr, a.addr, accountId);
        add(store.byNet, a.net, accountId);
        this.capSightings(accountId, t.addrs, this.cfg.maxAddressesPerAccount, true);
        store.changed();
        this.checkGroup("shared-address", a.addr, store.byAddr, this.cfg.sharedAddressAccounts, now);
        this.checkGroup("shared-network", a.net, store.byNet, this.cfg.sharedNetworkAccounts, now);
      }
    }
    if (d) {
      const s = t.devices.find((x) => x.h === d);
      if (s) {
        if (now - s.last >= LAST_SEEN_RESOLUTION_MS) {
          s.last = now;
          store.changed();
        }
      } else {
        t.devices.push({ h: d, first: now, last: now });
        add(store.byDevice, d, accountId);
        this.capSightings(accountId, t.devices, this.cfg.maxDevicesPerAccount, false);
        store.changed();
        this.checkGroup("shared-device", d, store.byDevice, this.cfg.sharedDeviceAccounts, now);
      }
    }
  }

  /** Keep an account's list bounded: the stalest sighting goes first. */
  private capSightings(accountId: string, list: Sighting[], max: number, isAddr: boolean): void {
    while (list.length > max) {
      let oldest = 0;
      for (let i = 1; i < list.length; i++) if (list[i]!.last < list[oldest]!.last) oldest = i;
      const [gone] = list.splice(oldest, 1);
      if (!gone) break;
      this.unindex(accountId, gone, isAddr, list);
    }
  }

  private unindex(accountId: string, gone: Sighting, isAddr: boolean, remaining: Sighting[]): void {
    const { store } = this.deps;
    if (isAddr) {
      remove(store.byAddr, gone.h, accountId);
      if (gone.net && !remaining.some((s) => s.net === gone.net)) remove(store.byNet, gone.net, accountId);
    } else {
      remove(store.byDevice, gone.h, accountId);
    }
  }

  private checkGroup(reason: AbuseReason, key: string, index: Map<string, Set<string>>, threshold: number, now: number): void {
    const members = index.get(key);
    if (!members || members.size < threshold) return;
    this.raise(`${reason}:${key}`, {
      reason,
      accounts: [...members].slice(0, RELATED_CAP),
      detail: `${members.size} accounts`,
      at: now,
    });
  }

  private raise(key: string, flag: RaisedFlag): void {
    if (this.deps.store.raised.has(key)) return;
    this.deps.store.raised.set(key, flag.at);
    this.deps.store.changed();
    try {
      this.deps.sink.raised(flag);
    } catch {
      // The log is the operator's; failing to write it must never fail the request.
    }
  }

  /** A new account was just created by a request from `address`. */
  signedUp(accountId: string, address: string, device?: string): void {
    if (this.isBot(accountId)) return;
    const now = this.deps.clock.now();
    this.seen(accountId, address, device);
    const a = this.hashAddress(address);
    if (!a) return;
    const t = this.deps.store.trace(accountId);
    if (t.signup) return;
    t.signup = { addr: a.addr, at: now };
    this.deps.store.changed();
    const windowMs = this.cfg.signupWindowHours * 3_600_000;
    const recent = this.signupsFrom(a.addr).filter((s) => now - s.at <= windowMs);
    if (recent.length >= this.cfg.signupsPerAddress) {
      this.raise(`signup-burst:${a.addr}:${Math.floor(now / windowMs)}`, {
        reason: "signup-burst",
        accounts: recent.map((s) => s.id).slice(0, RELATED_CAP),
        detail: `${recent.length} accounts created from one address within ${this.cfg.signupWindowHours} h`,
        at: now,
      });
    }
  }

  private signupsFrom(addr: string): Array<{ id: string; at: number }> {
    const out: Array<{ id: string; at: number }> = [];
    for (const id of this.deps.store.byAddr.get(addr) ?? []) {
      const s = this.deps.store.traces.get(id)?.signup;
      if (s && s.addr === addr) out.push({ id, at: s.at });
    }
    return out;
  }

  /** Two accounts share an address or a device within the retention. */
  linkedVia(a: string, b: string): Array<"address" | "device"> {
    const ta = this.deps.store.traces.get(a);
    const tb = this.deps.store.traces.get(b);
    if (!ta || !tb) return [];
    const via: Array<"address" | "device"> = [];
    if (ta.addrs.some((x) => tb.addrs.some((y) => y.h === x.h))) via.push("address");
    if (ta.devices.some((x) => tb.devices.some((y) => y.h === x.h))) via.push("device");
    return via;
  }

  /** A live PvP match (ranked or the event's) settled. */
  pvpResult(r: { kind: PvpKind; a: string; b: string; winner: string | null }): void {
    if (r.a === r.b || this.isBot(r.a) || this.isBot(r.b)) return;
    const now = this.deps.clock.now();
    const key = pairKey(r.a, r.b);
    const { store } = this.deps;
    let pair = store.pairs.get(key);
    if (!pair) {
      const [a, b] = r.a < r.b ? [r.a, r.b] : [r.b, r.a];
      pair = { a, b, results: [] };
      store.pairs.set(key, pair);
    }
    pair.results.push({ at: now, kind: r.kind, winner: r.winner });
    while (pair.results.length > this.cfg.maxResultsPerPair) pair.results.shift();
    store.changed();

    const linked = this.linkedVia(r.a, r.b).length > 0;
    const verdict = this.pairVerdict(pair, now, linked);
    if (verdict) {
      this.raise(`pvp-one-sided:${key}`, { reason: "pvp-one-sided", accounts: [pair.a, pair.b], detail: verdict.detail, at: now });
    }
    const trading = this.tradingVerdict(pair, now);
    if (trading) {
      this.raise(`pvp-trading:${key}`, { reason: "pvp-trading", accounts: [pair.a, pair.b], detail: trading, at: now });
    }
    const repeated = this.repeatedVerdict(pair, now);
    if (repeated) {
      this.raise(`pvp-repeated-pair:${key}:${repeated.day}`, { reason: "pvp-repeated-pair", accounts: [pair.a, pair.b], detail: repeated.detail, at: now });
    }
  }

  /**
   * Win trading with the winner swapping: A and
   * B taking turns to win passes the one-sided share untouched. Decided
   * matches in the window, in order; marked when there are enough of them,
   * each side won at least two, and the winner changed between consecutive
   * results at least `pvpTradeAlternateShare` of the time. Real rivals swap
   * about half the time, a script that splits the wins nearly always.
   */
  private tradingVerdict(pair: Pair, now: number): string | null {
    const windowMs = this.cfg.pvpWindowDays * DAY_MS;
    const decided = pair.results.filter((x) => now - x.at <= windowMs && x.winner !== null);
    if (decided.length < this.cfg.pvpTradeMinMatches) return null;
    const winsA = decided.filter((x) => x.winner === pair.a).length;
    const winsB = decided.length - winsA;
    if (winsA < 2 || winsB < 2) return null;
    let swaps = 0;
    for (let i = 1; i < decided.length; i++) if (decided[i]!.winner !== decided[i - 1]!.winner) swaps += 1;
    const share = swaps / (decided.length - 1);
    if (share < this.cfg.pvpTradeAlternateShare) return null;
    return `${pair.a} and ${pair.b} split ${decided.length} matches ${winsA}-${winsB} in ${this.cfg.pvpWindowDays} days, the winner swapping ${Math.round(share * 100)} % of the time`;
  }

  /** The same pair met `pvpPairMatchesPerDay` times or more on one server day of the window: the busiest such day. */
  private repeatedVerdict(pair: Pair, now: number): { day: number; detail: string } | null {
    const windowMs = this.cfg.pvpWindowDays * DAY_MS;
    const perDay = new Map<number, number>();
    for (const x of pair.results) {
      if (now - x.at > windowMs) continue;
      const d = Math.floor(x.at / DAY_MS);
      perDay.set(d, (perDay.get(d) ?? 0) + 1);
    }
    let best: { day: number; n: number } | null = null;
    for (const [day, n] of perDay) if (n >= this.cfg.pvpPairMatchesPerDay && (!best || n > best.n)) best = { day, n };
    if (!best) return null;
    return { day: best.day, detail: `${pair.a} and ${pair.b} met ${best.n} times on ${new Date(best.day * DAY_MS).toISOString().slice(0, 10)}` };
  }

  private pairVerdict(pair: Pair, now: number, linked: boolean): { detail: string; loser: string } | null {
    const windowMs = this.cfg.pvpWindowDays * DAY_MS;
    const recent = pair.results.filter((x) => now - x.at <= windowMs);
    const n = recent.length;
    if (n === 0) return null;
    const winsA = recent.filter((x) => x.winner === pair.a).length;
    const winsB = recent.filter((x) => x.winner === pair.b).length;
    const top = Math.max(winsA, winsB);
    const share = top / n;
    const hit = linked
      ? n >= this.cfg.pvpLinkedMinMatches && share >= this.cfg.pvpLinkedOneSidedShare
      : n >= this.cfg.pvpAnyMinMatches && share >= this.cfg.pvpAnyOneSidedShare;
    if (!hit) return null;
    const [winner, loser] = winsA >= winsB ? [pair.a, pair.b] : [pair.b, pair.a];
    return {
      loser,
      detail: `${loser} lost ${top} of ${n} matches to ${winner} in ${this.cfg.pvpWindowDays} days${linked ? " (linked accounts)" : ""}`,
    };
  }

  /** The chat put `accountId` on a temporary mute (chat.ts). */
  chatMuted(accountId: string): void {
    const now = this.deps.clock.now();
    const t = this.deps.store.trace(accountId);
    t.chatMutes = [...(t.chatMutes ?? []), now].slice(-20);
    this.deps.store.changed();
    this.raise(`chat-spam:${accountId}:${Math.floor(now / DAY_MS)}`, {
      reason: "chat-spam",
      accounts: [accountId],
      detail: "temporarily muted in chat for spamming",
      at: now,
    });
  }

  /**
   * The Arena minigame marked `accountId` for review (minigame.ts
   * MinigameReviewFlag, through world.ts's review sink): written to the
   * review log once a day per account, listed for as long as a mark is in the
   * retention.
   */
  minigameInhuman(flag: Pick<MinigameReviewFlag, "accountId" | "kind" | "pattern" | "count">): void {
    if (this.isBot(flag.accountId)) return;
    const now = this.deps.clock.now();
    const t = this.deps.store.trace(flag.accountId);
    t.minigameMarks = [...(t.minigameMarks ?? []), now].slice(-20);
    this.deps.store.changed();
    this.raise(`minigame-inhuman:${flag.accountId}:${Math.floor(now / DAY_MS)}`, {
      reason: "minigame-inhuman",
      accounts: [flag.accountId],
      detail: `${flag.kind}: ${flag.pattern.type === "steady" ? "times too even for a hand" : "repeated times under the human floor"} (${flag.count} marked result(s) ever)`,
      at: now,
    });
  }

  /** The designer looked at this account (admin route). Shown beside its reasons; hides nothing. */
  review(accountId: string, by: string, note: string): AbuseReview {
    const r = { at: this.deps.clock.now(), by, note: note.slice(0, 500) };
    this.deps.store.reviews.set(accountId, r);
    this.deps.store.changed();
    return r;
  }

  /** Every reason each account is marked for right now, computed from what is stored. */
  reasons(): Map<string, FlagReason[]> {
    const now = this.deps.clock.now();
    const out = new Map<string, FlagReason[]>();
    const push = (id: string, reason: AbuseReason, detail: string, related: string[]) => {
      if (this.isBot(id)) return;
      const list = out.get(id) ?? [];
      list.push({ reason, label: ABUSE_REASON_LABELS[reason], detail, related: related.filter((r) => r !== id).slice(0, RELATED_CAP) });
      out.set(id, list);
    };
    const { store } = this.deps;
    const group = (index: Map<string, Set<string>>, threshold: number, reason: AbuseReason, what: string) => {
      for (const members of index.values()) {
        if (members.size < threshold) continue;
        const ids = [...members];
        for (const id of ids) push(id, reason, `${ids.length} accounts on one ${what}`, ids);
      }
    };
    group(store.byAddr, this.cfg.sharedAddressAccounts, "shared-address", "address");
    group(store.byNet, this.cfg.sharedNetworkAccounts, "shared-network", "network");
    group(store.byDevice, this.cfg.sharedDeviceAccounts, "shared-device", "device");

    // Sign-up bursts: any window of `signupWindowHours` holding the threshold.
    const windowMs = this.cfg.signupWindowHours * 3_600_000;
    for (const addr of store.byAddr.keys()) {
      const list = this.signupsFrom(addr).sort((x, y) => x.at - y.at);
      if (list.length < this.cfg.signupsPerAddress) continue;
      const burst = new Set<string>();
      let j = 0;
      for (let i = 0; i < list.length; i++) {
        if (j < i) j = i;
        while (j + 1 < list.length && list[j + 1]!.at - list[i]!.at <= windowMs) j++;
        if (j - i + 1 >= this.cfg.signupsPerAddress) for (let k = i; k <= j; k++) burst.add(list[k]!.id);
      }
      const ids = [...burst];
      for (const id of ids) {
        push(id, "signup-burst", `${ids.length} accounts created from one address within ${this.cfg.signupWindowHours} h of each other`, ids);
      }
    }

    for (const pair of store.pairs.values()) {
      const via = this.linkedVia(pair.a, pair.b);
      const verdict = this.pairVerdict(pair, now, via.length > 0);
      if (verdict) {
        push(pair.a, "pvp-one-sided", verdict.detail, [pair.b]);
        push(pair.b, "pvp-one-sided", verdict.detail, [pair.a]);
      }
      const trading = this.tradingVerdict(pair, now);
      if (trading) {
        push(pair.a, "pvp-trading", trading, [pair.b]);
        push(pair.b, "pvp-trading", trading, [pair.a]);
      }
      const repeated = this.repeatedVerdict(pair, now);
      if (repeated) {
        push(pair.a, "pvp-repeated-pair", repeated.detail, [pair.b]);
        push(pair.b, "pvp-repeated-pair", repeated.detail, [pair.a]);
      }
    }

    for (const [id, t] of store.traces) {
      if (t.chatMutes?.length) push(id, "chat-spam", `${t.chatMutes.length} temporary chat mute(s)`, []);
      if (t.minigameMarks?.length) {
        const ever = this.deps.accounts.get(id)?.minigameReview?.count;
        push(id, "minigame-inhuman", `${t.minigameMarks.length} minigame result(s) on a pattern no person makes${ever ? ` (${ever} ever)` : ""}`, []);
      }
    }
    return out;
  }

  /** Accounts sharing an address or a device with `accountId`. */
  linkedAccounts(accountId: string): FlaggedAccountView["linked"] {
    const t = this.deps.store.traces.get(accountId);
    if (!t) return [];
    const via = new Map<string, Set<"address" | "device">>();
    const note = (ids: Iterable<string> | undefined, how: "address" | "device") => {
      for (const id of ids ?? []) {
        if (id === accountId) continue;
        const set = via.get(id) ?? new Set();
        set.add(how);
        via.set(id, set);
      }
    };
    for (const s of t.addrs) note(this.deps.store.byAddr.get(s.h), "address");
    for (const s of t.devices) note(this.deps.store.byDevice.get(s.h), "device");
    return [...via.entries()]
      .slice(0, RELATED_CAP)
      .map(([id, how]) => ({ accountId: id, name: this.deps.accounts.get(id)?.name ?? null, via: [...how] }));
  }

  private view(accountId: string, reasons: FlagReason[]): FlaggedAccountView {
    const account = this.deps.accounts.get(accountId);
    return {
      accountId,
      name: account?.name ?? null,
      publicCode: account?.publicCode ?? null,
      kind: account?.kind ?? null,
      createdAt: account?.createdAt ?? null,
      reasons,
      linked: this.linkedAccounts(accountId),
      reviewed: this.deps.store.reviews.get(accountId) ?? null,
      minigame: minigameSummary(account),
    };
  }

  /** The admin list: every marked account, most reasons first, reviewed ones after the rest. */
  flagged(opts: { unreviewedOnly?: boolean } = {}): FlaggedAccountView[] {
    const views = [...this.reasons()].map(([id, reasons]) => this.view(id, reasons));
    return views
      .filter((v) => !opts.unreviewedOnly || !v.reviewed)
      .sort((x, y) => Number(!!x.reviewed) - Number(!!y.reviewed) || y.reasons.length - x.reasons.length || x.accountId.localeCompare(y.accountId));
  }

  /** One account, marked or not. */
  account(accountId: string): FlaggedAccountView {
    return this.view(accountId, this.reasons().get(accountId) ?? []);
  }

  /** Drop everything older than the retention. Runs on a timer, never inside a request. */
  prune(now: number = this.deps.clock.now()): void {
    const { store } = this.deps;
    const keepMs = this.cfg.retentionDays * DAY_MS;
    const pvpMs = Math.min(keepMs, this.cfg.pvpWindowDays * DAY_MS);
    let changed = false;
    for (const [id, t] of store.traces) {
      const before = t.addrs.length + t.devices.length + (t.signup ? 1 : 0) + (t.chatMutes?.length ?? 0) + (t.minigameMarks?.length ?? 0);
      t.addrs = t.addrs.filter((s) => now - s.last <= keepMs);
      t.devices = t.devices.filter((s) => now - s.last <= keepMs);
      if (t.signup && now - t.signup.at > keepMs) delete t.signup;
      if (t.chatMutes) t.chatMutes = t.chatMutes.filter((at) => now - at <= keepMs);
      if (t.minigameMarks) t.minigameMarks = t.minigameMarks.filter((at) => now - at <= keepMs);
      const after = t.addrs.length + t.devices.length + (t.signup ? 1 : 0) + (t.chatMutes?.length ?? 0) + (t.minigameMarks?.length ?? 0);
      if (after !== before) changed = true;
      if (after === 0) store.traces.delete(id);
    }
    for (const [key, pair] of store.pairs) {
      const n = pair.results.length;
      pair.results = pair.results.filter((x) => now - x.at <= pvpMs);
      if (pair.results.length !== n) changed = true;
      if (pair.results.length === 0) store.pairs.delete(key);
    }
    for (const [key, at] of store.raised) if (now - at > keepMs) store.raised.delete(key);
    for (const [id, r] of store.reviews) if (now - r.at > keepMs) store.reviews.delete(id);
    if (changed) {
      store.rebuildIndexes();
      store.changed();
    }
  }

  startPruning(everyMs = 3_600_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.prune(), everyMs);
    this.timer.unref?.();
  }

  /** Account deletion: nothing about the account may stay behind. Returns how many records went. */
  forgetAccount(accountId: string): number {
    const { store } = this.deps;
    let n = 0;
    if (store.traces.delete(accountId)) n++;
    for (const [key, pair] of store.pairs) {
      if (pair.a === accountId || pair.b === accountId) {
        store.pairs.delete(key);
        n++;
      }
    }
    if (store.reviews.delete(accountId)) n++;
    // The review log's "already written" keys name pairs, chat mutes and minigame marks by account id.
    for (const key of store.raised.keys()) {
      if (key.includes(accountId)) {
        store.raised.delete(key);
        n++;
      }
    }
    store.rebuildIndexes();
    store.changed();
    return n;
  }
}

/** The Arena minigame results on the account (minigame.ts), as context for a review - the anti-bot side is minigame.ts's own. */
function minigameSummary(account: Account | undefined): FlaggedAccountView["minigame"] {
  const log = account?.minigameLog ?? [];
  if (log.length === 0) return null;
  const passed = log.filter((r) => r.passed).length;
  const times = log.map((r) => r.ms).filter((ms): ms is number => typeof ms === "number").sort((a, b) => a - b);
  return {
    played: log.length,
    passRate: Math.round((passed / log.length) * 100) / 100,
    medianMs: times.length ? times[Math.floor(times.length / 2)]! : null,
  };
}
