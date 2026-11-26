/**
 * The FRIENDS window's geometry, carried over from FriendsScene.js.
 * Coordinates are relative to the WINDOW, not the stage.
 *
 * The one thing that is NOT carried over is what happened past the bottom
 * edge. The scene drew every row it had — `rows.forEach` with no cap — while
 * only five fit, against server caps of 50 friends and 50 incoming requests.
 * At fifty friends it painted 3,500px of rows starting 246px down a 600px
 * window: the rest was drawn off the window, off the canvas, and unreachable.
 * The lists scroll now, so the room below is a real bottom, not a cliff.
 */
import { PC_CONTENT } from "./pcGuildHall";

export const WINDOW = { width: 1072, height: 600 };
export const TABS = { y: 96, x: 36, w: 240, h: 52 };
export const SEARCH = { y: 172, x: 36, fieldW: 770, h: 54, gap: 20, buttonW: 190 };
export const ROW_SPACING = 70;
/** The REQUESTS tab's own header line (INBOX n/m) and its DECLINE ALL button. */
export const REQ_HEADER_H = 30;
export const CLEAR_BUTTON = { w: 150, h: 34 };
/** A row's own action button, and the gap between two of them. */
export const ROW_BUTTON = { w: 130, h: 42, gap: 12 };
export const GUTTER = 36;
/**
 * A row's picture (socialArt.ts) and where its text starts beside it. 56 in a
 * 70 row leaves 7 px above and below, clear of the hairline.
 */
export const ROW_PIC = { size: 56, textGap: 14 };
export const ROW_TEXT_X = ROW_PIC.size + ROW_PIC.textGap;

/** The hairline between rows. */
export const ROW_DIVIDER = "#16243a";
/** How far above the window's bottom edge a list may reach. */
const BOTTOM_MARGIN = 16;

const listTop = (top: number) => top;

/** The FRIENDS tab's list: below the search row, down to the bottom margin. */
export const FRIENDS_LIST = {
  x: GUTTER,
  y: listTop(246),
  w: WINDOW.width - GUTTER * 2,
  h: WINDOW.height - 246 - BOTTOM_MARGIN,
};

/** The REQUESTS tab's list: below the INBOX header, which sits below the tabs. */
export const REQUESTS_HEADER_Y = TABS.y + TABS.h + 14;
export const REQUESTS_LIST = {
  x: GUTTER,
  y: listTop(172 + REQ_HEADER_H),
  w: WINDOW.width - GUTTER * 2,
  h: WINDOW.height - (172 + REQ_HEADER_H) - BOTTOM_MARGIN,
};

/**
 * The PC layout's window (2026-10-31, the UI proposals' round 4, on the PC kit):
 * no tabs, the friends on the left under their own search, ADD A FRIEND over
 * REQUESTS on the right. Coordinates of `tool`, `list`, `add` and `requests` are
 * the window's, and everything inside each panel is that panel's own.
 */
export const PC_FRIENDS = (() => {
  const { x, y, w, h } = PC_CONTENT;
  const gap = 20, rightW = 560, listW = w - gap - rightW, rightX = x + listW + gap;
  const toolH = 44, listTop = 56, addH = 116, inner = 6, pad = 12, head = 46;
  return {
    pad, inner, head,
    tool: { x, y, w: listW, h: toolH },
    list: { x, y: y + listTop, w: listW, h: h - listTop },
    add: { x: rightX, y, w: rightW, h: addH },
    requests: { x: rightX, y: y + addH + gap, w: rightW, h: h - addH - gap },
    searchW: 340,
    /** The full width of a row: the panel less its padding. */
    listRowW: listW - inner * 2,
    reqRowW: rightW - pad * 2,
    rowH: 78,
    pic: 62,
    textX: 62 + 14,
    btn: { w: 120, h: 38, gap: 12 },
    reqRowH: 74,
    reqPic: 58,
    reqBtn: { w: 104, h: 36, gap: 8 },
    field: { y: head + 12, h: 46, sendW: 170, gap: 12 },
    clear: { w: 150, h: 32 },
    /** The SENT heading's line in the requests list. */
    sentH: 36,
  };
})();
/** What the requests list holds is as tall as this: the inbox, then SENT under its own heading. */
export function pcRequestsHeight(incoming: number, outgoing: number): number {
  return incoming * PC_FRIENDS.reqRowH + (outgoing ? PC_FRIENDS.sentH + outgoing * PC_FRIENDS.reqRowH : 0);
}

/** How many rows are visible at once — what the window can show without scrolling. */
export function rowsInView(listHeight: number): number {
  return Math.max(0, Math.floor(listHeight / ROW_SPACING));
}

/** The search row's own pieces. */
export function searchRow(): { fieldX: number; fieldW: number; buttonX: number; buttonW: number } {
  const fieldX = SEARCH.x;
  return {
    fieldX,
    fieldW: SEARCH.fieldW,
    buttonX: fieldX + SEARCH.fieldW + SEARCH.gap,
    buttonW: SEARCH.buttonW,
  };
}
