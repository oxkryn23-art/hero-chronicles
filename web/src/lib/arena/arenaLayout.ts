/**
 * The Arena's windows on the village kit (the developer, 2026-10-12: the same
 * blue windows, frames, house, buttons and colours as the village - nothing of
 * their own). Coordinates are relative to the WINDOW, in the 1672x941 design
 * space, the way every social window lays itself out (eventLayout.ts).
 *
 * Every frame here is at least 52 px on its short side: a 9-slice is never
 * drawn smaller than twice its 26 px inset.
 */
import { INSET } from "../ui/nineSlice";

export const MIN_FRAME = INSET * 2;

/** The ARENA window: three mode cards side by side, a notice line under them. */
export const ARENA_WINDOW = { width: 1072, height: 572 };
export const GUTTER = 36;
export const CARD_TOP = 96;
export const CARD_GAP = 16;
export const CARD_H = 420;
/** Inside a card: the padding everything lines up to. */
export const PAD = 24;
export const CARD_BODY = {
  titleY: 20,
  descY: 56,
  statY: 124,
  /** The ranked card's queue readout, under its Elo line. */
  queueY: 170,
  queueRangeY: 198,
  /** The casual card's difficulty rows, first row's top. */
  diffY: 164,
  diffH: 56,
  diffGap: 12,
  button: { h: 58 },
};
/** The notice line under the cards: a missing team, a server refusal. */
export const NOTICE_Y = CARD_TOP + CARD_H + 28;

export const CARD_W = Math.floor((ARENA_WINDOW.width - GUTTER * 2 - CARD_GAP * 2) / 3);

/** Card `i`'s box in the window. */
export function arenaCard(i: number): { x: number; y: number; w: number; h: number } {
  return { x: GUTTER + i * (CARD_W + CARD_GAP), y: CARD_TOP, w: CARD_W, h: CARD_H };
}

/** A card's action button: full width inside its padding, on its bottom edge. */
export function cardButton(): { x: number; y: number; w: number; h: number } {
  const h = CARD_BODY.button.h;
  return { x: PAD, y: CARD_H - PAD - h, w: CARD_W - PAD * 2, h };
}

/** The casual card's difficulty row `i`. */
export function diffRow(i: number): { x: number; y: number; w: number; h: number } {
  return {
    x: PAD,
    y: CARD_BODY.diffY + i * (CARD_BODY.diffH + CARD_BODY.diffGap),
    w: CARD_W - PAD * 2,
    h: CARD_BODY.diffH,
  };
}

/**
 * The match result: VICTORY / DEFEAT / DRAW, a row per reward, the "why this
 * paid nothing" note when there is one, CONTINUE. The window's height follows
 * the rows - two for casual, three for ranked.
 */
export const RESULT_WINDOW_W = 640;
export const RESULT = {
  outcomeY: 128,
  rowsY: 178,
  rowH: 56,
  rowGap: 10,
  noteGap: 16,
  noteH: 46,
  button: { w: 260, h: 58 },
  buttonGap: 24,
  bottom: 36,
};

/** Where everything in the result window sits, for `rows` rows, with or without a note. */
export function resultLayout(rows: number, note: boolean): {
  width: number;
  height: number;
  rowY: (i: number) => number;
  row: { x: number; w: number; h: number };
  noteY: number;
  button: { x: number; y: number; w: number; h: number };
} {
  const r = RESULT;
  const rowY = (i: number) => r.rowsY + i * (r.rowH + r.rowGap);
  const rowsEnd = rows ? rowY(rows - 1) + r.rowH : r.rowsY;
  const noteY = note ? rowsEnd + r.noteGap : -1;
  const buttonY = (note ? noteY + r.noteH : rowsEnd) + r.buttonGap;
  return {
    width: RESULT_WINDOW_W,
    height: buttonY + r.button.h + r.bottom,
    rowY,
    row: { x: GUTTER, w: RESULT_WINDOW_W - GUTTER * 2, h: r.rowH },
    noteY,
    button: { x: (RESULT_WINDOW_W - r.button.w) / 2, y: buttonY, ...r.button },
  };
}
