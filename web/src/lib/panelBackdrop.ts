/**
 * The panel backdrop's recipe — the ONE place it exists.
 *
 * Two renderers draw this project's windows: the Phaser scenes
 * (`equipment/shared.js`'s `buildPanelBackdrop`) and the DOM kit
 * (`ui/backdrop.ts`). Both fill the same gold-framed panels, often on the same
 * screen, so a change made to one and not the other shows up as two different
 * blues meeting at an edge. Keeping the recipe here means there is nothing to
 * keep in sync: each side owns its own canvas and texture caching, and neither
 * owns the paint.
 *
 * It is painted SMALL and stretched — the texture is a quarter of the panel in
 * each direction, and both sides draw it at the panel's full size. Everything
 * in it is low-frequency, so the filtering rebuilds it closely: checked pixel
 * by pixel in real Chrome at 1920x1080 (2026-09-16), no backdrop pixel moved by
 * more than 2 of 255, and 1/3 was no better than 1/4. That keeps the page-wide
 * texture cache small enough for iOS Safari's cap on total canvas memory —
 * these canvases are held for the life of the page.
 */

/** How much smaller than the panel the painted texture is, per axis. */
export const BACKDROP_DOWNSCALE = 4;

/** The gradient's two stops: brighter at the centre, darker at the corners. */
export const BACKDROP_CENTRE = "rgb(3,24,50)";
export const BACKDROP_EDGE = "rgb(1,10,21)";

/** The texture size for a panel of this size — at least 2px, so it can stretch. */
export function backdropTextureSize(w: number, h: number): { tw: number; th: number } {
  return {
    tw: Math.max(2, Math.ceil(w / BACKDROP_DOWNSCALE)),
    th: Math.max(2, Math.ceil(h / BACKDROP_DOWNSCALE)),
  };
}

/**
 * Paint the backdrop into a context already sized to `tw` x `th`.
 *
 * A radial gradient and nothing else. It used to carry nine faint vertical
 * stripe periods at +/-1.6 per channel, applied by walking the pixels; the
 * developer dropped them on 2026-09-18 because they read as banding — measured,
 * they left a 0.56 step between neighbouring columns on an otherwise flat
 * panel. The gradient stays, so the tone is unchanged (a flat panel's mean
 * moved 13.55 -> 13.46 of 255). With the stripes went the per-pixel pass: this
 * is now three canvas calls.
 */
export function paintPanelBackdrop(
  ctx: CanvasRenderingContext2D,
  tw: number,
  th: number,
): void {
  const cx = tw / 2;
  const cy = th / 2;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.sqrt(cx * cx + cy * cy));
  grad.addColorStop(0, BACKDROP_CENTRE);
  grad.addColorStop(1, BACKDROP_EDGE);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, tw, th);
}
