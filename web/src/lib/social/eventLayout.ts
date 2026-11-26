/**
 * The EVENT window's geometry and its small rules. Coordinates are relative
 * to the WINDOW, not the stage; inside a section, to the section.
 *
 * Since 2026-10-11 (the developer): the running event takes the window, and
 * redeeming a code is one small row under it. Since 2026-10-28 the event is a
 * real one, the Champion's Trial (src/game/trial.ts): on the left what it is,
 * your standing in it and the two ways to play; on the right its ladder, or
 * what it pays.
 */
import { DESIGN_W, DESIGN_H } from "../ui/designSpace";

export const WINDOW = { width: 1072, height: 620 };
export const SECTION_X = 36;
export const SECTION_W = WINDOW.width - SECTION_X * 2;
export const TOP_Y = 96;
export const GAP = 16;
/** The bottom margin the redeem row leaves under itself. */
const BOTTOM_MARGIN = 20;

/** Inside a section: the heading, and the padding everything else lines up to. */
export const PAD = 24;
export const HEADING_Y = 20;

/**
 * The redeem row: a field and a button of the kit's own 52 px (a 9-slice is
 * never drawn smaller than twice its 26 px inset), its label on the left.
 */
export const REDEEM_BODY = { h: 52, padY: 14, labelW: 190, buttonW: 150, messageW: 260, gap: 12 };
export const REDEEM_H = REDEEM_BODY.h + REDEEM_BODY.padY * 2;

export const REDEEM_SECTION = {
  x: SECTION_X,
  y: WINDOW.height - BOTTOM_MARGIN - REDEEM_H,
  w: SECTION_W,
  h: REDEEM_H,
};
export const EVENT_SECTION = {
  x: SECTION_X,
  y: TOP_Y,
  w: SECTION_W,
  h: REDEEM_SECTION.y - GAP - TOP_Y,
};

/** The two columns of the event section. */
export const LEFT = { x: PAD, w: 560 };
const RIGHT_X = LEFT.x + LEFT.w + 24;
export const RIGHT = { x: RIGHT_X, w: EVENT_SECTION.w - PAD - RIGHT_X };

/**
 * The left column, top to bottom: the kind and the countdown, the name, what
 * it is, your four numbers, FIND OPPONENT (and CANCEL while searching), the
 * Agent's three levels, and one line for whatever needs saying.
 */
export const EVENT_BODY = {
  kindY: HEADING_Y,
  nameY: 40,
  descY: 84,
  descW: LEFT.w,
  stats: { y: 132, w: 128, h: 58, gap: 16, count: 4 },
  find: { y: 208, w: 272, h: 52, gap: 16 },
  agentLabelY: 276,
  agents: { y: 296, w: 176, h: 56, gap: 16, count: 3 },
  noteY: 362,
};

/** The right column: two tabs (LADDER, PRIZES) and the rows under them. */
const TAB_GAP = 16;
export const LADDER = {
  tabs: { y: 12, w: (RIGHT.w - TAB_GAP) / 2, h: 52, gap: TAB_GAP },
  rowsY: 78,
  rowH: 27,
};

type Rect = { x: number; y: number; w: number; h: number };

/** Where stat box `i` sits. */
export function statBox(i: number): Rect {
  const s = EVENT_BODY.stats;
  return { x: LEFT.x + i * (s.w + s.gap), y: s.y, w: s.w, h: s.h };
}

/** FIND OPPONENT, and CANCEL beside it while the search runs. */
export function findButtons(): { find: Rect; cancel: Rect } {
  const f = EVENT_BODY.find;
  return {
    find: { x: LEFT.x, y: f.y, w: f.w, h: f.h },
    cancel: { x: LEFT.x + f.w + f.gap, y: f.y, w: LEFT.w - f.w - f.gap, h: f.h },
  };
}

/** The Agent's level `i` (0 apprentice, 1 veteran, 2 champion). */
export function agentButton(i: number): Rect {
  const a = EVENT_BODY.agents;
  return { x: LEFT.x + i * (a.w + a.gap), y: a.y, w: a.w, h: a.h };
}

/** The tab `i` of the right column (0 ladder, 1 prizes). */
export function tabButton(i: number): Rect {
  const t = LADDER.tabs;
  return { x: RIGHT.x + i * (t.w + t.gap), y: t.y, w: t.w, h: t.h };
}

/** The redeem row's pieces, left to right: label, code box, button, message. */
export function redeemRow(): {
  labelX: number; fieldX: number; fieldW: number; buttonX: number; buttonW: number;
  messageX: number; y: number; h: number;
} {
  const B = REDEEM_BODY;
  const fieldX = PAD + B.labelW;
  const messageX = SECTION_W - PAD - B.messageW;
  const buttonX = messageX - B.gap - B.buttonW;
  return {
    labelX: PAD,
    fieldX,
    fieldW: buttonX - fieldX,
    buttonX,
    buttonW: B.buttonW,
    messageX,
    y: B.padY,
    h: B.h,
  };
}

/**
 * The window on the PC layout (the UI proposals' round 4, 2026-10-31), the kit's
 * full window. Left, top to bottom: the event's banner, your four numbers, PLAY,
 * the redeem row. Right: LADDER and PRIZES over a scrolling list, and your own
 * row pinned under it, level with the redeem row. Relative to the window; inside
 * the banner or PLAY, to that panel. With no event running one panel takes the
 * whole width over a redeem row as wide (`none`).
 */
export const EVENT_PC = (() => {
  const w = DESIGN_W, h = DESIGN_H, side = 26, top = 96, bottom = h - 24, leftW = 892, columnGap = 20, gap = 16;
  const bottomRow = { y: bottom - 70, h: 70 };
  const rightX = side + leftW + columnGap;
  const rightW = w - side - rightX;
  const statGap = 12;
  const play = { x: side, y: 380, w: leftW, h: bottomRow.y - gap - 380 };
  const agent = { w: 230, h: 70, gap: 20 };
  const tabsH = 46;
  return {
    w, h,
    top, bottom, side,
    banner: { x: side, y: top, w: leftW, h: 180, iconX: 28, iconSize: 124, textX: 176, kindY: 26, nameY: 50, descY: 104, descW: 680 },
    stats: { y: 292, h: 72, gap: statGap, w: (leftW - statGap * 3) / 4 },
    play,
    playBody: {
      headH: 46,
      find: { y: 106, w: 380, h: 64 },
      cancel: { w: 170, gap: 16 },
      sepY: 196,
      agentLabelY: 224,
      agent: { y: 248, ...agent },
      noteY: 340, noteW: 820,
    },
    redeem: {
      x: side, y: bottomRow.y, w: leftW, h: bottomRow.h,
      labelX: 18, fieldX: 204, fieldY: 13, fieldH: 44, buttonW: 130,
      /** The field gives up this much for the answer to a redeem, between it and the button. */
      messageW: 280,
    },
    tabs: { x: rightX, y: top, h: tabsH },
    list: { x: rightX, y: top + tabsH + 8, w: rightW, h: play.y + play.h - (top + tabsH + 8), pad: 8 },
    rowH: 62,
    avatar: 48,
    mine: { x: rightX, y: bottomRow.y, w: rightW, h: bottomRow.h },
    none: { x: side, y: top, w: w - side * 2, h: bottomRow.y - gap - top },
  };
})();

/** Your stat box `i` on the PC layout. */
export function statBoxPc(i: number): Rect {
  const s = EVENT_PC.stats;
  return { x: EVENT_PC.banner.x + i * (s.w + s.gap), y: s.y, w: s.w, h: s.h };
}

/** FIND OPPONENT in the middle of PLAY - and with CANCEL beside it, both in the middle, while it searches. */
export function findRowPc(searching: boolean): { find: Rect; cancel: Rect } {
  const { find: f, cancel: c } = EVENT_PC.playBody;
  const total = f.w + (searching ? c.gap + c.w : 0);
  const x = (EVENT_PC.play.w - total) / 2;
  return {
    find: { x, y: f.y, w: f.w, h: f.h },
    cancel: { x: x + f.w + c.gap, y: f.y, w: c.w, h: f.h },
  };
}

/** The Agent's level `i` on the PC layout, the three in the middle of PLAY. */
export function agentButtonPc(i: number): Rect {
  const a = EVENT_PC.playBody.agent;
  const x = (EVENT_PC.play.w - (3 * a.w + 2 * a.gap)) / 2;
  return { x: x + i * (a.w + a.gap), y: a.y, w: a.w, h: a.h };
}

/** The redeem row on the PC layout, inside its panel `w` wide; `message` makes room for the answer. */
export function redeemRowPc(message: boolean, w: number = EVENT_PC.redeem.w): { fieldW: number; messageX: number; buttonX: number } {
  const r = EVENT_PC.redeem;
  const buttonX = w - r.labelX - r.buttonW;
  const room = buttonX - 12 - r.fieldX;
  return {
    fieldW: message ? room - r.messageW - 12 : room,
    messageX: buttonX - 12 - r.messageW,
    buttonX,
  };
}

/** "2d 14h", or "3h 05m" under a day - never a negative span. */
export function formatSpan(ms: number): string {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  return `${hours}h ${String(totalMinutes % 60).padStart(2, "0")}m`;
}

/** "ends in 2d 14h" - never a negative countdown. */
export function formatEndsIn(endsAt: number, now: number = Date.now()): string {
  return `ends in ${formatSpan(endsAt - now)}`;
}

/** A search's time so far: "0:07". */
export function formatWait(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
