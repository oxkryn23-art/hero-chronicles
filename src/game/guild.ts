/**
 * Guilds — named groups of accounts with one leader. A "working" v1: create
 * (free), join (member-capped), leave
 * (a leader hands leadership over first; the last member out disbands it),
 * ranks under the leader (deputy, officer - guildRoles.ts), browse, and view
 * the roster.
 *
 * State lives in a `GuildStore`; each account references its guild via
 * `Account.guildId` (one guild at a time). Every mutation validates first (never
 * mutates on a failure path) and persists the account + guild together. In-memory
 * is synchronous/atomic; a DB impl would wrap the pair in one transaction.
 */

import { arenaInput } from "./arenaRules";
import { resolveBattle } from "../engine/index";
import { avatarUrlOf } from "./avatar";
import { nameHasProfanity } from "./profanity";
import { isReservedName } from "./reservedNames";
import type { Clock } from "./clock";
import { buildPlayerTeam } from "./heroes";
import type { NotificationStore } from "./notify";
import { presenceOf, type Presence, type PresenceReader } from "./presence";
import type { AccountRepository, GuildStore } from "./repository";
import {
  RunError,
  type Account,
  type GameConfig,
  type Guild,
  type GuildJoinPolicy,
  type GuildRole,
  type Team,
} from "./types";
import { seedFor } from "./seed";
import { botPasses, memberPassRate, rewardFor } from "./minigame";
import type { BlessingGrant } from "../engine/blessings";
import { censor } from "./profanity";
import {
  GUILD_RANK,
  cleanDescription,
  mayAct,
  roleChangeAction,
  roleOf,
  type GuildAction,
} from "./guildRoles";

/** How a rank is named in what the server says (refusals, notifications). */
const ROLE_NAME: Record<GuildRole, string> = {
  leader: "Leader", deputy: "Deputy", officer: "Officer", member: "Member",
};

export interface GuildServiceDeps {
  accounts: AccountRepository;
  guilds: GuildStore;
  clock: Clock;
  config: GameConfig;
  /** Optional: notify both guilds' members of a war result. */
  notify?: NotificationStore;
  /**
   * Online and last seen for the roster: the session store (presence.ts).
   * REQUIRED: the roster's "Online now" / "Last seen" used to be made up from
   * a hash of the member id on the client, and a service without this would
   * leave nothing true in their place without saying so.
   */
  presence: PresenceReader;
  /**
   * Two accounts seen on one address or device (abuse.ts linkedVia): their
   * round in a war does not count towards its reward, and a winning member
   * linked to anyone in the losing guild is not paid. Not optional - without
   * it a guild of alts is a faucet for the guild that beats it.
   */
  linked: (a: string, b: string) => boolean;
}

/** A guild member row (resolved from accounts). */
export interface GuildMemberView {
  id: string;
  name: string;
  level: number;
  isLeader: boolean;
  /** Their rank in the guild (guildRoles.ts). */
  role: GuildRole;
  /** Their uploaded photo, or null (avatarUrlOf). */
  avatarUrl: string | null;
  /** Their ranked Elo (`pvpRating`) - public already, on the Ranking. */
  elo: number;
  /** Online and last seen, from the server's sessions (presence.ts). */
  presence: Presence;
}

/** Full guild detail (members resolved). */
export interface GuildView {
  id: string;
  name: string;
  tag: string;
  leaderId: string;
  leaderName: string;
  memberCount: number;
  memberCap: number;
  /** Live average of member player levels. */
  level: number;
  /** Guild-war Elo (ranking). */
  elo: number;
  members: GuildMemberView[];
  /** Server timestamp (ms) the guild was founded. */
  createdAt: number;
  /** How players get in (an old save with no field reads as "open"). */
  joinPolicy: GuildJoinPolicy;
  /** The guild's own words, plain text ("" until someone writes some). */
  description: string;
  /** The viewer's own rank - present ONLY when the viewer is a member. */
  myRole?: GuildRole;
  /** Pending requests — present ONLY to a member who may answer them. */
  joinRequests?: GuildJoinRequestRow[];
  /** Invites still open — present ONLY to a member who may invite. */
  invites?: GuildJoinRequestRow[];
}

/** An invite from the INVITED player's side — the Guild window's INVITES. */
export interface GuildInviteView {
  guildId: string;
  guildName: string;
  tag: string;
  leaderName: string;
  memberCount: number;
  memberCap: number;
  /** Live average of member player levels. */
  level: number;
  /** Guild-war Elo (ranking). */
  elo: number;
  joinPolicy: GuildJoinPolicy;
  /** When the leader sent it (server clock, ms). */
  invitedAt: number;
}

/** One waiting player, as their would-be leader sees them. */
export interface GuildJoinRequestRow {
  accountId: string;
  name: string;
  level: number;
  /** Their uploaded photo, or null (avatarUrlOf). */
  avatarUrl: string | null;
  /** When they asked (server clock, ms). */
  at: number;
}

/** A request from the ASKER's side — what the browse list needs. */
export interface GuildJoinRequestView {
  guildId: string;
  guildName: string;
  requestedAt: number;
  /** How many are waiting on that guild in total. */
  pending: number;
}

/** Light guild row for the browse list. */
export interface GuildListItem {
  id: string;
  name: string;
  tag: string;
  leaderName: string;
  memberCount: number;
  memberCap: number;
  /** Live average of member player levels. */
  level: number;
  /** Guild-war Elo (ranking). */
  elo: number;
  /** How players get in — the browse row says so before anyone clicks. */
  joinPolicy: GuildJoinPolicy;
}

export interface CreateGuildRequest {
  accountId: string;
  name: string;
  tag: string;
}

/** One member-vs-member battle in a war. */
export interface WarBattleRow {
  attacker: string;
  defender: string;
  outcome: "win" | "lose" | "draw";
}

/** The result of a declared war (from the declaring guild's perspective). */
export interface WarReport {
  myGuild: string;
  targetGuild: string;
  myWins: number;
  theirWins: number;
  outcome: "win" | "lose" | "draw";
  /** Elo change applied to the declaring guild (+ on a win, − on a loss). */
  eloDelta: number;
  /** Gold each winning member received (0 if the declarer didn't win). */
  reward: number;
  /**
   * Why the war paid nobody: under `warMinCountedRounds` rounds counted, or
   * the winner did not win most of them ("no-contest" - no Elo moves either);
   * these two guilds already had their rewarded war today ("guild-pair-cap",
   * the Elo still moves). Absent when it paid, or on a draw.
   */
  unrewarded?: "no-contest" | "guild-pair-cap";
  battles: WarBattleRow[];
}

/**
 * Guild name charset — the same one `setName` has always applied to player
 * names. A tag is tighter (no spaces or punctuation): it is rendered inline
 * next to a player's name as `[TAG]`, where a space reads as two tags.
 */
const GUILD_NAME_RE = /^[A-Za-z0-9 _-]+$/;
const GUILD_TAG_RE = /^[A-Za-z0-9]+$/;

/**
 * Tags held by more than one guild, compared case-insensitively - the
 * duplicates from before tags were unique (2026-11-05). Read-only:
 * nothing renames or deletes them; an admin decides (world.ts logs them
 * at boot, GET /api/admin/guild-tags lists them).
 */
export function duplicateGuildTags(guilds: ReadonlyArray<Pick<Guild, "id" | "name" | "tag">>): Array<{ tag: string; guilds: Array<{ id: string; name: string; tag: string }> }> {
  const byTag = new Map<string, Array<{ id: string; name: string; tag: string }>>();
  for (const g of guilds) {
    const key = g.tag.trim().toUpperCase();
    byTag.set(key, [...(byTag.get(key) ?? []), { id: g.id, name: g.name, tag: g.tag }]);
  }
  return [...byTag.entries()].filter(([, gs]) => gs.length > 1).map(([tag, gs]) => ({ tag, guilds: gs }));
}

export class GuildService {
  /** Per-process monotonic counter for unique guild ids. */
  private seq = 0;

  constructor(private readonly deps: GuildServiceDeps) {}

  /** Found a new guild; the creator becomes the leader + first member. */
  create(req: CreateGuildRequest): GuildView {
    const account = this.getAccount(req.accountId);
    if (account.guildId) {
      throw new RunError("ALREADY_IN_GUILD", "leave your current guild before founding one");
    }
    // FOUNDING only. join() is deliberately untouched: a guild's own members
    // decide who gets in, and a new player being invited is normal.
    if (account.runCounter < this.deps.config.account.minRunsForSocial) {
      throw new RunError("SOCIAL_LOCKED", "play a dungeon run before founding a guild");
    }

    const { nameMaxLen, tagMinLen, tagMaxLen, createCostGold, memberCap } = this.deps.config.guild;
    const name = req.name.trim();
    const tag = req.tag.trim().toUpperCase();
    // Length was the ONLY rule here: any unicode passed, so a guild name and
    // tag could be anything at all — including a run of combining marks that
    // renders over the rest of a leaderboard row. Same charset the player name
    // has used all along, and the same profanity rule, since a guild name is
    // just as permanent and just as public. The profanity rule is asked first,
    // with its own code, as setName asks it (service.ts).
    if (nameHasProfanity(name) || nameHasProfanity(tag)) {
      throw new RunError("GUILD_NAME_INAPPROPRIATE", "that guild name or tag is not allowed");
    }
    // "Hero Chronicles", "Admin", [MOD]: a guild speaks for its members in every
    // list, so the reserved names (reservedNames.ts) are refused here too.
    if (isReservedName(name) || isReservedName(tag)) {
      throw new RunError("NAME_RESERVED", "that guild name or tag is reserved");
    }
    if (name.length < 1 || name.length > nameMaxLen || !GUILD_NAME_RE.test(name)) {
      throw new RunError("GUILD_NAME_INVALID", `guild name must be 1–${nameMaxLen} characters (letters, digits, space, _ or -)`);
    }
    if (tag.length < tagMinLen || tag.length > tagMaxLen || !GUILD_TAG_RE.test(tag)) {
      throw new RunError("GUILD_NAME_INVALID", `guild tag must be ${tagMinLen}–${tagMaxLen} letters or digits`);
    }
    if (this.deps.guilds.findByName(name)) {
      throw new RunError("GUILD_NAME_TAKEN", `a guild named "${name}" already exists`);
    }
    // Unique, case-insensitively (since 2026-11-05): `[SOLV]` beside a
    // player's name must name one guild. Stored tags are upper-cased here, and
    // an older lower-case one is compared the same way.
    if (this.deps.guilds.list().some((g) => g.tag.trim().toUpperCase() === tag)) {
      throw new RunError("GUILD_TAG_TAKEN", `the tag [${tag}] is already taken`);
    }
    if (account.gold < createCostGold) {
      throw new RunError("NOT_ENOUGH_GOLD", `founding a guild costs ${createCostGold} gold`);
    }

    account.gold -= createCostGold;
    this.seq += 1;
    const guild: Guild = {
      id: `guild-${this.deps.clock.now().toString(36)}-${this.seq}`,
      name,
      tag,
      leaderId: account.id,
      memberIds: [account.id],
      createdAt: this.deps.clock.now(),
      elo: this.deps.config.guild.startElo,
      lastWarAt: 0,
    };
    account.guildId = guild.id;

    this.deps.guilds.save(guild);
    this.deps.accounts.save(account);
    return this.view(guild, memberCap);
  }

  /**
   * Every rule about getting INTO a guild, in one place.
   *
   * It runs on `join` (open guilds), on `requestJoin`, and again on
   * `acceptJoinRequest` — that last one is the point. A kicked player is
   * refused for config.guild.kickRejoinCooldownMs, and if only `join` checked
   * that, the same player could ask instead and be waved through by a leader
   * who has forgotten, undoing the kick. Time passes
   * between asking and being accepted, so the rules have to be checked when
   * the membership is actually granted, not when it was requested.
   */
  /**
   * A war battle's minigames (minigame.ts): nobody plays them live, so each
   * side rolls at its member's own measured pass rate - a guild of good
   * players does better, and nothing about it can be bought. Seeded off the
   * battle's own seed, so the war replays. None while the Arena has them off.
   */
  private warMinigames(seed: string, a: Account, b: Account): { minigame?: (n: number) => BlessingGrant[] } {
    const cfg = this.deps.config.pvp.minigame;
    if (!cfg.enabled) return {};
    const salt = this.deps.config.seedSalt;
    const rate = { ally: memberPassRate(a, cfg), enemy: memberPassRate(b, cfg) };
    return {
      minigame: (n) => {
        const reward = rewardFor(salt, "war", seed, n);
        return (["ally", "enemy"] as const)
          .filter((side) => botPasses(salt, "war", seed, n, side, rate[side]))
          .map((side) => ({ side, id: reward }));
      },
    };
  }

  private assertCanJoin(guild: Guild, account: Account): void {
    if (account.guildId) {
      throw new RunError("ALREADY_IN_GUILD", "leave your current guild before joining another");
    }
    // The same gate as founding:
    // joining was open to an account that had never played, so a flood of
    // fresh guests could fill any guild.
    if (account.runCounter < this.deps.config.account.minRunsForSocial) {
      throw new RunError("SOCIAL_LOCKED", "play a dungeon run before joining a guild");
    }
    const kickedAt = guild.kickedAt?.[account.id];
    if (kickedAt !== undefined && this.deps.clock.now() - kickedAt < this.deps.config.guild.kickRejoinCooldownMs) {
      throw new RunError("GUILD_KICKED", "you were removed from this guild recently");
    }
    if (guild.memberIds.length >= this.deps.config.guild.memberCap) {
      throw new RunError("GUILD_FULL", `${guild.name} is full (${this.deps.config.guild.memberCap})`);
    }
  }

  /** How this guild lets players in. An unset field is an open guild. */
  private policyOf(guild: Guild): GuildJoinPolicy {
    return guild.joinPolicy ?? "open";
  }

  /**
   * Drop requests that have timed out. Called wherever the queue is read or
   * written, so an abandoned request cannot hold a slot (or a byte) forever.
   * Returns true when something was dropped and the guild needs saving.
   */
  private pruneRequests(guild: Guild, now: number): boolean {
    let dropped = false;
    const pending = guild.joinRequests;
    if (pending?.length) {
      const ttl = this.deps.config.guild.joinRequests.ttlMs;
      const kept = pending.filter((r) => now - r.at < ttl);
      if (kept.length !== pending.length) { guild.joinRequests = kept; dropped = true; }
    }
    // Invites time out the same way, on their own TTL.
    const invited = guild.invites;
    if (invited?.length) {
      const ttl = this.deps.config.guild.invites.ttlMs;
      const kept = invited.filter((r) => now - r.at < ttl);
      if (kept.length !== invited.length) { guild.invites = kept; dropped = true; }
    }
    return dropped;
  }

  /**
   * A guild with its queue already swept: timed-out requests are dropped and
   * the drop is PERSISTED. Every path that reads or writes the queue goes
   * through here, so an expired request cannot linger in a leader's list just
   * because the call that noticed it ended in a refusal.
   */
  private guildWithLiveQueue(guildId: string): Guild | undefined {
    const guild = this.deps.guilds.get(guildId);
    if (!guild) return undefined;
    if (this.pruneRequests(guild, this.deps.clock.now())) this.deps.guilds.save(guild);
    return guild;
  }

  /** Every guild this account is currently waiting on (the queue is the truth). */
  private pendingFor(accountId: string, now: number): Guild[] {
    return this.deps.guilds
      .list()
      .filter((g) => (g.joinRequests ?? []).some((r) => r.accountId === accountId && now - r.at < this.deps.config.guild.joinRequests.ttlMs));
  }

  /** Every guild that has an open invite out to this account. */
  private invitingFor(accountId: string, now: number): Guild[] {
    const ttl = this.deps.config.guild.invites.ttlMs;
    return this.deps.guilds
      .list()
      .filter((g) => (g.invites ?? []).some((r) => r.accountId === accountId && now - r.at < ttl));
  }

  /**
   * Forget this account's requests AND the invites waiting for it, everywhere
   * — it is in a guild now, and an invite it could no longer accept would only
   * sit in some leader's list.
   */
  private clearRequestsOf(accountId: string, now: number): void {
    for (const guild of this.pendingFor(accountId, now)) {
      guild.joinRequests = (guild.joinRequests ?? []).filter((r) => r.accountId !== accountId);
      this.deps.guilds.save(guild);
    }
    for (const guild of this.invitingFor(accountId, now)) {
      guild.invites = (guild.invites ?? []).filter((r) => r.accountId !== accountId);
      this.deps.guilds.save(guild);
    }
  }

  /** Join an existing guild (if it isn't full and you're not already in one). */
  join(req: { accountId: string; guildId: string }): GuildView {
    const account = this.getAccount(req.accountId);
    const guild = this.deps.guilds.get(req.guildId);
    if (!guild) throw new RunError("GUILD_NOT_FOUND", `unknown guild ${req.guildId}`);
    // A "request only" guild is not joinable directly - even by someone the
    // leader has already accepted, because accepting IS the join.
    if (this.policyOf(guild) === "request") {
      throw new RunError("GUILD_NOT_REQUEST_ONLY", "this guild takes requests - ask to join instead");
    }
    this.assertCanJoin(guild, account);

    const now = this.deps.clock.now();
    guild.memberIds.push(account.id);
    account.guildId = guild.id;
    this.deps.guilds.save(guild);
    this.deps.accounts.save(account);
    // Anything this account was waiting on is moot now.
    this.clearRequestsOf(account.id, now);
    return this.view(guild, this.deps.config.guild.memberCap, account.id);
  }

  // --- request-only guilds --------------------------------------------------

  /**
   * How players get in: a setting, so the leader's or a deputy's
   * (guildRoles.ts).
   *
   * Switching to "open" DROPS the queue rather than admitting it: accepting
   * everyone at once would hand the leader a roster they never chose and could
   * blow past the member cap. Each waiting player is told, so the request they
   * are still watching does not simply vanish.
   */
  setJoinPolicy(req: { accountId: string; policy: GuildJoinPolicy }): GuildView {
    if (req.policy !== "open" && req.policy !== "request") {
      throw new RunError("GUILD_POLICY_INVALID", "join policy must be 'open' or 'request'");
    }
    const { guild, actor } = this.requireRight(req.accountId, "editSettings");
    const now = this.deps.clock.now();
    guild.joinPolicy = req.policy;
    if (req.policy === "open") {
      for (const pending of guild.joinRequests ?? []) {
        this.deps.notify?.push(
          pending.accountId,
          "info",
          `${guild.name} is open to everyone now - you can join without asking.`,
          now,
        );
      }
      guild.joinRequests = [];
    }
    this.deps.guilds.save(guild);
    return this.view(guild, this.deps.config.guild.memberCap, actor.id);
  }

  /**
   * Ask to join a "request" guild. Everything `join` would refuse is refused
   * here too, so a queue never fills with requests that could not be accepted
   * anyway - and the same rules run AGAIN on accept.
   */
  requestJoin(req: { accountId: string; guildId: string }): GuildJoinRequestView {
    const account = this.getAccount(req.accountId);
    const guild = this.guildWithLiveQueue(req.guildId);
    if (!guild) throw new RunError("GUILD_NOT_FOUND", `unknown guild ${req.guildId}`);
    if (this.policyOf(guild) !== "request") {
      throw new RunError("GUILD_NOT_REQUEST_ONLY", "this guild is open - just join it");
    }
    this.assertCanJoin(guild, account);

    const now = this.deps.clock.now();
    this.pruneRequests(guild, now);
    const pending = guild.joinRequests ?? [];
    if (pending.some((r) => r.accountId === account.id)) {
      throw new RunError("GUILD_ALREADY_REQUESTED", "you have already asked to join this guild");
    }
    const limits = this.deps.config.guild.joinRequests;
    if (pending.length >= limits.perGuild) {
      throw new RunError("GUILD_REQUESTS_FULL", `${guild.name} has too many pending requests`);
    }
    const mine = this.pendingFor(account.id, now);
    if (mine.length >= limits.perAccount) {
      throw new RunError("TOO_MANY_GUILD_REQUESTS", `you can wait on ${limits.perAccount} guilds at a time`);
    }

    guild.joinRequests = [...pending, { accountId: account.id, at: now }];
    this.deps.guilds.save(guild);
    // Everyone who can answer it hears of it, not only the leader.
    for (const id of guild.memberIds) {
      if (mayAct(roleOf(guild, id), "reviewRequests")) {
        this.deps.notify?.push(id, "info", `${account.name} asked to join ${guild.name}.`, now);
      }
    }
    return { guildId: guild.id, guildName: guild.name, requestedAt: now, pending: guild.joinRequests.length };
  }

  /** Take back your own request. */
  cancelJoinRequest(req: { accountId: string; guildId: string }): { guildId: string; cancelled: boolean } {
    const guild = this.guildWithLiveQueue(req.guildId);
    if (!guild) throw new RunError("GUILD_NOT_FOUND", `unknown guild ${req.guildId}`);
    const before = (guild.joinRequests ?? []).length;
    guild.joinRequests = (guild.joinRequests ?? []).filter((r) => r.accountId !== req.accountId);
    if (guild.joinRequests.length === before) {
      throw new RunError("GUILD_REQUEST_NOT_FOUND", "you have no request waiting there");
    }
    this.deps.guilds.save(guild);
    return { guildId: guild.id, cancelled: true };
  }

  /** The guilds this account is waiting on (so the browse list can say so). */
  myJoinRequests(accountId: string): GuildJoinRequestView[] {
    const now = this.deps.clock.now();
    return this.pendingFor(accountId, now).map((g) => {
      const mine = (g.joinRequests ?? []).find((r) => r.accountId === accountId)!;
      return { guildId: g.id, guildName: g.name, requestedAt: mine.at, pending: (g.joinRequests ?? []).length };
    });
  }

  /**
   * The leader lets someone in. The join rules run here, now - the guild may
   * have filled up, the asker may have joined elsewhere, and a kick's cooldown
   * may have started since they asked.
   */
  acceptJoinRequest(req: { accountId: string; memberId: string }): GuildView {
    const { guild, actor } = this.requireRight(req.accountId, "reviewRequests");
    const now = this.deps.clock.now();
    if (!(guild.joinRequests ?? []).some((r) => r.accountId === req.memberId)) {
      throw new RunError("GUILD_REQUEST_NOT_FOUND", "that player is not waiting to join");
    }
    const account = this.deps.accounts.get(req.memberId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${req.memberId}`);
    // The same rules as a plain join - see assertCanJoin's own comment for why
    // this cannot be skipped just because the request passed them once.
    this.assertCanJoin(guild, account);

    guild.memberIds.push(account.id);
    guild.joinRequests = (guild.joinRequests ?? []).filter((r) => r.accountId !== account.id);
    account.guildId = guild.id;
    this.deps.guilds.save(guild);
    this.deps.accounts.save(account);
    // Whatever else they were waiting on, they are in a guild now.
    this.clearRequestsOf(account.id, now);
    this.deps.notify?.push(account.id, "info", `You were accepted into ${guild.name}.`, now);
    return this.view(guild, this.deps.config.guild.memberCap, actor.id);
  }

  /**
   * Someone who may answer requests turns one down. No cooldown on asking again, by the
   * designer's call: the caps already bound how much noise one player can
   * make, and a cooldown would also punish someone who asked the wrong guild
   * by mistake.
   */
  declineJoinRequest(req: { accountId: string; memberId: string }): GuildView {
    const { guild, actor } = this.requireRight(req.accountId, "reviewRequests");
    const now = this.deps.clock.now();
    const before = (guild.joinRequests ?? []).length;
    guild.joinRequests = (guild.joinRequests ?? []).filter((r) => r.accountId !== req.memberId);
    if (guild.joinRequests.length === before) {
      throw new RunError("GUILD_REQUEST_NOT_FOUND", "that player is not waiting to join");
    }
    this.deps.guilds.save(guild);
    this.deps.notify?.push(req.memberId, "info", `${guild.name} turned down your request.`, now);
    return this.view(guild, this.deps.config.guild.memberCap, actor.id);
  }

  // --- invites ---------------------------------------------------------------

  /**
   * The leader invites a player by name. An invite is the leader choosing one
   * player, so it lets that player in whatever the join policy says; every
   * other rule of getting in runs here AND again on accept (assertCanJoin's
   * own comment). A player who already asked this guild is simply accepted:
   * both sides want the same thing.
   */
  invite(req: { accountId: string; name: string }): GuildView {
    const { guild, actor: leader } = this.requireRight(req.accountId, "invite");
    const name = req.name.trim();
    const target = name ? this.deps.accounts.findByName(name) : undefined;
    if (!target) throw new RunError("GUILD_INVITE_NOT_FOUND", `no player named "${name}"`);
    if (target.id === leader.id) throw new RunError("GUILD_INVITE_SELF", "you are already in your guild");
    if (target.guildId === guild.id) {
      throw new RunError("ALREADY_IN_GUILD", `${target.name} is already in ${guild.name}`);
    }
    if (target.guildId) throw new RunError("ALREADY_IN_GUILD", `${target.name} is already in a guild`);
    if ((guild.joinRequests ?? []).some((r) => r.accountId === target.id)) {
      return this.acceptJoinRequest({ accountId: leader.id, memberId: target.id });
    }
    const now = this.deps.clock.now();
    const kickedAt = guild.kickedAt?.[target.id];
    if (kickedAt !== undefined && now - kickedAt < this.deps.config.guild.kickRejoinCooldownMs) {
      throw new RunError("GUILD_KICKED", `you removed ${target.name} recently - invite them again later`);
    }
    this.assertCanJoin(guild, target);
    const invites = guild.invites ?? [];
    if (invites.some((r) => r.accountId === target.id)) {
      throw new RunError("GUILD_ALREADY_INVITED", `${target.name} already has an invitation`);
    }
    if (invites.length >= this.deps.config.guild.invites.perGuild) {
      throw new RunError("GUILD_INVITES_FULL", "too many invitations are waiting - cancel one first");
    }
    guild.invites = [...invites, { accountId: target.id, at: now }];
    this.deps.guilds.save(guild);
    this.deps.notify?.push(target.id, "info", `${leader.name} invited you to join ${guild.name}.`, now);
    return this.view(guild, this.deps.config.guild.memberCap, leader.id);
  }

  /** Whoever may invite takes an invite back. */
  cancelInvite(req: { accountId: string; memberId: string }): GuildView {
    const { guild, actor: leader } = this.requireRight(req.accountId, "invite");
    const before = (guild.invites ?? []).length;
    guild.invites = (guild.invites ?? []).filter((r) => r.accountId !== req.memberId);
    if (guild.invites.length === before) {
      throw new RunError("GUILD_INVITE_NOT_FOUND", "that player has no invitation waiting");
    }
    this.deps.guilds.save(guild);
    return this.view(guild, this.deps.config.guild.memberCap, leader.id);
  }

  /** The invitations waiting for this account (the Guild window's INVITES). */
  myInvites(accountId: string): GuildInviteView[] {
    const now = this.deps.clock.now();
    const { memberCap } = this.deps.config.guild;
    return this.invitingFor(accountId, now).map((g) => ({
      guildId: g.id,
      guildName: g.name,
      tag: g.tag,
      leaderName: this.nameOf(g.leaderId),
      memberCount: g.memberIds.length,
      memberCap,
      level: this.avgLevel(g.memberIds),
      elo: g.elo,
      joinPolicy: this.policyOf(g),
      invitedAt: (g.invites ?? []).find((r) => r.accountId === accountId)!.at,
    }));
  }

  /** The invited player says yes: they join, the join policy notwithstanding. */
  acceptInvite(req: { accountId: string; guildId: string }): GuildView {
    const account = this.getAccount(req.accountId);
    const guild = this.guildWithLiveQueue(req.guildId);
    if (!guild || !(guild.invites ?? []).some((r) => r.accountId === account.id)) {
      throw new RunError("GUILD_INVITE_NOT_FOUND", "that invitation is no longer open");
    }
    this.assertCanJoin(guild, account);

    const now = this.deps.clock.now();
    guild.memberIds.push(account.id);
    guild.invites = (guild.invites ?? []).filter((r) => r.accountId !== account.id);
    account.guildId = guild.id;
    this.deps.guilds.save(guild);
    this.deps.accounts.save(account);
    this.clearRequestsOf(account.id, now);
    this.deps.notify?.push(guild.leaderId, "info", `${account.name} accepted your invitation to ${guild.name}.`, now);
    return this.view(guild, this.deps.config.guild.memberCap, account.id);
  }

  /** The invited player says no; the leader is told. */
  declineInvite(req: { accountId: string; guildId: string }): { guildId: string; declined: boolean } {
    const account = this.getAccount(req.accountId);
    const guild = this.guildWithLiveQueue(req.guildId);
    if (!guild || !(guild.invites ?? []).some((r) => r.accountId === account.id)) {
      throw new RunError("GUILD_INVITE_NOT_FOUND", "that invitation is no longer open");
    }
    guild.invites = (guild.invites ?? []).filter((r) => r.accountId !== account.id);
    this.deps.guilds.save(guild);
    this.deps.notify?.push(guild.leaderId, "info", `${account.name} declined your invitation to ${guild.name}.`, this.deps.clock.now());
    return { guildId: guild.id, declined: true };
  }

  /** The caller's own guild and their rank in it. */
  private requireMember(accountId: string): { guild: Guild; actor: Account; role: GuildRole } {
    const actor = this.getAccount(accountId);
    if (!actor.guildId) throw new RunError("NOT_IN_GUILD", "you are not in a guild");
    const guild = this.guildWithLiveQueue(actor.guildId);
    if (!guild) throw new RunError("GUILD_NOT_FOUND", "your guild no longer exists");
    return { guild, actor, role: roleOf(guild, actor.id) };
  }

  /**
   * The caller's own guild, with the caller's rank confirmed to allow
   * `action` (guildRoles.ts). Every guild action that is not every member's
   * goes through here and nowhere else.
   */
  private requireRight(accountId: string, action: GuildAction): { guild: Guild; actor: Account; role: GuildRole } {
    const found = this.requireMember(accountId);
    if (!mayAct(found.role, action)) {
      throw new RunError("GUILD_NO_RIGHT", `a ${ROLE_NAME[found.role]} of the guild cannot do that`);
    }
    return found;
  }

  /** `memberId`, a member of `guild`, and their rank. */
  private requireTarget(guild: Guild, memberId: string): GuildRole {
    if (!guild.memberIds.includes(memberId)) {
      throw new RunError("GUILD_NOT_MEMBER", "that player is not in your guild");
    }
    return roleOf(guild, memberId);
  }

  /**
   * The actor must outrank the target - the one rule over every action aimed
   * at a member. Asked apart from the right itself (requireRight), so that
   * each of the two is a check of its own a test can catch missing.
   */
  private requireOutranks(actorRole: GuildRole, targetRole: GuildRole): void {
    if (!(GUILD_RANK[actorRole] > GUILD_RANK[targetRole])) {
      throw new RunError("GUILD_RANK_TOO_LOW", `a ${ROLE_NAME[actorRole]} cannot do that to a ${ROLE_NAME[targetRole]}`);
    }
  }

  /** Take an account's rank off the guild (it left, was removed, or now leads). */
  private dropRole(guild: Guild, accountId: string): void {
    if (!guild.roles || !(accountId in guild.roles)) return;
    const { [accountId]: _gone, ...rest } = guild.roles;
    guild.roles = rest;
  }

  /**
   * Make a member a deputy, an officer or a plain member again. The right it
   * takes depends on the new rank (`roleChangeAction`): making a deputy is the
   * leader's call, officer and member the deputy's too. Nobody changes their
   * own rank, and nobody changes the rank of someone at their own rank or
   * above - which is also what keeps unmaking a deputy the leader's.
   */
  setRole(req: { accountId: string; memberId: string; role: GuildRole }): GuildView {
    const role = req.role;
    if (role !== "deputy" && role !== "officer" && role !== "member") {
      throw new RunError("GUILD_ROLE_INVALID", "a rank must be 'deputy', 'officer' or 'member'");
    }
    const { guild, actor } = this.requireMember(req.accountId);
    if (req.memberId === actor.id) {
      throw new RunError("GUILD_ROLE_SELF", "you cannot change your own rank");
    }
    const from = this.requireTarget(guild, req.memberId);
    if (from === role) {
      throw new RunError("GUILD_ROLE_UNCHANGED", `that player is already a ${ROLE_NAME[role]}`);
    }
    const { role: actorRole } = this.requireRight(actor.id, roleChangeAction(role));
    this.requireOutranks(actorRole, from);
    if (role === "member") this.dropRole(guild, req.memberId);
    else guild.roles = { ...(guild.roles ?? {}), [req.memberId]: role };
    this.deps.guilds.save(guild);
    const now = this.deps.clock.now();
    // One rank notice per guild in a member's feed - the latest replaces the one before (notify.ts).
    this.deps.notify?.push(req.memberId, "info", `You are now a ${ROLE_NAME[role]} of ${guild.name}.`, now, `guild-rank:${guild.id}`);
    return this.view(guild, this.deps.config.guild.memberCap, actor.id);
  }

  /**
   * The leader hands the guild to another member, who becomes its leader; the
   * old leader stays on as a deputy. Leader only - and the only way a leader
   * gets to leave a guild that still has members.
   */
  transferLeadership(req: { accountId: string; memberId: string }): GuildView {
    // Leader only, so everyone else is below the actor: no rank check of its own.
    const { guild, actor } = this.requireRight(req.accountId, "transferLeadership");
    if (req.memberId === actor.id) {
      throw new RunError("GUILD_ROLE_SELF", "you already lead the guild");
    }
    this.requireTarget(guild, req.memberId);
    this.dropRole(guild, req.memberId);
    guild.leaderId = req.memberId;
    guild.roles = { ...(guild.roles ?? {}), [actor.id]: "deputy" };
    this.deps.guilds.save(guild);
    const now = this.deps.clock.now();
    const heir = this.nameOf(req.memberId);
    for (const id of guild.memberIds) {
      this.deps.notify?.push(id, "info", `${actor.name} handed the leadership of ${guild.name} to ${heir}.`, now);
    }
    return this.view(guild, this.deps.config.guild.memberCap, actor.id);
  }

  /**
   * The leader disbands the guild: every member is out of it at once and the
   * guild is gone. Leader only.
   */
  disband(req: { accountId: string }): { guildId: string; disbanded: true } {
    const { guild, actor } = this.requireRight(req.accountId, "disband");
    const now = this.deps.clock.now();
    for (const id of guild.memberIds) {
      const member = this.deps.accounts.get(id);
      if (member && member.guildId === guild.id) {
        delete member.guildId; // exactOptionalPropertyTypes: clear, don't assign undefined
        this.deps.accounts.save(member);
      }
      if (id !== actor.id) this.deps.notify?.push(id, "info", `${actor.name} disbanded ${guild.name}.`, now);
    }
    this.deps.guilds.delete(guild.id);
    return { guildId: guild.id, disbanded: true };
  }

  /**
   * The guild's description: plain text, cleaned and cut on the server
   * (`cleanDescription`), profanity censored the way a chat message is - it is
   * public and can be rewritten, so it survives with asterisks rather than
   * being refused. An empty text clears it.
   */
  setDescription(req: { accountId: string; text: string }): GuildView {
    if (typeof req.text !== "string") {
      throw new RunError("GUILD_DESCRIPTION_INVALID", "a description must be text");
    }
    const { guild, actor } = this.requireRight(req.accountId, "editDescription");
    const text = censor(cleanDescription(req.text, this.deps.config.guild.descriptionMaxLen));
    if (text) guild.description = text;
    else delete guild.description;
    this.deps.guilds.save(guild);
    return this.view(guild, this.deps.config.guild.memberCap, actor.id);
  }

  /**
   * Remove a member (there was no way to). The leader or
   * a deputy, and only someone they outrank (guildRoles.ts).
   *
   * What a kick deliberately does NOT touch, so it cannot be used to sidestep
   * anything: the member's war reward cooldown lives on their ACCOUNT
   * (lastWarRewardAt) and goes with them; the guild's own war cooldowns stay;
   * and wars resolve inside one request, so there is no war "in progress" to
   * pull a member out of. Joining is open, so the kicked account is refused by
   * this guild for config.guild.kickRejoinCooldownMs - otherwise the next join
   * request would undo the kick.
   */
  kick(req: { accountId: string; memberId: string }): GuildView {
    const { guild, actor, role } = this.requireRight(req.accountId, "kick");
    if (req.memberId === actor.id) {
      throw new RunError("GUILD_KICK_SELF", "leave the guild instead of removing yourself");
    }
    const target = this.requireTarget(guild, req.memberId);
    this.requireOutranks(role, target);

    guild.memberIds = guild.memberIds.filter((id) => id !== req.memberId);
    this.dropRole(guild, req.memberId);
    guild.kickedAt = { ...(guild.kickedAt ?? {}), [req.memberId]: this.deps.clock.now() };
    this.deps.guilds.save(guild);
    const member = this.deps.accounts.get(req.memberId);
    if (member && member.guildId === guild.id) {
      delete member.guildId; // exactOptionalPropertyTypes: clear, don't assign undefined
      this.deps.accounts.save(member);
    }
    return this.view(guild, this.deps.config.guild.memberCap, actor.id);
  }

  /**
   * Leave your guild. A leader whose guild still has other members cannot:
   * they hand leadership over first (`transferLeadership`) - the guild never
   * changes hands by itself. A leader alone in it leaves the way the last
   * member always has, and the guild disbands.
   */
  leave(req: { accountId: string }): { accountId: string; guildId: string; disbanded: boolean } {
    const account = this.getAccount(req.accountId);
    if (!account.guildId) throw new RunError("NOT_IN_GUILD", "you are not in a guild");
    const guild = this.deps.guilds.get(account.guildId);
    if (guild && guild.leaderId === account.id && guild.memberIds.some((id) => id !== account.id)) {
      throw new RunError("GUILD_LEADER_MUST_TRANSFER", "hand the leadership to another member before you leave the guild");
    }
    return this.depart(account);
  }

  /**
   * An account that is being DELETED leaves its guild whatever its rank: a
   * leader's guild passes to the highest-ranked member left, the longest-
   * serving among equals, so a deleted account never leaves a guild with
   * nobody at its head (and never blocks its own deletion).
   */
  leaveForDeletion(req: { accountId: string }): { accountId: string; guildId: string; disbanded: boolean } {
    const account = this.getAccount(req.accountId);
    if (!account.guildId) throw new RunError("NOT_IN_GUILD", "you are not in a guild");
    const guild = this.deps.guilds.get(account.guildId);
    if (guild && guild.leaderId === account.id) {
      const rest = guild.memberIds.filter((id) => id !== account.id);
      // memberIds is join order, and sort is stable: the oldest of the top rank.
      const heir = [...rest].sort((a, b) => GUILD_RANK[roleOf(guild, b)] - GUILD_RANK[roleOf(guild, a)])[0];
      if (heir) {
        this.dropRole(guild, heir);
        guild.leaderId = heir;
        this.deps.guilds.save(guild);
      }
    }
    return this.depart(account);
  }

  /** Take an account out of its guild; the last one out disbands it. */
  private depart(account: Account): { accountId: string; guildId: string; disbanded: boolean } {
    const guildId = account.guildId!;
    const guild = this.deps.guilds.get(guildId);

    delete account.guildId; // exactOptionalPropertyTypes: clear, don't assign undefined
    this.deps.accounts.save(account);

    let disbanded = false;
    if (guild) {
      guild.memberIds = guild.memberIds.filter((id) => id !== account.id);
      this.dropRole(guild, account.id);
      if (guild.memberIds.length === 0) {
        this.deps.guilds.delete(guildId);
        disbanded = true;
      } else {
        this.deps.guilds.save(guild);
      }
    }
    return { accountId: account.id, guildId, disbanded };
  }

  /** Browse all guilds (light rows). */
  list(): GuildListItem[] {
    const { memberCap } = this.deps.config.guild;
    return this.deps.guilds.list().map((g) => ({
      id: g.id,
      name: g.name,
      tag: g.tag,
      leaderName: this.nameOf(g.leaderId),
      memberCount: g.memberIds.length,
      memberCap,
      level: this.avgLevel(g.memberIds),
      elo: g.elo,
      joinPolicy: this.policyOf(g),
    }));
  }

  /** The account's own guild detail, or null if it isn't in one. */
  mine(accountId: string): GuildView | null {
    const account = this.getAccount(accountId);
    if (!account.guildId) return null;
    const guild = this.guildWithLiveQueue(account.guildId);
    return guild ? this.view(guild, this.deps.config.guild.memberCap, accountId) : null;
  }

  /**
   * A specific guild's detail (throws if it doesn't exist). `viewerId` is the
   * caller: its own leader gets the join queue, nobody else does.
   */
  get(guildId: string, viewerId?: string): GuildView {
    const guild = this.guildWithLiveQueue(guildId);
    if (!guild) throw new RunError("GUILD_NOT_FOUND", `unknown guild ${guildId}`);
    return this.view(guild, this.deps.config.guild.memberCap, viewerId);
  }

  /**
   * Declare war on another guild. The server auto-resolves member-vs-member
   * battles (each side's members' **guild defense** teams) round-robin over the larger
   * roster, tallies wins, moves both guilds' Elo, and rewards the winning guild's
   * members with Gold. The leader's or a deputy's (guildRoles.ts), with a
   * per-guild cooldown. Deterministic (seeded from the guild ids + the war
   * time, so it's auditable and unrerollable).
   */
  declareWar(req: { accountId: string; targetGuildId: string }): WarReport {
    const { guild: myGuild, actor: account } = this.requireRight(req.accountId, "declareWar");
    if (req.targetGuildId === myGuild.id) throw new RunError("WAR_SELF", "you can't war your own guild");
    const target = this.deps.guilds.get(req.targetGuildId);
    if (!target) throw new RunError("GUILD_NOT_FOUND", `unknown guild ${req.targetGuildId}`);

    const now = this.deps.clock.now();
    const { warCooldownMs, targetCooldownMs, warRewardCooldownMs, warElo, warReward, warMinCountedRounds, warRewardsPerGuildPairPerDay } = this.deps.config.guild;
    // lastWarAt === 0 is the "never warred" sentinel (always ready), independent
    // of the clock's magnitude; only a real prior war anchors the cooldown.
    if (myGuild.lastWarAt > 0 && now - myGuild.lastWarAt < warCooldownMs) {
      throw new RunError("WAR_COOLDOWN", "your guild recently warred — try again later");
    }
    // The target's side too. The declaring guild's cooldown alone did not stop
    // anyone: a guild founded a minute ago has none, so found-declare-disband
    // could hit the same guild over and over.
    const attackedAt = target.lastAttackedAt ?? 0;
    if (attackedAt > 0 && now - attackedAt < targetCooldownMs) {
      throw new RunError("WAR_TARGET_COOLDOWN", "that guild was attacked recently — try again later");
    }
    // The cooldown is the PEOPLE's too, not only the guild's: a guild's
    // `lastWarAt` is gone with the guild, so a leader could disband, found a
    // new guild and declare again at once. Both
    // the one declaring and the guild's leader carry it, in whatever guild.
    const leader = this.deps.accounts.get(myGuild.leaderId);
    const responsible = [account, ...(leader && leader.id !== account.id ? [leader] : [])];
    for (const a of responsible) {
      const at = a.lastWarDeclaredAt ?? 0;
      if (at > 0 && now - at < warCooldownMs) {
        throw new RunError(
          "WAR_COOLDOWN",
          a.id === account.id ? "you declared a war recently — try again later" : "your guild's leader declared a war recently — try again later",
        );
      }
    }

    // Round-robin over the larger roster; each of my members' guild defense team vs the
    // matched enemy member's. Seed is war-derived (no account counter to mutate).
    const rounds = Math.max(myGuild.memberIds.length, target.memberIds.length);
    let myWins = 0;
    let theirWins = 0;
    // The rounds that count towards the reward (see below), and who won them.
    let counted = 0;
    let myCounted = 0;
    let theirCounted = 0;
    const battles: WarBattleRow[] = [];
    for (let i = 0; i < rounds; i++) {
      const a = this.deps.accounts.get(myGuild.memberIds[i % myGuild.memberIds.length]!);
      const b = this.deps.accounts.get(target.memberIds[i % target.memberIds.length]!);
      if (!a || !b) continue;
      // A member who cannot field a team forfeits their round instead of
      // stopping the war: buildPlayerTeam throws for an empty team, and one
      // member without heroes (anyone can join) used to make every war with
      // that guild fail - an immunity, or a way to lock a guild out of wars.
      const allies = this.warTeam(a);
      const enemies = this.warTeam(b);
      if (!allies || !enemies) {
        const forfeit: WarBattleRow["outcome"] = !allies && !enemies ? "draw" : allies ? "win" : "lose";
        if (forfeit === "win") myWins += 1;
        else if (forfeit === "lose") theirWins += 1;
        battles.push({ attacker: a.name, defender: b.name, outcome: forfeit });
        continue;
      }
      const seed = seedFor(this.deps.config.seedSalt, "war", myGuild.id, target.id, now, i);
      const battle = resolveBattle(arenaInput(allies, enemies, seed, this.deps.config), undefined, this.warMinigames(seed, a, b));
      if (battle.outcome === "win") myWins += 1;
      else if (battle.outcome === "lose") theirWins += 1;
      battles.push({ attacker: a.name, defender: b.name, outcome: battle.outcome });
      // A round counts towards the reward only between two members who are
      // not one person's (not linked - the ranked rule, pvpRewardGate.ts).
      // A walkover above never counts.
      if (!this.deps.linked(a.id, b.id)) {
        counted += 1;
        if (battle.outcome === "win") myCounted += 1;
        else if (battle.outcome === "lose") theirCounted += 1;
      }
    }

    const outcome: WarReport["outcome"] =
      myWins > theirWins ? "win" : myWins < theirWins ? "lose" : "draw";
    let eloDelta = 0;
    // What the DECLARING account itself was paid - zero when its own reward
    // cooldown held it back, so the report never claims a reward that wasn't.
    let callerPaid = false;
    let unrewarded: WarReport["unrewarded"];
    if (outcome !== "draw") {
      const won = outcome === "win";
      const winner = won ? myGuild : target;
      const loser = won ? target : myGuild;
      // The war was a contest: enough counted
      // rounds, and the winner won most of them. Otherwise no Elo, no reward.
      const contest = counted >= warMinCountedRounds && (won ? myCounted > theirCounted : theirCounted > myCounted);
      const day = Math.floor(now / 86_400_000);
      const pairToday = winner.warRewardsVs?.day === day ? (winner.warRewardsVs.counts[loser.id] ?? 0) : 0;
      if (!contest) unrewarded = "no-contest";
      else if (pairToday >= warRewardsPerGuildPairPerDay) unrewarded = "guild-pair-cap";
      if (contest) {
        eloDelta = won ? warElo : -warElo;
        winner.elo += warElo;
        loser.elo = Math.max(0, loser.elo - warElo);
      }
      if (!unrewarded) {
        for (const [g, other] of [[winner, loser], [loser, winner]] as const) {
          if (g.warRewardsVs?.day !== day) g.warRewardsVs = { day, counts: {} };
          g.warRewardsVs.counts[other.id] = (g.warRewardsVs.counts[other.id] ?? 0) + 1;
        }
      }
      for (const id of unrewarded ? [] : winner.memberIds) {
        const m = this.deps.accounts.get(id);
        // One reward per account per cooldown, whichever guild it was earned in:
        // this is what makes hopping into a guild about to win, or farming wars
        // through throwaway guilds, pay nothing.
        const lastReward = m?.lastWarRewardAt ?? 0;
        // Nobody is paid for beating a guild they have an alt in.
        const linkedToLoser = !!m && loser.memberIds.some((l) => this.deps.linked(m.id, l));
        if (m && !linkedToLoser && (lastReward === 0 || now - lastReward >= warRewardCooldownMs)) {
          m.lastWarRewardAt = now;
          m.gold += warReward.gold;
          this.deps.accounts.save(m);
          if (m.id === account.id) callerPaid = true;
        }
      }
    }

    myGuild.lastWarAt = now;
    target.lastAttackedAt = now;
    for (const a of responsible) {
      // re-read: the reward loop above may have saved a newer copy of the same account
      const fresh = this.deps.accounts.get(a.id);
      if (!fresh) continue;
      fresh.lastWarDeclaredAt = now;
      this.deps.accounts.save(fresh);
    }
    this.deps.guilds.save(myGuild);
    this.deps.guilds.save(target);

    // Notify both sides of the result (basic notifications).
    if (this.deps.notify) {
      const verdict = outcome === "win" ? "Victory" : outcome === "lose" ? "Defeat" : "Draw";
      const mineMsg = `Guild war vs ${target.name}: ${verdict} (${myWins}–${theirWins}).`;
      const theirVerdict = outcome === "win" ? "you lost" : outcome === "lose" ? "you won" : "draw";
      const theirsMsg = `${myGuild.name} declared war on your guild: ${theirVerdict} (${theirWins}–${myWins}).`;
      for (const id of myGuild.memberIds) this.deps.notify.push(id, "war-result", mineMsg, now);
      for (const id of target.memberIds) this.deps.notify.push(id, "war-result", theirsMsg, now);
    }

    return {
      myGuild: myGuild.name,
      targetGuild: target.name,
      myWins,
      theirWins,
      outcome,
      eloDelta,
      reward: callerPaid ? warReward.gold : 0,
      ...(unrewarded ? { unrewarded } : {}),
      battles,
    };
  }

  /**
   * A member's war team (guild defense team, else active team), or null if
   * they cannot field one. Never the Arena's `defenseTeam`: that one is the
   * player's private Arena team.
   */
  private warTeam(account: Account): Team | null {
    try {
      const team = account.guildDefenseTeam.length ? account.guildDefenseTeam : account.activeTeam;
      return buildPlayerTeam(account, team, this.deps.config);
    } catch (err) {
      if (err instanceof RunError) return null;
      throw err;
    }
  }

  private view(guild: Guild, memberCap: number, viewerId?: string): GuildView {
    const seen = this.deps.presence.lastSeenByAccount();
    const now = this.deps.clock.now();
    const members: GuildMemberView[] = guild.memberIds.map((id) => {
      const a = this.deps.accounts.get(id);
      return {
        id,
        name: a?.name ?? id,
        level: a?.playerLevel ?? 1,
        isLeader: id === guild.leaderId,
        role: roleOf(guild, id),
        avatarUrl: avatarUrlOf(a),
        elo: a?.pvpRating ?? this.deps.config.pvp.startRating,
        presence: presenceOf(seen.get(id), now),
      };
    });
    // The viewer's rank, if the viewer is in this guild at all.
    const viewerRole = viewerId && guild.memberIds.includes(viewerId) ? roleOf(guild, viewerId) : null;
    const level = members.length
      ? Math.round(members.reduce((s, m) => s + m.level, 0) / members.length)
      : 0;
    return {
      id: guild.id,
      name: guild.name,
      tag: guild.tag,
      leaderId: guild.leaderId,
      leaderName: this.nameOf(guild.leaderId),
      memberCount: members.length,
      memberCap,
      level,
      elo: guild.elo,
      members,
      createdAt: guild.createdAt,
      joinPolicy: this.policyOf(guild),
      description: guild.description ?? "",
      ...(viewerRole ? { myRole: viewerRole } : {}),
      // The queue is the business of whoever may answer it: `get(guildId)`
      // serves any guild to anyone, so handing it out would publish who is
      // shopping around.
      ...(viewerRole && mayAct(viewerRole, "reviewRequests")
        ? {
            joinRequests: (guild.joinRequests ?? []).map((r) => ({
              accountId: r.accountId,
              name: this.nameOf(r.accountId),
              level: this.deps.accounts.get(r.accountId)?.playerLevel ?? 1,
              avatarUrl: avatarUrlOf(this.deps.accounts.get(r.accountId)),
              at: r.at,
            })),
          }
        : {}),
      ...(viewerRole && mayAct(viewerRole, "invite")
        ? {
            invites: (guild.invites ?? []).map((r) => ({
              accountId: r.accountId,
              name: this.nameOf(r.accountId),
              level: this.deps.accounts.get(r.accountId)?.playerLevel ?? 1,
              avatarUrl: avatarUrlOf(this.deps.accounts.get(r.accountId)),
              at: r.at,
            })),
          }
        : {}),
    };
  }

  /** Live guild level = rounded average of member player levels. */
  private avgLevel(memberIds: string[]): number {
    if (memberIds.length === 0) return 0;
    const sum = memberIds.reduce((s, id) => s + (this.deps.accounts.get(id)?.playerLevel ?? 0), 0);
    return Math.round(sum / memberIds.length);
  }

  private nameOf(id: string): string {
    return this.deps.accounts.get(id)?.name ?? id;
  }

  private getAccount(id: string): Account {
    const account = this.deps.accounts.get(id);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${id}`);
    return account;
  }
}
