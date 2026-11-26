/**
 * The event match's preview window (TrialPreview.svelte): the countdown and
 * the opponent on top, then both drawn fours as two 2x2 grids of hero cards,
 * READY at the bottom right. Relative to the WINDOW; every frame at least 52
 * px on its short side (twice the kit's 26 px 9-slice inset).
 */
export const TRIAL_WINDOW = { width: 1072, height: 620 };

const GUTTER = 36;
const COL_GAP = 48;
const CARD_GAP = 16;
const COL_W = (TRIAL_WINDOW.width - GUTTER * 2 - COL_GAP) / 2;

// A size the bake paints (bakedArt.ts AVATAR_KINDS, framed): any other has
// no avatar file and stays on its loading ring for good.
const TILE = 72;

export const TRIAL = {
  clock: { x: GUTTER, y: 96, w: 150, h: 92 },
  opponent: { x: TRIAL_WINDOW.width - GUTTER - 460, y: 96, w: 460, h: 92, pic: 72, textX: 92 },
  columns: [GUTTER, GUTTER + COL_W + COL_GAP] as const,
  colW: COL_W,
  labelY: 200,
  gridY: 220,
  card: { w: (COL_W - CARD_GAP) / 2, h: 150, gap: CARD_GAP },
  tile: TILE,
  tilePad: 10,
  ready: { w: 260, h: 54, x: TRIAL_WINDOW.width - GUTTER - 260, y: TRIAL_WINDOW.height - 18 - 54 },
  hint: { x: GUTTER, w: 620 },
};

/**
 * The same window on the PC kit, in the full box (ui/pcKit.ts PC_FULL_WINDOW): the
 * clock in the middle between the rules and the opponent, the two fours each in
 * their panel, READY under them. Text keeps to the kit's floor, so a card is taller.
 */
const PC_W = 1672;
const PC_SIDE = 26;
const PC_GAP = 20;
const PC_TOP_H = 112;
const PC_CLOCK_W = 180;
const PC_TOP_W = (PC_W - PC_SIDE * 2 - PC_CLOCK_W - PC_GAP * 2) / 2;
const PC_READY = { w: 320, h: 62 };
const PC_READY_Y = 941 - 24 - PC_READY.h;
const PC_PANEL_Y = 92 + PC_TOP_H + 16;
const PC_PANEL_W = (PC_W - PC_SIDE * 2 - PC_GAP) / 2;
const PC_PANEL_H = PC_READY_Y - 16 - PC_PANEL_Y;
const PC_CARD_PAD = 16;
const PC_CARD_GAP = 14;
const PC_CARD_TOP = 60;

export const TRIAL_PC = {
  hint: { x: PC_SIDE, y: 92, w: PC_TOP_W, h: PC_TOP_H },
  clock: { x: PC_SIDE + PC_TOP_W + PC_GAP, y: 92, w: PC_CLOCK_W, h: PC_TOP_H },
  opponent: { x: PC_SIDE + PC_TOP_W + PC_GAP + PC_CLOCK_W + PC_GAP, y: 92, w: PC_TOP_W, h: PC_TOP_H, tile: 84, textX: 112 },
  panels: [PC_SIDE, PC_SIDE + PC_PANEL_W + PC_GAP] as const,
  panel: { y: PC_PANEL_Y, w: PC_PANEL_W, h: PC_PANEL_H },
  card: { w: (PC_PANEL_W - PC_CARD_PAD * 2 - PC_CARD_GAP) / 2, h: Math.floor((PC_PANEL_H - PC_CARD_TOP - PC_CARD_PAD - PC_CARD_GAP) / 2), tile: 120, tilePad: 12, textX: 146, skillsY: 144, skillH: 34 },
  ready: { ...PC_READY, x: (PC_W - PC_READY.w) / 2, y: PC_READY_Y },
};

/** Card `i` (0..3) inside its panel. */
export function cardRectPc(i: number): { x: number; y: number; w: number; h: number } {
  const c = TRIAL_PC.card;
  return { x: PC_CARD_PAD + (i % 2) * (c.w + PC_CARD_GAP), y: PC_CARD_TOP + Math.floor(i / 2) * (c.h + PC_CARD_GAP), w: c.w, h: c.h };
}

/** Card `i` (0..3) of column `col` (0 yours, 1 theirs). */
export function cardRect(col: 0 | 1, i: number): { x: number; y: number; w: number; h: number } {
  const c = TRIAL.card;
  return {
    x: TRIAL.columns[col] + (i % 2) * (c.w + c.gap),
    y: TRIAL.gridY + Math.floor(i / 2) * (c.h + c.gap),
    w: c.w,
    h: c.h,
  };
}
