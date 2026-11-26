/**
 * The small "Are you sure you want to ...?" window for every action in the
 * guild and friends windows that cannot be taken back (the developer,
 * 2026-10-11): joining, leaving or founding a guild, removing a member,
 * letting someone in or turning them down, opening a request-only guild to
 * everyone (which drops its queue), accepting or declining an invitation,
 * removing a friend, declining a request, handing the leadership over and
 * disbanding a guild (2026-10-17). Since 2026-10-12 (the developer) also
 * accepting a friend request, asking to join a guild, cancelling a guild or
 * friend request and inviting a player by name: undoable, but asked anyway.
 *
 * The window itself is the kit's one confirm (`ui/Confirm.svelte`), YES left
 * and NO right; this module only words the question, so every window asks it
 * the same way. What is NOT asked: sending a friend request (CANCEL takes it
 * back), withdrawing a guild invitation (invite again), switching a guild to
 * requests (switch back).
 *
 * It replaced the kick's own two-press "KICK" -> "SURE?" arming
 * (kickArming.ts, 2026-10-11), the one confirmation these windows had: a
 * label that flips in place is what Confirm.svelte's header says a double
 * click confirms by accident.
 */
import { frameSrc } from "../ui/tint";

/** A question on screen, and what YES does. */
export interface PendingConfirm {
  body: string;
  yes: () => void;
}

export const CONFIRM_TITLE = "CONFIRM";
export const CONFIRM_YES = "YES";
export const CONFIRM_NO = "NO";

/**
 * The confirm window's own frames (Confirm.svelte's WIN and BTN) and the tint
 * its buttons need, for the caller's warm lists: an unwarmed 9-slice draws
 * nothing. `goldActive` is the kit's GOLD_ACTIVE, handed in by the caller.
 */
export function confirmFrames(goldActive: number) {
  return [
    { src: frameSrc("frame_rect"), w: 620, h: 300 },
    { src: frameSrc("frame_button"), tint: goldActive, w: 240, h: 58 },
  ];
}
export function confirmTints(goldActive: number): [string, number][] {
  return [["frame_button", goldActive]];
}

/** The question, and a second sentence when YES does more than its words say. */
const q = (what: string, more?: string) => `Are you sure you want to ${what}?${more ? ` ${more}` : ""}`;

export const ASK = {
  createGuild: (name: string, cost: string | null) => q(`found ${name}${cost ? ` for ${cost}` : ""}`),
  joinGuild: (name: string) => q(`join ${name}`),
  leaveGuild: (name: string, lastMember: boolean) =>
    q(`leave ${name}`, lastMember ? "You are its last member, so the guild will be disbanded." : undefined),
  kick: (name: string) => q(`remove ${name} from the guild`, "They cannot rejoin it for a day."),
  transferLeadership: (name: string) =>
    q(`hand the leadership of the guild to ${name}`, "You stay on as a Deputy."),
  disband: (name: string) =>
    q(`disband ${name}`, "Every member leaves it, and it cannot be undone."),
  /** A leader's LEAVE while others remain: the way out is the member list. */
  leaderLeave: (name: string) =>
    `You lead ${name}. Hand the leadership to another member before you leave. Open the member list now?`,
  acceptMember: (name: string) => q(`let ${name} into the guild`),
  declineMember: (name: string) => q(`turn down ${name}`),
  acceptInvite: (guild: string) => q(`accept the invitation and join ${guild}`),
  declineInvite: (guild: string) => q(`decline the invitation to ${guild}`),
  openGuild: (waiting: number) =>
    q("open the guild to everyone", waiting > 0
      ? `The ${waiting} waiting ${waiting === 1 ? "request is" : "requests are"} dropped.`
      : undefined),
  removeFriend: (name: string) => q(`remove ${name} from your friends`),
  declineFriend: (name: string) => q(`decline ${name}'s friend request`),
  declineAllFriends: (count: number) => q(`decline all ${count} friend ${count === 1 ? "request" : "requests"}`),
  acceptFriend: (name: string) => q(`accept ${name}'s friend request`),
  cancelFriendRequest: (name: string) => q(`cancel your friend request to ${name}`),
  askToJoin: (guild: string) => q(`ask to join ${guild}`),
  cancelJoinRequest: (guild: string) => q(`cancel your request to join ${guild}`),
  invite: (name: string) => q(`invite ${name} to the guild`),
} as const;
