/**
 * Where the alert badge (ui/AlertBadge.svelte) stands: one place that reads
 * the account poll and says, per menu entry, whether the player has
 * something to do behind it. The PC side menu (PcHud) and the phone's rails
 * (World) both draw from here, so the two cannot disagree.
 *
 * Every source is the server's (src/game/badges.ts, `freeRollReady`), read
 * from GET /api/account, which the village already polls every 4 s - no
 * request of its own. A badge comes with the poll that brings the news and
 * goes with the one after the player dealt with it, or at once where the
 * client already knows (an Event window opened: `eventSeenHere`).
 */
import { writable, type Readable } from "svelte/store";
import type { AccountView } from "./api";

export type AlertTab = "quests" | "guild" | "friends" | "event" | "summon";

type AlertAccount = Pick<AccountView, "badges" | "freeRollReady">;

/**
 * The Event badge's key this client has already sent as seen. The poll that
 * left before the press still brings the old key back; without this the
 * badge would flash for one beat after the window opened.
 */
const seenHere = writable<string | null>(null);
export const eventSeenHere: Readable<string | null> = { subscribe: seenHere.subscribe };

/** The Event's news still unseen, or null. */
export function eventNews(account: AlertAccount | null | undefined, seen: string | null): string | null {
  const key = account?.badges?.event ?? null;
  return key !== null && key !== seen ? key : null;
}

/**
 * The Event window opened: the badge goes now, and the server is told so
 * (POST /api/trial/seen) - the next poll agrees. A lost call only means the
 * badge comes back with the next poll, until the next open.
 */
export function markEventSeen(key: string, send: (key: string) => Promise<unknown>): void {
  seenHere.set(key);
  void send(key).catch(() => seenHere.set(null));
}

/** Per menu entry: is there something to do behind it? */
export function menuAlerts(account: AlertAccount | null | undefined, eventSeen: string | null): Record<AlertTab, boolean> {
  const b = account?.badges;
  return {
    quests: (b?.quests ?? 0) > 0,
    guild: (b?.guild ?? 0) > 0,
    friends: (b?.friends ?? 0) > 0,
    event: eventNews(account, eventSeen) !== null,
    // The 12 h free summon is ready (src/server/index.ts `freeRollReady`).
    summon: account?.freeRollReady === true,
  };
}

/** What a screen reader says for a menu entry's badge. */
export const ALERT_LABEL: Record<AlertTab, string> = {
  quests: "A quest reward is ready to claim",
  guild: "A guild invitation or join request is waiting",
  friends: "A friend request is waiting",
  event: "News from the event",
  summon: "A free summon is ready",
};

/**
 * An open window holds the list it loaded; the poll only brings counts. Ask
 * for the list again only when the server's count MOVED since the last poll
 * and the list in hand disagrees with it - so a claim the window made itself
 * (it refreshes its own list) costs nothing more, and a count the list can
 * never match (a filter of its own) asks once, not every 4 s.
 */
export function listIsStale(prev: number | undefined, now: number | undefined, inHand: number | null): boolean {
  return now !== undefined && prev !== undefined && now !== prev && inHand !== null && inHand !== now;
}

/**
 * No badge anywhere while the tutorial runs: every one of them stood
 * under the tutorial's dim, where nothing can be pressed, and the Summon
 * badge stood under the arrow that pointed at the Shop. App sets it from the
 * account; every AlertBadge reads it, so a new badge is covered without a
 * line of its own. The badges come back with the step that ends the tutorial.
 */
const hidden = writable(false);
export const alertsHidden: Readable<boolean> = { subscribe: hidden.subscribe };
export function hideAlerts(on: boolean): void {
  hidden.set(on);
}

/** Only for tests: forget what this client has marked as seen. */
export function resetAlertsForTest(): void {
  seenHere.set(null);
  hidden.set(false);
}
