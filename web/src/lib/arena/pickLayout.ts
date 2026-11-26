/**
 * The ranked pick window's geometry, relative to the WINDOW in the 1672x941
 * design space (the social windows' convention). Every frame is at least 52
 * px on its short side, twice the kit's 26 px 9-slice inset.
 */
export const PICK_WINDOW = { width: 1072, height: 700 };

const GUTTER = 36;
// Both hero sizes are ones the bake paints (bakedArt.ts AVATAR_KINDS, framed):
// a HeroTile at any other size has no avatar file and stays on its loading
// ring for good - the empty circles of 2026-10-23, at 110 and 104.
const SLOT = 120;
const SLOT_GAP = 12;
const TILE = 128;
const TILE_GAP = 12;

export const PICK = {
  slotsX: GUTTER,
  labelY: 96,
  slotsY: 124,
  slot: SLOT,
  slotGap: SLOT_GAP,
  /** The countdown, right of the four slots. */
  clock: { x: GUTTER + 4 * (SLOT + SLOT_GAP) + 10, size: SLOT },
  /** The opponent's card, the rest of the top row. */
  opponent: {
    x: GUTTER + 5 * (SLOT + SLOT_GAP) + 22,
    y: 124,
    w: PICK_WINDOW.width - GUTTER - (GUTTER + 5 * (SLOT + SLOT_GAP) + 22),
    h: SLOT,
    pad: 14,
    pic: 82,
    textX: 14 + 82 + 16,
    nameY: 25,
    eloY: 51,
    stateY: 75,
  },
  rosterLabelY: 272,
  roster: { x: GUTTER, y: 300, w: PICK_WINDOW.width - GUTTER * 2, h: 300 },
  tile: TILE,
  tileGap: TILE_GAP,
  hintY: 622,
  hintW: 560,
  confirm: { w: 280, h: 58, x: PICK_WINDOW.width - GUTTER - 280, y: PICK_WINDOW.height - 28 - 58 },
};

/** The x of your team's slot `i`. */
export function slotX(i: number): number {
  return PICK.slotsX + i * (SLOT + SLOT_GAP);
}

/** How many hero tiles a roster row holds. */
export const ROSTER_COLS = Math.floor((PICK.roster.w + TILE_GAP) / (TILE + TILE_GAP));

/** Roster tile `i`'s place inside the scrolling list. */
export function rosterPos(i: number): { x: number; y: number } {
  return { x: (i % ROSTER_COLS) * (TILE + TILE_GAP), y: Math.floor(i / ROSTER_COLS) * (TILE + TILE_GAP) };
}

/**
 * How many roster rows to load with the list scrolled `top` design px down: every row any part of which is in
 * view, and the next one. The rest wait (HeroTile `defer`): at 200 KB/s the whole roster's avatars at once held
 * the pick's own pictures back by minutes (2026-11-10).
 */
export function rosterRowsToLoad(top: number): number {
  return Math.floor((Math.max(0, top) + PICK.roster.h) / (TILE + TILE_GAP)) + 2;
}

/** The scrolling block's height for `n` heroes. */
export function rosterHeight(n: number): number {
  const rows = Math.ceil(n / ROSTER_COLS);
  return rows === 0 ? 0 : rows * TILE + (rows - 1) * TILE_GAP;
}
