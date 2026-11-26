/**
 * The PROFILE window's geometry, carried over from ProfileScene.js.
 * Coordinates are relative to the WINDOW, not the stage.
 */
import { DESIGN_W, DESIGN_H } from "../ui/designSpace";

export const WINDOW = { width: 900, height: 620 };

/** The phone window without the achievements' row (ACHIEVEMENTS_VISIBLE off): it ends 36 px under the cards. */
export const WINDOW_NO_ACHIEVEMENTS = { width: 900, height: 254 + 116 + 36 };

/**
 * The PC layout's window (2026-10-31, the UI proposals' round 4): the full kit
 * window, the player on the left - photo, name, level, the action, the two stat
 * cards under them - and the achievements as a large grid on the right. `side`,
 * `cards` and `grid` are the window's coordinates; inside `side` and each tile
 * they are its own.
 */
export const PC_PROFILE = (() => {
  const width = DESIGN_W, height = DESIGN_H;
  const margin = 26, y = 96, gap = 16, bottom = 24, h = height - bottom - y;
  const leftW = 500, columnGap = 20;
  const cardH = 70, cardGap = 12;
  const sideH = h - cardH - gap;
  const gridX = margin + leftW + columnGap;
  const gridW = width - margin - gridX;
  const pad = 16, tileGap = 16, headH = 46;
  const tileW = Math.floor((gridW - pad * 2 - tileGap * 3) / 4);
  const tileH = Math.floor((h - headH - pad * 2 - tileGap) / 2);
  const photo = 300;
  return {
    width, height,
    side: { x: margin, y, w: leftW, h: sideH },
    photo: { x: (leftW - photo) / 2, y: 120, size: photo, inset: 4 },
    nameY: 462, nameMax: leftW - 40, nameStart: 40, nameMin: 18,
    levelY: 510,
    xp: { x: 90, y: 534, w: leftW - 180, h: 8 },
    action: { x: (leftW - 200) / 2, y: 564, w: 200, h: 46, noteGap: 12 },
    cards: { x: margin, y: y + sideH + gap, w: (leftW - cardGap) / 2, h: cardH, gap: cardGap, valueMax: (leftW - cardGap) / 2 - 24, valueStart: 26, valueMin: 16 },
    grid: { x: gridX, y, w: gridW, h, pad, headH, tileW, tileH, tileGap },
    /** How much larger than on the phone's small tile the lock stands. */
    lockScale: 3,
    /** The window without the achievements' grid (ACHIEVEMENTS_VISIBLE off): the player's column alone, its
     *  margins on both sides, centred on the design stage. */
    compact: { x: Math.round((width - (margin * 2 + leftW)) / 2), y: 0, w: margin * 2 + leftW, h: height },
  };
})();

/** Every block's left and right edge: the cards, the achievements and the top buttons line up on these. */
export const CONTENT = { left: 36, right: 864 };

export const AVATAR = { x: 36, y: 96, size: 130 };
/**
 * The photo sits INSIDE the frame's gold line, never over it: the frame is
 * drawn first and the photo on top, so a photo inset only to where the line
 * begins (the kit's FRAME_FILL_INSET, meant for a fill drawn UNDER a frame)
 * covered the line and left a thin dark edge with the photo's corners past
 * the frame's own arc.
 */
export const AVATAR_PHOTO = { inset: 7, radius: 4 };
export const NAME = { x: 190, y: 112, cap: 34 };
export const LEVEL = { x: 190, y: 166, size: 16 };

/** The one context action: your own photo, or a report on someone else's. */
export const ACTION = { x: 190, y: 196, w: 200, h: 40, noteGap: 16, noteSize: 14 };

export const CARDS = { x: 36, y: 254, w: 408, h: 116, gap: 12 };
export const CARD_VALUE_CAP = 26;
export const CARD_CAPTION_SIZE = 12;
/** A value may not run into the card's own frame. */
export const CARD_VALUE_PAD = 40;

/** Eight tiles spanning CONTENT edge to edge with the cards' own 12px gap: 8 x 93 + 7 x 12 = 828. */
export const ACH = {
  headingX: 36, headingY: 412, headingSize: 14,
  tileX: 36, tileY: 446, size: 93, spacing: 105,
};

/** The settings gear, immediately left of the window's own home button. */
export const TOP_BTN = { size: 52, marginR: 40, marginT: 26, gap: 12 };

/**
 * The gear glyph's box, sized so it READS the same size as the house beside
 * it. Measured: icon_home's glyph fills 78.1% of its canvas and icon_settings'
 * fills 93.0%, so at home's 30px box the house renders ~23.4px of actual
 * glyph; the gear needs 25 (25 x 0.930 = 23.3) rather than 32, which gave
 * ~30px and read visibly bigger.
 */
export const GEAR_ICON_BOX = 25;

/**
 * ...and a darkening tint so it matches home's TONE too. The two assets are
 * not the same gold: measured over their opaque pixels, home averages
 * (108,82,52) and the gear (172,147,102) — the gear ships ~1.6x brighter. A
 * neutral grey multiply darkens it by that ratio while leaving the asset's own
 * hue relationships intact; a per-channel tint would shift its hue.
 */
export const GEAR_ICON_TINT = 0x9c9c9c;

/**
 * The CSS filter that puts the gear in the house's own gold: a grey multiply
 * (GEAR_ICON_TINT) matched the brightness but left the gear olive-grey beside
 * an orange-brown house. Picked by eye from four fits on the two assets'
 * opaque pixels (the closest average, (112,82,53) against the house's
 * (109,82,53), read rosy beside it): this one averages (112,94,59).
 */
export const GEAR_ICON_FILTER = "sepia(0.6) saturate(1.6) hue-rotate(-6deg) brightness(0.58)";
// Since 2026-10-28 the filter is no longer applied live: it was baked once into
// its own file, web/public/ui/icons/settings-gold.png (ui/uiIcons.ts
// UI_ICON.settingsGold), with the Filter Effects spec's matrices in sRGB, and
// Profile draws that file. The string stays as the recipe.

export function gearButtonX(windowW: number = WINDOW.width): number {
  return windowW - TOP_BTN.size * 2 - TOP_BTN.marginR - TOP_BTN.gap;
}

/**
 * A long guild name stepped down until it fits, rather than truncated: a real
 * value silently cut is worse than a smaller one. `measure` returns the width
 * of the text at a given size, so this stays testable without a canvas.
 */
export function fitFontSize(
  text: string,
  maxWidth: number,
  startPx: number,
  measure: (text: string, px: number) => number,
  minPx = 12,
): number {
  let px = startPx;
  while (px > minPx && measure(text, px) > maxWidth) px -= 2;
  return px;
}
