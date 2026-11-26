/**
 * The geometry of the summon platform's lightning (VillageScene.svelte,
 * summonBurst): where a strike starts and where its bolts may end. Kept out of
 * the scene so it can be tested without Phaser.
 */
export interface Ellipse2 { cx: number; cy: number; rx: number; ry: number }

/** A uniformly random point inside the ellipse (`rnd` for tests). */
export function pointInEllipse(cx: number, cy: number, rx: number, ry: number, rnd: () => number = Math.random): { x: number; y: number } {
  const a = rnd() * Math.PI * 2;
  const r = Math.sqrt(rnd());
  return { x: cx + Math.cos(a) * r * rx, y: cy + Math.sin(a) * r * ry };
}

/** The point, or where the line from the centre to it crosses the ellipse if it lies outside. */
export function clampToEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number): { x: number; y: number } {
  const dx = (x - cx) / rx, dy = (y - cy) / ry;
  const d = Math.hypot(dx, dy);
  if (d <= 1) return { x, y };
  return { x: cx + (x - cx) / d, y: cy + (y - cy) / d };
}

/**
 * The ellipse of a mask's lit area from its moments: for a filled ellipse the
 * standard deviation along an axis is half its radius. `px` is RGBA, `w`x`h`;
 * a pixel counts with weight alpha x brightness above 0.02 (createMaskSampler's
 * own test). Returns fractions of the mask (0..1), or null for an empty mask.
 */
export function maskEllipse(px: ArrayLike<number>, w: number, h: number): Ellipse2 | null {
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const wgt = (px[i + 3]! / 255) * ((px[i]! + px[i + 1]! + px[i + 2]!) / 765);
      if (wgt <= 0.02) continue;
      const fx = (x + 0.5) / w, fy = (y + 0.5) / h;
      n++; sx += fx; sy += fy; sxx += fx * fx; syy += fy * fy;
    }
  }
  if (!n) return null;
  const mx = sx / n, my = sy / n;
  return { cx: mx, cy: my, rx: 2 * Math.sqrt(Math.max(0, sxx / n - mx * mx)), ry: 2 * Math.sqrt(Math.max(0, syy / n - my * my)) };
}
