/**
 * The hero's LEVEL on its tile: a small gold "LV" in Cinzel before the number
 * in white Manrope, both with a dark stroke and a soft shadow, bottom-right
 * inside the frame. Every level looks the same. The developer's pick of
 * 2026-10-11 (round 4, look 8), drawn by LevelBadge.svelte.
 *
 * The digits are Manrope, never Cinzel: Cinzel's 1 reads as a Roman I at
 * this size. Cinzel only spells "LV".
 */

/** The centre of frame_slot's gold line, in px from the tile's edge - a 9-slice, so the same at every size (measured 2026-10-11 at 72, 128 and 260). */
export const FRAME_LINE = 4.5;

/** The number's font size for a tile `size` px wide: 15 on the 72 tile, 29 on the 260 slot. */
export function levelFontPx(size: number): number {
  return Math.max(15, Math.min(30, Math.round(9 + size * 0.075)));
}

/** The "LV" before it: half the number, but never under 9 px - at 72 px half would be 7.5 and unreadable. */
export function levelCapPx(size: number): number {
  return Math.max(9, Math.round(levelFontPx(size) * 0.5));
}
