// ===========================================================================
//  impactVariety.ts - an impact that never looks the same twice (2026-10-11,
//  the developer's night list: "a new impact for the monsters - dark violet /
//  black formless smoke, cut into different crops and turns so every hit
//  looks a little different, no one same pattern for all; build it as a
//  system the heroes can use too").
//
//  TWO HALVES:
//   - offline, tools/vfx/cut_variants.py cuts ONE strip of differently cut,
//     turned and darkened pieces out of a few generated pictures (the
//     monsters' is imp_smoke, 16 frames, paintedVfx.ts);
//   - here, each hit picks a frame no recent hit used (VariedFrames), turns
//     it by any angle, mirrors it or not, and lays a smaller second and third
//     piece off-centre round it, each growing, drifting and fading on its own
//     clock (smokeImpact). Sixteen frames x any angle x mirror x the pieces'
//     layout: no two hits alike.
//
//  FOR A HERO: cut a strip of the hero's own (any painted name with `frames`
//  over 1 in PAINTED), and call smokeImpact with that name - nothing in here
//  is the monsters'.
//
//  AT THE BATTLE'S SPEED: every duration is divided by `pace`, as in
//  monsterFx.ts and spellFx.ts.
// ===========================================================================
import { paintedArt, type PaintedName } from "./paintedVfx";

/* eslint-disable @typescript-eslint/no-explicit-any -- Phaser objects, untyped as in monsterFx.ts */
type Scene = any;

/** How many of the last picks of one strip a new pick avoids. */
export const RECENT_AVOID = 5;

/**
 * Picks a strip's frame for each hit, never one of its last RECENT_AVOID
 * picks (fewer when the strip is shorter), so a run of hits on one fighter
 * never repeats a piece. `rand` is injectable for tests.
 */
export class VariedFrames {
  private recent = new Map<string, number[]>();
  constructor(private rand: () => number = Math.random) {}
  pick(key: string, frames: number): number {
    if (frames <= 1) return 0;
    const avoid = Math.min(RECENT_AVOID, frames - 1);
    const last = this.recent.get(key) ?? [];
    const free: number[] = [];
    for (let i = 0; i < frames; i++) if (!last.includes(i)) free.push(i);
    const f = free[Math.min(free.length - 1, Math.floor(this.rand() * free.length))]!;
    this.recent.set(key, [...last, f].slice(-avoid));
    return f;
  }
}

/** One picker for the whole game: the battle has one scene at a time. */
export const FRAMES = new VariedFrames();

/** One piece of an impact: where it sits off the centre (share of `px`), its size (share) and its delay (1x ms). */
export interface Piece { dx: number; dy: number; size: number; delay: number }

/**
 * The layout of one impact: the main piece in the middle, and SATELLITES
 * smaller ones round it at random angles - so even the same frame lands in
 * another shape. `rand` injectable for tests.
 */
export function impactPieces(satellites: number, rand: () => number = Math.random): Piece[] {
  const out: Piece[] = [{ dx: 0, dy: 0, size: 1, delay: 0 }];
  const a0 = rand() * Math.PI * 2;
  for (let i = 0; i < satellites; i++) {
    const a = a0 + (i / satellites) * Math.PI * 2 + (rand() - 0.5) * 1.2;
    const r = 0.18 + rand() * 0.16;
    out.push({ dx: Math.cos(a) * r, dy: Math.sin(a) * r * 0.75, size: 0.5 + rand() * 0.25, delay: 20 + rand() * 70 });
  }
  return out;
}

export interface SmokeOpts {
  /** 1x ms the main piece lives (grows, drifts, fades). */
  life?: number;
  /** Smaller pieces round the main one. */
  satellites?: number;
  /** Peak opacity: under 1 to blend into what it lies over (the death knight's drain cloud). */
  alpha?: number;
  /** Up-drift over the life, as a share of `px`. */
  rise?: number;
  pace?: number;
}

/**
 * A FORMLESS IMPACT of `name`'s strip at (x, y), `px` across: the main piece
 * and its satellites, each a frame of its own (VariedFrames), turned by any
 * angle, mirrored at random, growing from 55 % to its size quickly, turning a
 * little further, drifting up and fading. Returns false without the picture
 * (the caller draws its fallback).
 */
export function smokeImpact(scene: Scene, name: PaintedName, x: number, y: number, depth: number, px: number, opts: SmokeOpts = {}): boolean {
  const art = paintedArt(scene, name);
  if (!art) return false;
  const p = Math.max(1, opts.pace ?? 1), life = (opts.life ?? 520) / p, peak = opts.alpha ?? 1;
  const big = Math.max(art.frameW, art.frameH);
  impactPieces(opts.satellites ?? 2).forEach((pc, i) => {
    const img = scene.add.image(x + pc.dx * px, y + pc.dy * px, art.key, art.frames > 1 ? FRAMES.pick(art.key, art.frames) : undefined);
    img.setDepth(depth - i * 0.01);
    const s1 = (px * pc.size) / big, mirror = Math.random() < 0.5 ? -1 : 1;
    const r0 = Math.random() * Math.PI * 2, spin = (Math.random() - 0.5) * 0.9;
    // mirrored by a negative x scale, never flipX (a frame of a strip: docs, phaser crop + flipX)
    img.setScale(mirror * s1 * 0.55, s1 * 0.55);
    img.setRotation(r0);
    img.setAlpha(0);
    const delay = pc.delay / p, l = life * (i ? 0.8 : 1);
    scene.tweens.add({ targets: img, scaleX: mirror * s1, scaleY: s1, alpha: peak, delay, duration: l * 0.28, ease: "Quad.Out" });
    scene.tweens.add({ targets: img, rotation: r0 + spin, y: img.y - (opts.rise ?? 0.12) * px, delay, duration: l, ease: "Sine.Out" });
    scene.tweens.add({
      targets: img, alpha: 0, scaleX: mirror * s1 * 1.15, scaleY: s1 * 1.15, delay: delay + l * 0.4, duration: l * 0.6, ease: "Quad.In",
      onComplete: () => img.destroy(),
    });
  });
  return true;
}
