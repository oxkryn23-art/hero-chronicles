// ===========================================================================
//  celestialLife.ts - Mohan 3's body LIVING BY ITS ELEMENT (2026-10-08, round
//  6, the developer: "keep the sway, it is good. Away with the general picture
//  of the element lying on the ball today. The ball should live by its
//  element, realistically: water drips and runs off it; ice - frost, crystals,
//  a cold vapour; fire - a real flame licking out of it; lightning - real
//  discharges jumping over it, flashes; dark - moving smoke, darkness radiating
//  from it").
//
//  Round 7, the developer: "the effects on every ball must end before the ball
//  or with it - today they linger after it has gone"; "painted pictures, not
//  shapes drawn in code - no flamelets like emoji, no stars"; "water on the
//  ball more formless"; "fire: the ball glows more, with real irregular
//  flames"; "dark: the effects on the ball more visible". So:
//
//  - Every piece is painted (water_flow, frost_mist, puff_<element>,
//    flame_lick / flame_tongue); a drawn shape is only the fallback for a
//    missing file, and a plain soft glow under the painted parts. Lightning's
//    arcs over the rim stay as they were ("the ball and the bolts round it are
//    great").
//  - Pieces spawn from `from` to `to` (paced ms after now) round the body's
//    CURRENT centre (it sways and bobs), none living past `to`; from `to` on,
//    all that is still there fades with the body, and at `end` - the body
//    gone - the last of it is destroyed and every emitter's particles killed.
//    Nothing outlives the body.
// ===========================================================================
import { paintedArt, type PaintedName } from "./paintedVfx";
import type { ElementFx } from "./elementFx";

/* eslint-disable @typescript-eslint/no-explicit-any -- Phaser objects, untyped as in spellFx.ts */
type GameObject = any;
type Pt = { x: number; y: number };

/** How often each element's life spawns a piece, at 1x (ms). */
export const LIFE_EVERY: Readonly<Record<string, number>> = { water: 110, ice: 120, fire: 40, lightning: 70, dark: 80 };
/** The elements that live on the body; the others shed their painted puffs off the rim. */
export const LIVING = new Set(Object.keys(LIFE_EVERY));
/** Fire's glow round the ball: how strong at its brightest, how fast it pulses (Hz), how far it reaches (x the
 *  ball) and the warm tint the ball itself takes - "the ball glows more". */
export const FIRE_GLOW = { alpha: 1, hz: 3.2, reach: 1.7, tint: 0xffb36b };

export function celestialLife(el: ElementFx, element: string | null | undefined, center: () => Pt, size: number, k: number, depth: number,
  from: number, to: number, end: number): void {
  const scene = el.scene, host = el.host, p = el.pace;
  const live = new Set<GameObject>();
  const emitters: GameObject[] = [];
  const keep = <T extends GameObject>(o: T): T => { live.add(o); return o; };
  const gone = (o: GameObject) => { live.delete(o); scene.tweens.killTweensOf?.(o); o.destroy(); };
  // the end, whatever the element: from `to` all that is there fades with the body, at `end` it is gone
  scene.time.delayedCall(to, () => {
    for (const e of emitters) e.stop();
    const all = [...live, ...emitters];
    if (all.length) scene.tweens.add({ targets: all, alpha: 0, duration: Math.max(1, end - to), ease: "Quad.In" });
  });
  scene.time.delayedCall(end, () => {
    for (const o of [...live]) gone(o);
    for (const e of emitters) { e.killAll?.(); e.destroy(); }
  });
  const R = size * 0.5;
  const rim = (r = R) => ({ getRandomPoint: (pt: Pt) => { const a = Math.random() * Math.PI * 2; pt.x = Math.cos(a) * r; pt.y = Math.sin(a) * r; return pt; } });
  if (!element || !LIVING.has(element)) {
    // light, wind, earth: their element's painted puffs off the rim (elementFx shed)
    const c = center();
    emitters.push(el.shed(c.x, c.y, element, rim(), { k, depth: depth + 3, rate: 40, px: 18, life: 520, speed: 70 }));
    return;
  }
  const art = (n: PaintedName) => paintedArt(scene, n);
  const onRim = (a: number, r = R): Pt => { const c = center(); return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r }; };
  const every = LIFE_EVERY[element]! / p;
  // a piece's life never runs past `to`: it ends with the body's own fade at the latest
  const spawn = (fn: (left: number) => void) => { for (let tt = from; tt < to; tt += every) scene.time.delayedCall(tt, () => fn(to - tt)); };
  const life = (ms: number, left: number) => Math.max(40, Math.min(ms / p, left));
  const fadeOut = (o: GameObject, ms: number, props: Record<string, unknown> = {}) =>
    scene.tweens.add({ targets: o, alpha: 0, duration: ms, ease: "Quad.In", ...props, onComplete: () => gone(o) });
  const image = (name: PaintedName, x: number, y: number, d: number, fallback: string, tint: number) => {
    const a = art(name);
    const o = a ? scene.add.image(x, y, a.key) : host._image(fallback, x, y, d, tint);
    o.setDepth(d);
    return keep(o);
  };

  if (element === "water") {
    // formless water sliding down its face, and a fine mist of it dropping off its underside
    const flow = art("water_flow");
    spawn((left) => {
      const c = center(), x = c.x + (Math.random() - 0.5) * R * 1.2, y = c.y - R * (0.1 + Math.random() * 0.5);
      const o = image("water_flow", x, y, depth + 2, "fx_soft", 0x9fdcff);
      o.setOrigin(0.5, 0);
      const s = flow ? (R * 0.45) / flow.frameW : 1.2 * k;
      o.setScale(s, s * 0.6);
      o.setAlpha(0);
      const t = life(900, left);
      scene.tweens.add({ targets: o, alpha: { from: 0, to: 0.85 }, duration: t * 0.3 });
      scene.tweens.add({ targets: o, y: y + R * 0.6, scaleY: s * 1.1, duration: t, ease: "Sine.In" });
      fadeOut(o, t * 0.5, { delay: t * 0.5 });
    });
    const c = center();
    const under = { getRandomPoint: (pt: Pt) => { const a = Math.PI * (0.25 + Math.random() * 0.5); pt.x = Math.cos(a) * R * 0.9; pt.y = Math.sin(a) * R * 0.9; return pt; } };
    const mist = art("puff_water");
    emitters.push(scene.add.particles(c.x, c.y, mist ? mist.key : "fx_soft", {
      emitZone: { type: "random", source: under, quantity: 1 }, lifespan: { min: 420 / p, max: 640 / p }, frequency: 70 / p,
      speedY: { min: 20 * k * p, max: 60 * k * p }, gravityY: 160 * k * p * p, rotate: { min: 0, max: 360 },
      scale: mist ? { start: (R * 0.2) / mist.frameW, end: (R * 0.4) / mist.frameW } : { start: 0.6 * k, end: 1.2 * k },
      alpha: { start: 0.8, end: 0 }, ...(mist ? {} : { tint: 0xbfe8ff, blendMode: host.blend }),
    }).setDepth(depth + 3));
  } else if (element === "ice") {
    // a cold vapour sinking off its rim, and frost glinting on its face - painted frost, no drawn stars
    const mist = art("frost_mist"), frost = art("puff_ice");
    spawn((left) => {
      const a = Math.random() * Math.PI * 2, at = onRim(a, R * 0.9);
      const o = image("frost_mist", at.x, at.y, depth + 2, "fx_soft", 0xe6f8ff);
      o.setScale(mist ? (R * 0.9) / mist.frameW : 2.4 * k);
      o.setAlpha(0);
      const t = life(860, left);
      scene.tweens.add({ targets: o, alpha: { from: 0, to: 0.55 }, duration: t * 0.3 });
      scene.tweens.add({ targets: o, x: at.x + Math.cos(a) * R * 0.3, y: at.y + R * 0.35, duration: t });
      fadeOut(o, t * 0.4, { delay: t * 0.6 });
      const c2 = center(), b = Math.random() * Math.PI * 2, r = Math.random() * R * 0.8;
      const g = image("puff_ice", c2.x + Math.cos(b) * r, c2.y + Math.sin(b) * r, depth + 3, "fx_soft", 0xdff6ff);
      const gs = frost ? (R * 0.3) / frost.frameW : 0.5 * k;
      g.setScale(gs * 0.3);
      g.setRotation(Math.random() * Math.PI * 2);
      scene.tweens.add({ targets: g, scale: gs, duration: Math.min(160 / p, left / 2), yoyo: true, onComplete: () => gone(g) });
    });
  } else if (element === "fire") {
    // it glows - a pulsing heat round it, behind it (over it, it washed the painted ball out to white), the ball
    // itself warm (spellFx.ts tints it FIRE_GLOW.tint) - and real irregular flames lick out of it all round
    const c = center();
    const heat = keep(host._image("fx_glow", c.x, c.y, depth - 1, 0xff6a10));
    heat.setScale((size * FIRE_GLOW.reach) / 128);
    heat.setAlpha(0);
    scene.tweens.addCounter({
      from: 0, to: 1, duration: Math.max(1, to - from), delay: from,
      onUpdate: (tw: GameObject) => {
        const c2 = center(), sec = (tw.getValue() * (to - from) * p) / 1000;
        heat.setPosition(c2.x, c2.y);
        heat.setAlpha(FIRE_GLOW.alpha * (0.6 + 0.4 * Math.sin(sec * Math.PI * 2 * FIRE_GLOW.hz)));
      },
    });
    const names: PaintedName[] = ["flame_lick", "flame_tongue"];
    spawn((left) => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.8, at = onRim(a, R * 0.82);
      const f = art(names[Math.floor(Math.random() * names.length)]!) ?? art("flame_lick") ?? art("flame_tongue");
      const o = f ? keep(scene.add.image(at.x, at.y, f.key)) : image("flame_lick", at.x, at.y, depth + 2, "fx_soft", 0xff8a2a);
      o.setDepth(depth + 2);
      o.setOrigin(0.5, 0.92);
      o.setRotation(a + Math.PI / 2 + (Math.random() - 0.5) * 0.4);
      const h = R * (0.4 + Math.random() * 0.6);
      const s = f ? h / f.frameH : h / 64;
      o.setScale(s * (0.4 + Math.random() * 0.3), s * 0.3);
      o.setFlipX(Math.random() < 0.5);
      o.setAlpha(0.95);
      const t = life(420, left);
      scene.tweens.add({ targets: o, scaleY: s, scaleX: s * (0.55 + Math.random() * 0.35), duration: t * 0.45, ease: "Quad.Out" });
      fadeOut(o, t * 0.55, { delay: t * 0.45 });
    });
  } else if (element === "lightning") {
    // discharges jumping over it: a jagged arc between two points of its rim, redrawn every pass, a flash with some
    spawn((left) => {
      const a = Math.random() * Math.PI * 2, b = a + (0.6 + Math.random() * 1.6) * (Math.random() < 0.5 ? -1 : 1);
      const p0 = onRim(a, R * 0.95), p1 = onRim(b, R * 0.95);
      const n = 6, pts: Pt[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, bulge = Math.sin(t * Math.PI) * R * 0.25, j = i && i < n ? (Math.random() - 0.5) * R * 0.25 : 0;
        const c2 = center(), mx = p0.x + (p1.x - p0.x) * t, my = p0.y + (p1.y - p0.y) * t;
        const ox = mx - c2.x, oy = my - c2.y, ol = Math.hypot(ox, oy) || 1;
        pts.push({ x: mx + (ox / ol) * (bulge + j), y: my + (oy / ol) * (bulge + j) });
      }
      const segs: GameObject[] = [];
      for (let i = 1; i < pts.length; i++) {
        const u = pts[i - 1]!, v = pts[i]!;
        for (const [tint, w] of [[0x9a6bff, 1.4], [0xffffff, 0.45]] as const) {
          const o = keep(host._image("fx_streak", u.x, u.y, depth + 3, tint));
          o.setOrigin(0, 0.5);
          o.setRotation(Math.atan2(v.y - u.y, v.x - u.x));
          o.setScale((Math.hypot(v.x - u.x, v.y - u.y) * 1.15) / 96, w * k);
          segs.push(o);
        }
      }
      scene.tweens.add({ targets: segs, alpha: { from: 1, to: 0 }, duration: life(110, left), ease: "Stepped", easeParams: [2], onComplete: () => segs.forEach(gone) });
      if (Math.random() < 0.35) {
        const c2 = center(), f = keep(host._image("fx_glow", c2.x, c2.y, depth + 3, 0xf2e8ff));
        f.setScale((size * 0.9) / 128);
        scene.tweens.add({ targets: f, alpha: { from: 0.7, to: 0 }, duration: life(90, left), onComplete: () => gone(f) });
      }
    });
  } else if (element === "dark") {
    // glowing violet smoke moving over its black face and off it, and darkness radiating from it in rings - seen
    const puff = art("puff_dark");
    let n = 0;
    spawn((left) => {
      const c2 = center(), a = Math.random() * Math.PI * 2, r = Math.random() * R * 0.85;
      const x = c2.x + Math.cos(a) * r, y = c2.y + Math.sin(a) * r;
      const o = image("puff_dark", x, y, depth + 2, "fx_soft", 0x8a3cff);
      const s = puff ? (R * 0.7) / puff.frameW : 1.6 * k;
      o.setScale(s);
      o.setRotation(Math.random() * Math.PI * 2);
      o.setAlpha(0);
      const t = life(720, left);
      scene.tweens.add({ targets: o, alpha: { from: 0, to: 0.95 }, duration: t * 0.35 });
      scene.tweens.add({ targets: o, y: y - R * 0.55, rotation: o.rotation + 1.2, scale: s * 1.7, duration: t });
      fadeOut(o, t * 0.45, { delay: t * 0.55 });
      if (n++ % 3 === 0) {
        // round 9: the darkness radiating off it is a painted dark puff swelling out, not a drawn ring (drawn
        // without the file)
        const ring = image("puff_dark", c2.x, c2.y, depth - 1, "fx_ring", 0x9a5cff);
        const unit = puff ? Math.max(puff.frameW, puff.frameH) * 0.7 : 128;
        ring.setScale((size * 0.9) / unit);
        if (puff) ring.setRotation(Math.random() * Math.PI * 2);
        scene.tweens.add({ targets: ring, scale: (size * 1.9) / unit, alpha: { from: 0.9, to: 0 }, duration: life(620, left), ease: "Quad.Out", onComplete: () => gone(ring) });
      }
    });
  }
}
