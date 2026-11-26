/**
 * What a row of GUILD MEMBERS offers the viewer: promote, demote, remove,
 * hand the leadership over (the developer, 2026-10-17). It replaced the
 * leader-only KICK rule when guilds got ranks.
 *
 * The rules are the server's own (`src/game/guildRoles.ts`, imported, never
 * copied), applied to the viewer's rank as the SERVER reported it
 * (`GuildView.myRole`) - so a button is drawn only where the server would
 * accept the press. The server still decides every one of them.
 */
import { memberRowActions, type MemberRowActions } from "../../../../src/game/guildRoles";
import type { GuildRole } from "../api";

export type { MemberRowActions };

export interface RowContext {
  /** Is this the viewer's OWN guild, or someone else's roster? */
  isMine: boolean;
  /** The viewer's account id (null before the account has loaded). */
  viewerId: string | null;
  /** The viewer's rank, as the server sent it (absent outside the guild). */
  viewerRole: GuildRole | null | undefined;
  /** The row's member id and rank. */
  memberId: string;
  memberRole: GuildRole;
}

const NONE: MemberRowActions = { promote: null, demote: null, kick: false, transfer: false };

export function rowActions({ isMine, viewerId, viewerRole, memberId, memberRole }: RowContext): MemberRowActions {
  // Someone else's guild, or a half-loaded state: nothing to press.
  if (!isMine || !viewerId || !viewerRole) return NONE;
  // Seeded/preview rows are not real accounts; the call would 404 on them.
  if (memberId.startsWith("placeholder-member-") || memberId.startsWith("fixture-")) return NONE;
  return memberRowActions(viewerRole, memberRole, memberId === viewerId);
}

/** Does the row offer anything at all (and so a MANAGE button)? */
export function hasAny(a: MemberRowActions): boolean {
  return a.promote !== null || a.demote !== null || a.kick || a.transfer;
}

/** A rank as a row prints it. */
export const RANK_LABEL: Record<GuildRole, string> = {
  leader: "LEADER", deputy: "DEPUTY", officer: "OFFICER", member: "MEMBER",
};

export type RowButtonKey = "promote" | "demote" | "transfer" | "kick";

/** The buttons of an open row, in the order they stand, each with its label. */
export function rowButtons(a: MemberRowActions): { key: RowButtonKey; label: string }[] {
  return [
    ...(a.promote ? [{ key: "promote" as const, label: `MAKE ${RANK_LABEL[a.promote]}` }] : []),
    ...(a.demote ? [{ key: "demote" as const, label: a.demote === "member" ? "DEMOTE" : `DEMOTE TO ${RANK_LABEL[a.demote]}` }] : []),
    ...(a.transfer ? [{ key: "transfer" as const, label: "TRANSFER LEADERSHIP" }] : []),
    ...(a.kick ? [{ key: "kick" as const, label: "KICK" }] : []),
  ];
}
