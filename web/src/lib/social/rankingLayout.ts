/**
 * The RANKING window's geometry and its two table rules, carried over from
 * RankingScene.js. Coordinates are relative to the WINDOW, not the stage — the
 * DOM modal positions its own content, so the scene's `m.x + X` arithmetic is
 * gone.
 */
import { PC_CONTENT } from "./pcGuildHall";

/** How much of the board is shown. The developer's own call: ten, no scroll. */
export const TOP_N = 10;

/** The player's own row, under the board, separated from it. */
export const SELF = { gap: 18, dividerOffset: 9 };

/** Room under the last row, clear of the frame's own printed line. */
const BOTTOM_MARGIN = 28;
const WINDOW_W = 1072;
export const TABS = { y: 96, x: 36, w: 240, h: 52 };
/**
 * The section title sits on the tab row, at its right end (2026-10-11): the
 * line it had to itself paid for the taller rows below.
 */
export const SECTION_TITLE = { rightX: WINDOW_W - 36, y: TABS.y + TABS.h / 2, cap: 20 };
export const TABLE_HEADER = { y: 172, size: 13 };
export const DIVIDER_Y = 194;
/**
 * A row tall enough for a picture (2026-10-11): the player's portrait or the
 * guild's emblem, at 52 - a 9-slice is never drawn smaller than twice its
 * 26 px inset - with 3 px of row above and below it. Ten of them and the
 * player's own row still fit the 941 px design height.
 */
export const ROWS = { startY: 204, spacing: 60, rowH: 58 };
export const ROW_PIC = { size: 52 };

/**
 * Tall enough for the ten rows AND the player's own row beneath them, derived
 * rather than written down — the window was 660 and truncated at six, which
 * silently dropped everyone below. Nothing here may be re-measured on its own:
 * change a row's height and the window follows.
 */
export const WINDOW = {
  width: WINDOW_W,
  height:
    ROWS.startY + (TOP_N - 1) * ROWS.spacing + ROWS.rowH
    + SELF.gap + ROWS.rowH + BOTTOM_MARGIN,
};
/** Every second row gets a faint band, so a long list stays readable. */
export const ROW_BAND = "#081426";

/** Column anchors, relative to the window's own left edge. */
export const COLS = {
  rankX: 36,
  /** The picture, after the rank; the name after the picture. */
  picX: 78,
  nameX: 78 + ROW_PIC.size + 16,
  lvRightX: WINDOW.width - 220,
  eloRightX: WINDOW.width - 60,
  gutter: 24,
};

/**
 * The PC layout's window (2026-10-31, the UI proposals' round 4, on the PC kit):
 * both boards side by side, no tabs. Still the same top ten, and the rows are as
 * tall as it takes for those ten and the player's own pinned row, which stands
 * under the left board, to fill the column. `y` and `x` are the window's, the
 * rest the column's own; a column's x is its left edge or, for `lvRight` and
 * `eloRight`, its right edge, in row coordinates.
 */
export const PC_RANKING = (() => {
  const { x, y, w: bodyW, h } = PC_CONTENT;
  const gap = 20, w = (bodyW - gap) / 2, pad = 6;
  const titleH = 36, boardY = 40, headY = 10, rowH = 66, selfGap = 8;
  const rowW = w - pad * 2;
  const leftH = h - boardY - selfGap - rowH;
  return {
    y, w, h, pad, titleH, boardY, leftH, rightH: h - boardY, headY: boardY + headY, rowsY: boardY + 34, rowH, selfY: h - rowH,
    leftX: x, rightX: x + w + gap,
    pic: 56,
    rowW,
    cols: { rank: 14, pic: 58, name: 130, lvRight: rowW - 130, eloRight: rowW - 16 },
  };
})();
export const pcRowY = (i: number): number => PC_RANKING.rowsY + i * PC_RANKING.rowH;

/** Where row `i` of the board sits. */
export function rowY(i: number): number {
  return ROWS.startY + i * ROWS.spacing;
}

/** The player's own row, below the board. */
export function selfRowY(): number {
  return rowY(TOP_N - 1) + ROWS.rowH + SELF.gap;
}

/** The line that separates the board from that row. */
export function selfDividerY(): number {
  return selfRowY() - SELF.dividerOffset;
}

export interface SelfPlacement<T> {
  /** The player is on the board already — highlight them there. */
  inTop: boolean;
  /** Their row, wherever it is, or null when they are not on the ladder. */
  row: T | null;
  /** Their position in the whole ladder, or null when they are not on it. */
  rank: number | null;
}

/**
 * Where the player stands, given the WHOLE ladder (the endpoint returns all of
 * it, not a page).
 *
 * When they are already in the ten, the row underneath is dropped and their
 * row up top is highlighted instead: printing the same name twice makes a
 * reader stop and work out whether it is the same person, and the separator
 * above that row means "you, below the top ten", which would be a lie.
 *
 * Not everyone is on the ladder — `onLadder` in game/leaderboard.ts keeps the
 * demo and dev accounts off it — so "no rank" is a real state and says so
 * rather than inventing a position.
 */
export function selfPlacement<T extends { id: string }>(
  rows: readonly T[],
  selfId: string | null | undefined,
): SelfPlacement<T> {
  if (!selfId) return { inTop: false, row: null, rank: null };
  const i = rows.findIndex((r) => r.id === selfId);
  if (i < 0) return { inTop: false, row: null, rank: null };
  return { inTop: i < TOP_N, row: rows[i], rank: i + 1 };
}

/** The top three are gold; everyone else is the ordinary secondary text. */
export function rankColor(rank: number, gold: string, secondary: string): string {
  return rank <= 3 ? gold : secondary;
}
