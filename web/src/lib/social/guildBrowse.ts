/**
 * What a browse row offers, and what it says about the guild.
 *
 * A guild is "open" or "request" (src/game/guild.ts). The row has to say which
 * before anyone clicks — pressing JOIN on a request-only guild would just be a
 * refusal — and it has to remember that this player already asked.
 *
 * Pure: the Phaser scene draws the result, the rule is testable without a
 * canvas. The server decides either way; this only keeps the button honest.
 */

import type { GuildJoinPolicy } from "../../../../src/game/types";
import { waitedLabel } from "./waited";

/** One request this player is waiting on (the server's own record). */
export interface PendingRequest {
  guildId: string;
  requestedAt: number;
}

export interface BrowseRowFacts {
  joinPolicy: GuildJoinPolicy;
  memberCount: number;
  memberCap: number;
  /** Requests this player is waiting on, with when each was sent. */
  pending: readonly PendingRequest[];
  guildId: string;
  /** True once the player is in a guild — they cannot join or ask for another. */
  inAGuild: boolean;
  /**
   * How many guilds a player may wait on at once (the server's
   * `guild.joinRequests.perAccount`). At it, REQUEST is locked with the
   * reason instead of pressing into the server's refusal.
   */
  requestCap: number;
}

export type BrowseAction = "join" | "request" | "cancel" | "none";

export interface BrowseButton {
  label: string;
  action: BrowseAction;
  /** Drawn muted, with no hit zone. */
  disabled: boolean;
  /** Pressable-looking but refused, with this reason as its tooltip (lockHint.ts). */
  lock?: string | null;
}

/**
 * The line under the guild's name: how it lets people in, and — when this
 * player has asked — how long they have been waiting.
 *
 * The STATE lives here and the button carries the ACTION, rather than a chip
 * that says "ASKED" and does nothing: a player who asked the wrong guild had
 * no way back, and three pending requests is the whole allowance.
 */
export function policyBadge(
  policy: GuildJoinPolicy,
  pending?: { requestedAt: number } | undefined,
  now = Date.now(),
): string {
  const mode = policy === "request" ? "REQUEST ONLY" : "OPEN";
  return pending ? `${mode} · asked ${waitedLabel(now - pending.requestedAt)}` : mode;
}

/** This player's own request to that guild, if there is one. */
export function pendingFor(
  pending: readonly PendingRequest[],
  guildId: string,
): PendingRequest | undefined {
  return pending.find((r) => r.guildId === guildId);
}

export function browseButton(facts: BrowseRowFacts): BrowseButton {
  // Already asked: the button takes it back, and it says so even when the
  // guild has since filled up — the request is the player's own, it stays in
  // the queue while a seat might free up, and taking it back frees one of
  // their own three. Cancelling costs nothing (asking again has no cooldown);
  // the window still asks first (socialConfirm.ts, the developer 2026-10-12).
  if (pendingFor(facts.pending, facts.guildId)) return { label: "CANCEL", action: "cancel", disabled: false };
  // Otherwise full beats the rest: neither joining nor asking can succeed, and
  // a queue on a guild with no seats is a promise nobody can keep.
  if (facts.memberCount >= facts.memberCap) return { label: "FULL", action: "none", disabled: true };
  if (facts.inAGuild) return { label: facts.joinPolicy === "request" ? "REQUEST" : "JOIN", action: "none", disabled: true };
  if (facts.joinPolicy === "request" && facts.pending.length >= facts.requestCap) {
    return {
      label: "REQUEST", action: "request", disabled: false,
      lock: `You can wait on ${facts.requestCap} guilds at a time - cancel a request first`,
    };
  }
  return facts.joinPolicy === "request"
    ? { label: "REQUEST", action: "request", disabled: false }
    : { label: "JOIN", action: "join", disabled: false };
}

/** An invitation as the browse list needs it (GET /api/guilds/invites/mine). */
export interface InviteFacts {
  guildId: string;
  guildName: string;
  tag: string;
  leaderName: string;
  memberCount: number;
  memberCap: number;
  level: number;
  elo: number;
  joinPolicy: GuildJoinPolicy;
  invitedAt: number;
}

/** A browse row's guild, as the list item shape the row draws. */
export interface BrowseRowGuild {
  id: string;
  name: string;
  tag: string;
  leaderName: string;
  memberCount: number;
  memberCap: number;
  level: number;
  elo: number;
  joinPolicy: GuildJoinPolicy;
}

/**
 * The rows the browse section shows: the guilds that invited this player
 * first (they are what the player came for), then the random sample, never
 * the same guild twice and never more than `count`. An invitation only shows
 * to a player with no guild - one in a guild cannot accept it.
 */
export function browseRows<G extends BrowseRowGuild>(
  sample: readonly G[],
  invites: readonly InviteFacts[],
  inAGuild: boolean,
  count: number,
): { guild: BrowseRowGuild; invite: InviteFacts | null }[] {
  const invited = inAGuild ? [] : invites.slice(0, count).map((i) => ({
    guild: {
      id: i.guildId, name: i.guildName, tag: i.tag, leaderName: i.leaderName,
      memberCount: i.memberCount, memberCap: i.memberCap, level: i.level, elo: i.elo, joinPolicy: i.joinPolicy,
    },
    invite: i,
  }));
  const taken = new Set(invited.map((r) => r.guild.id));
  const rest = sample.filter((g) => !taken.has(g.id)).map((g) => ({ guild: g as BrowseRowGuild, invite: null }));
  return [...invited, ...rest].slice(0, count);
}

/** The line under an invited guild's name: who asked, and how long ago. */
export function inviteBadge(invite: { leaderName: string; invitedAt: number }, now = Date.now()): string {
  return `INVITED BY ${invite.leaderName.toUpperCase()} · ${waitedLabel(now - invite.invitedAt)}`;
}

/**
 * ACCEPT on an invitation to a guild that has filled up since: the server
 * refuses it (GUILD_FULL), so it is locked with the reason (lockHint.ts). The
 * same for a leader accepting a join request into a full guild.
 */
export function fullGuildLock(g: { memberCount: number; memberCap: number }): string | null {
  return g.memberCount >= g.memberCap ? `The guild is full (${g.memberCount}/${g.memberCap})` : null;
}
