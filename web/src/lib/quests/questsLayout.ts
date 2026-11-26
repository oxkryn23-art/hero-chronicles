/**
 * The QUESTS window's metrics and its rules, carried over from QuestsScene.js.
 *
 * That scene was built 1:1 against the developer's own quests-window.png, and its
 * window is the one in this batch that is NOT centred in the design space:
 * (300, 140) was given literally, and 140 is nine pixels below centre. The
 * numbers below are in the WINDOW's own space — the scene's own design-space
 * constants minus that origin — because everything inside a DOM window is laid
 * out from its top-left.
 *
 * The palette is the developer's own literal one for this scene. Two of its
 * hexes are a slightly different shade than the kit's nearest role (GOLD_ACTIVE
 * #ffe9a8, TEXT_DIM #7c8698) and are kept byte-for-byte, as the scene kept
 * them: he restated them as this window's mandated palette.
 */
import type { QuestView } from "../api";
import { ITEM_DESCRIPTIONS } from "../itemDescriptions";
import { PC_BODY, PC_FULL_WINDOW } from "../ui/pcKit";

/** The developer's own literal position and size for this window. */
export const WINDOW = { x: 300, y: 140, w: 1072, h: 680 };

/**
 * The PC layout's window (2026-10-31, the UI proposals' round 4): no tabs, the
 * three periods as three columns side by side, each with its own countdown and
 * its own CLAIM ALL, every quest a card. It is the kit's full box (ui/pcKit.ts).
 * A list is `gutter` wider than its cards, past their right edge: the thin
 * scrollbar lies in the gap between columns, never over a card's CLAIM, and the
 * cards keep equal margins left and right.
 */
export const PC_QUESTS = (() => {
  const { w, h } = PC_FULL_WINDOW;
  const side = PC_BODY.side, y = 96, gap = 24, gutter = 12;
  const colW = (w - side * 2 - gap * 2) / 3;
  const headH = 50;
  const listY = y + headH + 8;
  const pad = 18;
  return {
    w, h, side, y, gap, colW, headH, listY, listH: h - PC_BODY.bottom - listY,
    listW: colW + gutter,
    claimAll: { w: 136, h: 38 },
    card: {
      w: colW, h: 118, gap: 10, pad,
      nameY: 12, nameH: 26,
      barY: 46, barH: 8, barW: colW - pad * 2,
      ratioW: 100,
      rewardsMidY: 86, rewardIcon: 28,
      btn: { w: 110, h: 38, y: 67 },
    },
  };
})();
export const pcColumnX = (i: number): number => PC_QUESTS.side + i * (PC_QUESTS.colW + PC_QUESTS.gap);
export const EMPTY_COLUMN = "No quests right now.";

export const GOLD_HIGHLIGHT = 0xf5d696;
export const ACTIVE_GOLD_TEXT = "#f5d696";
export const MUTED_TEXT = "#5c6a80";
export const CLAIMED_FILL = 0x08101c;
export const TRACK_COLOR = "#142138";
/** A claimed row's reward icons, this project's own muted-icon convention —
 *  the same value the collection's not-owned portraits use. */
export const MUTED_ICON_TINT = 0x555a66;

export const TABS = { y: 96, w: 325, h: 56, x: 36 };
export const TAB_KEYS = ["daily", "weekly", "monthly"] as const;
export type QuestTab = (typeof TAB_KEYS)[number];
export const TAB_LABELS: Record<QuestTab, string> = {
  daily: "DAILY QUESTS",
  weekly: "WEEKLY QUESTS",
  monthly: "MONTHLY QUESTS",
};

export const RESET_ROW = {
  labelX: 40, labelY: 178,
  countdownX: 122, countdownY: 174,
  claimAll: { x: 862, y: 166, w: 170, h: 42 },
};

export const ROWS = {
  x: 36, w: 1000, h: 76,
  firstY: 218,
  spacing: 86,
  /** The band the rows are clipped to, with its own small margin. */
  viewport: { x: 26, y: 210, w: 1020, h: 436 },
};

export const ROW_CONTENT = {
  nameX: 24, nameY: 12, nameSize: 18,
  barX: 24, barY: 48, barW: 340, barH: 8,
  ratioGap: 12, ratioSize: 15,
  rewardsX: 500, rewardIconSize: 22, rewardGap: 24, rewardAmountGap: 6,
  btnW: 150, btnH: 46, btnMarginRight: 24,
};

export const EMPTY_TAB = "No quests in this tab right now.";

/**
 * Each period's own length, as src/game/quest.ts's PERIOD_MS. All three reset
 * SERVER-side (reconcileQuests, off real server time); the countdown starts
 * from the server's `msToReset` and only re-arms by these once it runs out.
 * The real reset happens regardless of what this shows, and surfaces the next
 * time `quests` refreshes.
 */
export const RESET_PERIOD: Record<QuestTab, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

export interface QuestRow {
  id: string;
  name: string;
  progress: number;
  target: number;
  complete: boolean;
  claimed: boolean;
  /** `itemId` is the item panel's id (itemDescriptions.ts), and the icon is
   *  that item's own picture - a scroll reward shows the scroll, never the
   *  gift icon it rode until 2026-10-11. */
  rewards: { itemId: QuestRewardItem; iconUrl: string; amount: number }[];
}

/** What a quest can pay, in the order a row shows it. */
export const QUEST_REWARD_ITEMS = ["energy", "gold", "scrolls"] as const;
export type QuestRewardItem = (typeof QUEST_REWARD_ITEMS)[number];

/**
 * How much a reward's icon is blown up inside its box, so each one fills it
 * the same. The scroll's picture is only ~64% of its own file (measured: the
 * scroll spans 848 of 1329 px), which drew it a third smaller than the coin
 * beside it. The file stays as it is; the row lets it overflow its box.
 */
export const REWARD_ICON_ZOOM: Record<QuestRewardItem, number> = { energy: 1, gold: 1, scrolls: 1.5 };

/** A reward's icon: the item's own, from the one item table. */
export function rewardIcon(item: QuestRewardItem): string {
  return ITEM_DESCRIPTIONS[item].icon;
}

/**
 * A QuestView as this window draws it.
 *
 * Defensive on every field on purpose. A real server-side bug (an account
 * reconciled before a quest was added to config kept an entries map missing
 * that quest's id) once emptied the list and threw "Cannot read properties of
 * undefined (reading 'progress')". That is fixed at the source; this stays a
 * backstop, because a malformed quest must cost one row, not the window.
 */
export function normalizeQuest(q: Partial<QuestView> | null | undefined): QuestRow {
  const rewards: QuestRow["rewards"] = [];
  for (const item of QUEST_REWARD_ITEMS) {
    const amount = q?.reward?.[item];
    if (amount) rewards.push({ itemId: item, iconUrl: rewardIcon(item), amount });
  }
  return {
    id: q?.id ?? "",
    name: q?.description ?? "?",
    progress: q?.progress ?? 0,
    target: q?.target ?? 1,
    complete: q?.complete ?? false,
    claimed: q?.claimed ?? false,
    rewards,
  };
}

export function rowsFor(
  quests: Partial<Record<QuestTab, QuestView[]>> | null | undefined,
  tab: QuestTab,
): QuestRow[] {
  return (quests?.[tab] ?? []).filter(Boolean).map((q) => normalizeQuest(q));
}

/**
 * The PC layout's order (the developer, 2026-10-17): every finished quest
 * first - waiting to be claimed, then already claimed - then the ones still
 * running, each group in the server's own order. The order inside the
 * finished group was left open; waiting first puts what can be pressed at
 * the top.
 */
export function finishedFirst(rows: readonly QuestRow[]): QuestRow[] {
  const rank = (r: QuestRow) => (r.claimed ? 1 : r.complete ? 0 : 2);
  return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
}

/** The rows a CLAIM ALL would take: finished, not yet collected. */
export function claimable(rows: readonly QuestRow[]): QuestRow[] {
  return rows.filter((r) => r.complete && !r.claimed);
}

/** A tab's badge is the same count — what is waiting to be collected there. */
export function badgeCount(
  quests: Partial<Record<QuestTab, QuestView[]>> | null | undefined,
  tab: QuestTab,
): number {
  return claimable(rowsFor(quests, tab)).length;
}

export type RowState = "claimed" | "ready" | "running";

/** Which of the three states a row is in — frame, bar and button all follow. */
export function rowState(row: QuestRow): RowState {
  if (row.claimed) return "claimed";
  return row.complete ? "ready" : "running";
}

/** How far the bar is filled, 0-1, and never past the end or below zero. */
export function progressRatio(row: QuestRow): number {
  if (!(row.target > 0)) return 0;
  return Math.max(0, Math.min(1, row.progress / row.target));
}

/** hh : mm : ss, the scene's own spacing, and never negative. */
export function formatCountdown(remainingMs: number): string {
  const total = Math.max(0, Math.floor(remainingMs / 1000));
  const hh = String(Math.floor(total / 3600)).padStart(2, "0");
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${hh} : ${mm} : ${ss}`;
}

/**
 * The PC columns' countdown: days once there are any, because a month written
 * in hours (432 : 12 : 03) says nothing at a glance.
 */
export function formatPeriodLeft(remainingMs: number): string {
  const total = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(total / 86400);
  const hh = String(Math.floor((total % 86400) / 3600)).padStart(2, "0");
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return days > 0 ? `${days}d ${hh}:${mm}` : `${hh}:${mm}:${ss}`;
}

/** Re-arms the local countdown once it runs out, rather than sticking at zero. */
export function nextResetAt(resetAt: number, now: number, period: number): number {
  return now >= resetAt ? now + period : resetAt;
}
