// ===========================================================================
//  groundShadow.ts - every fighter's shadow on the ground (2026-10-08, the
//  developer: "the characters and the monsters have no shadow at all. Give
//  every unit in a battle a classic black shadow on the ground (soft, half
//  transparent). It must sit under the feet at every size, for the bosses, in
//  both views, and while moving (approach, return, death)").
//
//  A soft black ellipse at the figure's feet. Its size is the figure's own:
//  measured from the IDLE sheet's stamped box (`auraShapeBox`, the union of
//  the silhouette over the whole take, in packed-sheet pixels) - so it is the
//  same for every clip the figure plays and does not jump when a swing's
//  sheet, framed differently, is put on - and scaled by the sprite's own
//  scale, so a boss's is a boss's and an approach's perspective shrinks it.
//
//  It stays on the GROUND: at the sprite's rest line, never at its drawn y,
//  so a take that leaves the floor (the bone golem's leap) lifts the figure
//  off its shadow (and the shadow grows a little fainter and smaller for it)
//  instead of carrying the shadow up. (Enemies also bobbed 4 px over it until
//  2026-10-09 - that read as levitating and is gone.)
//
//  Pure: the scene (BattleSpriteScene.js) owns the Phaser image and calls
//  `placeShadow` every frame from update().
//
//  CAST BY A LIGHT (2026-10-08, round 2: "instead of the ellipse the figure's
//  real shadow, its weapon too - a copy of the sprite's current frame, black
//  and half transparent, laid on the ground (tilted and sheared), turned away
//  from the light. It moves with the animation. A small darker contact shadow
//  under the feet. Length and strength by where the light is - low over the
//  horizon is longer and weaker. A map without a light keeps the ellipse").
//  A map names its light in web/public/bg/official/index.json (`light`, read off
//  the developer's mask by tools/sync_backgrounds.py). Then the ellipse shrinks
//  to the contact shadow and the scene lays a black copy of the sprite on the
//  ground: `castVector` is where the top of the figure lands, `layDown` the
//  affine that puts it there in the two transforms Phaser has.
// ===========================================================================
import packedManifest from "../../../public/sprites/packed/manifest.json";
import { COVER_GROUND_BIAS } from "../officialScene";

/** The vertical object-position of a covering backdrop, as a fraction (app.css `.ortho-map`: 70%). */
export const COVER_Y = 0.5 + 0.5 * COVER_GROUND_BIAS;

/** How dark the shadow's middle is, 0..1. Soft and half transparent. */
export const SHADOW_ALPHA = 0.62;
/** Height over width: the ground seen from the battle's camera. */
export const SHADOW_FLAT = 0.3;
/** Below every fighter and every effect: a shadow is the ground's. Ground effects sit at a fighter's depth - 0.5. */
export const SHADOW_DEPTH = -5000;

/**
 * The shadow's width for a standing figure, in its idle sheet's packed pixels.
 *
 * From the figure's own height (the box's height - the 310 px every sheet is
 * normalised to) and how wide its silhouette reaches: a slim hero is about
 * 0.45 of its height, a broad one (Mohan's staff, the gargoyle's wings) up to
 * 0.62. Wider reaches count a quarter, because an arm or a wing held out is
 * not over the ground the way the body is.
 */
export function shadowWidthPx(box: readonly number[] | null | undefined, frameHeight: number): number {
  if (!box || box.length !== 4 || !(box[3]! > 0)) return frameHeight * 0.4;
  const [, , bw, bh] = box as [number, number, number, number];
  const k = Math.min(0.62, Math.max(0.42, 0.36 + 0.25 * (bw / bh)));
  return bh * k;
}

/** The width of `idleKey`'s shadow in packed pixels, or null for a sheet the manifest does not know. */
export function shadowFootprint(idleKey: string): number | null {
  const e = (packedManifest as Record<string, { auraShapeBox?: number[]; frameHeight?: number }>)[idleKey];
  if (!e?.frameHeight) return null;
  return shadowWidthPx(e.auraShapeBox, e.frameHeight);
}

export interface ShadowSource {
  x: number; y: number; restY?: number;
  scaleX: number; alpha: number; visible: boolean;
}

export interface ShadowPlace { x: number; y: number; w: number; h: number; alpha: number; visible: boolean }

/**
 * Where a figure's shadow is drawn this frame, and how.
 *
 * `widthPx` is `shadowFootprint` of its idle sheet. The shadow follows the
 * sprite's x and its REST line; how far the sprite is drawn above that line
 * (a leap) fades and shrinks it a little. It fades with the figure (a death's
 * fade), and is hidden with it.
 */
export function placeShadow(s: ShadowSource, widthPx: number): ShadowPlace {
  const ground = s.restY ?? s.y;
  const lift = Math.max(0, ground - s.y);
  const k = Math.max(0.6, 1 - lift * 0.012);
  const w = widthPx * Math.abs(s.scaleX) * k;
  return { x: s.x, y: ground, w, h: w * SHADOW_FLAT, alpha: SHADOW_ALPHA * s.alpha * k, visible: s.visible && s.alpha > 0.01 };
}

// ---- cast by a light ---------------------------------------------------------

/** A map's light, as the index names it: a point in the PICTURE, 0..1 from its top left. */
export interface MapLight { x: number; y: number; length?: number }
/** The same light as the battle canvas sees it: its point in canvas fractions, how high it stands, how long it casts. */
export interface ShadowLight { fx: number; fy: number; elev: number; length: number }

/** Where the picture's horizon is taken to be: a light this far down the picture stands on it (elevation 0). */
export const HORIZON_Y = 0.5;
/** How much the ground squashes a shadow running up or down the screen: the battle's camera looks down at it. */
export const GROUND_FLAT = 0.5;
/** The contact shadow under the feet once a light casts the rest: this much of the plain ellipse's width. */
export const CONTACT_K = 0.7;

/**
 * A map's light on the battle canvas. `box` is where the picture is drawn, in the canvas's own fractions
 * (the backdrop covers the stage, or a published scene places it): the light's point goes along with it.
 * Its elevation is read from the PICTURE - how far above the horizon it was painted.
 */
export function lightOnCanvas(light: MapLight, box: { left: number; top: number; width: number; height: number }): ShadowLight {
  return {
    fx: box.left + light.x * box.width,
    fy: box.top + light.y * box.height,
    elev: Math.min(1, Math.max(0, 1 - light.y / HORIZON_Y)),
    length: light.length && light.length > 0 ? light.length : 1,
  };
}

/**
 * Where a picture drawn `object-fit: cover` lands in a box of aspect `boxAspect`, in that box's fractions -
 * centred across, and down to `.ortho-map`'s object-position (app.css) when it is cropped top and bottom:
 * COVER_GROUND_BIAS of the bottom's share of the crop moved to the top (officialScene.ts).
 */
export function coverBox(boxAspect: number, picAspect: number): { left: number; top: number; width: number; height: number } {
  if (!(boxAspect > 0) || !(picAspect > 0)) return { left: 0, top: 0, width: 1, height: 1 };
  if (boxAspect > picAspect) { const h = boxAspect / picAspect; return { left: 0, top: (1 - h) * COVER_Y, width: 1, height: h }; }
  const w = picAspect / boxAspect;
  return { left: (1 - w) / 2, top: 0, width: w, height: 1 };
}

/**
 * How strong the cast shadow is drawn on top of castOf's light-height curve (2026-10-08, round 3, the
 * developer: "on dark ground - the skeleton, the witch - the shadow is nearly invisible, and it is short and
 * weak in general: darker and a little longer"). `reach` stretches it, `dark` deepens it. Picked of three
 * strengths shown side by side (x1.2 / x1.35 / x1.5 longer, x1.2 / x1.4 / x1.6 darker): the strongest, the only one
 * where the witch's shadow and the skeleton's on the dark stairs of map_02 read at all.
 */
export interface CastTune { reach: number; dark: number }
export const CAST_TUNE: CastTune = { reach: 1.5, dark: 1.6 };

/**
 * How far a light casts (in heights of the figure) and how dark: a light high in the sky a short, firm
 * shadow; one low over the horizon a long, faint one.
 */
export function castOf(elev: number, length = 1, tune: CastTune = CAST_TUNE): { reach: number; alpha: number } {
  const low = 1 - Math.min(1, Math.max(0, elev));
  const reach = (0.45 + 1.1 * low) * length * tune.reach;
  return { reach, alpha: Math.min(0.95, Math.max(0.15, ((0.62 - 0.27 * low) * tune.dark) / Math.sqrt(Math.max(1, length)))) };
}

/**
 * Where the top of a figure standing at `feet` (canvas px) falls, per pixel of its height: away from the
 * light (canvas px), `reach` heights long, squashed where it runs up or down the screen.
 */
export function castVector(feet: { x: number; y: number }, light: { x: number; y: number }, reach: number): { x: number; y: number } {
  let dx = feet.x - light.x, dy = feet.y - light.y;
  const n = Math.hypot(dx, dy) || 1;
  dx /= n; dy /= n;
  return { x: dx * reach, y: dy * reach * GROUND_FLAT };
}

/** A figure laid on the ground the way Phaser can draw it: a container rotated `outer`, scaled (sx, sy), holding the sprite rotated `inner`. */
export interface Laid { outer: number; sx: number; sy: number; inner: number }

/**
 * Lay a figure down along `v` (castVector): its feet stay where they are and keep their width, the
 * top of it goes to `v` times its height - the affine A = [[1, -v.x], [0, -v.y]] on the sprite's own
 * coordinates (x right, y down, the origin at its feet), after the sprite's own rotation (a corpse
 * lying on its side). Phaser has no shear, but a rotation, an unequal scale and a rotation make any
 * affine: this is that split (the 2x2 SVD), the container taking the first two, the sprite the last.
 */
export function layDown(v: { x: number; y: number }, rotation = 0): Laid {
  const c = Math.cos(rotation), s = Math.sin(rotation);
  // B = A . R(rotation)
  const a = c - v.x * s, b = -s - v.x * c, cc = -v.y * s, d = -v.y * c;
  const E = (a + d) / 2, F = (a - d) / 2, G = (cc + b) / 2, H = (cc - b) / 2;
  const Q = Math.hypot(E, H), R = Math.hypot(F, G);
  const a1 = Math.atan2(G, F), a2 = Math.atan2(H, E);
  return { outer: (a2 + a1) / 2, sx: Q + R, sy: Q - R, inner: (a2 - a1) / 2 };
}

/** What a Laid does to a point of the sprite (its own coordinates): the check that it is the affine asked for. */
export function applyLaid(l: Laid, p: { x: number; y: number }): { x: number; y: number } {
  const ci = Math.cos(l.inner), si = Math.sin(l.inner), co = Math.cos(l.outer), so = Math.sin(l.outer);
  const x1 = (ci * p.x - si * p.y) * l.sx, y1 = (si * p.x + ci * p.y) * l.sy;
  return { x: co * x1 - so * y1, y: so * x1 + co * y1 };
}
