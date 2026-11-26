/**
 * The SACRIFICE HALL on the PC layout (the developer's round of 2026-10-31; since
 * 2026-11-01 the kit's full window, ui/PcWindow.svelte): two columns. Left, what
 * is about to happen, three panels: the hero that receives the XP, the slots of
 * the heroes to be fed, the result with the two buttons. Right, ONE grid of
 * heroes. The phone's window has two lists of the same heroes, its grid and its
 * HEROES bar; here a tab in the title row says what a press on the one grid does
 * (GRID_MODES), so nothing the bar did is lost: it still picks any hero as the
 * receiver, a fielded one too, favourites first.
 *
 * Geometry relative to the window, or to the panel it stands in. Every tile size
 * here is one the bake paints (bakedArt.ts AVATAR_KINDS): 144 for the grid and
 * the receiver, its dimmed 144 for a fielded hero, 84 for the slots. The rules
 * stay sacrificeLayout.ts's, which the phone reads too.
 */
import { PC_FULL_WINDOW } from "../ui/pcKit";

export const WINDOW = PC_FULL_WINDOW;

const TOP = 96;
const BOTTOM = 917;
const SIDE = 26;
const GAP = 16;
/** The kit's panel title row (.pc-panel-head). */
const PANEL_HEAD = 46;

const LEFT_W = 470;
const PAD = 20;
const INNER = LEFT_W - PAD * 2;

/** The left column's three panels, top to bottom; the last one takes what the first two leave. */
export const RECEIVER_PANEL = { x: SIDE, y: TOP, w: LEFT_W, h: 272 };
export const SLOTS_PANEL = { x: SIDE, y: RECEIVER_PANEL.y + RECEIVER_PANEL.h + GAP, w: LEFT_W, h: 260 };
export const RESULT_PANEL = (() => {
  const y = SLOTS_PANEL.y + SLOTS_PANEL.h + GAP;
  return { x: SIDE, y, w: LEFT_W, h: BOTTOM - y };
})();
export const RIGHT = { x: SIDE + LEFT_W + GAP, y: TOP, w: WINDOW.w - SIDE - (SIDE + LEFT_W + GAP), h: BOTTOM - TOP };

/** The receiver: its tile, and its name, level and XP bar beside it. */
export const RECEIVER = (() => {
  const tile = 144, tileY = PANEL_HEAD + 14, textX = PAD + tile + 16;
  return {
    tile, tileX: PAD, tileY,
    textX, textW: LEFT_W - PAD - textX,
    nameY: tileY + 2, levelY: tileY + 42, barY: tileY + 82, barH: 16, numbersY: tileY + 106,
    /** The two-line note under the tile: the level cap's warning. */
    noteX: PAD, noteY: tileY + tile + 8, noteW: INNER,
  };
})();

/** The slots of the heroes about to be fed: two rows of four, the width of the column. */
export const SLOTS = (() => {
  const size = 84, cols = 4, rows = 2, gapY = 14;
  const gapX = (INNER - cols * size) / (cols - 1);
  return { x: PAD, y: PANEL_HEAD + 16, size, cols, rows, gapX, gapY, h: rows * size + (rows - 1) * gapY };
})();
export const slotX = (i: number): number => SLOTS.x + (i % SLOTS.cols) * (SLOTS.size + SLOTS.gapX);
export const slotY = (i: number): number => SLOTS.y + Math.floor(i / SLOTS.cols) * (SLOTS.size + SLOTS.gapY);

/** What the picks come to, in the server's own quoted numbers. */
export const RESULT_ROWS = { x: PAD, y: PANEL_HEAD + 8, w: INNER, rowH: 40 };

/** SACRIFICE ALL and SELL ALL, side by side on the panel's floor. */
export const ACTIONS = (() => {
  const h = 58, gap = 12;
  return { x: PAD, y: RESULT_PANEL.h - PAD - h, w: (INNER - gap) / 2, h, gap };
})();

/** The one grid under its panel's title: seven columns of the baked 144, equal margins left and right of them and the list's bar. */
export const PICKER = (() => {
  const size = 144, gap = 14, cols = 7, bar = 8;
  const w = cols * size + (cols - 1) * gap;
  const pad = (RIGHT.w - w - bar) / 2;
  const y = PANEL_HEAD + 14;
  return {
    size, gap, cols, spacing: size + gap, bar,
    x: pad, y, w,
    h: RIGHT.h - y - pad,
  };
})();

/** What a press on the grid does. */
export type GridMode = "receiver" | "fodder";
export const GRID_MODES: readonly { key: GridMode; label: string; title: string; hint: string }[] = [
  { key: "receiver", label: "RECEIVES THE XP", title: "Choose the hero that receives the XP", hint: "Favourites first" },
  { key: "fodder", label: "SACRIFICE OR SELL", title: "Choose heroes to sacrifice or sell", hint: "Lowest level first" },
];

export const EMPTY_RECEIVER = "Select a hero on the right to receive the XP.";
