/**
 * Online and last seen, as the friend list and the guild roster word them -
 * only from what the server sent (src/game/presence.ts), never made up.
 *
 * Until 2026-11-12 both were invented on this side: a hash of the friend's id
 * said "online" for half of them for ever, and data/placeholderGuildData.js
 * gave every guild member a hashed "Online now" / "Last seen N hr. ago" and a
 * contribution figure. That file is gone.
 *
 * Three cases, kept apart on purpose:
 *   - no `presence` at all (a server older than this): nothing is said - no
 *     dot, no word;
 *   - `lastSeenAgoMs: null`: the server knows the player is not online but not
 *     since when (no session left) - "Offline", no number;
 *   - otherwise the age, as the server measured it on its own clock.
 */
import type { Presence } from "../api";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** How long ago, short: "4 min. ago", "3 hr. ago", "2 days ago". */
export function agoText(ms: number): string {
  if (ms < HOUR) return `${Math.max(1, Math.floor(ms / MIN))} min. ago`;
  if (ms < 2 * DAY) return `${Math.floor(ms / HOUR)} hr. ago`;
  return `${Math.floor(ms / DAY)} days ago`;
}

/** The roster's line: "Online now", "Last seen 3 hr. ago", "Offline", or "" when the server said nothing. */
export function presenceLine(p: Presence | null | undefined, opts: { prefix?: boolean } = {}): string {
  if (!p) return "";
  if (p.online) return "Online now";
  if (p.lastSeenAgoMs === null) return "Offline";
  return opts.prefix === false ? agoText(p.lastSeenAgoMs) : `Last seen ${agoText(p.lastSeenAgoMs)}`;
}

/** A friend row's word after the level: "online", "3 hr. ago", "offline", or null when the server said nothing. */
export function friendStatus(p: Presence | null | undefined): string | null {
  if (!p) return null;
  if (p.online) return "online";
  return p.lastSeenAgoMs === null ? "offline" : agoText(p.lastSeenAgoMs);
}

/** The dot: "on", "off", or null = draw no dot (the server said nothing). */
export function presenceDot(p: Presence | null | undefined): "on" | "off" | null {
  if (!p) return null;
  return p.online ? "on" : "off";
}
