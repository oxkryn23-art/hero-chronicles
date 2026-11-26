/**
 * Why a Friends press would be refused, from what the window already holds -
 * or null. The order is the server's own (src/game/friend.ts sendRequest), and
 * the server still checks all of it; this only keeps a press the client knows
 * is pointless from becoming a red error toast (lib/ui/lockHint.ts).
 *
 * What only the server knows (no such player, the other side's full inbox or
 * friend list, "play a dungeon run first") still comes back as its refusal.
 */
import type { FriendsView } from "../api";

export interface FriendLimits {
  /** config.friends.maxFriends */
  maxFriends: number;
  /** config.friends.maxPendingOut */
  maxPendingOut: number;
}

/** The server's name match: trimmed, any case (repository.ts findByName). */
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function sendRequestLock(name: string, myName: string, view: FriendsView | null, limits: FriendLimits): string | null {
  const who = name.trim();
  if (!who || !view) return null;
  if (same(who, myName)) return "That is your own name";
  const friend = view.friends.find((f) => same(f.name, who));
  if (friend) return `You are already friends with ${friend.name}`;
  // They asked first: sending accepts them, as long as there is room.
  if (view.incoming.some((f) => same(f.name, who))) return friendListFull(view, limits);
  const sent = view.outgoing.find((f) => same(f.name, who));
  if (sent) return `You already sent ${sent.name} a request`;
  if (view.outgoing.length >= limits.maxPendingOut) {
    return `You can have ${limits.maxPendingOut} requests waiting - cancel one first`;
  }
  return friendListFull(view, limits);
}

/** ACCEPT on an incoming request, and the mutual shortcut above. */
export function friendListFull(view: FriendsView | null, limits: FriendLimits): string | null {
  if (!view || view.friends.length < limits.maxFriends) return null;
  return `Your friend list is full (${limits.maxFriends})`;
}
