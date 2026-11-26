/**
 * The PC layout's Upgrade window (PcUpgrade.svelte; the developer, 2026-10-17:
 * "a window like the Shop's, and make it look better - aligned text, tabs that
 * make sense"; since 2026-11-01 the kit's full window, ui/PcWindow.svelte).
 * Geometry only, relative to the window; every word and number is
 * upgradeLayout.ts's, which is what Upgrade.svelte (the phone's, unchanged)
 * draws too.
 *
 * The order on the window is the order of the work: the two tabs in the title
 * row, the gear on the LEFT (pick a piece), then on the right the piece with
 * what its tab does and its numbers now and on a success, then the attempt: its
 * chance, what a failure does, the cost and the button.
 */
import { PC_FULL_WINDOW } from "../ui/pcKit";

export const WINDOW = PC_FULL_WINDOW;
/** What a roll spends, in the title row. Iron and Rekin are in no top bar. */
export const PURSE = { iconSize: 24 };

/** Where the content starts and ends, as in the other full windows. */
const TOP = 96;
const BOTTOM = 917;
const SIDE = 26;
const GAP = 16;
/** The kit's panel title row (.pc-panel-head). */
const PANEL_HEAD = 46;

/** LEFT: the gear. */
export const LIST = { x: SIDE, y: TOP, w: 500, h: BOTTOM - TOP };
export const LIST_CONTENT = { listTop: PANEL_HEAD + 12, listBottom: 14, padX: 14 };
export const ROW = { h: 96, gap: 8, tile: 76, tileX: 10, textGap: 16, nameDY: 20, infoDY: 54, tagFromRight: 18 };

/** RIGHT: the piece over the attempt. */
export const RIGHT = { x: LIST.x + LIST.w + GAP, w: WINDOW.w - SIDE - (LIST.x + LIST.w + GAP) };

/** The attempt: as tall as the chance, the three cost lines and the button need. */
export const FOOTER = (() => {
  const h = 224;
  return { x: RIGHT.x, y: BOTTOM - h, w: RIGHT.w, h };
})();

/** The piece: everything above the attempt. */
export const DETAIL = { x: RIGHT.x, y: TOP, w: RIGHT.w, h: FOOTER.y - GAP - TOP };
export const DETAIL_CONTENT = {
  /** What the tab in force does: under the panel's title, across the panel. */
  introY: PANEL_HEAD + 24,
  /** The tile and the piece's name stand in one centred column, so a long name has the column's whole width. */
  columnX: 270, tileY: 150, tile: 240,
  nameY: 412, infoY: 458, wornY: 490,
  /** The table: the label column, NOW and ON SUCCESS right-aligned, the arrow between, a line under each row. */
  tableHeadY: 96, tableY: 140, rowH: 48, ruleDY: 26, rowRuleDY: 34,
  labelX: 560, nowRight: 810, arrowX: 866, nextRight: 1060,
};
/** How far the table moves down so that it stands in the middle of the room under the intro. */
export function tableShift(rows: number): number {
  const D = DETAIL_CONTENT;
  const height = D.tableY - D.tableHeadY + rows * D.rowH;
  return Math.max(0, Math.round((DETAIL.h - D.tableHeadY - height) / 2));
}

export const FOOTER_CONTENT = {
  padX: 28, headY: 26, failY: 76,
  costX: DETAIL_CONTENT.labelX, costHeadY: 24, costY: 50, costRowH: 28,
  btn: { w: 260, h: 60, padRight: 28, padBottom: 28 },
};
