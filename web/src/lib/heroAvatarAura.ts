/**
 * The element aura behind a hero's head avatar, painted at runtime.
 *
 * WHAT IT IS. A saturated dark background in the element's colour, a lighter
 * band right behind the head, and a net of thin, uneven lightning over it —
 * then the head render (tools/blender/render_avatar.py) on top. Nothing is
 * baked into the image file: one head render serves a hero and every one of
 * its elemental variants.
 *
 * STABLE PER HERO. Every random choice comes from a generator seeded with the
 * hero's OWN id (a variant's, not its base's): embersna always gets the same
 * bolts, and mesna, tidebo or any other hero gets different ones. Nothing
 * reads the clock or Math.random, so a tile repainted on the next open looks
 * exactly the same.
 *
 * WHY THE BAND. The background is dark on purpose, and a dark-haired head on
 * it all but vanishes: measured on mesna at 52 px, the head's edge stood 1-5 L*
 * off the background with no band, 7-11 L* with it.
 *
 * COLOUR FROM THE ELEMENT. Every colour is derived from the element's own
 * ramp in ELEMENT_RAMPS (shadow, body, light, highlight). For fire the
 * derivation lands on the developer's picks (#8B1A14 centre, #3C0A07 corners —
 * see heroAvatarAura.test.ts). The other elements get the same formula and
 * have NOT been looked at yet.
 */

import { ELEMENT_RAMPS, rampFor, type RampData } from "./combat/elementRamp";
import { rampImageToCanvas, EYE_DARK_OFF, type AvatarLook, type FrameStyle } from "./combat/rampCanvas";
import { avatarLookFor } from "./heroAvatarLook";
import { cutToFrameInterior } from "./rarityGlow";

type Rgb = [number, number, number];
type ImageLike = CanvasImageSource & { width: number; height: number };

export interface AvatarPalette {
  /** Background at the centre and in the corners. */
  body: Rgb;
  edge: Rgb;
  /** The lighter band behind the head. */
  band: Rgb;
  /** Lightning: the hot core, its halo, and the wide outer glow. */
  core: Rgb;
  halo: Rgb;
  outer: Rgb;
}

function hex(h: string): Rgb {
  const s = h.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as Rgb;
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as Rgb;
const WHITE: Rgb = [255, 255, 255];

/** The palette for an element, from its ramp. Null for an element with no ramp. */
export function avatarPalette(element: string): AvatarPalette | null {
  const ramp = ELEMENT_RAMPS[element];
  if (!ramp) return null;
  const [shadow, body, light, highlight] = ramp.map(hex) as [Rgb, Rgb, Rgb, Rgb];
  return {
    body: mix(shadow, body, 0.75),
    edge: mix(shadow, body, 0.12),
    band: mix(light, body, 0.2),
    core: mix(highlight, WHITE, 0.6),
    halo: mix(light, highlight, 0.55),
    outer: light,
  };
}

/** A string -> a 32-bit seed (FNV-1a). */
export function seedOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small, fast, and the same sequence on every browser. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const uniform = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r();
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

/** Smooth value noise in 0..1 on a `cells` x `cells` grid, summed over octaves. */
function noiseField(r: () => number, n: number, cells: number, octaves: number): Float32Array {
  const out = new Float32Array(n * n);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const g = cells * (1 << o) + 1;
    const grid = new Float32Array(g * g);
    for (let i = 0; i < grid.length; i++) grid[i] = r();
    for (let y = 0; y < n; y++) {
      const gy = (y / n) * (g - 1);
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < n; x++) {
        const gx = (x / n) * (g - 1);
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const i00 = grid[y0 * g + x0]!, i10 = grid[y0 * g + Math.min(x0 + 1, g - 1)]!;
        const i01 = grid[Math.min(y0 + 1, g - 1) * g + x0]!, i11 = grid[Math.min(y0 + 1, g - 1) * g + Math.min(x0 + 1, g - 1)]!;
        out[y * n + x] += amp * ((i00 * (1 - sx) + i10 * sx) * (1 - sy) + (i01 * (1 - sx) + i11 * sx) * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Background + band, straight into pixels. */
function paintBackground(ctx: CanvasRenderingContext2D, S: number, p: AvatarPalette, r: () => number) {
  const n = Math.max(8, Math.round(S / 2));
  const mott = noiseField(r, n, 3, 4);
  const img = ctx.createImageData(S, S);
  const d = img.data;
  // The band sits where K1 puts the head: centred, a little above the middle.
  const bx = 0.5, by = 0.42, bandR = 0.45, bandA = 0.85;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const rr = Math.min(1, Math.hypot(u - 0.5, v - 0.45) / 0.75) ** 1.4;
      const m = 1 + (mott[Math.min(n - 1, Math.floor(v * n)) * n + Math.min(n - 1, Math.floor(u * n))]! - 0.5) * 0.25;
      const bandT = Math.max(0, 1 - Math.hypot(u - bx, v - by) / bandR);
      const ba = bandT ** 1.5 * bandA;
      const i = (y * S + x) * 4;
      for (let c = 0; c < 3; c++) {
        const base = (p.body[c]! + (p.edge[c]! - p.body[c]!) * rr) * m;
        d[i + c] = Math.max(0, Math.min(255, base * (1 - ba) + p.band[c]! * ba));
      }
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

type Pt = [number, number];
interface Bolt { pts: Pt[]; width: number; bright: number }

/** A jagged line by midpoint displacement; the roughness itself varies along it. */
function jag(r: () => number, a: Pt, b: Pt, rough: number, depth: number): Pt[] {
  if (depth === 0) return [a, b];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 1;
  const k = rough * uniform(r, 0.4, 1.6);
  const off = uniform(r, -k, k) * L;
  const m: Pt = [(a[0] + b[0]) / 2 - (dy / L) * off, (a[1] + b[1]) / 2 + (dx / L) * off];
  return [...jag(r, a, m, rough, depth - 1).slice(0, -1), ...jag(r, m, b, rough, depth - 1)];
}

/** Density "A": a few long bolts from the edges and a net of thin uneven ones. */
function lightning(S: number, r: () => number): Bolt[] {
  const bolts: Bolt[] = [];
  const thin = 0.55;
  // long bolts entering from an edge, each with a few branches
  const mains = 6 + Math.floor(r() * 2); // 6..7
  for (let k = 0; k < mains; k++) {
    const edge = pick(r, ["top", "left", "right", "bottom"] as const);
    const a: Pt = edge === "top" ? [uniform(r, 0, 1) * S, -0.05 * S]
      : edge === "left" ? [-0.05 * S, uniform(r, 0, 0.9) * S]
      : edge === "right" ? [1.05 * S, uniform(r, 0, 0.9) * S]
      : [uniform(r, 0, 1) * S, 1.05 * S];
    const b: Pt = [uniform(r, 0.15, 0.85) * S, uniform(r, 0.1, 0.95) * S];
    const main = jag(r, a, b, uniform(r, 0.15, 0.28), pick(r, [5, 6]));
    bolts.push({ pts: main, width: uniform(r, 0.5, 1.4) * thin, bright: uniform(r, 0.4, 1) });
    for (let j = Math.floor(r() * 4); j > 0; j--) {
      const p = main[2 + Math.floor(r() * (main.length - 4))]!;
      const ang = uniform(r, -Math.PI, Math.PI);
      const len = uniform(r, 0.06, 0.25) * S;
      bolts.push({ pts: jag(r, p, [p[0] + len * Math.cos(ang), p[1] + len * Math.sin(ang)], 0.3, 4), width: uniform(r, 0.25, 0.6) * thin, bright: uniform(r, 0.3, 0.85) });
    }
  }
  // the dense net: most short, a few long; three kinds of break; three brightness bands; 0-5 branches
  const extra = 14 + Math.floor(r() * 5);
  for (let k = 0; k < extra; k++) {
    const a: Pt = [uniform(r, -0.1, 1.1) * S, uniform(r, -0.1, 1.1) * S];
    const ang = uniform(r, -Math.PI, Math.PI);
    const len = S * (r() < 0.6 ? uniform(r, 0.1, 0.35) : uniform(r, 0.4, 1));
    const b: Pt = [a[0] + len * Math.cos(ang), a[1] + len * Math.sin(ang)];
    const rough = pick(r, [uniform(r, 0.08, 0.16), uniform(r, 0.2, 0.35), uniform(r, 0.35, 0.5)]);
    const main = jag(r, a, b, rough, pick(r, [4, 5, 6, 7]));
    const bright = pick(r, [uniform(r, 0.15, 0.4), uniform(r, 0.4, 0.75), uniform(r, 0.75, 1)]);
    bolts.push({ pts: main, width: uniform(r, 0.2, 0.8) * thin, bright });
    for (let j = pick(r, [0, 0, 1, 2, 3, 5]); j > 0; j--) {
      const p = main[1 + Math.floor(r() * (main.length - 2))]!;
      const bang = ang + uniform(r, -1.3, 1.3);
      const bl = len * uniform(r, 0.15, 0.5);
      bolts.push({ pts: jag(r, p, [p[0] + bl * Math.cos(bang), p[1] + bl * Math.sin(bang)], rough * 1.2, pick(r, [3, 4, 5])), width: uniform(r, 0.15, 0.5) * thin, bright: bright * uniform(r, 0.4, 0.9) });
    }
  }
  return bolts;
}

/** Glow by shadowBlur (supported everywhere canvas is), a line tapering along its length. */
function strokeBolts(ctx: CanvasRenderingContext2D, bolts: Bolt[], S: number, p: AvatarPalette) {
  const passes: [Rgb, number, number, number][] = [
    // colour, width (fraction of S), alpha, blur (fraction of S)
    [p.outer, 0.035, 0.28, 0.06],
    [p.halo, 0.016, 0.8, 0.022],
    [p.core, 0.0065, 1, 0.003],
  ];
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [c, w, a, blur] of passes) {
    ctx.shadowBlur = blur * S;
    for (const bolt of bolts) {
      const col = `rgba(${c[0]},${c[1]},${c[2]},${Math.min(1, a * bolt.bright)})`;
      ctx.strokeStyle = col;
      ctx.shadowColor = col;
      const n = bolt.pts.length - 1;
      for (let k = 0; k < n; k++) {
        ctx.lineWidth = Math.max(0.6, w * S * bolt.width * (1 - 0.6 * (k / Math.max(1, n))));
        ctx.beginPath();
        ctx.moveTo(bolt.pts[k]![0], bolt.pts[k]![1]);
        ctx.lineTo(bolt.pts[k + 1]![0], bolt.pts[k + 1]![1]);
        ctx.stroke();
      }
    }
  }
  ctx.shadowBlur = 0;
}

export interface HeroAvatarPaint {
  /** The hero's element; null or an element with no ramp paints no aura. */
  element: string | null;
  /** The hero's OWN id (a variant's, not its base's) — the pattern's seed. */
  seedId: string;
  /** Size in design pixels, and how much larger to paint the canvas. */
  size: number;
  scale?: number;
  /** The head render, drawn over the aura to fill the square. */
  head: ImageLike;
  /**
   * The head's recolour mask - skin in red, the painted step in green - when
   * the head ships one (tools/make_head_avatars.py cuts the pair).
   *
   * WITH IT the head is drawn through `rampFor(seedId)`, the same call the
   * battle makes, so a variant's avatar carries the variant's own colour rather
   * than its base's face under a different backdrop. WITHOUT it nothing about
   * this function changes: that is the path every avatar took before masks
   * existed and `mesna.png` still takes.
   */
  mask?: ImageLike;
  /** When the square sits in a frame_slot: the frame image and its 9-slice inset. */
  frame?: ImageLike;
  inset?: number;
  /**
   * How far down its own ramp the EYES (mask step 2) are pulled, 1 for not at
   * all. Absent is 1, which is the picture every avatar was drawn with before
   * this existed. See rampCanvas.ts for why an iris needs its own stop.
   */
  eyeDark?: number;
  /**
   * How the glasses frames (mask #00B300) are drawn - see rampCanvas.ts's
   * FrameStyle. ABSENT IS THE HERO'S OWN: heroAvatarLook.ts says which frames
   * `seedId` wears, and that is what is drawn. Passing one overrides it - the
   * probe does, to try a style on a hero that has none.
   */
  glasses?: FrameStyle;
  /**
   * The avatar's own look - eyes, hair tips, ombre (rampCanvas.ts, AvatarLook).
   * ABSENT IS THE HERO'S OWN, from heroAvatarLook.ts, exactly as for `glasses`.
   */
  look?: AvatarLook;
}

/**
 * The head, recoloured for this hero, or null to draw it as it is.
 *
 * Null covers the cases that are not an error: no mask shipped, and a BASE
 * hero (`rampFor` answers null for anyone who is neither a variant nor in
 * BASE_RAMPS, and a base keeps its own colour on purpose).
 *
 * A recolour that cannot be drawn - no WebGL, a shader that will not compile -
 * THROWS (2026-10-02). It used to answer null too, and the head was drawn as
 * it is: a variant in its base's colours, saved as if it were right. The
 * painter runs in the bake now (tools/bake_variants), and a bake that cannot
 * draw a variant must stop.
 */
function recolour(o: HeroAvatarPaint, S: number): HTMLCanvasElement | null {
  if (!o.mask) return null;
  const own = avatarLookFor(o.seedId);
  const ramp = rampFor(o.seedId, own.row ?? undefined);
  if (!ramp) return null;
  const out = rampImageToCanvas(o.head, o.mask, ramp, S, o.eyeDark ?? EYE_DARK_OFF,
    o.glasses ?? own.glasses, false, o.look ?? own.look);
  if (!out) throw new Error(`the recolour of ${o.seedId}'s avatar could not be drawn (no WebGL, or the shader failed)`);
  return out;
}

/**
 * Any ramp will do for a frames-only layer - its stops are never read there -
 * so this one recolours nothing: level 0, no floor, no weight.
 */
const NEUTRAL_RAMP: RampData = {
  stops: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], floor: 0, floorBase: 0, winLine: [0, 1],
  element: "", win: [0, 1], level: 0, satLo: 0, satHi: 1, key: "neutral",
};

/**
 * A BASE hero's glasses, as a layer: the frames drawn on their own stops and
 * every other pixel transparent, to lay over the head drawn exactly as it
 * always is. Not the whole head through WebGL - that samples it bilinearly with
 * no mipmaps, unlike the browser's own downscale: on ryass's 176 square it
 * moved 1482 pixels that had no frame on them, the layer moves 21 (the frames'
 * own anti-aliased edges). Null when there are no glasses to draw.
 */
function glassesLayer(o: HeroAvatarPaint, S: number): HTMLCanvasElement | null {
  const glasses = o.glasses ?? avatarLookFor(o.seedId).glasses;
  if (!o.mask || glasses?.kind !== "stops") return null;
  return rampImageToCanvas(o.head, o.mask, NEUTRAL_RAMP, S, EYE_DARK_OFF, glasses, true);
}

/** The whole avatar — aura, band, lightning, head — as one canvas. */
export function paintHeroAvatar(o: HeroAvatarPaint): HTMLCanvasElement {
  const scale = o.scale ?? 1;
  const S = Math.round(o.size * scale);
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  const palette = o.element ? avatarPalette(o.element) : null;
  if (palette) {
    const r = rng(seedOf(o.seedId));
    paintBackground(ctx, S, palette, r);
    strokeBolts(ctx, lightning(S, r), S, palette);
  }
  const recoloured = recolour(o, S);
  ctx.drawImage(recoloured ?? o.head, 0, 0, S, S);
  const glasses = recoloured ? null : glassesLayer(o, S);
  if (glasses) ctx.drawImage(glasses, 0, 0, S, S);
  if (o.frame) cutToFrameInterior(ctx, o.frame, o.inset ?? 0, o.size, o.size, scale);
  return canvas;
}
