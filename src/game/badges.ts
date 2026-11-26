/**
 * The village HUD's notification badges: what waits behind each side icon,
 * counted on the server for the account poll (GET /api/account). The client
 * draws one badge for "something to do here" (ui/AlertBadge.svelte), never a
 * number, but the counts stay: a window's tabs and rows read their own lists,
 * and a count is what a test can tell apart.
 *
 * Read-only by construction. The quest count reconciles each period's reset
 * the way listing the quests does - a quest finished yesterday and never
 * claimed is gone today, and must not light the badge - but on a COPY of the
 * quest fields, so the 4-second poll never writes (see snapshotAccount).
 */
import { listAllQuests } from "./quest";
import type { Account, GameConfig } from "./types";

export interface VillageBadges {
  /** Quests complete and not yet claimed, every period. */
  quests: number;
  /** Friend requests waiting for this player's answer (not expired). */
  friends: number;
  /**
   * The guild's side: players asking to join, for a member whose role may
   * answer them (guild.ts `mayAct(role, "reviewRequests")` - leader, deputy,
   * officer; anyone else is handed no queue and gets 0), or the invitations
   * waiting for a player with no guild.
   */
  guild: number;
  /**
   * The launch event announced or started and the Event window not opened
   * since: trial.ts `badgeKey()`, the key the window's open sends back
   * (POST /api/trial/seen). Null once seen, or with nothing new.
   */
  event: string | null;
}

export function villageBadges(
  account: Account,
  now: number,
  config: GameConfig,
  guildWaiting: number,
  eventKey: string | null,
): VillageBadges {
  const copy: Account = {
    ...account,
    dailyQuests: structuredClone(account.dailyQuests),
    weeklyQuests: structuredClone(account.weeklyQuests),
    monthlyQuests: structuredClone(account.monthlyQuests),
  };
  const all = listAllQuests(copy, now, config);
  const quests = [...all.daily, ...all.weekly, ...all.monthly].filter((q) => q.complete && !q.claimed).length;
  const ttl = config.friends.requestTtlMs;
  const friends = account.friendRequestsIn.filter((r) => now - r.at < ttl).length;
  const event = eventKey !== null && account.eventSeen !== eventKey ? eventKey : null;
  return { quests, friends, guild: guildWaiting, event };
}
