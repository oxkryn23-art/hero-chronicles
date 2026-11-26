/**
 * Whether a player is online, and when they were last seen - from the
 * server's own session store, never made up.
 *
 * Until 2026-11-12 the friend list drew "online" from a hash of the friend's
 * id and the guild roster drew "Online now" / "Last seen N hr. ago" /
 * contribution from another (web/src/lib/social/data/placeholderGuildData.js):
 * half the friends were online for ever, and the player was told so. The
 * designer's call: real data or nothing.
 *
 * The fact read is a session's `lastSeen` (repository.ts
 * InMemorySessionStore): every authenticated request slides it, and the game
 * asks the server every 4 s while the village is open (App.svelte's poll), a
 * fight posts its moves. So a player with
 * the game open is never more than seconds old; ONLINE_WINDOW_MS is the slack
 * for a slow link, a long loading screen or a fight that waits on a turn.
 *
 * What it cannot know: an account with no session in the store (signed out,
 * or not seen for the session TTL of 30 days) has NO last-seen time - that is
 * `lastSeenAgoMs: null`, and the client then says only "Offline", never a
 * number it does not have.
 */

/** Seen within this long = online. The designer asked for an N: 5 minutes. */
export const ONLINE_WINDOW_MS = 5 * 60 * 1000;

/** The session store's read side (InMemorySessionStore implements it). */
export interface PresenceReader {
  /** The newest use of any of an account's sessions, per account. */
  lastSeenByAccount(): Map<string, number>;
}

/** What a friend row and a guild member row carry. */
export interface Presence {
  /** Seen within ONLINE_WINDOW_MS. */
  online: boolean;
  /**
   * How long ago, in ms, rounded DOWN to the minute (a roster is not a
   * tracker), measured on the server's clock - so a client with a wrong clock
   * still shows the right age. null = the server does not know.
   */
  lastSeenAgoMs: number | null;
}

const MINUTE_MS = 60 * 1000;

/** One account's presence from its last-seen time (undefined = unknown). */
export function presenceOf(lastSeen: number | undefined, now: number): Presence {
  if (lastSeen === undefined) return { online: false, lastSeenAgoMs: null };
  const ago = Math.max(0, now - lastSeen);
  return { online: ago <= ONLINE_WINDOW_MS, lastSeenAgoMs: Math.floor(ago / MINUTE_MS) * MINUTE_MS };
}

/**
 * How many distinct accounts were seen within `windowMs`, counting only those
 * `keep` accepts. The landing page's "live players" used to count SESSIONS: one
 * person in two browsers was two - and the developers' own dev and infra
 * accounts counted as players.
 */
export function countSeenAccounts(
  reader: PresenceReader,
  windowMs: number,
  now: number,
  keep: (accountId: string) => boolean,
): number {
  let n = 0;
  for (const [id, seen] of reader.lastSeenByAccount()) if (now - seen <= windowMs && keep(id)) n += 1;
  return n;
}

/** A reader that knows nobody - for a test that is not about presence, and says so. */
export const NO_PRESENCE: PresenceReader = { lastSeenByAccount: () => new Map() };
