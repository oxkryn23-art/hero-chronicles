/**
 * In-app notifications — a basic per-account feed (capped ring buffer, oldest
 * evicted, no timer). Events push here server-side (e.g. your Arena defense was
 * attacked, your guild's war resolved); the web shows a 🔔 bell with an unread
 * count. A push outside the game (e-mail, a browser push) would be a later step — this is the in-app half.
 */

import { TrackedStore } from "./repository";
import type { Persistable } from "./repository";

export type NotificationType = "arena-attacked" | "war-result" | "info";

export interface Notification {
  id: string;
  type: NotificationType;
  text: string;
  createdAt: number;
  read: boolean;
  /**
   * What the notification is ABOUT, when a newer one about the same thing
   * makes it obsolete ("guild-rank:<guildId>"): pushing with a key removes the
   * account's earlier notification with that key. Absent = always added.
   */
  key?: string;
}

export class NotificationStore extends TrackedStore implements Persistable {
  private readonly byAccount = new Map<string, Notification[]>();
  private seq = 0;

  constructor(private readonly max: number) {
    super();
  }

  /**
   * Push a notification (newest first); evicts the oldest past the cap. With
   * a `key`, it REPLACES the account's earlier notification of that key, read
   * or not, instead of adding to the feed: a guild leader flipping a member's
   * rank used to push one notification a change, and the feed keeps only
   * `max` - fifteen flips a minute emptied it of everything else. Now the member has one, the latest.
   */
  push(accountId: string, type: NotificationType, text: string, now: number, key?: string): void {
    this.touch();
    let list = this.byAccount.get(accountId) ?? [];
    if (key !== undefined) list = list.filter((n) => n.key !== key);
    list.unshift({ id: `n-${this.seq++}`, type, text, createdAt: now, read: false, ...(key !== undefined ? { key } : {}) });
    if (list.length > this.max) list.length = this.max;
    this.byAccount.set(accountId, list);
  }

  list(accountId: string): Notification[] {
    return this.byAccount.get(accountId) ?? [];
  }

  unreadCount(accountId: string): number {
    return (this.byAccount.get(accountId) ?? []).filter((n) => !n.read).length;
  }

  /** Mark all of an account's notifications read. */
  markRead(accountId: string): void {
    this.touch();
    for (const n of this.byAccount.get(accountId) ?? []) n.read = true;
  }

  /** Drop every notification of one account; returns how many. Account deletion. */
  clear(accountId: string): number {
    this.touch();
    const n = (this.byAccount.get(accountId) ?? []).length;
    this.byAccount.delete(accountId);
    return n;
  }

  serialize(): unknown {
    return { seq: this.seq, entries: [...this.byAccount.entries()] };
  }
  hydrate(data: unknown): void {
    this.touch();
    const d = (data as { seq?: number; entries?: [string, Notification[]][] } | undefined) ?? {};
    this.byAccount.clear();
    this.seq = d.seq ?? 0;
    for (const [k, v] of d.entries ?? []) this.byAccount.set(k, v);
  }
}
