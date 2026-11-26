/**
 * Where a fighter can be clicked: its own silhouette, never a box.
 *
 * THE BUG (the developer, 2026-10-11): a fighter's click target was its whole
 * `.fighter` DOM box - 170 x 204 px reserved for a pose, most of it empty - and
 * a dead one kept it, invisible or not. A dead witch standing in front of the
 * death knight swallowed every click meant for him.
 *
 * NOW: a fighter is pressed through one element laid over the frame its sprite
 * is drawn in, clipped (`clip-path`, which also clips hit testing) to the union
 * of its IDLE take's silhouettes - every pose the figure takes while it waits to
 * be picked - grown by one grid cell so a thin limb is not a needle to hit. A
 * dead fighter has none at all (Battle.svelte), and one raised again gets its
 * own back with the rest of it.
 *
 * Pure: the scene hands in the pixels (BattleSpriteScene.js `hitShapeFor`), this
 * module turns them into a shape and a shape into a place on the stage.
 */

/** Grid one frame is sampled at. Fine enough for a staff, coarse enough to read quickly. */
export const HIT_GRID_W = 32;
export const HIT_GRID_H = 48;
/** An alpha at or over this (of 255) is the figure. */
export const HIT_ALPHA = 64;

/** The silhouette, as a polygon in fractions of ONE FRAME (0..1, y down), and its rows. */
export interface HitShape {
  points: [number, number][];
}

/** A sheet drawn down for its click shape: `canvas` holds `cols` x `rows` frames of HIT_GRID_W x HIT_GRID_H. */
export interface HitSample {
  canvas: HTMLCanvasElement;
  cols: number;
  rows: number;
  frameW: number;
  frameH: number;
}

/**
 * A SHEET DRAWN DOWN FOR ITS CLICK SHAPE (BattleSpriteScene.js hitShapeFor): every frame at HIT_GRID_W x
 * HIT_GRID_H, laid out as on the sheet. One function, so the sample taken from a sheet's decoded bitmap as
 * it loads (phaserBitmaps.ts beforeRelease) is drawn exactly as hitShapeFor would draw it from the
 * texture. `w` x `h` is the sheet's own size (the texture's, which outlives its source being let go).
 */
export function hitSample(source: CanvasImageSource & { width: number; height: number }, frameW: number, frameH: number, w = source.width, h = source.height): HitSample {
  const cols = Math.max(1, Math.floor(w / frameW)), rows = Math.max(1, Math.floor(h / frameH));
  const canvas = document.createElement("canvas");
  canvas.width = cols * HIT_GRID_W;
  canvas.height = rows * HIT_GRID_H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, cols * frameW, rows * frameH, 0, 0, canvas.width, canvas.height);
  return { canvas, cols, rows, frameW, frameH };
}

/** game -> texture key -> its sample, taken as the sheet loaded (the battle's game, BattleSpriteScene.svelte). */
const SAMPLES = new WeakMap<object, Map<string, HitSample>>();

/** Keep `key`'s click-shape sample for `game`'s scenes. */
export function keepHitSample(game: object | null | undefined, key: string, sample: HitSample): void {
  if (!game) return;
  let m = SAMPLES.get(game);
  if (!m) SAMPLES.set(game, (m = new Map()));
  m.set(key, sample);
}

/** The sample kept for `key` in `game`, if one was. */
export function hitSampleOf(game: object | null | undefined, key: string): HitSample | null {
  return (game && SAMPLES.get(game)?.get(key)) || null;
}

/**
 * The union of every frame's silhouette, per grid row: its leftmost and
 * rightmost opaque cell over all `frames` frames, as one row-monotone outline.
 *
 * `rgba` is the whole sheet drawn down so each frame is exactly
 * `gw` x `gh` px, `cols` frames to a row, `width` px across - the frames laid
 * out as on the sheet. A row no frame reaches is left out; between two reached
 * rows the outline joins them.
 */
export function silhouetteOf(
  rgba: ArrayLike<number>, width: number, cols: number, frames: number,
  gw = HIT_GRID_W, gh = HIT_GRID_H, alpha = HIT_ALPHA,
): HitShape | null {
  const left = new Array<number>(gh).fill(Infinity);
  const right = new Array<number>(gh).fill(-Infinity);
  for (let i = 0; i < frames; i++) {
    const ox = (i % cols) * gw, oy = Math.floor(i / cols) * gh;
    for (let y = 0; y < gh; y++) {
      const row = (oy + y) * width;
      for (let x = 0; x < gw; x++) {
        if ((rgba[(row + ox + x) * 4 + 3] ?? 0) < alpha) continue;
        if (x < left[y]!) left[y] = x;
        if (x > right[y]!) right[y] = x;
      }
    }
  }
  // one cell of slack all round: a limb two pixels wide on screen is still a
  // target, and the edge of a sampled cell is no sharper than that anyway
  const rows: { y: number; l: number; r: number }[] = [];
  for (let y = 0; y < gh; y++) {
    let l = Infinity, r = -Infinity;
    for (let d = -1; d <= 1; d++) {
      const yy = y + d;
      if (yy < 0 || yy >= gh || right[yy]! < 0) continue;
      l = Math.min(l, left[yy]!);
      r = Math.max(r, right[yy]!);
    }
    if (r >= 0) rows.push({ y, l: Math.max(0, l - 1), r: Math.min(gw - 1, r + 1) });
  }
  if (!rows.length) return null;
  const pts: [number, number][] = [];
  for (const { y, r } of rows) pts.push([(r + 1) / gw, y / gh], [(r + 1) / gw, (y + 1) / gh]);
  for (let k = rows.length - 1; k >= 0; k--) {
    const { y, l } = rows[k]!;
    pts.push([l / gw, (y + 1) / gh], [l / gw, y / gh]);
  }
  return { points: simplify(pts) };
}

/** Drop every point that lies on the straight line between its neighbours. */
function simplify(pts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = out[out.length - 1], b = pts[i]!, c = pts[(i + 1) % pts.length]!;
    if (a && (a[0] === b[0] && b[0] === c[0] || a[1] === b[1] && b[1] === c[1])) continue;
    if (a && a[0] === b[0] && a[1] === b[1]) continue;
    out.push(b);
  }
  return out;
}

/** Is the frame-fraction point (`fx`, `fy`) inside `shape`? (even-odd) */
export function insideShape(shape: HitShape, fx: number, fy: number): boolean {
  const p = shape.points;
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i]!, [xj, yj] = p[j]!;
    if ((yi > fy) !== (yj > fy) && fx < ((xj - xi) * (fy - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** What the scene draws a fighter with: its feet point, scale, origin and frame. */
export interface DrawnFrame {
  x: number; y: number; scale: number;
  originX: number; feetOf: number;
  frameWidth: number; frameHeight: number;
}

/** A fighter's hit area on the stage: the frame's box in stage px, and the clip that cuts it to the figure. */
export interface HitBox {
  left: number; top: number; width: number; height: number;
  /** the feet's y in stage px - who stands nearer the camera is pressed first */
  feet: number;
  clip: string;
  /** set while the figure is not drawn (a raised one under its black column): it takes no press then */
  hidden?: true;
}

/**
 * Where a fighter's silhouette lies on the stage (the scene's px are the stage's: both fill
 * `.fighters`). The box is the silhouette's own bounds, not the frame's - a frame is sized for the
 * widest pose of every take and mostly empty - so the middle of the box, where the tutorial looks
 * for its target (tutorial/targets.ts probeTarget), lands on the figure.
 */
export function hitBoxOf(d: DrawnFrame, shape: HitShape): HitBox {
  const fw = d.frameWidth * d.scale, fh = d.frameHeight * d.scale;
  const xs = shape.points.map((p) => p[0]), ys = shape.points.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pct = (v: number) => `${Math.round(v * 10000) / 100}%`;
  return {
    left: d.x - d.originX * fw + x0 * fw,
    top: d.y - d.feetOf * fh + y0 * fh,
    width: (x1 - x0) * fw,
    height: (y1 - y0) * fh,
    feet: d.y,
    clip: `polygon(${shape.points.map(([x, y]) => `${pct((x - x0) / (x1 - x0 || 1))} ${pct((y - y0) / (y1 - y0 || 1))}`).join(", ")})`,
  };
}
