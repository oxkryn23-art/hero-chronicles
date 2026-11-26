/**
 * The Summon screen's pity bar: what it says and where it stands.
 *
 * It stands ABOVE the platform. The ritual's canvas is a sibling layer drawn
 * over the whole screen (SummonRitualHost), so a bar anywhere the platform is
 * drawn is hidden under it - at 1280x680 the old bar, pinned 112 px off the
 * window's bottom, sat under the platform's stairs. Its place comes from the
 * platform the scene really drew (`platformTopInBox`), never from a copy of the
 * scene's layout numbers.
 */

/** The counter as the server sends it (`AccountView.pity` / `pityThreshold`). */
export interface PityView {
  /** "Legendary guaranteed in 19 pulls" / "...next pull". */
  text: string;
  /** Pulls until the guaranteed one, that pull included. */
  remaining: number;
  /** The bar's fill, 0..100. */
  pct: number;
  /** Few enough left that the bar draws the eye (it pulses). */
  near: boolean;
}

/** The bar pulses from this many pulls left. */
export const PITY_NEAR = 5;

/**
 * `pity` counts summons since the last legendary; the summon that makes it
 * reach `threshold` is the forced one (src/game/summon.ts, `pityForced`). So
 * at 29/30 the very next pull is the guarantee, and so it is at 30/30.
 */
export function pityView(pity: number, threshold: number): PityView {
  const t = Math.max(1, threshold);
  const p = Math.max(0, Math.min(pity, t));
  const remaining = t - p;
  const text = remaining <= 1
    ? "Legendary guaranteed next pull"
    : `Legendary guaranteed in ${remaining} pulls`;
  return { text, remaining, pct: Math.round((p / t) * 100), near: remaining <= PITY_NEAR };
}

/**
 * The platform's top edge in its box's own CSS px (the box the ritual plays in,
 * which is the Summon window's box): the canvas's offset in that box plus the
 * platform's top in the scene's design space, scaled the way ENVELOP drew it.
 * Layout px (offsetTop/offsetHeight), never a client rect - the phone's stage
 * zooms the page, and a client rect counts in the zoomed px.
 */
export function platformTopInBox(
  canvas: { offsetTop: number; offsetHeight: number },
  designHeight: number,
  platform: { y: number; displayHeight: number; originY: number },
): number | null {
  if (!(canvas.offsetHeight > 0) || !(designHeight > 0)) return null;
  const top = platform.y - platform.displayHeight * platform.originY;
  return canvas.offsetTop + top * (canvas.offsetHeight / designHeight);
}

/** Space between the bar and the platform, and under the header. */
export const PITY_GAP = 12;

/**
 * The bar's top in the window: its bottom PITY_GAP above the platform, but
 * never up into the header. With no platform drawn (no WebGL, or the scene
 * still loading) it stands just under the header.
 */
export function pityBarTop(platformTop: number | null, headerBottom: number, barHeight: number): number {
  const under = headerBottom + PITY_GAP;
  if (platformTop == null) return under;
  return Math.max(under, platformTop - PITY_GAP - barHeight);
}
