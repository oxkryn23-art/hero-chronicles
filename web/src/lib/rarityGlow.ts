/**
 * The rarity glow inside an ITEM slot — and the one place its colours live.
 *
 * WHAT IT IS. Inside a `frame_slot` tile, under the item icon: the slot's own
 * fill, a radial glow in the rarity's colour that darkens towards the edge
 * without ever turning transparent, and a fixed scatter of small light shards.
 * The frame PNG itself is untouched and keeps its gold tint; the glow covers
 * its whole interior, corners included, and stops at the inner edge of the
 * gold line.
 *
 * IT ALSO HOLDS RARITY_FX: the saturated variant of the same five colours,
 * used by the summon ritual's additive effects, because under an ADD blend the
 * RARITY_COLOR values wash out and the rarities stop being distinguishable.
 *
 * ITEMS ONLY. Hero tiles are signalled by ELEMENT, never by rarity — a rule
 * the developer confirmed again when this was built. `buildHeroTile` keeps its
 * element aura.
 *
 * WHY A CANVAS AND NOT PHASER. The same slot is drawn by Phaser scenes (shop,
 * Equipment, Heroes) and by plain DOM (the dungeon's reward panel). One
 * painter on a 2D canvas serves both: Phaser adds the canvas as a texture, the
 * DOM draws it into a <canvas>. Two painters would drift.
 *
 * WHY THE FILL IS REPAINTED. `frame_slot.png` carries its own opaque interior
 * fill, #101d2f. Tinting the frame gold multiplies that fill too and turns it
 * into a muddy #0d1414, which is what made the older tile aura read dull. The
 * glow is painted over the interior on its own base, so the slot gets the
 * colour the asset was drawn with and the gold line keeps its tint.
 */

import type { Rarity } from "./api";

/**
 * What a slot's glow is keyed by: a gear piece's rarity, or `neutral` for an
 * item that has none — a scroll, a material, a shop offer. Neutral is a glow
 * colour only, never a rarity: RARITY_COLOR has no entry for it.
 */
export type GlowKind = Rarity | "neutral";

export interface RarityGlowSpec {
  /** Colour at the glow's centre, and how strongly it covers the base there. */
  centre: string;
  centreAlpha: number;
  /** Colour at the glow's edge (and beyond, into the corners). */
  edge: string;
  edgeAlpha: number;
}

/**
 * THE rarity colour: text labels, tints, the summon ritual's card colour.
 * Every rarity colour in the UI comes from this file — `rarityColors.test.ts`
 * fails on a copy anywhere else.
 */
export const RARITY_COLOR: Readonly<Record<Rarity, string>> = {
  common: "#9AA3AD", rare: "#4A90D9", epic: "#A55EEA", legendary: "#E8913A", mythical: "#E23B3B",
};

/** RARITY_COLOR as a 0xRRGGBB number, for a Phaser tint or fill. */
export function rarityInt(rarity: Rarity): number {
  return parseInt((RARITY_COLOR[rarity] ?? RARITY_COLOR.common).slice(1), 16);
}

/**
 * The saturated twin of RARITY_COLOR, for ADDITIVE effects in the summon
 * ritual: under an ADD blend a colour washes towards white, so the table
 * colours above come out too pale to tell two rarities apart.
 */
export const RARITY_FX: Readonly<Record<Rarity, string>> = {
  common: "#C2CEDE", rare: "#2F9DFF", epic: "#B63CFF", legendary: "#FFA016", mythical: "#FF2450",
};

/** RARITY_FX as a 0xRRGGBB number, for a Phaser tint or fill. */
export function rarityFxInt(rarity: Rarity): number {
  return parseInt((RARITY_FX[rarity] ?? RARITY_FX.common).slice(1), 16);
}

/**
 * The hairline of a gear piece's rarity colour around its icon - the item
 * panel's outline (the developer's pick, 2026-10-11), on EVERY item slot
 * since 2026-10-12 and thinner (at the developer's request): a CSS
 * `filter` of four hard drop-shadows, sub-pixel so the line reads finer than
 * one device pixel. Gear only: a scroll's or a material's art carries its own
 * sparkle, and an outline turns every fleck into a dot of its own.
 */
export const OUTLINE_PX = 0.6;
export function rarityOutline(rarity: string | null | undefined): string | null {
  const c = rarity ? RARITY_COLOR[rarity as Rarity] : undefined;
  if (!c) return null;
  const d = OUTLINE_PX;
  return `drop-shadow(${d}px 0 0 ${c}) drop-shadow(-${d}px 0 0 ${c}) drop-shadow(0 ${d}px 0 ${c}) drop-shadow(0 -${d}px 0 ${c})`;
}

/** The developer's glow table — the colours INSIDE an item slot. `neutral` is the
 *  developer's variant B (2026-09-15): a muted bronze, so an item without a rarity
 *  never reads as a common one, nor sits in an empty black slot. */
export const RARITY_GLOW: Readonly<Record<GlowKind, RarityGlowSpec>> = {
  common: { centre: "#aeb6c0", centreAlpha: 0.46, edge: "#33373d", edgeAlpha: 0.16 },
  rare: { centre: "#2b7ff5", centreAlpha: 0.82, edge: "#071a4d", edgeAlpha: 0.36 },
  epic: { centre: "#d45cff", centreAlpha: 0.82, edge: "#340a52", edgeAlpha: 0.32 },
  legendary: { centre: "#ffc247", centreAlpha: 0.84, edge: "#6b3606", edgeAlpha: 0.32 },
  mythical: { centre: "#ff1f2e", centreAlpha: 0.86, edge: "#4d0307", edgeAlpha: 0.36 },
  neutral: { centre: "#8d7a55", centreAlpha: 0.6, edge: "#2a2217", edgeAlpha: 0.28 },
};

/** The slot's base under the glow: frame_slot.png's own interior colour. */
export const SLOT_BASE = "#101d2f";

/** Glow centre as a fraction of the slot, deliberately off the geometric centre. */
export const GLOW_CENTRE = { x: 0.44, y: 0.4 } as const;
/** Glow radius as a fraction of HALF the slot's diagonal; past it the edge colour holds. */
export const GLOW_RADIUS = 0.85;

/** One shard: position with the slot centre at 0,0 and one unit = half the slot's
 *  side (y grows downward), its own rotation, and its scale. */
export interface Shard {
  x: number;
  y: number;
  rotation: number;
  scale: number;
}

/**
 * ONE scatter for every rarity — only the colour changes. The developer's own
 * x,y: wider than tall, clusters and gaps, two of them almost on the item.
 * Polar positions were tried first and always read as a ring.
 */
export const SHARDS: readonly Shard[] = [
  { x: -0.71, y: -0.12, rotation: 17, scale: 0.16 },
  { x: -0.58, y: 0.21, rotation: 142, scale: 0.115 },
  { x: -0.62, y: -0.41, rotation: 263, scale: 0.198 },
  { x: -0.44, y: 0.05, rotation: 71, scale: 0.1 },
  { x: -0.39, y: -0.28, rotation: 198, scale: 0.145 },
  { x: -0.33, y: 0.44, rotation: 329, scale: 0.22 },
  { x: -0.25, y: -0.52, rotation: 104, scale: 0.123 },
  { x: -0.17, y: 0.12, rotation: 236, scale: 0.175 },
  { x: -0.14, y: -0.31, rotation: 45, scale: 0.108 },
  { x: -0.09, y: 0.58, rotation: 287, scale: 0.19 },
  { x: 0.04, y: -0.47, rotation: 160, scale: 0.138 },
  { x: 0.08, y: 0.26, rotation: 12, scale: 0.183 },
  { x: 0.13, y: -0.09, rotation: 219, scale: 0.153 },
  { x: 0.19, y: 0.51, rotation: 95, scale: 0.13 },
  { x: 0.27, y: -0.36, rotation: 77, scale: 0.13 },
  { x: 0.31, y: 0.14, rotation: 305, scale: 0.2 },
  { x: 0.38, y: 0.42, rotation: 188, scale: 0.11 },
  { x: 0.44, y: -0.21, rotation: 133, scale: 0.17 },
  { x: 0.52, y: 0.31, rotation: 251, scale: 0.22 },
  { x: 0.57, y: -0.48, rotation: 29, scale: 0.15 },
  { x: 0.63, y: 0.08, rotation: 64, scale: 0.18 },
  { x: 0.69, y: -0.29, rotation: 212, scale: 0.12 },
  { x: 0.72, y: 0.44, rotation: 347, scale: 0.21 },
  { x: -0.68, y: 0.38, rotation: 158, scale: 0.14 },
  { x: -0.51, y: -0.09, rotation: 281, scale: 0.1 },
  { x: 0.21, y: -0.61, rotation: 116, scale: 0.19 },
];

/** Three irregular pentagons with unequal sides, used in turn (shard i gets shape i % 3). */
export const SHARD_SHAPES: readonly (readonly [number, number][])[] = [
  [[0.0, -1.0], [0.62, -0.35], [0.4, 0.7], [-0.3, 0.85], [-0.7, -0.15]],
  [[-0.15, -0.95], [0.8, -0.55], [0.55, 0.4], [-0.1, 0.95], [-0.65, 0.1]],
  [[0.2, -0.9], [0.7, 0.05], [0.1, 0.6], [-0.75, 0.45], [-0.45, -0.6]],
];

/** Pixel radius of a scale-1 shard on a 128 px slot; it grows with the slot. */
export const SHARD_UNIT_PX_AT_128 = 9;
/** How far the shard colour is pulled from the rarity's centre towards white. */
export const SHARD_LIGHTEN = 0.55;
export const SHARD_ALPHA = 215 / 255;

/** Bigger slots get the same scatter a second time, turned and fainter, so the
 *  density holds when the slot grows. */
export const SECOND_LAYER = { minSize: 160, rotation: 33, alpha: 120 / 255, scale: 0.8 } as const;

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** `hex` pulled `amount` (0..1) of the way to white, as "rgb(r,g,b)". */
export function lighten(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex).map((c) => Math.round(c + (255 - c) * amount));
  return `rgb(${r},${g},${b})`;
}

/** The points of one shard, in slot pixels, for a layer turned by `layerRotation`
 *  degrees about the slot centre and scaled by `layerScale`. */
export function shardPolygon(
  shard: Shard,
  index: number,
  w: number,
  h: number,
  layerRotation = 0,
  layerScale = 1,
): [number, number][] {
  const a = (layerRotation * Math.PI) / 180;
  const xr = shard.x * Math.cos(a) - shard.y * Math.sin(a);
  const yr = shard.x * Math.sin(a) + shard.y * Math.cos(a);
  const px = w / 2 + (xr * w) / 2;
  const py = h / 2 + (yr * h) / 2;
  const r = shard.scale * SHARD_UNIT_PX_AT_128 * (Math.min(w, h) / 128) * layerScale;
  const rot = ((shard.rotation + layerRotation) * Math.PI) / 180;
  return SHARD_SHAPES[index % SHARD_SHAPES.length]!.map(([sx, sy]) => [
    px + (sx * Math.cos(rot) - sy * Math.sin(rot)) * r,
    py + (sx * Math.sin(rot) + sy * Math.cos(rot)) * r,
  ]);
}

/** The shard layers a slot of this size draws: one, or two from SECOND_LAYER.minSize. */
export function shardLayers(w: number, h: number): { rotation: number; alpha: number; scale: number }[] {
  const layers = [{ rotation: 0, alpha: SHARD_ALPHA, scale: 1 }];
  if (Math.min(w, h) >= SECOND_LAYER.minSize) {
    layers.push({ rotation: SECOND_LAYER.rotation, alpha: SECOND_LAYER.alpha, scale: SECOND_LAYER.scale });
  }
  return layers;
}

// ---------------------------------------------------------------------------
// The frame's interior, read off the PNG
// ---------------------------------------------------------------------------

type ImageLike = CanvasImageSource & { width: number; height: number };

const interiorCache = new WeakMap<object, HTMLCanvasElement>();

/**
 * The frame asset's interior as a mask at its OWN size: the dark opaque region
 * connected to the centre, bounded by the gold line. Read off the pixels, not
 * guessed from a radius, so the glow meets the line exactly — corners included
 * — whatever the asset's curve is.
 */
function frameInterior(frame: ImageLike): HTMLCanvasElement {
  const cached = interiorCache.get(frame);
  if (cached) return cached;
  const w = frame.width;
  const h = frame.height;
  const src = document.createElement("canvas");
  src.width = w;
  src.height = h;
  const sctx = src.getContext("2d")!;
  sctx.drawImage(frame, 0, 0);
  const px = sctx.getImageData(0, 0, w, h).data;
  const inside = new Uint8Array(w * h);
  const start = (h >> 1) * w + (w >> 1);
  // Two kinds of frame: frame_slot.png paints its own dark interior, the
  // chest's avatar-frame.png leaves it transparent. The centre pixel says
  // which; the interior is everything like it, up to the frame's own line.
  const openCentre = px[start * 4 + 3]! < 40;
  const isFill = openCentre
    ? (i: number) => px[i * 4 + 3]! < 40
    : (i: number) => px[i * 4 + 3]! > 200 && (px[i * 4]! + px[i * 4 + 1]! + px[i * 4 + 2]!) / 3 < 60;
  // A fill reaches the same pixels in any order; this one keeps its stack in one typed array and makes
  // no array per pixel (2026-11-02: the first chest's glows spent ~40 ms of their frame in the old loop's
  // garbage). Every pixel is pushed at most once, so w * h is room enough.
  const total = w * h;
  const stack = new Int32Array(total);
  let top = 0;
  stack[top++] = start;
  inside[start] = 1;
  const visit = (n: number) => {
    if (!inside[n] && isFill(n)) { inside[n] = 1; stack[top++] = n; }
  };
  while (top > 0) {
    const i = stack[--top]!;
    const x = i % w;
    if (i - w >= 0) visit(i - w);
    if (i + w < total) visit(i + w);
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
  }
  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  const mctx = mask.getContext("2d")!;
  const out = mctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    if (inside[i]) {
      out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = 255;
      out.data[i * 4 + 3] = 255;
    }
  }
  mctx.putImageData(out, 0, 0);
  interiorCache.set(frame, mask);
  return mask;
}

/** Draw `img` 9-sliced into a w x h context: `inset` px corners kept, the rest
 *  stretched — the same geometry Phaser's nineslice gives the frame itself. */
function drawNineSlice(ctx: CanvasRenderingContext2D, img: ImageLike, inset: number, w: number, h: number) {
  const sw = img.width;
  const sh = img.height;
  const sx = [0, inset, sw - inset, sw];
  const sy = [0, inset, sh - inset, sh];
  const dx = [0, inset, w - inset, w];
  const dy = [0, inset, h - inset, h];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const dw = dx[c + 1]! - dx[c]!;
      const dh = dy[r + 1]! - dy[r]!;
      if (dw <= 0 || dh <= 0) continue;
      ctx.drawImage(img, sx[c]!, sy[r]!, sx[c + 1]! - sx[c]!, sy[r + 1]! - sy[r]!, dx[c]!, dy[r]!, dw, dh);
    }
  }
}

/**
 * Paint the whole glow for one slot into a fresh canvas the slot's size:
 * base, radial glow, shards, then cut to the frame's interior. Transparent
 * outside the interior, so it can sit on top of the tinted frame and leave
 * the gold line showing.
 *
 * `frame` is the frame_slot image the slot is drawn with; `inset` its 9-slice
 * inset (the kit's INSET). Null in a PC kit window, whose frame is a CSS line on
 * the slot's own edge (ui/pcKit.ts): there is no printed line to stop at, so the
 * glow fills the whole slot and the caller leaves the line uncovered.
 *
 * `keepClear`: a w x h mask (opaque where the item lies, its silhouette grown
 * a little - `itemSilhouette`). No shard is drawn there, so none crosses the
 * item (the developer, 2026-10-11, for the item panel). Without it the scatter
 * is the developer's own, two shards almost on the item.
 */
export function paintRarityGlow(
  rarity: GlowKind,
  w: number,
  h: number,
  frame: ImageLike | null,
  inset: number,
  keepClear: CanvasImageSource | null = null,
): HTMLCanvasElement {
  const spec = RARITY_GLOW[rarity] ?? RARITY_GLOW.common;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = SLOT_BASE;
  ctx.fillRect(0, 0, w, h);

  const cx = w * GLOW_CENTRE.x;
  const cy = h * GLOW_CENTRE.y;
  const radius = (GLOW_RADIUS * Math.hypot(w, h)) / 2;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  const [cr, cg, cb] = hexToRgb(spec.centre);
  const [er, eg, eb] = hexToRgb(spec.edge);
  grad.addColorStop(0, `rgba(${cr},${cg},${cb},${spec.centreAlpha})`);
  grad.addColorStop(1, `rgba(${er},${eg},${eb},${spec.edgeAlpha})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // The shards on their own layer, so a keep-clear mask can take them out
  // without touching the glow under them.
  const shards = document.createElement("canvas");
  shards.width = w;
  shards.height = h;
  const sctx = shards.getContext("2d")!;
  const light = lighten(spec.centre, SHARD_LIGHTEN);
  for (const layer of shardLayers(w, h)) {
    sctx.globalAlpha = layer.alpha;
    sctx.fillStyle = light;
    SHARDS.forEach((shard, i) => {
      const pts = shardPolygon(shard, i, w, h, layer.rotation, layer.scale);
      sctx.beginPath();
      sctx.moveTo(pts[0]![0], pts[0]![1]);
      for (let k = 1; k < pts.length; k++) sctx.lineTo(pts[k]![0], pts[k]![1]);
      sctx.closePath();
      sctx.fill();
    });
  }
  sctx.globalAlpha = 1;
  if (keepClear) {
    sctx.globalCompositeOperation = "destination-out";
    sctx.drawImage(keepClear, 0, 0, w, h);
    sctx.globalCompositeOperation = "source-over";
  }
  ctx.drawImage(shards, 0, 0);

  if (frame) cutToFrameInterior(ctx, frame, inset, w, h);
  return canvas;
}

/**
 * How far a keep-clear mask grows the item's silhouette, for a slot painted
 * `size` px across: 10 px at the item panel's 256 (the developer's look,
 * 2026-10-11), in proportion everywhere else.
 */
export function keepClearGrow(size: number): number {
  return Math.max(2, Math.round((size * 10) / 256));
}

/**
 * The keep-clear mask for `paintRarityGlow`: `icon` drawn into the w x h box
 * (`rect`, aspect kept, centred - the way `object-fit: contain` draws it), its
 * alpha grown by `grow` px all round. Opaque where the item or its margin is.
 */
export function itemSilhouette(
  icon: ImageLike,
  w: number,
  h: number,
  rect: { x: number; y: number; w: number; h: number },
  grow: number,
): HTMLCanvasElement {
  const k = Math.min(rect.w / icon.width, rect.h / icon.height);
  const dw = icon.width * k;
  const dh = icon.height * k;
  const dx = rect.x + (rect.w - dw) / 2;
  const dy = rect.y + (rect.h - dh) / 2;
  const src = document.createElement("canvas");
  src.width = w;
  src.height = h;
  src.getContext("2d")!.drawImage(icon, dx, dy, dw, dh);
  const px = src.getContext("2d")!.getImageData(0, 0, w, h).data;
  // A square dilation by `grow` px of every pixel at least a quarter opaque:
  // rows first, then columns (separable, so it stays cheap at 256 px).
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) solid[i] = px[i * 4 + 3]! >= 64 ? 1 : 0;
  const rows = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -Infinity;
    for (let x = 0; x < w; x++) { if (solid[y * w + x]) last = x; if (x - last <= grow) rows[y * w + x] = 1; }
    last = Infinity;
    for (let x = w - 1; x >= 0; x--) { if (solid[y * w + x]) last = x; if (last - x <= grow) rows[y * w + x] = 1; }
  }
  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  const mctx = mask.getContext("2d")!;
  const out = mctx.createImageData(w, h);
  for (let x = 0; x < w; x++) {
    let last = -Infinity;
    const hit = new Uint8Array(h);
    for (let y = 0; y < h; y++) { if (rows[y * w + x]) last = y; if (y - last <= grow) hit[y] = 1; }
    last = Infinity;
    for (let y = h - 1; y >= 0; y--) { if (rows[y * w + x]) last = y; if (last - y <= grow) hit[y] = 1; }
    for (let y = 0; y < h; y++) if (hit[y]) out.data[(y * w + x) * 4 + 3] = 255;
  }
  mctx.putImageData(out, 0, 0);
  return mask;
}

/**
 * Keep only what lies inside the frame's gold line: everything else in `ctx`
 * is cleared. `w`/`h` are the slot's size in the frame's own pixels; `scale`
 * is how much larger the canvas was painted (a canvas painted at 2x for a
 * crisper texture still masks by the frame's 1x geometry).
 *
 * The mask is 9-sliced onto its own canvas first and applied in ONE draw:
 * `destination-in` clears everything outside each draw's source, so nine
 * separate slice draws would leave only the last.
 */
export function cutToFrameInterior(
  ctx: CanvasRenderingContext2D,
  frame: ImageLike,
  inset: number,
  w: number,
  h: number,
  scale = 1,
): void {
  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  drawNineSlice(mask.getContext("2d")!, frameInterior(frame), inset, w, h);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(mask, 0, 0, w * scale, h * scale);
  ctx.globalCompositeOperation = "source-over";
}
