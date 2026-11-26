/**
 * A monster's head avatar: the monsters' own background, then the head drawn
 * in its battle colour. For the bake only (tools/bake_variants) - the game
 * reads the files (bakedArt.ts).
 *
 * THE BACKGROUND is a thin crimson smoke: a dark red body darkening to the
 * corners, a soft lighter band where the head sits (as the heroes' aura has,
 * so a dark head does not sink into it), wisps of smoke thicker towards the
 * bottom, and a vignette. No lightning - that is the heroes' - and no element:
 * every monster gets the same crimson, so an enemy square reads as an enemy at
 * a glance next to a team on its elements' auras. Picked out of three rounds of
 * proposals; a placeholder, not a delivered asset. THE BOSS is painted on his own
 * (2026-10-04): a blood-black crimson with a red corona round his head
 * (MONSTER_BACKDROPS.corona, monsterArt.ts's monsterBackdropOf) - the
 * deathknight's until 2026-10-09, the lich's since.
 *
 * THE HEAD goes through heroAvatarAura.ts's paintHeroAvatar with no element
 * (no aura) and a black opaque mask - no skin, every pixel the last step -
 * which is exactly what the battle shader does to a sprite that has no mask.
 * rampFor(id) answers the monster's BASE_RAMPS row, so the head is the colour
 * of the figure on the field. A head that ships a mask (monsterMaskOf) keeps
 * the pixels it marks red in their own colour - the deathknight's blue eyes,
 * the gargoyle's red ones.
 *
 * GLOWING EYES go on last, for a monster with eyes in monsterArt.ts's
 * MONSTER_EYES (monsterEyesOf, read from the seed id as rampFor reads the
 * ramp): the socket darkened, then the glow laid over it (EYE_GLOWS).
 *
 * STABLE PER MONSTER: the smoke is seeded from the monster's id, like a
 * hero's lightning; nothing reads the clock or Math.random.
 */
import { paintHeroAvatar, rng, seedOf } from "./heroAvatarAura";
import { monsterEyesOf, type EyeGlowName, type MonsterEyes } from "./monsterArt";

type Rgb = [number, number, number];
type ImageLike = CanvasImageSource & { width: number; height: number };

const hex = (h: string): Rgb => [0, 2, 4].map((i) => parseInt(h.slice(1 + i, 3 + i), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as Rgb;
/** The boss's ring, centred on the head as the boss head renders place it (the deathknight's helmet, then the lich's crowned skull at the same spot). */
const CORONA_RING = { cx: 0.5, cy: 0.4, r: 0.36, width: 0.07, strength: 0.54 } as const;
const clamp = (x: number) => Math.max(0, Math.min(255, x));
const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** One background: its colours, its smoke, and a corona or none. */
export interface MonsterBackdrop {
  /** The corners, the body, the band and the smoke's mid, its lit wisps (and the corona's colour). */
  deep: Rgb; body: Rgb; mid: Rgb; glow: Rgb;
  /** Where the noise turns to wisp, and how opaque a wisp gets. */
  smoke: { lo: number; hi: number; amount: number };
  /** A soft ring round the head: its centre, radius and width as fractions of the square, and its strength. */
  corona: { cx: number; cy: number; r: number; width: number; strength: number } | null;
  /** How dark the vignette takes the corners. */
  vignette: number;
  /**
   * OPEN BELOW: under the head band the darkening to the corners - the
   * body's gradient and the vignette - eases off, over the next fifth of the
   * square, to no more than 0.3 of the side from the band's centre - where
   * the vignette starts - so the bottom corners keep the red seen above the
   * head (measured on the golem: 45 red in the gaps against 49 at the top
   * edge, 13 before) instead of going to black. For a figure that fills the
   * square to its bottom edge and leaves only slivers of background there,
   * which the dark corners turned into black gaps (the bone golem,
   * 2026-10-09). The smoke is the same. False is every other backdrop,
   * painted exactly as before.
   */
  open: boolean;
}

/**
 * The backgrounds. `smoke` is every monster's - the thin crimson smoke. `corona`
 * is the BOSS's alone (the developer's pick, 2026-10-04, for the deathknight; the lich's since 2026-10-09): a
 * blood-black crimson with a red ring round the head, so the boss square reads
 * apart from the squares of the monsters he leads.
 */
export const MONSTER_BACKDROPS = {
  smoke: {
    deep: hex("#0c0205"), body: hex("#3d0912"), mid: hex("#7c1622"), glow: hex("#ff4528"),
    smoke: { lo: 0.5, hi: 0.8, amount: 0.55 }, corona: null, vignette: 0.75, open: false,
  },
  // the smoke, open below (MonsterBackdrop.open): the bone golem's
  smokeOpen: {
    deep: hex("#0c0205"), body: hex("#3d0912"), mid: hex("#7c1622"), glow: hex("#ff4528"),
    smoke: { lo: 0.5, hi: 0.8, amount: 0.55 }, corona: null, vignette: 0.75, open: true,
  },
  corona: {
    deep: hex("#040001"), body: hex("#1e0307"), mid: hex("#5a0a14"), glow: hex("#ff2a3a"),
    smoke: { lo: 0.5, hi: 0.8, amount: 0.45 }, corona: CORONA_RING, vignette: 0.8, open: false,
  },
} as const satisfies Record<string, MonsterBackdrop>;
export type MonsterBackdropName = keyof typeof MONSTER_BACKDROPS;

/** Value noise 0..1 on an n x n grid of `cells` cells, summed over octaves. */
function noise(r: () => number, n: number, cells: number, octaves: number): Float32Array {
  const out = new Float32Array(n * n);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const g = cells * (1 << o) + 1, grid = new Float32Array(g * g);
    for (let i = 0; i < grid.length; i++) grid[i] = r();
    for (let y = 0; y < n; y++) {
      const gy = (y / n) * (g - 1), y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < n; x++) {
        const gx = (x / n) * (g - 1), x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx);
        const x1 = Math.min(x0 + 1, g - 1), y1 = Math.min(y0 + 1, g - 1);
        out[y * n + x] = out[y * n + x]! + amp * ((grid[y0 * g + x0]! * (1 - sx) + grid[y0 * g + x1]! * sx) * (1 - sy)
          + (grid[y1 * g + x0]! * (1 - sx) + grid[y1 * g + x1]! * sx) * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i]! / total;
  return out;
}

/**
 * MonsterBackdrop.open's distance under the band: the band row's own distance
 * (so the seam at the band is smooth), eased down to at most 0.3 - where the
 * vignette starts - by 0.65 of the way down.
 */
function openDist(u: number, v: number): number {
  const b = Math.abs(u - 0.5);
  return b + (Math.min(b, 0.3) - b) * sstep(0.45, 0.65, v);
}

/** Body, mottling, band - the corona and the smoke over them - straight into pixels. */
function paintBackground(ctx: CanvasRenderingContext2D, S: number, r: () => number, p: MonsterBackdrop) {
  const n = Math.max(8, Math.round(S / 2));
  const at = (f: Float32Array, u: number, v: number) =>
    f[Math.min(n - 1, Math.max(0, (v * n) | 0)) * n + Math.min(n - 1, Math.max(0, (u * n) | 0))]!;
  const mott = noise(r, n, 3, 4);
  const A = noise(r, n, 2, 5), B = noise(r, n, 3, 4), C = noise(r, n, 4, 3);
  const img = ctx.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const dist = p.open && v > 0.45 ? openDist(u, v) : Math.hypot(u - 0.5, v - 0.45);
    const rr = Math.min(1, dist / 0.75) ** 1.3;
    const m = 1 + (at(mott, u, v) - 0.5) * 0.35;
    const band = Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.42) / 0.46) ** 1.6 * 0.7;
    let c = mix(mix(p.body, p.deep, rr), p.mid, band).map((k) => k * m) as Rgb;
    if (p.corona) {
      const o = p.corona;
      const ring = Math.exp(-(((Math.hypot(u - o.cx, (v - o.cy) * 1.1) - o.r) / o.width) ** 2));
      c = mix(c, p.glow, ring * o.strength);
    }
    // the smoke: noise warped by two more fields, thicker towards the bottom
    const k = at(A, u + (at(B, u, v) - 0.5) * 0.35, v + (at(C, u, v) - 0.5) * 0.35);
    const wisp = sstep(p.smoke.lo, p.smoke.hi, k) * (0.55 + 0.8 * v);
    const lit = sstep(p.smoke.lo + 0.2, p.smoke.hi + 0.12, k);
    c = mix(c, mix(p.mid, p.glow, 0.5 + 0.45 * lit), Math.min(0.85, wisp * p.smoke.amount));
    // open below: the vignette per pixel, from the same distance as the body,
    // with the canvas gradient's own stops (0.3 clear, 0.78 at `vignette`)
    if (p.open) c = mix(c, p.deep, p.vignette * Math.max(0, Math.min(1, (dist - 0.3) / 0.48)));
    const i = (y * S + x) * 4;
    d[i] = clamp(c[0]); d[i + 1] = clamp(c[1]); d[i + 2] = clamp(c[2]); d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  if (p.open) return;
  const g = ctx.createRadialGradient(S / 2, S * 0.45, S * 0.3, S / 2, S * 0.45, S * 0.78);
  g.addColorStop(0, `rgba(${p.deep.join(",")},0)`);
  g.addColorStop(1, `rgba(${p.deep.join(",")},${p.vignette})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
}

/** An eye glow: its colour, its hot centre, how strong it is, and the halo round it. */
interface EyeGlow { color: Rgb; core: Rgb; alpha: number; halo: number }

/**
 * The glows, picked by the developer on 2026-10-04: a faint orange ember, and a
 * red. White and ice (a pale frosty blue round a white core) were added on
 * 2026-10-09 for the lich's sockets.
 */
export const EYE_GLOWS: Readonly<Record<EyeGlowName, EyeGlow>> = {
  ember: { color: [255, 110, 25], core: [255, 200, 120], alpha: 0.6, halo: 0.25 },
  red: { color: [255, 36, 18], core: [255, 205, 170], alpha: 1, halo: 0.45 },
  white: { color: [225, 232, 255], core: [255, 255, 255], alpha: 1, halo: 0.4 },
  ice: { color: [110, 200, 255], core: [245, 252, 255], alpha: 1, halo: 0.5 },
};

const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/**
 * The eyes, on a canvas of side S: each socket darkened first - over a head
 * the ramp has made pale, a glow on its own reads as a tint of the head rather
 * than its own colour - then a wide soft halo and the glow itself, both added
 * light. Positions are in the head render's 512 px.
 */
function paintEyes(ctx: CanvasRenderingContext2D, S: number, e: MonsterEyes) {
  const g = EYE_GLOWS[e.glow], k = S / 512;
  ctx.save();
  for (const [x, y, r] of e.eyes) {
    const cx = x * k, cy = y * k, R = r * k;
    const dk = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.2);
    dk.addColorStop(0, "rgba(8,0,4,0.85)"); dk.addColorStop(0.7, "rgba(8,0,4,0.55)"); dk.addColorStop(1, "rgba(8,0,4,0)");
    ctx.fillStyle = dk; ctx.beginPath(); ctx.arc(cx, cy, R * 1.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = "lighter";
  for (const [x, y, r] of e.eyes) {
    const cx = x * k, cy = y * k, R = r * k;
    let gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 2.6);
    gr.addColorStop(0, rgba(g.color, g.halo * g.alpha)); gr.addColorStop(1, rgba(g.color, 0));
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, R * 2.6, 0, Math.PI * 2); ctx.fill();
    gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    gr.addColorStop(0, rgba(g.core, 0.95 * g.alpha)); gr.addColorStop(0.3, rgba(g.color, 0.85 * g.alpha)); gr.addColorStop(1, rgba(g.color, 0));
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/** A mask with no skin and every pixel on the last step: the battle's no-mask path. */
function blackMask(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  return c;
}

export interface MonsterAvatarPaint {
  /** The monster's id: its smoke's seed and its battle ramp. */
  seedId: string;
  /** Size in design pixels, and how much larger to paint the canvas. */
  size: number;
  scale?: number;
  /** The head render (monsterArt.ts's monsterHeadOf). */
  head: ImageLike;
  /**
   * The head's mask, when it ships one (monsterArt.ts's monsterMaskOf): red
   * where the render keeps its own colour - a glow the ramp would burn white
   * (tools/blender/monster_glow_mask.py). Absent is the black mask: all of it
   * recoloured, as the battle does.
   */
  mask?: ImageLike;
  /** Which background (MONSTER_BACKDROPS); absent is every monster's smoke. */
  backdrop?: MonsterBackdropName;
}

/**
 * The whole avatar - smoke, then the head in its battle colour - as one
 * canvas. A plain square: every screen that shows a monster lays its own frame
 * over it (the team select's board, slot-frame.png), so none is cut here.
 */
export function paintMonsterAvatar(o: MonsterAvatarPaint): HTMLCanvasElement {
  const scale = o.scale ?? 1;
  const S = Math.round(o.size * scale);
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  paintBackground(ctx, S, rng(seedOf(o.seedId)), MONSTER_BACKDROPS[o.backdrop ?? "smoke"]);
  const head = paintHeroAvatar({
    element: null, seedId: o.seedId, size: o.size, scale, head: o.head, mask: o.mask ?? blackMask(o.head.width, o.head.height),
  });
  ctx.drawImage(head, 0, 0, S, S);
  const eyes = monsterEyesOf(o.seedId);
  if (eyes) paintEyes(ctx, S, eyes);
  return canvas;
}
