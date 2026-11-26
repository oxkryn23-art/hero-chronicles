/**
 * The Shop's geometry, in the 1672x941 design space — carried over unchanged
 * from ShopScene.js, which built it 1:1 against the developer's own shop_v3.png
 * reference render. Every number here was measured against that render or
 * derived from a kit rule; none of it was re-derived for the DOM version, and
 * the pixel comparison against the Phaser scene (2026-09-18) was run on exactly
 * these values.
 */
import { DESIGN_W, INSET, PANEL } from "../equipment/shared.js";
import { PC_BODY } from "../ui/pcKit";

export { PANEL };

export const TITLE = { x: 88, y: 62, cap: 34 };
export const HOME = { x: 1548, y: 56, size: 52 };

const PILL_W = 200;
const PILL_H = 54;
const PILL_GAP = 12;
const PILL_RIGHT = 1536;
export const CURRENCY = {
  y: 56,
  w: PILL_W,
  h: PILL_H,
  /** Icon centre and value inset — the pill's own layout, not buildChip's. */
  iconX: 26,
  iconSize: 28,
  valueInset: 18,
  valueSize: 18,
  /** Two pills (energy, Gold), right-aligned against the home button. */
  goldX: PILL_RIGHT - PILL_W,
  energyX: PILL_RIGHT - PILL_W * 2 - PILL_GAP,
};

export const SIDEBAR = { x: 88, y: 150, w: 216, h: 720 };
export const CONTENT = { x: 316, y: 150, w: 1304, h: 720 };

/** The ONE gradient both panels share, so no colour jump appears at the seam. */
export const SEAM = {
  x: 92,
  y: SIDEBAR.y + 4,
  w: 1616 - 92,
  h: SIDEBAR.h - 8,
};

export const CATEGORIES_LABEL = { y: 176, size: 16 };
export const CATEGORIES_LINE = {
  y: 206,
  x1: SIDEBAR.x + INSET,
  x2: SIDEBAR.x + SIDEBAR.w - INSET,
  color: "#1a2a44",
};

export const TABS = {
  x: 108,
  w: 176,
  h: 62,
  // A real 12px gap between stacked tabs (the "size + 12" rule), not the old
  // ys = [226, 282], whose 56 spacing against h = 62 overlapped the two tabs'
  // own frame lines.
  ys: [226, 300, 374],
  keys: ["daily", "premium", "arena"] as const,
  labels: ["DAILY SHOP", "PREMIUM", "ARENA SHOP"],
};

/** One of the Shop's tabs. */
export type ShopTab = (typeof TABS.keys)[number];

/** The ARENA SHOP tab's header: the player's Arena Points where the daily
 *  tab has its refresh countdown. */
export const ARENA_HEADER = { labelX: 334, labelY: 180, labelSize: 17, valueX: 474, valueY: 176, valueSize: 20 };

export const HEADER = {
  refreshLabelX: 334,
  refreshLabelY: 180,
  refreshLabelSize: 17,
  countdownX: 454,
  countdownY: 176,
  countdownSize: 20,
  refreshBtn: { x: 1330, y: 171, w: 250, h: 52 },
};

/**
 * The Shop's window on the PC layout: the kit's full box (ui/pcKit.ts), so it
 * stands in the rectangle every large window stands in. The categories are tabs
 * in the title row, one row holds the countdown, the filters and REFRESH, and
 * under it ten equal cards fill the window, 5x2.
 *
 * Everything from here to the end of the file is relative to this WINDOW, not
 * the stage, and is the PC layout's alone; the phone reads the numbers above.
 */
const PC_LEFT = PC_BODY.side;
const PC_RIGHT = DESIGN_W - PC_BODY.side;
const PC_ROW = { y: 96, h: 44 };
const PC_ROW_Y = PC_ROW.y + PC_ROW.h / 2;
/** Five cards a row across the content's width, two rows down to its bottom edge. */
const PC_CARD = { w: 312, h: 375, gapX: 15, gapY: 15, firstY: 152, priceH: 50, priceMargin: 12 };

export const SHOP_PC = {
  /** The first row's room: a shelf with no card to show says so here. */
  empty: { x: PC_LEFT, y: PC_CARD.firstY, w: PC_RIGHT - PC_LEFT, h: PC_CARD.h },
};

/**
 * The PC layout's content header (the developer, 2026-10-17). Its label and
 * its number share one line, the toolbar's centre line, and REFRESH's Gold price
 * is the part that stands out. Off the PC layout the header is HEADER, unchanged.
 */
export const HEADER_PC = {
  refreshLabelX: PC_LEFT + 2,
  refreshLabelY: PC_ROW_Y,
  refreshLabelSize: 16,
  countdownX: PC_LEFT + 112,
  countdownY: PC_ROW_Y,
  countdownSize: 20,
  refreshBtn: { x: PC_RIGHT - 240, y: PC_ROW.y, w: 240, h: PC_ROW.h },
};
export const ARENA_HEADER_PC = {
  labelX: PC_LEFT + 2, labelY: PC_ROW_Y, labelSize: 16,
  valueX: PC_LEFT + 116, valueY: PC_ROW_Y, valueSize: 20,
};

export const GRID = {
  cardW: 232,
  cardH: 274,
  cols: 5,
  rows: 2,
  gapX: 24,
  gapY: 26,
  firstRowY: 246,
};

export const CARD = {
  // Every card: the standard item slot centred at the top, text below it.
  slotSize: 128,
  slotOffsetY: 18,
  nameOffsetY: 164,
  nameSize: 17,
  subOffsetY: 186,
  subSize: 12,
  priceH: 52,
  priceMarginX: 18,
  priceBottomMargin: 16,
};

/** Where card `i` sits. The grid is centred in the content panel. */
export function cardPosition(i: number): { x: number; y: number } {
  const gridWidth = GRID.cols * GRID.cardW + (GRID.cols - 1) * GRID.gapX;
  const gridX = CONTENT.x + (CONTENT.w - gridWidth) / 2;
  const col = i % GRID.cols;
  const row = Math.floor(i / GRID.cols);
  return {
    x: gridX + col * (GRID.cardW + GRID.gapX),
    y: GRID.firstRowY + row * (GRID.cardH + GRID.gapY),
  };
}

/** The price/action button's box inside a card at (x, y). */
export function priceBox(x: number, y: number): { x: number; y: number; w: number; h: number } {
  return {
    x: x + CARD.priceMarginX,
    y: y + GRID.cardH - CARD.priceH - CARD.priceBottomMargin,
    w: GRID.cardW - CARD.priceMarginX * 2,
    h: CARD.priceH,
  };
}

/**
 * The PC layout's toolbar (ShopToolbar.svelte, pcLayout.ts): two filters and
 * the sort on the row of the countdown, up against REFRESH. A tab with no
 * refresh has the sort at the row's end instead of a hole beside it. The
 * search that sat in the window header is gone (2026-10-17).
 */
const TOOL_W = 186;
const TOOL_GAP = 12;
const SORT_X = HEADER_PC.refreshBtn.x - TOOL_GAP - TOOL_W;
export const TOOLBAR = {
  h: PC_ROW.h,
  row: { y: PC_ROW.y },
  slots: { x: SORT_X - (TOOL_W + TOOL_GAP) * 2, w: TOOL_W },
  rarity: { x: SORT_X - (TOOL_W + TOOL_GAP), w: TOOL_W },
  sort: { x: SORT_X, w: TOOL_W },
  sortAlone: { x: PC_RIGHT - TOOL_W },
  /** After the countdown, on its row. */
  count: { x: 330, y: PC_ROW.y },
};

/**
 * One card's measures, and where the shelf puts it: the phone's shelf (GRID,
 * CARD, in the stage) and the PC window's. The window reads one of these two,
 * so a card is drawn by one piece of markup whichever layout it is on.
 */
type BoxRect = { x: number; y: number; w: number; h: number };
export interface ShelfGeometry {
  /** Where a card's daily limit stands, from the card's top-left corner (its centre, or its corner). */
  limit: { x: number; y: number; centred: boolean };
  cardW: number;
  cardH: number;
  slotSize: number;
  slotOffsetY: number;
  nameOffsetY: number;
  nameSize: number;
  subOffsetY: number;
  subSize: number;
  priceFont: number;
  priceIcon: number;
  actionFont: number;
  soldFont: number;
  at: (i: number) => { x: number; y: number };
  price: (x: number, y: number) => BoxRect;
}

export const SHELF_PHONE: ShelfGeometry = {
  limit: { x: 8, y: 8, centred: false },
  cardW: GRID.cardW,
  cardH: GRID.cardH,
  slotSize: CARD.slotSize,
  slotOffsetY: CARD.slotOffsetY,
  nameOffsetY: CARD.nameOffsetY,
  nameSize: CARD.nameSize,
  subOffsetY: CARD.subOffsetY,
  subSize: CARD.subSize,
  priceFont: 15,
  priceIcon: 18,
  actionFont: 14,
  soldFont: 13,
  at: cardPosition,
  price: priceBox,
};

export const SHELF_PC: ShelfGeometry = {
  limit: { x: PC_CARD.w / 2, y: 278, centred: true },
  cardW: PC_CARD.w,
  cardH: PC_CARD.h,
  slotSize: 190,
  slotOffsetY: 14,
  nameOffsetY: 234,
  nameSize: 20,
  subOffsetY: 262,
  subSize: 16,
  priceFont: 17,
  priceIcon: 22,
  actionFont: 16,
  soldFont: 16,
  at: (i) => ({
    x: PC_LEFT + (i % GRID.cols) * (PC_CARD.w + PC_CARD.gapX),
    y: PC_CARD.firstY + Math.floor(i / GRID.cols) * (PC_CARD.h + PC_CARD.gapY),
  }),
  price: (x, y) => ({
    x: x + PC_CARD.priceMargin,
    y: y + PC_CARD.h - PC_CARD.priceH - PC_CARD.priceMargin,
    w: PC_CARD.w - PC_CARD.priceMargin * 2,
    h: PC_CARD.priceH,
  }),
};
