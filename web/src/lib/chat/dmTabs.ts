/**
 * The chat panel's private-message tab: which conversations it steps through
 * with its arrows, in what order, and which one it shows.
 *
 * Pure, so App.svelte only holds the state and this decides it. The server
 * lists a player's conversations newest first (src/game/dm.ts); the tab must
 * NOT follow that order live, or the conversation under the arrows would jump
 * every time somebody wrote. So the order is kept: a conversation keeps its
 * place, a new one joins at the end, one that is gone (no longer a friend)
 * leaves.
 */
import type { DmConversation } from "../api";

export interface DmTab {
  /** The friend's account id. */
  id: string;
  name: string;
  unread: number;
}

/**
 * The server's list folded into the current order.
 *
 * `opened` are conversations the player opened from the Friends window that
 * may hold no message yet, so the server does not list them; they stay until
 * the server says that friend is gone (`dropped`, from a refused poll).
 */
export function mergeDmTabs(current: DmTab[], server: DmConversation[], opened: Map<string, string>): DmTab[] {
  const listed = new Map(server.map((c) => [c.id, c]));
  const out: DmTab[] = [];
  const seen = new Set<string>();
  for (const t of current) {
    const s = listed.get(t.id);
    if (s) out.push({ id: s.id, name: s.name, unread: s.unread });
    else if (opened.has(t.id)) out.push({ ...t, unread: 0 });
    else continue;
    seen.add(t.id);
  }
  // New ones at the end, oldest of them first, so the newest is last in line.
  for (const s of [...server].reverse()) {
    if (seen.has(s.id)) continue;
    out.push({ id: s.id, name: s.name, unread: s.unread });
    seen.add(s.id);
  }
  for (const [id, name] of opened) {
    if (!seen.has(id)) out.push({ id, name, unread: 0 });
  }
  return out;
}

/** The next conversation in `dir` from `activeId`, wrapping round. */
export function stepDm(tabs: DmTab[], activeId: string | null, dir: -1 | 1): string | null {
  if (tabs.length === 0) return null;
  const i = tabs.findIndex((t) => t.id === activeId);
  if (i < 0) return tabs[0]!.id;
  return tabs[(i + dir + tabs.length) % tabs.length]!.id;
}

/**
 * Which conversation the tab names.
 *
 * While the player is reading one (`viewing`), it stays put - whatever
 * arrives elsewhere is the badge's job. Otherwise the tab names whoever wrote
 * most recently and is still unread, so the name on the tab is the one with
 * news; failing that the one it already named, failing that the last in line.
 */
export function focusDm(tabs: DmTab[], activeId: string | null, viewing: boolean, server: DmConversation[]): string | null {
  const has = (id: string | null) => id !== null && tabs.some((t) => t.id === id);
  if (viewing && has(activeId)) return activeId;
  const unread = server.find((c) => c.unread > 0 && has(c.id));
  if (unread) return unread.id;
  if (has(activeId)) return activeId;
  return tabs.length ? tabs[tabs.length - 1]!.id : null;
}

/**
 * The number on the tab: everything unread, except the conversation the
 * player is reading right now - that one is marked read as it arrives.
 */
export function dmBadge(tabs: DmTab[], activeId: string | null, viewing: boolean): number {
  return tabs.reduce((n, t) => n + (viewing && t.id === activeId ? 0 : t.unread), 0);
}
