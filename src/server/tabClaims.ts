/**
 * One window plays a fight; every other window of the same account is told
 * the fight goes on elsewhere (BATTLE_OTHER_TAB) and goes back to the menu.
 *
 * Every request of the web client carries its page's own id (`x-tab`, made
 * fresh on each page load - so an F5 is a NEW window, which is what it is).
 * A fight is claimed by the first window that touches it, and taken over
 * outright by a window that rejoins it (`take`, GET /api/resume): the newest
 * window that comes back to a fight is the one playing it, the old one is
 * shut out on its next request.
 *
 * This is a guard for the PLAYER, not an anti-cheat wall: both windows are the
 * same account, every move is still checked by the server (whose turn, which
 * skill, which target) and every result is settled exactly once by the fight
 * itself. What it stops is two windows racing each other's moves and timers -
 * and a request with NO tab id is refused once a fight is claimed, so leaving
 * the header off does not get round it.
 *
 * Held in memory, like the fights it guards: a restart loses both together.
 */

export const TAB_HEADER = "x-tab";

/** A tab id the client made: short, plain. Anything else counts as none. */
export function tabIdOf(raw: string | undefined | null): string | null {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(raw) ? raw : null;
}

/** How long a claim on a fight nobody has touched since is kept. */
export const CLAIM_TTL_MS = 6 * 60 * 60 * 1000;
/**
 * Above this many claims the stale ones go, and if that is not enough the
 * oldest, down to half - once in a while, never on every claim.
 */
const HARD_CAP = 20_000;

export class TabClaims {
  private readonly held = new Map<string, { tab: string; at: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * May this window act on `fight`? The first window with an id claims it;
   * after that only that window may, and a request without an id may not.
   */
  check(fight: string, tab: string | null): boolean {
    const h = this.held.get(fight);
    if (!h) {
      if (tab) this.set(fight, tab);
      return true;
    }
    if (h.tab !== tab) return false;
    h.at = this.now();
    return true;
  }

  /** This window rejoins `fight`: it is the one playing it from now on. */
  take(fight: string, tab: string | null): void {
    if (tab) this.set(fight, tab);
  }

  /** Who holds `fight` (tests and the resume route). */
  holder(fight: string): string | null {
    return this.held.get(fight)?.tab ?? null;
  }

  size(): number {
    return this.held.size;
  }

  private set(fight: string, tab: string): void {
    const now = this.now();
    this.held.set(fight, { tab, at: now });
    if (this.held.size > HARD_CAP) {
      for (const [k, v] of this.held) if (now - v.at > CLAIM_TTL_MS) this.held.delete(k);
      for (const k of this.held.keys()) {
        if (this.held.size <= HARD_CAP / 2) break;
        this.held.delete(k);
      }
    }
  }
}

/** The fight a request path names, as a claim key - or null for a path that names none. */
export function fightOfPath(path: string): string | null {
  // PvE (dungeon, Tower, tutorial): everything under one battle's id.
  let m = /^\/api\/battles\/([^/]+)(?:\/|$)/.exec(path);
  if (m) return `pve:${m[1]}`;
  // Casual: everything under one match's id; `start` and `difficulties` name none.
  m = /^\/api\/pvp\/casual\/([^/]+)(?:\/|$)/.exec(path);
  if (m && m[1] !== "start" && m[1] !== "difficulties") return `casual:${m[1]}`;
  // Live (ranked, the event): one match's id; queue/leave/poll name none (poll is the account's own match, asked in its route).
  m = /^\/api\/pvp\/ranked\/([^/]+)\/(?:act|pick|ready|forfeit|minigame|dev-end)(?:\/|$)/.exec(path);
  if (m) return `live:${m[1]}`;
  return null;
}
