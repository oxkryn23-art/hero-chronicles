/**
 * Who may do what in a guild - the one table, read by the server
 * (`GuildService`, which refuses) and by the client (which only draws the
 * buttons the server would accept). The server is the authority; the client
 * importing the same rules is what keeps it from offering a button that fails.
 *
 * The ranks (the designer, 2026-10-17): leader > deputy > officer > member.
 *  - leader: everything. Only the leader disbands the guild, hands leadership
 *    over, and makes or unmakes a deputy.
 *  - deputy: everything the leader may do except those three, and never
 *    against the leader - removing members and officers, making and unmaking
 *    officers, answering join requests, the description and the settings.
 *  - officer: answers join requests, nothing else.
 *  - member: none of it.
 *
 * And one rule over every action aimed at another member: the actor must
 * OUTRANK the target (`mayActOn`). That single comparison is what keeps a
 * deputy off the leader and another deputy, and anyone off themselves.
 */
import type { Guild, GuildRole } from "./types";

/** Every guild action a rank can be allowed or refused. */
export type GuildAction =
  /** Disband the whole guild. */
  | "disband"
  /** Hand leadership to another member. */
  | "transferLeadership"
  /** Make a member a deputy, or a deputy something less. */
  | "setDeputy"
  /** Make a member an officer, or an officer a member. */
  | "setOfficer"
  /** Remove a member from the guild. */
  | "kick"
  /** Accept or decline a join request. */
  | "reviewRequests"
  /** Write the guild's description. */
  | "editDescription"
  /** Change how players get in (the join policy). */
  | "editSettings"
  /** Invite a player by name, or take an invitation back. */
  | "invite"
  /** Declare a guild war. */
  | "declareWar";

export const GUILD_ROLES: readonly GuildRole[] = ["leader", "deputy", "officer", "member"];

export const GUILD_ACTIONS: readonly GuildAction[] = [
  "disband", "transferLeadership", "setDeputy", "setOfficer", "kick",
  "reviewRequests", "editDescription", "editSettings", "invite", "declareWar",
];

/** Higher outranks lower. */
export const GUILD_RANK: Readonly<Record<GuildRole, number>> = { leader: 3, deputy: 2, officer: 1, member: 0 };

/** What only the leader may do. */
const LEADER_ONLY: readonly GuildAction[] = ["disband", "transferLeadership", "setDeputy"];

/** What each rank may do at all, before asking who it is done to. */
export const GUILD_RIGHTS: Readonly<Record<GuildRole, readonly GuildAction[]>> = {
  leader: GUILD_ACTIONS,
  deputy: GUILD_ACTIONS.filter((a) => !LEADER_ONLY.includes(a)),
  officer: ["reviewRequests"],
  member: [],
};

/** The member's rank. No entry is a plain member - which is every old save. */
export function roleOf(guild: Pick<Guild, "leaderId" | "roles">, accountId: string): GuildRole {
  if (accountId === guild.leaderId) return "leader";
  return guild.roles?.[accountId] ?? "member";
}

/** May this rank do this at all? */
export function mayAct(role: GuildRole, action: GuildAction): boolean {
  return GUILD_RIGHTS[role].includes(action);
}

/** May `actor` do `action` TO a member of rank `target`? Only downwards. */
export function mayActOn(actor: GuildRole, action: GuildAction, target: GuildRole): boolean {
  return mayAct(actor, action) && GUILD_RANK[actor] > GUILD_RANK[target];
}

/**
 * The right a change of rank needs: making a deputy is the leader's. UNmaking
 * one is the leader's too, but by rank, not by this right - only the leader
 * outranks a deputy (`mayActOn`), so a second condition here would be one no
 * test could ever see missing.
 */
export function roleChangeAction(to: GuildRole): GuildAction {
  return to === "deputy" ? "setDeputy" : "setOfficer";
}

/**
 * May `actor` turn a member of rank `from` into rank `to`? Leadership is not a
 * rank anyone is given here - it is handed over (`transferLeadership`).
 */
export function mayChangeRole(actor: GuildRole, from: GuildRole, to: GuildRole): boolean {
  if (to === "leader" || from === to) return false;
  return mayActOn(actor, roleChangeAction(to), from);
}

/** One rank up and one down from `role`, below the leader. */
export function promotionOf(role: GuildRole): GuildRole | null {
  return role === "member" ? "officer" : role === "officer" ? "deputy" : null;
}
export function demotionOf(role: GuildRole): GuildRole | null {
  return role === "deputy" ? "officer" : role === "officer" ? "member" : null;
}

/** What a member row offers the viewer, from the same rules the server applies. */
export interface MemberRowActions {
  /** The rank PROMOTE would give, if the viewer may. */
  promote: GuildRole | null;
  /** The rank DEMOTE would give, if the viewer may. */
  demote: GuildRole | null;
  kick: boolean;
  transfer: boolean;
}

export function memberRowActions(viewer: GuildRole, target: GuildRole, isSelf: boolean): MemberRowActions {
  if (isSelf) return { promote: null, demote: null, kick: false, transfer: false };
  const up = promotionOf(target);
  const down = demotionOf(target);
  return {
    promote: up && mayChangeRole(viewer, target, up) ? up : null,
    demote: down && mayChangeRole(viewer, target, down) ? down : null,
    kick: mayActOn(viewer, "kick", target),
    transfer: mayActOn(viewer, "transferLeadership", target),
  };
}

/**
 * The description as the server keeps it: plain text, one paragraph. Control
 * characters and line breaks become spaces, runs of spaces one, `<` and `>`
 * are removed so nothing in it can ever be read as markup, and it is cut to
 * `maxLen` characters (whole code points, never half an emoji's pair).
 */
export function cleanDescription(raw: string, maxLen: number): string {
  const flat = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(flat).slice(0, maxLen).join("").trim();
}
