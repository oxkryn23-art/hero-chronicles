/**
 * The PC village's quest tracker (PcHud.svelte): which of today's quests it
 * lists. The quests are the Quests window's own (`api.quests().daily`); this
 * only picks and orders them.
 */
import type { QuestView } from "./api";

/** How many rows the tracker has room for. */
export const TRACKED_ROWS = 3;

/**
 * Up to TRACKED_ROWS quests not yet claimed - the ones ready to claim first,
 * then the closest to done - and how many of the day's quests are done.
 */
export function trackedQuests(quests: readonly QuestView[]): { rows: QuestView[]; done: number; total: number } {
  const open = quests.filter((q) => !q.claimed);
  const share = (q: QuestView) => q.progress / Math.max(1, q.target);
  const rows = [...open]
    .sort((a, b) => Number(b.complete) - Number(a.complete) || share(b) - share(a))
    .slice(0, TRACKED_ROWS);
  return { rows, done: quests.filter((q) => q.complete || q.claimed).length, total: quests.length };
}
