// ===========================================================================
//  elementFx.ts - the element set every fighter shares (2026-10-08, the
//  developer's night list, block A): what a blow of an element leaves on the
//  body it struck, the motes a shot of it drags, the cuts a blade draws, and
//  a beam of it from one point to another.
//
//  PAINTED WHEN THE FILE IS THERE (paintedVfx.ts): `hit_<element>`,
//  `mote_<element>`, `slash_<shape>`. A hit and a mote are in their own
//  colours and drawn as they are; a cut is white and takes the striker's
//  element as a tint - the one painted set made to be tinted. Without a file
//  the caller draws what it drew before (each method says so by its return).
//
//  ALIVE, NEVER A STILL (the developer: "nothing may look like a motionless
//  picture"): a hit grows, turns and fades with its motes flung off it, a cut
//  is drawn along its own stroke, a beam flickers in its element's way.
//
//  AT THE BATTLE'S SPEED, as everything in spellFx.ts: every duration over
//  `pace`, every particle `pace` times faster for a `pace`-times shorter life.
// ===========================================================================
import { paintedArt, type Element8, type PaintedName } from "./paintedVfx";
import { smokeImpact } from "./impactVariety";
import { FX_CUTS } from "./spellFx";
import { STREAM_FILL, STREAM_FILL_ANY } from "./elementShot";

/* eslint-disable @typescript-eslint/no-explicit-any -- Phaser objects, untyped as in spellFx.ts */
type GameObject = any;

/** What this draws on: spellFx.ts's SpellFx (its scene, blend, pace and helpers). */
export interface FxHost {
  scene: any;
  blend: number;
  pace: number;
  _image(key: string, x: number, y: number, depth: number, tint: number, solid?: boolean): GameObject;
  _burst(x: number, y: number, key: string, depth: number, config: Record<string, unknown>, count: number, solid?: boolean): GameObject;
}

/** Where on a fighter: spellFx.ts's Slot. */
export interface FxSlot { x: number; gx: number; footY: number; bodyY: number; bodyH: number; k: number; depth: number }

export type FxSize = "s" | "m" | "l";
/** An after-splash's size, as a share of the struck fighter's body height (the developer: "three sizes"). */
export const HIT_SIZE: Readonly<Record<FxSize, number>> = { s: 0.5, m: 0.8, l: 1.05 };
/** A striker's own painted impact: its files `<prefix>_<element>` and its size, as HIT_SIZE's (spellLooks.ts OWN_HITS). */
export type OwnHit = { prefix: string; size: number };
/** How many motes it flings off, by size. */
export const HIT_MOTES: Readonly<Record<FxSize, number>> = { s: 4, m: 7, l: 11 };
/** A varied impact's main piece against the one picture's size (a cut piece is a part of the burst, so a little bigger). */
export const IMP_SCALE = 1.15;
/** How long a hit lives at 1x: growing over HIT_GROW_MS, fading over the rest. */
export const HIT_MS = 440;
export const HIT_GROW_MS = 130;
/** A mote's size, as a share of the body height. */
export const MOTE_SIZE = 0.12;

/**
 * How an element's motes move: `gravity` in px/s² at k = 1 (negative rises),
 * how much they `spin`, and whether a flung mote keeps its `upright` (a flame
 * licks up whichever way it flies).
 */
export const MOTE_MOTION: Readonly<Record<Element8, { gravity: number; spin: boolean; upright?: boolean }>> = {
  fire: { gravity: -320, spin: false, upright: true },
  water: { gravity: 900, spin: false },
  ice: { gravity: 520, spin: true },
  wind: { gravity: -60, spin: true },
  earth: { gravity: 1100, spin: true },
  lightning: { gravity: 0, spin: true },
  light: { gravity: -140, spin: true },
  dark: { gravity: -90, spin: true },
};

/** Each element's beam: its colour, a near-white core, and how it moves. */
export type BeamStyle = "zigzag" | "burning" | "flowing" | "sharp" | "wavy" | "rocky" | "radiant" | "shadow";
export const BEAM: Readonly<Record<Element8, { style: BeamStyle; tint: number; core: number }>> = {
  lightning: { style: "zigzag", tint: 0xa868ff, core: 0xf2e8ff },
  fire: { style: "burning", tint: 0xff6a1c, core: 0xfff1b0 },
  water: { style: "flowing", tint: 0x2fa8ff, core: 0xd8f4ff },
  ice: { style: "sharp", tint: 0x8fe6ff, core: 0xffffff },
  wind: { style: "wavy", tint: 0x7cf2c8, core: 0xeafff6 },
  earth: { style: "rocky", tint: 0xd89a3a, core: 0xfff0c8 },
  light: { style: "radiant", tint: 0xffe48a, core: 0xffffff },
  dark: { style: "shadow", tint: 0x8a3cff, core: 0xd8b8ff },
};

const isEl = (e: string | null | undefined): e is Element8 => !!e && e in MOTE_MOTION;

/** How long a cut takes to run from its start to its end, at 1x (round 5: "you see it start on one side and run to the other"). */
export const CUT_DRAW_MS = 190;
/**
 * ...and never shorter than this, at any speed (2026-10-08, round 5 check, the developer: "if it is under ~120 ms,
 * give the cut a minimum so that the gradual drawing is seen at 3x too"): paced, 190 ms is 95 ms at 2x and 63 at 3x.
 */
export const CUT_DRAW_MIN_MS = 120;
/** How long a cut runs at `pace` (1x/2x/3x): CUT_DRAW_MS paced, held to CUT_DRAW_MIN_MS. */
export const cutDrawMs = (pace: number) => Math.max(CUT_DRAW_MIN_MS, CUT_DRAW_MS / Math.max(1, pace || 1));
/** How many points the one picture of an element's band is bent through along a cut, so it follows the stroke's curve. */
export const CUT_BAND_POINTS = 32;
/** How opaque a cut's band is at its fullest. */
export const BAND_ALPHA = 0.95;
/** An element whose band along a cut is wider and lit (added to what is under it): round 7, the developer of
 *  lightning's Mohan 1-2: "the bolts a little more pronounced". */
export const BAND_BOOST: Readonly<Record<string, { width: number; lit: boolean }>> = { lightning: { width: 1.35, lit: true } };
/** How wide an element's band lies across a cut, as a share of the struck body's height: a sword's or an axe's, a knife's. */
export const CUT_BAND_WIDTH = { l: 0.85, s: 0.6 };
/**
 * WHAT IS DRAWN ROUND A CUT, not the cut (2026-10-12, the developer: "the impact of the slashes - Memfis and
 * everyone with cuts - is too wide and spills over: make the area of the effect round the wound smaller, keep the
 * cuts themselves"): `band` scales the element's band laid along the stroke (CUT_BAND_WIDTH), `spread` how far
 * either side of the stroke its bits are shed, `bitsPx` their size and `bitsSpeed` how fast they fly off. All 1,
 * 22 and 60 until then. The stroke, its white edge and its tip are not touched.
 */
export const CUT_AROUND: { band: number; spread: number; bitsPx: number; bitsSpeed: number } = { band: 0.4, spread: 0.4, bitsPx: 10, bitsSpeed: 20 };
/** How a stroke runs: easing in and out, so its start and its end are seen. */
export const CUT_EASE = "Sine.InOut";
/**
 * WHERE A CUT'S STROKE RUNS in its file, as fractions of its width and height:
 * spellFx.ts draws each blade along a quadratic curve - slash_diag from (0.1,
 * 0.1) bowing through (0.78, 0.22) to (0.9, 0.9), slash_flat from (0.04, 0.62)
 * through (0.5, 0.22) to (0.96, 0.62). `from`/`to`: the share of the file's
 * width where the stroke starts and ends.
 */
export const CUT_PATH = {
  diag: { p0: [0.1, 0.1], p1: [0.78, 0.22], p2: [0.9, 0.9], from: 0.1, to: 0.9 },
  flat: { p0: [0.04, 0.62], p1: [0.5, 0.22], p2: [0.96, 0.62], from: 0.04, to: 0.96 },
} as const;
/** The point of a cut's stroke at `u` of its file's width (its curve runs on in x), in file fractions. */
export function cutPathAt(shape: "diag" | "flat", u: number): [number, number] {
  const c = CUT_PATH[shape];
  const bx = (t: number) => (1 - t) ** 2 * c.p0[0] + 2 * (1 - t) * t * c.p1[0] + t * t * c.p2[0];
  const by = (t: number) => (1 - t) ** 2 * c.p0[1] + 2 * (1 - t) * t * c.p1[1] + t * t * c.p2[1];
  const x = Math.min(c.to, Math.max(c.from, u));
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (bx(m) < x) lo = m; else hi = m; }
  return [bx((lo + hi) / 2), by((lo + hi) / 2)];
}

/**
 * AN ELEMENT'S OWN BITS (2026-10-08, round 5, the developer: "you need not use
 * one image of an element for everything - for trails, rays, impacts and
 * along cuts use other pieces"): the small drawn shapes (spellFx.ts
 * ensureFxTextures) each element is made of, its colours, and how they move -
 * a flame licks up, a drop falls, a shard turns, a gust curls, a pebble drops
 * solid, a spark flickers, light twinkles, dark smokes. What a wall, a trail
 * or a cut's edge sheds when it is not the painted mote.
 * Water's (round 6, the developer: "at Mohan's water cut single big drops
 * stick out and it looks bad"): a fine spray of soft, light motes drifting
 * down, not drops.
 */
export const ELEMENT_BITS: Readonly<Record<Element8, { key: string; tints: number[]; gravity: number; spin: boolean; solid?: boolean; size: number }>> = {
  fire: { key: "fx_flame", tints: [0xfff1b0, 0xff8a2a, 0xff5a1c], gravity: -260, spin: false, size: 1.2 },
  water: { key: "fx_soft", tints: [0xffffff, 0xcdeeff, 0x8fd8ff], gravity: 220, spin: false, size: 0.7 },
  ice: { key: "fx_shard", tints: [0xffffff, 0xc8f4ff, 0x8fe6ff], gravity: 260, spin: true, size: 1.6 },
  wind: { key: "fx_crescent", tints: [0xffffff, 0xd8fff0, 0x9ff5d2], gravity: -40, spin: true, size: 0.45 },
  earth: { key: "fx_ball", tints: [0x8a6a42, 0xa8824e, 0x6e5434], gravity: 900, spin: true, solid: true, size: 0.32 },
  lightning: { key: "fx_streak", tints: [0xffffff, 0xd8c0ff, 0xa868ff], gravity: 0, spin: true, size: 0.3 },
  light: { key: "fx_star", tints: [0xffffff, 0xfff4c0, 0xffe48a], gravity: -120, spin: true, size: 0.9 },
  dark: { key: "fx_soft", tints: [0x2a1040, 0x4a1c78, 0x8a3cff], gravity: -80, spin: false, size: 1.8 },
};
/** The bits of `element`, an unknown element's as light's. */
export const bitsOf = (element: string | null | undefined) => ELEMENT_BITS[isEl(element) ? element : "light"];
/**
 * An element's bits are PAINTED (round 7, the developer: "the elements' effects use the generated painted
 * pictures, not shapes drawn in code; no cheap emoji-like shapes - drawn flamelets, stars"): each a formless puff
 * of its element, `puff_<element>` (paintedVfx.ts), in its own colours, turning at random. ELEMENT_BITS' drawn
 * shape stays only for a missing file. PUFF_SIZE: how much bigger than a drawn bit a puff is drawn - its picture
 * keeps a soft empty margin round it.
 */
export const PUFF_SIZE = 2.2;
/** An element whose puffs are drawn smaller still: earth's dust clouds are dense, at full size they hide the cut. */
export const PUFF_SCALE: Readonly<Record<string, number>> = { earth: 0.6 };

/** A beam's width by its style (relative), and how many px of element one unit is when it is painted (round 9). */
export const BEAM_WIDTH = { zigzag: 1.0, burning: 2.4, flowing: 2.2, sharp: 1.3, wavy: 1.4, rocky: 1.8, radiant: 3.2, shadow: 2.4 } as const;
export const BEAM_PX = 12;
/**
 * A shot's wake (ElementFx.wake, 2026-10-11): a puff every `spacing` of its width along the way, `wander` of
 * its width either side, born `birth` of its width, swelling `swell` times as it thins out over `life` ms
 * (1x); every other one a wisp `wispLong` long and `wispThin` thin, added on at `wispAlpha`.
 */
export const WAKE = { spacing: 0.32, wander: 0.55, birth: [0.55, 1.05], swell: 1.9, life: 520, alpha: 0.78, wispLong: 1.9, wispThin: 0.32, wispAlpha: 0.7 } as const;
/**
 * AN ARROW'S WAKE (2026-10-12, the developer: "the line behind the arrows is one colour - colour it by the
 * element"): `width` its breadth in arrow lengths - 0.34 drew it ~8 px across, a pale thread, against the
 * cannonball's ~29 px - and `wispsAdd` whether its wisps are added on: added over the dark map an ice or a
 * lightning wisp went near white, so the wake read as one pale colour whatever the element. `motes`: the
 * element's painted motes shed along it too (a preview variant). Read when a shot is loosed.
 */
export const ARROW_WAKE: { width: number; wispsAdd: boolean; motes: boolean } = { width: 0.7, wispsAdd: false, motes: false };
/** The streak texture the beams are drawn from (spellFx.ts ensureFxTextures: 96 px long, pointing +x). */
const STREAK = "fx_streak", STREAK_PX = 96;

export class ElementFx {
  host: FxHost;
  constructor(host: FxHost) { this.host = host; }
  get scene() { return this.host.scene; }
  get pace() { return Math.max(1, this.host.pace || 1); }

  /**
   * AN ELEMENT'S AFTER-SPLASH off a struck body: the painted `hit_<element>`
   * growing out of the blow, turning a little away from the side it came from
   * and fading, with its motes flung off it. `size` s / m / l, `power` scales
   * it within its size (a crit's 1.3). Returns false when there is no painted
   * hit for the element - the caller draws its own then.
   */
  hit(slot: FxSlot, element: string | null | undefined, size: FxSize, fromLeft = true, power = 1, own: OwnHit | null = null): boolean {
    if (!isEl(element)) return false;
    // a striker's own impact (round 8, OWN_HITS) when it is painted for this element, else the element's
    const mine = own ? paintedArt(this.scene, `${own.prefix}_${element}` as PaintedName) : null;
    const art = mine ?? paintedArt(this.scene, `hit_${element}` as PaintedName);
    const p = this.pace, dir = fromLeft ? 1 : -1;
    const x = slot.x + dir * slot.bodyH * 0.06, y = slot.bodyY;
    // NEVER THE SAME TWICE (2026-10-11, the developer: "the monsters' varied impact - formless, from crops, not always the
    // same pattern - for the heroes"): the element's strip of cut pieces (imp_<element>), a different piece each hit,
    // turned and mirrored, with smaller ones round it (impactVariety.ts). A striker's own painted impact (Hanca's) and
    // an element without its strip keep the one picture.
    if (!mine && smokeImpact(this.scene, `imp_${element}` as PaintedName, x, y, slot.depth + 7,
      slot.bodyH * HIT_SIZE[size] * Math.min(1.4, 0.8 + 0.2 * power) * IMP_SCALE, { pace: p, life: HIT_MS, satellites: 2, rise: 0.06 })) {
      this.motes(x, y, element, Math.round(HIT_MOTES[size] * Math.min(1.4, power)), slot, dir);
      return true;
    }
    if (!art) return false;
    const px = slot.bodyH * (mine ? own!.size : HIT_SIZE[size]) * Math.min(1.4, 0.8 + 0.2 * power);
    const s1 = px / Math.max(art.frameW, art.frameH);
    const img = this.scene.add.image(x, y, art.key);
    img.setDepth(slot.depth + 7);
    img.setScale(s1 * 0.35);
    const r0 = (Math.random() - 0.5) * 0.6;
    img.setRotation(r0);
    this.scene.tweens.add({ targets: img, scale: s1, duration: HIT_GROW_MS / p, ease: "Quad.Out" });
    this.scene.tweens.add({ targets: img, rotation: r0 + dir * 0.35, duration: HIT_MS / p, ease: "Sine.Out" });
    this.scene.tweens.add({
      targets: img, alpha: { from: 1, to: 0 }, delay: (HIT_GROW_MS * 0.8) / p, duration: (HIT_MS - HIT_GROW_MS * 0.8) / p, ease: "Quad.In",
      onComplete: () => img.destroy(),
    });
    this.motes(x, y, element, Math.round(HIT_MOTES[size] * Math.min(1.4, power)), slot, dir);
    return true;
  }

  /** `n` painted motes of `element` flung off (x, y), away from the blow (`dir`). Nothing without the file. */
  motes(x: number, y: number, element: Element8, n: number, slot: FxSlot, dir = 1): boolean {
    const art = paintedArt(this.scene, `mote_${element}` as PaintedName);
    if (!art || n <= 0) return false;
    const k = slot.k, m = MOTE_MOTION[element];
    const sc = (slot.bodyH * MOTE_SIZE) / Math.max(art.frameW, art.frameH);
    this.host._burst(x, y, art.key, slot.depth + 8, {
      lifespan: { min: 300, max: 540 },
      speedX: dir > 0 ? { min: -80 * k, max: 300 * k } : { min: -300 * k, max: 80 * k },
      speedY: { min: -280 * k, max: 60 * k },
      gravityY: m.gravity * k,
      scale: { start: sc, end: sc * 0.35 },
      alpha: { start: 1, end: 0 },
      ...(m.upright ? {} : { rotate: { min: 0, max: 360 } }),
    }, n, true);
    return true;
  }

  /**
   * THE TRAIL A SHOT DRAGS (the developer: "a trail of the element behind a
   * projectile"): painted motes of `element` shed behind `follow` as it flies.
   * The caller stops it on arrival and destroys it once its last mote is gone
   * (trailEnd). Null without the file: the caller keeps its own trail.
   */
  trail(follow: GameObject, element: string | null | undefined, k: number, depth: number, size: FxSize = "m"): GameObject | null {
    if (!isEl(element)) return null;
    const art = paintedArt(this.scene, `mote_${element}` as PaintedName);
    if (!art) return null;
    const p = this.pace, m = MOTE_MOTION[element];
    const px = { s: 18, m: 26, l: 38 }[size] * k;
    const sc = px / Math.max(art.frameW, art.frameH);
    const em = this.scene.add.particles(0, 0, art.key, {
      lifespan: { min: 260 / p, max: 420 / p },
      frequency: 20 / p,
      speed: { min: 6 * p, max: 30 * p },
      gravityY: m.gravity * 0.35 * k * p * p,
      scale: { start: sc, end: 0 },
      alpha: { start: 0.95, end: 0 },
      ...(m.upright ? {} : { rotate: { min: 0, max: 360 } }),
    }).setDepth(depth);
    em.startFollow(follow);
    return em;
  }

  /**
   * AN ELEMENT'S BITS SHED FROM A SHAPE (ELEMENT_BITS): a running emitter at
   * (x, y) throwing `element`'s drawn bits from wherever `source` picks
   * (getRandomPoint, relative to x, y) - along a line, up a wall - moving in
   * the element's way, `rate` a second at 1x, each about `px` across at k = 1.
   * The caller moves it (setPosition), stops it and lets its last bits die.
   */
  shed(x: number, y: number, element: string | null | undefined, source: { getRandomPoint: (p: { x: number; y: number }) => { x: number; y: number } } | null,
    opts: { k: number; depth: number; rate: number; px?: number; life?: number; speed?: number; drift?: { x: number; y: number } }): GameObject {
    const p = this.pace, b = bitsOf(element), k = opts.k, life = opts.life ?? 420, sp = (opts.speed ?? 60) * k * p;
    const puff = paintedArt(this.scene, `puff_${isEl(element) ? element : "light"}` as PaintedName);
    const sc = puff ? ((opts.px ?? 14) * PUFF_SIZE * (PUFF_SCALE[element ?? ""] ?? 1) * k) / puff.frameW : ((opts.px ?? 14) / 16) * b.size * k;
    const em = this.scene.add.particles(x, y, puff ? puff.key : b.key, {
      ...(source ? { emitZone: { type: "random", source, quantity: 1 } } : {}),
      lifespan: { min: (life * 0.6) / p, max: life / p },
      frequency: 1000 / Math.max(1, opts.rate) / p,
      speedX: { min: -sp + (opts.drift?.x ?? 0) * k * p, max: sp + (opts.drift?.x ?? 0) * k * p },
      speedY: { min: -sp + (opts.drift?.y ?? 0) * k * p, max: sp + (opts.drift?.y ?? 0) * k * p },
      gravityY: b.gravity * k * p * p,
      scale: { start: sc, end: sc * 0.25 },
      alpha: { start: 1, end: 0 },
      ...(puff ? { rotate: { min: 0, max: 360 } } : { tint: b.tints, ...(b.spin ? { rotate: { min: 0, max: 360 } } : {}), ...(b.solid ? {} : { blendMode: this.host.blend }) }),
    }).setDepth(opts.depth);
    return em;
  }

  /**
   * A SHOT'S STREAK OF ITS ELEMENT (2026-10-08, round 5, the developer: "a trail
   * behind a projectile by its element - Lena's light shot: a line of light,
   * rays or glitter behind it; go through every projectile and every
   * element"): the element's painted wake (`trail_<element>`, round 6), else its
   * band (`band_<element>`), else a streak of
   * its beam colour, BEAM) stretched out behind the shot as far as it has
   * flown, up to `len`, `width` across, and the element's bits (ELEMENT_BITS)
   * shed off it. The caller moves it with its shot (`move`, every update: the
   * head and the way it flies) and ends it on arrival (`end`): the streak
   * shrinks into the target and its last bits die.
   */
  streak(x: number, y: number, element: string | null | undefined, opts: { k: number; depth: number; len: number; width: number; rate?: number }): { objs: GameObject[]; move: (x: number, y: number, angle: number) => void; end: () => void } {
    const p = this.pace, el = isEl(element) ? element : "light";
    const band = paintedArt(this.scene, `trail_${el}` as PaintedName) ?? paintedArt(this.scene, `band_${el}` as PaintedName);
    const line = band ? this.scene.add.image(x, y, band.key) : this.host._image(STREAK, x, y, opts.depth, BEAM[el].tint);
    line.setDepth(opts.depth);
    line.setOrigin(1, 0.5);
    const fw = band ? band.frameW : STREAK_PX, fh = band ? band.frameH : STREAK_PX / 8;
    const sy = opts.width / fh;
    line.setScale(0.001, sy);
    const bits = this.shed(x, y, el, null, { k: opts.k, depth: opts.depth + 1, rate: opts.rate ?? 70, px: 12, life: 380, speed: 40 });
    let x0 = x, y0 = y, ended = false;
    const move = (nx: number, ny: number, angle: number) => {
      if (ended) return;
      const flown = Math.hypot(nx - x0, ny - y0);
      line.setPosition(nx, ny);
      line.setRotation(angle);
      line.setScale(Math.max(0.001, Math.min(opts.len, flown)) / fw, sy);
      bits.setPosition(nx - Math.cos(angle) * Math.min(opts.len, flown) * 0.3, ny - Math.sin(angle) * Math.min(opts.len, flown) * 0.3);
    };
    const end = () => {
      if (ended) return;
      ended = true;
      bits.stop();
      this.scene.time.delayedCall(420 / p, () => bits.destroy());
      this.scene.tweens.add({ targets: line, scaleX: 0.001, alpha: 0, duration: 140 / p, ease: "Quad.In", onComplete: () => line.destroy() });
    };
    void x0; void y0;
    return { objs: [line], move, end };
  }

  /**
   * A SHOT'S WAKE (2026-10-11, the developer: "behind the arrows and shots of Longbo, Flena and Hanca a formless,
   * irregular trail of the element - smoke, a line"): no picture stretched behind the shot - its element's
   * painted puff (`puff_<element>`) left on the air every few px of its flight, each at its own size, turn
   * and small offset either side of the way, swelling, drifting the element's way (fire up, water down) and
   * thinning out where it was left; between them thin wisps of the same puff drawn long along the flight and
   * added on, glowing - a broken, wavering line through the smoke. So no two wakes are alike, and none is a
   * shape. `width` is the smoke's breadth at birth; `life` how long a puff lasts at 1x. Falls back to the
   * streak (above) without the puff's file. The caller moves it with the shot and ends it on arrival.
   */
  wake(x: number, y: number, element: string | null | undefined, opts: { k: number; depth: number; width: number; life?: number; dense?: number; wispsAdd?: boolean }): { objs: GameObject[]; move: (x: number, y: number, angle: number) => void; end: () => void } {
    const el = isEl(element) ? element : "light";
    const puff = paintedArt(this.scene, `puff_${el}` as PaintedName);
    if (!puff) return this.streak(x, y, element, { k: opts.k, depth: opts.depth, len: opts.width * 5, width: opts.width });
    const p = this.pace, m = MOTE_MOTION[el], life = (opts.life ?? WAKE.life) / p;
    const step = Math.max(2, opts.width * WAKE.spacing / (opts.dense ?? 1));
    const base = (opts.width * (PUFF_SCALE[el] ?? 1)) / puff.frameW;
    let lx = x, ly = y, n = 0, ended = false;
    const leave = (px: number, py: number, angle: number) => {
      const nx = -Math.sin(angle), ny = Math.cos(angle);
      const off = (Math.random() - 0.5) * opts.width * WAKE.wander;
      const wisp = n++ % 2 === 1;
      const img = this.scene.add.image(px + nx * off, py + ny * off, puff.key).setDepth(opts.depth + (wisp ? 1 : 0));
      const s0 = base * (WAKE.birth[0] + Math.random() * (WAKE.birth[1] - WAKE.birth[0]));
      if (wisp) {
        // a wisp: the puff drawn long along the flight and thin across it, added on - the wavering line
        // (an arrow's keeps its colour instead: ARROW_WAKE.wispsAdd)
        if (opts.wispsAdd !== false) img.setBlendMode(this.host.blend);
        img.setRotation(angle + (Math.random() - 0.5) * 0.5);
        img.setScale(s0 * WAKE.wispLong, s0 * WAKE.wispThin);
        img.setAlpha(WAKE.wispAlpha);
      } else {
        img.setRotation(Math.random() * Math.PI * 2);
        img.setScale(s0);
        img.setAlpha(WAKE.alpha);
      }
      const drift = (m.gravity * 0.12 * opts.k) * (life / 1000);
      this.scene.tweens.add({
        targets: img,
        scaleX: img.scaleX * WAKE.swell, scaleY: img.scaleY * (wisp ? 1.2 : WAKE.swell),
        x: img.x + nx * off * 0.6 + (Math.random() - 0.5) * opts.width * 0.4,
        y: img.y + ny * off * 0.6 + drift,
        rotation: img.rotation + (Math.random() - 0.5) * (wisp ? 0.3 : 1.4),
        alpha: 0,
        duration: life * (0.7 + Math.random() * 0.5), ease: "Sine.Out",
        onComplete: () => img.destroy(),
      });
    };
    const move = (nx: number, ny: number, angle: number) => {
      if (ended) return;
      const d = Math.hypot(nx - lx, ny - ly);
      // one puff every `step` px of the way, however far the shot moved this frame
      for (let t = step; t <= d; t += step) leave(lx + ((nx - lx) * t) / d, ly + ((ny - ly) * t) / d, angle);
      if (d >= step) { const used = Math.floor(d / step) * step; lx += ((nx - lx) * used) / d; ly += ((ny - ly) * used) / d; }
    };
    const end = () => { ended = true; };
    return { objs: [], move, end };
  }

  /** Stop a trail and destroy it once its last mote has died. */
  trailEnd(em: GameObject | null) {
    if (!em) return;
    em.stop();
    this.scene.time.delayedCall(440 / this.pace, () => em.destroy());
  }

  /**
   * A CUT (the developer: "cuts as images - a slanting cut, a level cut, a
   * cross, in two sizes, coloured by the element"): `shape` drawn over the
   * body along its own stroke, tinted by `tint` and added onto the scene, a
   * thinner white copy over it for the edge, then fading. A cross is its two
   * slanting strokes, the second after the first.
   *
   * DRAWN AS IT IS CUT (2026-10-08, round 5, the developer: "the wound is drawn
   * gradually in the direction of the cut - briefly you see it start on one
   * side and run to the other - not the whole line at once"): its crop opens
   * from where the stroke starts over CUT_DRAW_MS (never under CUT_DRAW_MIN_MS at 2x/3x), a bright tip running ahead
   * along the stroke (CUT_PATH).
   *
   * ITS ELEMENT ALONG IT, ON BOTH SIDES (round 5: "the element's effect along
   * the wound on both sides of the line, not the whole picture of the effect"):
   * with `element`, the element's painted band (`band_<element>`) laid along
   * the stroke in pieces that follow its curve, opening with the tip, and the
   * element's bits shed off both sides of what is cut so far (ELEMENT_BITS).
   *
   * The files are drawn one way: slash_diag from the top left to the bottom
   * right, slash_flat from the left to the right. `mirror` turns it into the
   * stroke the other way (a negative x scale, never flipX: a crop of a flipX
   * sprite lands on the wrong side - memory, Phaser crop + flipX), `angle`
   * turns it on screen (degrees; a level cut stood up for a cut from the top
   * down). `size` "s" (a knife) or "l" (an axe, a sword) of the body height.
   * Returns false without the file.
   */
  cut(slot: FxSlot, shape: "diag" | "flat" | "cross", tint: number, opts: { mirror?: boolean; angle?: number; size?: "s" | "l"; crit?: boolean; delay?: number; over?: number; element?: string | null; power?: number } = {}): boolean {
    if (shape === "cross") {
      // the two slants, one after the other: top left down, then top right down
      const a = this.cut(slot, "diag", tint, { ...opts, mirror: false });
      // the second when the first is 60 % drawn, at its own drawing time (opts.delay is 1x: paced below)
      this.cut(slot, "diag", tint, { ...opts, mirror: true, delay: (opts.delay ?? 0) + cutDrawMs(this.pace) * 0.6 * this.pace });
      return a;
    }
    // painted when the file is there, else the cut drawn in spellFx.ts (FX_CUTS)
    const drawn = `fx_slash_${shape}`;
    const art = paintedArt(this.scene, `slash_${shape}` as PaintedName)
      ?? (this.scene.textures.exists(drawn) && FX_CUTS[drawn] ? { key: drawn, frameW: FX_CUTS[drawn]![0], frameH: FX_CUTS[drawn]![1] } : null);
    if (!art) return false;
    const p = this.pace;
    const big = opts.size !== "s", c = opts.crit ? 1.2 : 1;
    const px = slot.bodyH * (shape === "flat" ? (big ? 1.5 : 1.1) : (big ? 1.25 : 0.9)) * c;
    const sc = px / art.frameW;
    const sx = opts.mirror ? -sc : sc;
    const rot = ((opts.angle ?? 0) * Math.PI) / 180;
    const depth = Math.max(slot.depth, opts.over ?? 0) + 6;
    const layers = [
      { t: tint, a: 1, mul: 1 },
      { t: 0xffffff, a: 0.85, mul: 0.8 },
    ].map(({ t, a, mul }) => {
      // over the striker too (`over`, its depth): a blade's striker stands before its target and hid the cut
      const o = this.host._image(art.key, slot.x, slot.bodyY, depth + (mul < 1 ? 1 : 0), t);
      o.setScale(sx * mul, sc * mul);
      o.setRotation(rot);
      o.setAlpha(a);
      o.setCrop(0, 0, 1, art.frameH);
      return o;
    });
    // where the stroke is at `u` of its file's width (CUT_PATH), on screen
    const path = CUT_PATH[shape];
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const at = (u: number) => {
      const [fx, fy] = cutPathAt(shape, u);
      const lx = (fx - 0.5) * art.frameW * sx, ly = (fy - 0.5) * art.frameH * sc;
      return { x: slot.x + lx * cs - ly * sn, y: slot.bodyY + lx * sn + ly * cs };
    };
    const uOf = (v: number) => path.from + (path.to - path.from) * v;
    const delay = opts.delay ?? 0;
    // the blade opens along its stroke as the tip runs (trace: the tip, its element along it)
    this.scene.tweens.addCounter({
      from: 0, to: 1, delay: delay / p, duration: cutDrawMs(p), ease: CUT_EASE,
      onUpdate: (tw: GameObject) => {
        for (const o of layers) o.setCrop(0, 0, Math.max(1, art.frameW * Math.min(1, uOf(tw.getValue()) + 0.04)), art.frameH);
      },
      onComplete: () => {
        for (const o of layers) o.setCrop(0, 0, art.frameW, art.frameH);
        this.scene.tweens.add({
          targets: layers, alpha: 0, delay: 70 / p, duration: 280 / p, ease: "Quad.In",
          onComplete: () => layers.forEach((o: GameObject) => o.destroy()),
        });
      },
    });
    // `power`: how strong its element along it is (a blade's after-splash, spellLooks.ts AFTER_SPLASH / BLADE_CUTS
    // splash - Dagerna 1's smaller, 3's bigger): the band's width against a blade's 0.7
    const strength = Math.min(1.5, Math.max(0.5, (opts.power ?? 0.7) / 0.7));
    this.trace((v) => at(uOf(v)), opts.element ?? null, { k: slot.k * c, depth, width: slot.bodyH * (big ? CUT_BAND_WIDTH.l : CUT_BAND_WIDTH.s) * c * strength, tip: slot.bodyH * 0.22 * c, delay });
    return true;
  }

  /**
   * A STROKE BEING DRAWN, AND ITS ELEMENT ALONG IT (round 5): over CUT_DRAW_MS
   * (1x, after `delay`), a bright tip runs along `at` (0 -> 1, on screen); the
   * element's painted band (`band_<element>`) is laid along what it has drawn
   * - ONE picture bent along the curve (a Rope of CUT_BAND_POINTS points; round
   * 7, the developer: "the cut is badly cut out, a rectangle shows" - round 5
   * laid it in six rectangular slices, and on the opaque earth and dark bands
   * every slice's straight edge showed), shown up to the tip - `width` across, and its
   * bits (ELEMENT_BITS) shed off both sides of it; then all of it fades. With
   * no element, the tip alone. A cut (above) and Mohan's half circle
   * (spellVfx.js slashAt) both run through here.
   */
  trace(at: (v: number) => { x: number; y: number }, element: string | null, opts: { k: number; depth: number; width: number; tip: number; delay?: number }) {
    const p = this.pace, N = CUT_BAND_POINTS, depth = opts.depth;
    const o0 = at(0);
    const tip = this.host._image("fx_glow", o0.x, o0.y, depth + 2, 0xffffff);
    tip.setScale(opts.tip / 128);
    tip.setAlpha(0);
    const band = element ? paintedArt(this.scene, `band_${element}` as PaintedName) : null;
    // the rope's own scale makes it `width` across; its points, in its own space, are the stroke's divided by it
    const boost = (element && BAND_BOOST[element]) || { width: 1, lit: false };
    const sc = band ? (opts.width * CUT_AROUND.band * boost.width) / band.frameH : 1;
    const rope = band ? this.scene.add.rope(o0.x, o0.y, band.key, undefined,
      Array.from({ length: N }, (_, i) => { const q = at(i / (N - 1)); return { x: (q.x - o0.x) / sc, y: (q.y - o0.y) / sc }; }), true) : null;
    rope?.setScale(sc).setDepth(depth - 1);
    if (boost.lit) rope?.setBlendMode(this.host.blend);
    // shown up to the tip `v`, the last stretch fading in, all of it times `f`
    const show = (v: number, f: number) => rope?.setAlphas(Array.from({ length: N }, (_, i) => BAND_ALPHA * f * Math.min(1, Math.max(0, (v * (N - 1) - i) + 1))));
    show(0, 1);
    let reach = 0;
    const along = { getRandomPoint: (pt: { x: number; y: number }) => {
      const v = Math.random() * reach, q = at(v), q2 = at(Math.min(1, v + 0.03));
      const ang = Math.atan2(q2.y - q.y, q2.x - q.x), side = (Math.random() - 0.5) * opts.width * CUT_AROUND.spread;
      pt.x = q.x - o0.x - Math.sin(ang) * side;
      pt.y = q.y - o0.y + Math.cos(ang) * side;
      return pt;
    } };
    const bits = element ? this.shed(o0.x, o0.y, element, along, { k: opts.k, depth: depth + 1, rate: 140, px: CUT_AROUND.bitsPx, life: 420, speed: CUT_AROUND.bitsSpeed }) : null;
    bits?.stop();
    this.scene.tweens.addCounter({
      from: 0, to: 1, delay: (opts.delay ?? 0) / p, duration: cutDrawMs(p), ease: CUT_EASE,
      onStart: () => { bits?.start(); tip.setAlpha(1); },
      onUpdate: (tw: GameObject) => {
        const v = tw.getValue();
        reach = v;
        const q = at(v);
        tip.setPosition(q.x, q.y);
        show(v, 1);
      },
      onComplete: () => {
        bits?.stop();
        if (bits) this.scene.time.delayedCall(400 / p, () => bits.destroy());
        this.scene.tweens.add({ targets: tip, alpha: 0, duration: 140 / p, onComplete: () => tip.destroy() });
        if (rope) this.scene.tweens.addCounter({
          from: 1, to: 0, delay: 70 / p, duration: 280 / p, ease: "Quad.In",
          onUpdate: (tw: GameObject) => show(1, tw.getValue()),
          onComplete: () => rope.destroy(),
        });
      },
    });
  }

  /**
   * A BEAM OF AN ELEMENT from `from` to `to` (the developer: "rays and lines by
   * element: lightning jagged and violet, fire a burning line, water flowing,
   * ice sharp..."): it grows from `from` over `growMs`, holds `holdMs` and
   * fades over `fadeMs` (all 1x, paced here), in its element's own way
   * (BEAM). `thick` is its width at k = 1. Returns a handle that ends it
   * early. Drawn from spellFx's own shapes - no file needed.
   */
  beam(from: { x: number; y: number }, to: { x: number; y: number }, element: string | null | undefined, opts: {
    k: number; depth: number; growMs: number; holdMs: number; fadeMs: number; thick?: number; delay?: number;
  }): { stop: () => void } {
    // round 9 (the developer: "every shape drawn in code - lines, flamelets, drops, shards - painted instead"): the
    // beam is its element's painted stream laid along the way (paintedBeam); the drawn lines only without the files
    const name = isEl(element) ? element : "light";
    const art = paintedArt(this.scene, `stream_${name}` as PaintedName) ?? paintedArt(this.scene, `band_${name}` as PaintedName);
    if (art) return this.paintedBeam(from, to, name, art, opts);
    return this.drawnBeam(from, to, element, opts);
  }

  /**
   * A BEAM, PAINTED (round 9): ONE picture of its element - its painted `stream_<element>`, else its band -
   * laid from `from` towards `to` and growing with its front over `growMs`, BEAM_PX x the style's width x `thick`
   * of element across (STREAM_FILL: how much of the picture's height the element fills), a soft glow of the
   * element under it, its painted puffs shed along what it has drawn; held `holdMs`, gone over `fadeMs` (1x, paced
   * here). Burning and shadow breathe a little; lightning and light are lit (added to what is under them).
   */
  paintedBeam(from: { x: number; y: number }, to: { x: number; y: number }, name: Element8, art: { key: string; frameW: number; frameH: number }, opts: {
    k: number; depth: number; growMs: number; holdMs: number; fadeMs: number; thick?: number; delay?: number;
  }): { stop: () => void } {
    const p = this.pace, look = BEAM[name], k = opts.k, thick = (opts.thick ?? 1) * k;
    const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1, ang = Math.atan2(dy, dx);
    const delay = (opts.delay ?? 0) / p, grow = opts.growMs / p, hold = opts.holdMs / p, fade = opts.fadeMs / p;
    const width = BEAM_WIDTH[look.style] * BEAM_PX * thick;
    const sy = width / (art.frameH * (STREAM_FILL[name] ?? STREAM_FILL_ANY));
    const body = this.scene.add.image(from.x, from.y, art.key).setDepth(opts.depth);
    body.setOrigin(0, 0.5);
    body.setRotation(ang);
    if (Math.abs(ang) > Math.PI / 2) body.setFlipY(true);
    if (look.style === "zigzag" || look.style === "radiant") body.setBlendMode(this.host.blend);
    body.setScale(0.001, sy);
    body.setAlpha(0);
    const glow = this.host._image("fx_glow", from.x, from.y, opts.depth - 1, look.tint);
    glow.setRotation(ang);
    glow.setAlpha(0);
    let reachNow = 0;
    const lineSource = { getRandomPoint: (pt: { x: number; y: number }) => { const f = Math.random() * reachNow; pt.x = dx * f; pt.y = dy * f; return pt; } };
    const bits = this.shed(from.x, from.y, name, lineSource, { k, depth: opts.depth + 1, rate: 90, px: 16, life: 380, speed: 40 });
    bits.stop();
    let stopped = false;
    const end = () => {
      if (stopped) return;
      stopped = true;
      bits.stop();
      this.scene.time.delayedCall(500 / p, () => bits.destroy());
      body.destroy();
      glow.destroy();
    };
    const total = grow + hold + fade;
    const breathes = look.style === "burning" || look.style === "shadow";
    this.scene.tweens.addCounter({
      from: 0, to: 1, delay, duration: total, ease: "Linear",
      onStart: () => bits.start(),
      onUpdate: (tw: GameObject) => {
        if (stopped) return;
        const tms = tw.getValue() * total;
        const reach = Math.min(1, tms / Math.max(1, grow));
        const alpha = tms < grow + hold ? 1 : Math.max(0, 1 - (tms - grow - hold) / Math.max(1, fade));
        reachNow = reach;
        if (alpha < 0.5) bits.stop();
        body.setScale(Math.max(0.001, (len * reach) / art.frameW), sy * (breathes ? 1 + 0.12 * Math.sin(tms / 25) : 1));
        body.setAlpha(alpha);
        glow.setPosition(from.x + (dx * reach) / 2, from.y + (dy * reach) / 2);
        glow.setScale((len * reach + width) / 128, (width * 1.6) / 128);
        glow.setAlpha(alpha * 0.45);
      },
      onComplete: end,
    });
    return { stop: end };
  }

  /** The beam drawn from spellFx's own shapes - the fallback without its painted stream or band. */
  drawnBeam(from: { x: number; y: number }, to: { x: number; y: number }, element: string | null | undefined, opts: {
    k: number; depth: number; growMs: number; holdMs: number; fadeMs: number; thick?: number; delay?: number;
  }): { stop: () => void } {
    const p = this.pace, look = BEAM[isEl(element) ? element : "light"], k = opts.k, thick = (opts.thick ?? 1) * k;
    const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1, ang = Math.atan2(dy, dx);
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const delay = (opts.delay ?? 0) / p, grow = opts.growMs / p, hold = opts.holdMs / p, fade = opts.fadeMs / p;
    const parts: GameObject[] = [];
    const emitters: GameObject[] = [];
    // the pieces a bent beam is made of (zigzag, wavy): segments laid point to point every frame
    const bent = look.style === "zigzag" || look.style === "wavy";
    const N = bent ? 12 : 1;
    const mk = (t: number, w: number, a: number) => {
      const segs = Array.from({ length: N }, () => {
        const s = this.host._image(STREAK, from.x, from.y, opts.depth, t);
        s.setOrigin(0, 0.5);
        s.setRotation(ang);
        s.setScale(0.01, w);
        s.setAlpha(0);
        parts.push(s);
        return s;
      });
      return { segs, w, a };
    };
    const width = BEAM_WIDTH[look.style];
    const glow = mk(look.tint, width * 2.4 * thick, 0.85);
    const core = mk(look.core, width * 0.7 * thick, 1);
    // a bent beam's points: lightning re-drawn every few frames at random, wind a travelling wave
    let jag: number[] = Array.from({ length: N + 1 }, () => 0);
    const reJag = () => { jag = jag.map((_, i) => (i === 0 || i === N ? 0 : (Math.random() - 0.5) * 2)); };
    reJag();
    let lastJag = 0;
    const amp = (look.style === "zigzag" ? 0.09 : 0.06) * Math.min(len, 600);
    const lay = (reach: number, alpha: number, t: number) => {
      for (const layer of [glow, core]) {
        if (!bent) {
          const s = layer.segs[0]!;
          const flick = look.style === "burning" || look.style === "shadow" ? 1 + 0.25 * Math.sin(t * 40 + (layer === glow ? 0 : 1)) : 1;
          s.setScale((len * reach) / STREAK_PX, layer.w * flick);
          s.setAlpha(alpha * layer.a);
          continue;
        }
        const off = (i: number) => (look.style === "zigzag" ? jag[i]! * amp : Math.sin((i / N) * Math.PI * 4 - t * 18) * amp * Math.sin((i / N) * Math.PI));
        layer.segs.forEach((s: GameObject, i: number) => {
          const f0 = i / N, f1 = (i + 1) / N;
          const shown = f1 <= reach;
          const x0 = from.x + dx * f0 + nx * off(i), y0 = from.y + dy * f0 + ny * off(i);
          const x1 = from.x + dx * f1 + nx * off(i + 1), y1 = from.y + dy * f1 + ny * off(i + 1);
          s.setPosition(x0, y0);
          s.setRotation(Math.atan2(y1 - y0, x1 - x0));
          s.setScale((Math.hypot(x1 - x0, y1 - y0) * 1.1) / STREAK_PX, layer.w);
          s.setAlpha(shown ? alpha * layer.a : 0);
        });
      }
    };
    // what moves along it, by element: flames licking up, drops running down it, shards, pebbles, smoke
    // the motes run only along what is drawn yet: a point anywhere on the line up to its reach
    let reachNow = 0;
    const lineSource = { getRandomPoint: (pt: { x: number; y: number }) => { const f = Math.random() * reachNow; pt.x = dx * f; pt.y = dy * f; return pt; } };
    const along = (key: string, tint: number | number[], conf: Record<string, unknown>, solid = false) => {
      const em = this.scene.add.particles(from.x, from.y, key, {
        emitZone: { type: "random", source: lineSource, quantity: 1 },
        tint, ...(solid ? {} : { blendMode: this.host.blend }), ...conf,
      }).setDepth(opts.depth + 1);
      em.stop();
      emitters.push(em);
      return em;
    };
    const L = (ms: number) => ms / p;
    if (look.style === "burning") along("fx_flame", [look.tint, 0xffd060], { lifespan: L(320), frequency: L(14), speedY: { min: -120 * k * p, max: -40 * k * p }, scale: { start: 0.9 * k, end: 0.1 * k }, alpha: { start: 1, end: 0 } });
    if (look.style === "flowing") along("fx_drop", [0xffffff, look.tint], { lifespan: L(360), frequency: L(12), speedX: { min: ux * 160 * k * p, max: ux * 320 * k * p }, speedY: { min: uy * 160 * k * p, max: uy * 320 * k * p }, scale: { start: 0.8 * k, end: 0.3 * k }, alpha: { start: 1, end: 0 }, rotate: (ang * 180) / Math.PI + 90 });
    if (look.style === "sharp") along("fx_shard", [0xffffff, look.tint], { lifespan: L(300), frequency: L(18), speed: { min: 20 * k * p, max: 90 * k * p }, scale: { start: 1.4 * k, end: 0.2 * k }, alpha: { start: 1, end: 0 }, rotate: { min: 0, max: 360 } });
    if (look.style === "rocky") along("fx_ball", 0x8a6a42, { lifespan: L(420), frequency: L(30), speedY: { min: -40 * k * p, max: 40 * k * p }, gravityY: 700 * k * p * p, scale: { start: 0.35 * k, end: 0.25 * k }, alpha: { start: 1, end: 0.4 } }, true);
    if (look.style === "zigzag") along("fx_soft", [0xffffff, look.tint], { lifespan: L(200), frequency: L(16), speed: { min: 40 * k * p, max: 160 * k * p }, scale: { start: 0.7 * k, end: 0 }, alpha: { start: 1, end: 0 } });
    if (look.style === "radiant") along("fx_soft", [0xffffff, look.tint], { lifespan: L(380), frequency: L(18), speed: { min: 10 * k * p, max: 50 * k * p }, scale: { start: 0.9 * k, end: 0 }, alpha: { start: 1, end: 0 } });
    if (look.style === "shadow") along("fx_soft", 0x1a0830, { lifespan: L(480), frequency: L(14), speedY: { min: -60 * k * p, max: -10 * k * p }, scale: { start: 1.6 * k, end: 2.6 * k }, alpha: { start: 0.7, end: 0 } }, true);
    if (look.style === "wavy") along("fx_soft", look.tint, { lifespan: L(300), frequency: L(20), speed: { min: 10 * k * p, max: 40 * k * p }, scale: { start: 0.8 * k, end: 0 }, alpha: { start: 0.8, end: 0 } });
    let stopped = false;
    const end = () => {
      if (stopped) return;
      stopped = true;
      for (const e of emitters) e.stop();
      this.scene.time.delayedCall(L(500), () => { for (const e of emitters) e.destroy(); });
      for (const o of parts) o.destroy();
    };
    const total = grow + hold + fade;
    this.scene.tweens.addCounter({
      from: 0, to: 1, delay, duration: total, ease: "Linear",
      onStart: () => { for (const e of emitters) e.start(); },
      onUpdate: (tw: GameObject) => {
        if (stopped) return;
        const tms = tw.getValue() * total;
        const reach = Math.min(1, tms / Math.max(1, grow));
        const alpha = tms < grow + hold ? 1 : Math.max(0, 1 - (tms - grow - hold) / Math.max(1, fade));
        if (look.style === "zigzag" && tms - lastJag > 45 / p) { reJag(); lastJag = tms; }
        reachNow = reach;
        if (alpha < 0.5) for (const e of emitters) e.stop();
        lay(reach, alpha, tms / 1000);
      },
      onComplete: end,
    });
    return { stop: end };
  }
}
