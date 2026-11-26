// ===========================================================================
//  elementShot.ts - an element SHOT from one point at another as the element
//  itself, not as a line (2026-10-08, round 6, the developer, of Mohan 3's
//  shots from his ball: "instead of today's zigzag hook: lightning strikes as
//  real lightning - branched, a flash, a short afterglow; fire like a
//  flamethrower but a narrower jet; water a jet of water; ice a jet of ice -
//  frost, crystals; dark a dark shadow rushing through the air, like a
//  shadow wraith from the series. The same for light and the other elements
//  he has: the element as a stream, not a line").
//
//  shotOf picks the way: lightning a BOLT, dark a WRAITH, every other element
//  a STREAM of its painted `stream_<element>` (else its `band_<element>`).
//  Each reaches its target at `delay + growMs` (1x, paced here) - when the
//  blow lands - holds `holdMs` and is gone over `fadeMs`. Whatever of it
//  starts at `from` lies at `depth` or under it: a shot out of a body starts
//  hidden behind it (round 5).
// ===========================================================================
import { paintedArt, type PaintedName } from "./paintedVfx";
import { BEAM, type ElementFx } from "./elementFx";

/* eslint-disable @typescript-eslint/no-explicit-any -- Phaser objects, untyped as in spellFx.ts */
type GameObject = any;
type Pt = { x: number; y: number };
export type ShotTiming = { k: number; depth: number; delay: number; growMs: number; holdMs: number; fadeMs: number };

/** How a shot of `element` goes: lightning strikes, dark rushes as a wraith, the rest pour as a stream. */
export function shotOf(element: string | null | undefined): "bolt" | "wraith" | "stream" {
  return element === "lightning" ? "bolt" : element === "dark" ? "wraith" : "stream";
}

/** A bolt's look: its glow and core colours, how long it takes to strike and how its afterglow flickers (1x ms). */
export const BOLT = { glow: 0x9a6bff, core: 0xffffff, halo: 0xd8c8ff, strikeMs: 70, branches: 3, rough: 0.12, segments: 28, flickers: 2 };
/** A stream's width at k = 1 (round 6: "narrower" than Ryass 2's) and a wraith's length at most, at k = 1. */
export const SHOT_STREAM_W = 40;
export const WRAITH_LEN = 230;
/**
 * How much of a painted stream's frame height its element fills (the files run from end to end of their
 * frame - their see-through sides cut off - but keep air above and below): its frame is drawn this much
 * taller, so the element itself is SHOT_STREAM_W wide. Measured on the round 6 files (the median, over the
 * columns, of the rows at least a quarter opaque, over the frame's 256): earth's dust cloud fills most of
 * its frame, light's thin ribbon little. An element not here: STREAM_FILL_ANY.
 */
export const STREAM_FILL: Readonly<Record<string, number>> = { water: 0.32, fire: 0.22, ice: 0.27, light: 0.14, wind: 0.25, earth: 0.6 };
/**
 * How far past the target a stream's picture is laid, as a share of the way (round 7, the developer: "the stream
 * must reach the enemy whole - today just before it there is a dividing line and the flame suddenly shrinks"):
 * the picture's own soft end lies on and past the target, not short of it.
 */
export const STREAM_OVER = 1.1;
/** The painted bolt (`stream_lightning`): how tall its branches spread across the way, at most and as a share of it. */
export const BOLT_SPAN = { px: 210, share: 0.55 };
export const STREAM_FILL_ANY = 0.25;
/** Where along the painted wraith (stream_dark) its head is: the point that flies along the way. */
export const WRAITH_HEAD = 0.95;

/** A jagged line from `a` to `b`: midpoint displacement, `rough` of the length at the first level, halving. Deterministic for a seed. */
export function jagged(a: Pt, b: Pt, segments: number, rough: number, rnd: () => number): Pt[] {
  let pts: Pt[] = [a, b];
  let r = Math.hypot(b.x - a.x, b.y - a.y) * rough;
  while (pts.length - 1 < segments) {
    const next: Pt[] = [pts[0]!];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1]!, q = pts[i]!;
      const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
      const off = (rnd() - 0.5) * 2 * r;
      next.push({ x: (p.x + q.x) / 2 - (dy / len) * off, y: (p.y + q.y) / 2 + (dx / len) * off }, q);
    }
    pts = next;
    r /= 2;
  }
  return pts;
}

export function elementShot(el: ElementFx, from: Pt, to: Pt, element: string | null | undefined, t: ShotTiming): void {
  const way = shotOf(element);
  if (way === "bolt") bolt(el, from, to, t);
  else if (way === "wraith") wraith(el, from, to, t);
  else stream(el, from, to, element, t);
}

/**
 * LIGHTNING: a real bolt - a jagged main channel from `from` to `to` with
 * BOLT.branches forks off it, a wide violet glow under a thin white core -
 * striking in BOLT.strikeMs just before the blow lands, a white flash at both
 * ends, then an afterglow that flickers BOLT.flickers times as it fades.
 */
function bolt(el: ElementFx, from: Pt, to: Pt, t: ShotTiming) {
  if (paintedArt(el.scene, "stream_lightning")) return paintedBolt(el, from, to, t);
  drawnBolt(el, from, to, t);
}

/**
 * LIGHTNING, PAINTED (round 7, the developer: "redo the shots at the enemies as a classic unbroken branched bolt
 * like the reference: the thickest, brightest main line aims at the enemy, the branches splinter off to the
 * sides"): the painted `stream_lightning` - one continuous main channel with its branches - laid from the ball
 * to the target, its main channel on the way and ending on the target; struck along it (its crop opening from
 * the ball) in BOLT.strikeMs just before the blow lands, drawn twice over (the second copy narrower, so the
 * main channel burns brightest), a flash at both ends and a halo along it, then an afterglow that flickers
 * BOLT.flickers times as it fades. Each cast mirrored at random top to bottom, so no two look alike.
 */
function paintedBolt(el: ElementFx, from: Pt, to: Pt, t: ShotTiming) {
  const scene = el.scene, host = el.host, p = el.pace, k = t.k;
  const art = paintedArt(scene, "stream_lightning")!;
  const ang = Math.atan2(to.y - from.y, to.x - from.x), dist = Math.hypot(to.x - from.x, to.y - from.y);
  const span = Math.min(BOLT_SPAN.px * k, dist * BOLT_SPAN.share);
  const flip = Math.random() < 0.5;
  const copies = [1, 0.55].map((h, i) => {
    const o = scene.add.image(from.x, from.y, art.key).setDepth(t.depth + i);
    o.setOrigin(0, 0.5);
    o.setRotation(ang);
    o.setFlipY(flip);
    o.setBlendMode(host.blend);
    o.setScale(dist / art.frameW, (span * h) / art.frameH);
    o.setCrop(0, 0, 1, art.frameH);
    o.setAlpha(0);
    return o;
  });
  const strike = Math.min(BOLT.strikeMs, t.growMs);
  scene.tweens.addCounter({
    from: 0, to: 1, delay: (t.delay + t.growMs - strike) / p, duration: strike / p,
    onStart: () => copies.forEach((o) => o.setAlpha(1)),
    onUpdate: (tw: GameObject) => { const v = tw.getValue(); for (const o of copies) o.setCrop(0, 0, Math.max(1, art.frameW * v), art.frameH); },
    onComplete: () => {
      for (const o of copies) o.setCrop(0, 0, art.frameW, art.frameH);
      for (const at of [from, to]) {
        const f = host._image("fx_glow", at.x, at.y, at === to ? t.depth + 2 : t.depth, BOLT.core);
        f.setScale((at === to ? 1.4 : 0.8) * k);
        scene.tweens.add({ targets: f, alpha: { from: 1, to: 0 }, scale: (at === to ? 2.4 : 1.2) * k, duration: 160 / p, ease: "Quad.Out", onComplete: () => f.destroy() });
      }
      const halo = host._image("fx_glow", (from.x + to.x) / 2, (from.y + to.y) / 2, t.depth - 1, BOLT.halo);
      halo.setRotation(ang);
      halo.setScale(dist / 128, 0.5 * k);
      scene.tweens.add({ targets: halo, alpha: { from: 0.6, to: 0 }, duration: 220 / p, onComplete: () => halo.destroy() });
      scene.tweens.addCounter({
        from: 0, to: 1, duration: (t.holdMs + t.fadeMs) / p,
        onUpdate: (tw: GameObject) => {
          const v = tw.getValue(), flick = Math.floor(v * BOLT.flickers * 4) % 4 === 1 ? 0.4 : 1;
          for (const o of copies) o.setAlpha(Math.max(0, 1 - v) * flick);
        },
        onComplete: () => copies.forEach((o) => o.destroy()),
      });
    },
  });
}

/** Without the painted bolt: one drawn from the drawn streak, as round 6 had it. */
function drawnBolt(el: ElementFx, from: Pt, to: Pt, t: ShotTiming) {
  const scene = el.scene, host = el.host, p = el.pace, k = t.k;
  let seed = Math.floor(Math.random() * 1e9);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const main = jagged(from, to, BOLT.segments, BOLT.rough, rnd);
  const forks = Array.from({ length: BOLT.branches }, () => {
    const i = Math.floor(main.length * (0.2 + rnd() * 0.5)), s = main[i]!;
    const ang = Math.atan2(to.y - from.y, to.x - from.x) + (rnd() < 0.5 ? -1 : 1) * (0.35 + rnd() * 0.45);
    const len = Math.hypot(to.x - from.x, to.y - from.y) * (0.12 + rnd() * 0.18);
    return { at: i / main.length, pts: jagged(s, { x: s.x + Math.cos(ang) * len, y: s.y + Math.sin(ang) * len }, 10, 0.3, rnd) };
  });
  const segs: { o: GameObject; at: number; fork: boolean }[] = [];
  const lay = (pts: Pt[], at0: number, at1: number, fork: boolean) => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!, len = Math.hypot(b.x - a.x, b.y - a.y);
      for (const [tint, w] of [[BOLT.glow, fork ? 1.6 : 3.0], [BOLT.core, fork ? 0.5 : 0.9]] as const) {
        const o = host._image("fx_streak", a.x, a.y, t.depth - (tint === BOLT.core ? 0 : 1), tint);
        o.setOrigin(0, 0.5);
        o.setRotation(Math.atan2(b.y - a.y, b.x - a.x));
        o.setScale((len * 1.15) / 96, w * k);
        o.setAlpha(0);
        segs.push({ o, at: at0 + ((at1 - at0) * i) / pts.length, fork });
      }
    }
  };
  lay(main, 0, 1, false);
  for (const f of forks) lay(f.pts, f.at, Math.min(1, f.at + 0.25), true);
  const strike = Math.min(BOLT.strikeMs, t.growMs);
  const start = (t.delay + t.growMs - strike) / p;
  scene.tweens.addCounter({
    from: 0, to: 1, delay: start, duration: strike / p,
    onUpdate: (tw: GameObject) => { const v = tw.getValue(); for (const s of segs) if (s.at <= v) s.o.setAlpha(1); },
    onComplete: () => {
      for (const s of segs) s.o.setAlpha(1);
      for (const at of [from, to]) {
        const f = host._image("fx_glow", at.x, at.y, at === to ? t.depth + 2 : t.depth, BOLT.core);
        f.setScale((at === to ? 1.4 : 0.8) * k);
        scene.tweens.add({ targets: f, alpha: { from: 1, to: 0 }, scale: (at === to ? 2.4 : 1.2) * k, duration: 160 / p, ease: "Quad.Out", onComplete: () => f.destroy() });
      }
      const halo = host._image("fx_glow", (from.x + to.x) / 2, (from.y + to.y) / 2, t.depth - 1, BOLT.halo);
      halo.setRotation(Math.atan2(to.y - from.y, to.x - from.x));
      halo.setScale(Math.hypot(to.x - from.x, to.y - from.y) / 128, 0.5 * k);
      scene.tweens.add({ targets: halo, alpha: { from: 0.6, to: 0 }, duration: 220 / p, onComplete: () => halo.destroy() });
      // the afterglow: held, flickering, fading - the forks first
      const life = t.holdMs + t.fadeMs;
      scene.tweens.addCounter({
        from: 0, to: 1, duration: life / p,
        onUpdate: (tw: GameObject) => {
          const v = tw.getValue();
          const flick = Math.floor(v * BOLT.flickers * 4) % 4 === 1 ? 0.35 : 1;
          for (const s of segs) s.o.setAlpha(Math.max(0, (1 - v * (s.fork ? 1.6 : 1)) * flick));
        },
        onComplete: () => segs.forEach((s) => s.o.destroy()),
      });
    },
  });
}

/**
 * DARK: a shadow WRAITH rushing through the air - the painted `stream_dark`
 * (a hooded head of smoke and a long tattered tail) flown head first from
 * `from` to `to` over `growMs`, dark smoke torn off it, bursting into a
 * cloud of dark as it strikes. Without the picture, a dark glow and its smoke.
 */
function wraith(el: ElementFx, from: Pt, to: Pt, t: ShotTiming) {
  const scene = el.scene, host = el.host, p = el.pace, k = t.k;
  const art = paintedArt(scene, "stream_dark");
  const ang = Math.atan2(to.y - from.y, to.x - from.x), dist = Math.hypot(to.x - from.x, to.y - from.y);
  const len = Math.min(dist * 0.5, WRAITH_LEN * k);
  const body = art ? scene.add.image(from.x, from.y, art.key) : host._image("fx_glow", from.x, from.y, t.depth, 0x2a1040, true);
  body.setDepth(t.depth);
  if (art) {
    body.setOrigin(WRAITH_HEAD, 0.5);
    body.setRotation(ang);
    // going left it would fly upside down: mirrored top to bottom instead
    if (Math.abs(ang) > Math.PI / 2) body.setFlipY(true);
    body.setScale(len / art.frameW, (len / art.frameW) * 1.1);
  } else body.setScale(0.9 * k);
  body.setAlpha(0);
  const smoke = paintedArt(scene, "smoke_wisp");
  const trail = scene.add.particles(from.x, from.y, smoke ? smoke.key : "fx_soft", {
    lifespan: { min: 380 / p, max: 620 / p }, frequency: 22 / p,
    speedX: { min: -Math.cos(ang) * 60 * k * p - 20, max: -Math.cos(ang) * 20 * k * p + 20 },
    speedY: { min: -40 * k * p, max: 10 * k * p },
    scale: smoke ? { start: (36 * k) / smoke.frameW, end: (80 * k) / smoke.frameW } : { start: 1.2 * k, end: 2.6 * k },
    alpha: { start: 0.75, end: 0 }, rotate: { min: 0, max: 360 },
    ...(smoke ? {} : { tint: 0x241034 }),
  }).setDepth(t.depth - 1);
  trail.stop();
  scene.tweens.addCounter({
    from: 0, to: 1, delay: t.delay / p, duration: t.growMs / p, ease: "Quad.In",
    onStart: () => trail.start(),
    onUpdate: (tw: GameObject) => {
      const v = tw.getValue(), x = from.x + (to.x - from.x) * v, y = from.y + (to.y - from.y) * v;
      body.setPosition(x, y);
      body.setAlpha(Math.min(1, v * 5));
      trail.setPosition(x, y);
    },
    onComplete: () => {
      trail.stop();
      scene.time.delayedCall(700 / p, () => trail.destroy());
      scene.tweens.add({ targets: body, alpha: 0, scaleX: body.scaleX * 0.4, duration: (t.holdMs * 0.5 + t.fadeMs * 0.5) / p, onComplete: () => body.destroy() });
      // it strikes: a cloud of dark bursting off the target
      host._burst(to.x, to.y, smoke ? smoke.key : "fx_soft", t.depth + 1, {
        lifespan: { min: 420, max: 700 }, speedX: { min: -140 * k, max: 140 * k }, speedY: { min: -120 * k, max: 40 * k },
        scale: smoke ? { start: (40 * k) / smoke.frameW, end: (110 * k) / smoke.frameW } : { start: 1.4 * k, end: 3 * k },
        alpha: { start: 0.85, end: 0 }, rotate: { min: 0, max: 360 }, ...(smoke ? {} : { tint: 0x241034 }),
      }, 10, true);
    },
  });
}

/**
 * EVERY OTHER ELEMENT: a STREAM of it - the painted `stream_<element>` (else
 * its `band_<element>`, else a streak of its beam colour) laid from `from`
 * towards `to`, growing with its front over `growMs`, SHOT_STREAM_W wide, a
 * glow of its element at the front and its own bits thrown off what has
 * poured, carried on towards the target.
 */
function stream(el: ElementFx, from: Pt, to: Pt, element: string | null | undefined, t: ShotTiming) {
  const scene = el.scene, host = el.host, p = el.pace, k = t.k;
  const name = element && element in BEAM ? element : "light";
  const art = paintedArt(scene, `stream_${name}` as PaintedName) ?? paintedArt(scene, `band_${name}` as PaintedName);
  const ang = Math.atan2(to.y - from.y, to.x - from.x), way = Math.hypot(to.x - from.x, to.y - from.y), dist = way * (art ? STREAM_OVER : 1);
  const w = SHOT_STREAM_W * k;
  const body = art ? scene.add.image(from.x, from.y, art.key) : host._image("fx_streak", from.x, from.y, t.depth, BEAM[name as keyof typeof BEAM].tint);
  body.setDepth(t.depth);
  body.setOrigin(0, 0.5);
  body.setRotation(ang);
  if (art && Math.abs(ang) > Math.PI / 2) body.setFlipY(true);
  const fw = art ? art.frameW : 96, fh = art ? art.frameH * (STREAM_FILL[name] ?? STREAM_FILL_ANY) : 12;
  body.setScale(0.001, w / fh);
  body.setAlpha(0);
  const head = host._image("fx_glow", from.x, from.y, t.depth, BEAM[name as keyof typeof BEAM].tint);
  head.setScale((w * 1.6) / 128);
  head.setAlpha(0);
  let reach = 0;
  const along = { getRandomPoint: (pt: Pt) => { const f = Math.random() * reach, a = (Math.random() - 0.5) * w; pt.x = Math.cos(ang) * f * dist - Math.sin(ang) * a; pt.y = Math.sin(ang) * f * dist + Math.cos(ang) * a; return pt; } };
  const flow = (dist / Math.max(1, t.growMs)) * 1000 * 0.3;
  const bits = el.shed(from.x, from.y, name, along, { k, depth: t.depth, rate: 120, px: 14, life: 380, speed: 30, drift: { x: (Math.cos(ang) * flow) / k, y: (Math.sin(ang) * flow) / k } });
  bits.stop();
  scene.tweens.addCounter({
    from: 0, to: 1, delay: t.delay / p, duration: t.growMs / p, ease: "Sine.In",
    onStart: () => { bits.start(); body.setAlpha(1); head.setAlpha(1); },
    onUpdate: (tw: GameObject) => {
      reach = tw.getValue();
      body.setScale(Math.max(0.001, (dist * reach) / fw), w / fh);
      head.setPosition(from.x + Math.cos(ang) * way * reach, from.y + Math.sin(ang) * way * reach);
    },
    onComplete: () => {
      scene.time.delayedCall(t.holdMs / p, () => {
        bits.stop();
        scene.time.delayedCall(420 / p, () => bits.destroy());
        scene.tweens.add({ targets: [body, head], alpha: 0, duration: t.fadeMs / p, ease: "Quad.In", onComplete: () => { body.destroy(); head.destroy(); } });
      });
    },
  });
}
