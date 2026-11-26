// ===========================================================================
//  monsterFx.ts - the monsters' own dark set (2026-10-08, the developer's night
//  list, block C): "a shared dark style for every monster - the witch too,
//  though she is water, very dark blue to violet - clearly apart from the
//  heroes', with its own images: dark smoke, violet and black flames, bones,
//  skulls, poison". Painted when the file is there (paintedVfx.ts mon_*,
//  dk_*), else a dark drawn burst; every picture moves - it grows, turns,
//  rises, orbits - nothing stands still.
//
//  WHAT EACH MONSTER LANDS WITH is spellLooks.ts MONSTER_FX: a kit (bone,
//  poison, stone, dirt, hex, boss) and a size.
//
//  AT THE BATTLE'S SPEED, as spellFx.ts: every duration over `pace`.
// ===========================================================================
import { paintedArt, type PaintedName } from "./paintedVfx";
import type { FxHost, FxSlot } from "./elementFx";
import { FRAMES, smokeImpact } from "./impactVariety";

/* eslint-disable @typescript-eslint/no-explicit-any -- Phaser objects, untyped as in spellFx.ts */
type GameObject = any;

export type MonsterKit = "bone" | "poison" | "stone" | "dirt" | "hex" | "boss" | "wail" | "golem" | "lich";
export type MonsterSize = "s" | "m" | "l";
/** A monster's burst, as a share of the struck body's height; the boss's MON_BOSS_MUL bigger. */
export const MON_SIZE: Readonly<Record<MonsterSize, number>> = { s: 0.55, m: 0.8, l: 1.05 };
export const MON_BOSS_MUL = 1.55;
/** The smoke a blow lands as, as a share of the burst's size (MON_SIZE): alone, and under a monster's own burst. */
export const MON_SMOKE_PX = 1.15;
export const MON_SMOKE_UNDER = 0.85;
/** The dark of the set: violet, a deep one, and the poison's green. */
export const MON_TINT = { violet: 0x9b4dff, deep: 0x2a0a4a, poison: 0x6fdc3a, smoke: 0x1c1024 };

const L = (ms: number, p: number) => ms / p;

export class MonsterFx {
  host: FxHost & { el?: unknown };
  constructor(host: FxHost) { this.host = host; }
  get scene() { return this.host.scene; }
  get pace() { return Math.max(1, this.host.pace || 1); }
  _art(name: PaintedName) { return paintedArt(this.scene, name); }

  /** A painted picture that grows from `from` of its size, turns a little and fades over `life` (1x). */
  _pop(name: PaintedName, x: number, y: number, depth: number, px: number, life: number, opts: { from?: number; turn?: number; delay?: number; ground?: boolean } = {}): boolean {
    const art = this._art(name);
    if (!art) return false;
    const p = this.pace, s1 = px / Math.max(art.frameW, art.frameH);
    const img = this.scene.add.image(x, y, art.key);
    img.setDepth(depth);
    const squash = opts.ground ? 0.36 : 1;
    img.setScale(s1 * (opts.from ?? 0.35), s1 * (opts.from ?? 0.35) * squash);
    const r0 = opts.ground ? 0 : (Math.random() - 0.5) * 0.5;
    img.setRotation(r0);
    img.setAlpha(opts.delay ? 0 : 1);
    const delay = L(opts.delay ?? 0, p);
    this.scene.tweens.add({ targets: img, scaleX: s1, scaleY: s1 * squash, delay, duration: L(life * 0.3, p), ease: "Quad.Out", onStart: () => img.setAlpha(1) });
    // lying on the floor it is squashed into an ellipse: turning it would tilt the ellipse, not spin the circle
    if (!opts.ground) this.scene.tweens.add({ targets: img, rotation: r0 + (opts.turn ?? 0.4), delay, duration: L(life, p), ease: "Sine.Out" });
    this.scene.tweens.add({ targets: img, alpha: 0, delay: delay + L(life * 0.35, p), duration: L(life * 0.65, p), ease: "Quad.In", onComplete: () => img.destroy() });
    return true;
  }

  /** `n` painted motes of `name` flung off (x, y). */
  _motes(name: PaintedName, x: number, y: number, slot: FxSlot, n: number, conf: Record<string, unknown>, px = 0.13): boolean {
    const art = this._art(name);
    if (!art || n <= 0) return false;
    const sc = (slot.bodyH * px) / Math.max(art.frameW, art.frameH);
    this.host._burst(x, y, art.key, slot.depth + 8, { scale: { start: sc, end: sc * 0.4 }, alpha: { start: 1, end: 0 }, ...conf }, n, true);
    return true;
  }

  /**
   * A MONSTER'S BLOW LANDING: its dark smoke (imp_smoke, cut anew each hit - impactVariety.ts; the boss's own vortex,
   * dk_hit, MON_BOSS_MUL bigger, a seal under the target and a ring of dark
   * running out) and its kit's pieces - bones, poison, stones, grave dirt, a
   * curse's violet flames. `over`: the striker's depth, so a blow struck from
   * in front is not hidden behind it. Returns false with no picture at all.
   */
  hit(slot: FxSlot, kit: MonsterKit, size: MonsterSize, fromLeft = true, over = 0, crit = false): boolean {
    const p = this.pace, k = slot.k, dir = fromLeft ? 1 : -1;
    const boss = kit === "boss";
    const px = slot.bodyH * MON_SIZE[size] * (boss ? MON_BOSS_MUL : 1) * (crit ? 1.25 : 1);
    const x = slot.x + dir * slot.bodyH * 0.05, y = slot.bodyY, d = Math.max(slot.depth, over) + 7;
    // 2026-10-11 (the developer): every monster's blow lands as dark formless smoke, a different cut each hit
    // (impactVariety.ts); the four with a burst of their own keep it, over a smaller smoke - the shared mon_hit
    // burst is gone (one same pattern on every hit)
    const own: PaintedName | null = boss ? "dk_hit" : kit === "wail" ? "bsh_hit" : kit === "golem" ? "bgl_hit" : kit === "lich" ? "lch_hit" : null;
    const smoke = smokeImpact(this.scene, "imp_smoke", x, y, d - (own ? 0.5 : 0), px * (own ? MON_SMOKE_UNDER : MON_SMOKE_PX), { pace: p, satellites: size === "s" ? 1 : 2, life: boss ? 620 : 520 });
    const drawn = (own ? this._pop(own, x, y, d, px, boss ? 620 : 460, { turn: dir * (boss ? 0.9 : 0.45) }) : false) || smoke
      || this._pop("mon_hit", x, y, d, px, 460, { turn: dir * 0.45 });
    if (!drawn) {
      // no picture: a dark drawn burst
      const g = this.host._image("fx_glow", x, y, d, MON_TINT.violet);
      g.setScale(px / 128);
      this.scene.tweens.add({ targets: g, alpha: { from: 1, to: 0 }, scale: (px * 1.3) / 128, duration: L(320, p), onComplete: () => g.destroy() });
    }
    const n = { s: 5, m: 8, l: 12 }[size];
    const out = { min: dir > 0 ? -80 * k : -300 * k, max: dir > 0 ? 300 * k : 80 * k };
    if (kit === "bone") {
      this._motes("mon_bones", x, y, slot, n, { lifespan: { min: 360, max: 600 }, speedX: out, speedY: { min: -300 * k, max: -60 * k }, gravityY: 1000 * k, rotate: { min: 0, max: 360 } });
      this._motes("mon_smoke", x, y, slot, Math.ceil(n / 3), { lifespan: { min: 420, max: 700 }, speedX: { min: -40 * k, max: 40 * k }, speedY: { min: -60 * k, max: -10 * k } }, 0.3);
      if (size === "l") this._pop("mon_skull", x, y - slot.bodyH * 0.2, d + 1, slot.bodyH * 0.35, 520, { from: 0.6, turn: dir * 0.5 });
    } else if (kit === "poison") {
      this._motes("mon_poison", x, y, slot, Math.ceil(n / 2), { lifespan: { min: 600, max: 900 }, speedX: { min: -40 * k, max: 40 * k }, speedY: { min: -70 * k, max: -20 * k } }, 0.3);
      // round 9: the drops thrown off are painted poison too; drawn drops only without it
      const thrown = { lifespan: { min: 320, max: 520 }, speedX: out, speedY: { min: -200 * k, max: -40 * k }, gravityY: 900 * k };
      if (!this._motes("mon_poison", x, y, slot, n, thrown, 0.14)) {
        this.host._burst(x, y, "fx_drop", d + 1, { ...thrown, scale: { start: 0.9 * k, end: 0.4 * k }, alpha: { start: 1, end: 0 }, tint: [MON_TINT.poison, 0x2f6a14] }, n, true);
      }
    } else if (kit === "stone") {
      this._motes("mon_smoke", slot.gx, slot.footY - 4, slot, n, { x: { min: -slot.bodyH * 0.25, max: slot.bodyH * 0.25 }, lifespan: { min: 420, max: 700 }, speedX: { min: -120 * k, max: 120 * k }, speedY: { min: -60 * k, max: -10 * k } }, 0.32);
      // round 9: the stones are painted (the grave dirt's clods); drawn balls only without it
      const stones = { lifespan: { min: 340, max: 560 }, speedX: out, speedY: { min: -260 * k, max: -60 * k }, gravityY: 1100 * k, rotate: { min: 0, max: 360 } };
      if (!this._motes("mon_dirt", x, y, slot, n, stones, 0.14)) {
        this.host._burst(x, y, "fx_ball", d + 1, { ...stones, scale: { start: 0.45 * k, end: 0.35 * k }, alpha: { start: 1, end: 0.5 }, tint: 0x4a4550 }, n, true);
      }
    } else if (kit === "dirt") {
      this._motes("mon_dirt", slot.gx, slot.footY - 6, slot, Math.ceil(n * 0.75), { lifespan: { min: 380, max: 620 }, speedX: out, speedY: { min: -320 * k, max: -120 * k }, gravityY: 1100 * k, rotate: { min: 0, max: 360 } }, 0.2);
      this._motes("mon_smoke", slot.gx, slot.footY - 4, slot, Math.ceil(n / 2), { x: { min: -slot.bodyH * 0.2, max: slot.bodyH * 0.2 }, lifespan: { min: 420, max: 700 }, speedY: { min: -50 * k, max: -10 * k } }, 0.3);
    } else if (kit === "wail") {
      // the banshee: wisps of ghost mist torn off the blow and drifting up
      this._motes("bsh_wisp", x, y, slot, n, { x: { min: -slot.bodyH * 0.2, max: slot.bodyH * 0.2 }, lifespan: { min: 420, max: 760 }, speedX: { min: out.min * 0.4, max: out.max * 0.4 }, speedY: { min: -170 * k, max: -40 * k } }, 0.22);
    } else if (kit === "golem") {
      // the bone golem (2026-10-08, the developer: "heavy bone blows"): bone splinters thrown off the blow, the
      // earth's dust rolling out at the feet; his slam (size l) cracks the ground open under the one it falls on
      this._motes("mon_bones", x, y, slot, n, { lifespan: { min: 380, max: 640 }, speedX: out, speedY: { min: -320 * k, max: -80 * k }, gravityY: 1100 * k, rotate: { min: 0, max: 360 } });
      this._motes("bgl_dust", slot.gx, slot.footY - 4, slot, Math.ceil(n / 2), { x: { min: -slot.bodyH * 0.3, max: slot.bodyH * 0.3 }, lifespan: { min: 460, max: 760 }, speedX: { min: -140 * k, max: 140 * k }, speedY: { min: -60 * k, max: -10 * k } }, 0.34);
      if (size === "l") this.quake(slot);
    } else if (kit === "lich") {
      // the lich (2026-10-09): souls torn out of the blow, rising
      this._motes("lch_soul", x, y, slot, n, { x: { min: -slot.bodyH * 0.25, max: slot.bodyH * 0.25 }, lifespan: { min: 440, max: 780 }, speedX: { min: out.min * 0.3, max: out.max * 0.3 }, speedY: { min: -200 * k, max: -60 * k } }, 0.2);
    } else if (kit === "hex") {
      this._motes("mon_flame", x, y, slot, n, { x: { min: -slot.bodyH * 0.2, max: slot.bodyH * 0.2 }, lifespan: { min: 360, max: 620 }, speedY: { min: -180 * k, max: -60 * k } }, 0.16);
    } else {
      // the boss: violet flames up and a seal turning under the target (round 9: no drawn ring of dark any more)
      this._motes("mon_flame", x, y, slot, n + 4, { x: { min: -slot.bodyH * 0.3, max: slot.bodyH * 0.3 }, lifespan: { min: 420, max: 720 }, speedY: { min: -220 * k, max: -80 * k } }, 0.2);
      this._pop("dk_rune", slot.gx, slot.footY, slot.depth - 1, slot.bodyH * (size === "l" ? 1.9 : 1.4), 820, { from: 0.5, turn: 1.2, ground: true });
    }
    return true;
  }

  /**
   * WITCH 1's SKULL (the developer: "a violet skull instead of the ball"; 2026-10-11: "the skulls smaller, they
   * turn and 'look' at the target, dark smoke behind them like an exhaust"): a skull painted from the side
   * (wch_skull, facing right) flown from `from` to `to` over `duration` (paced). It leaves turned any way and
   * swings round to face the target over the first WCH_SKULL_TURN of the flight, then holds its gaze - kept
   * upright, mirrored when it flies leftwards - bobbing a little; dark smoke (imp_smoke, a piece a puff)
   * pours out behind it. `onArrive` as it gets there. Without the side skull, the old front one; without
   * either, a dark glow.
   */
  skullShot(from: { x: number; y: number; k: number; depth: number }, to: { x: number; y: number; k: number; depth: number }, duration: number, onArrive: () => void, scale = 1) {
    const p = this.pace, side = this._art("wch_skull"), art = side ?? this._art("mon_skull"), d = Math.max(from.depth, to.depth) + 6;
    const px = WCH_SKULL_PX * scale;
    const skull = art ? this.scene.add.image(from.x, from.y, art.key) : this.host._image("fx_glow", from.x, from.y, d, MON_TINT.violet);
    skull.setDepth(d);
    const s0 = art ? px / Math.max(art.frameW, art.frameH) : 0.4;
    skull.setScale(s0 * from.k);
    const dx = to.x - from.x, dy = to.y - from.y;
    // the gaze: along the flight, upright - a skull flying leftwards is the right-facing picture mirrored
    const left = dx < 0, aim = left ? Math.atan2(-dy, -dx) : Math.atan2(dy, dx);
    const r0 = aim + (Math.random() < 0.5 ? -1 : 1) * (1.6 + Math.random() * 1.2);
    const smoke = this._art("imp_smoke");
    const trail = smoke ? this.scene.add.particles(0, 0, smoke.key, {
      frame: Array.from({ length: smoke.frames }, (_, i) => i), lifespan: L(520, p), frequency: L(10, p),
      speed: { min: 4 * p, max: 18 * p }, rotate: { min: 0, max: 360 },
      scale: { start: (px * 0.9 * from.k) / Math.max(smoke.frameW, smoke.frameH), end: (px * 1.7 * from.k) / Math.max(smoke.frameW, smoke.frameH) },
      alpha: { start: 0.6, end: 0 },
    }).setDepth(d - 1) : null;
    trail?.startFollow(skull);
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Sine.In",
      onUpdate: (tw: GameObject) => {
        const t = tw.getValue(), turn = Math.min(1, t / WCH_SKULL_TURN), e = 1 - (1 - turn) ** 3;
        skull.setPosition(from.x + dx * t, from.y + dy * t + Math.sin(t * Math.PI * 4) * 4 * from.k);
        skull.setRotation(r0 + (aim - r0) * e + Math.sin(t * Math.PI * 5) * 0.08);
        const sc = s0 * (from.k + (to.k - from.k) * t) * (1 + 0.2 * t);
        skull.setScale(side && left ? -sc : sc, sc);
      },
      onComplete: () => {
        if (trail) { trail.stop(); this.scene.time.delayedCall(L(480, p), () => trail.destroy()); }
        skull.destroy();
        onArrive();
      },
    });
  }

  /**
   * WITCH 2's PLAGUE (the developer: "violet skulls en masse, or a sign of the
   * plague and disease"): three skulls fly at each target, one after another,
   * and the plague's sigil opens over its head as they arrive - turning,
   * pulsing and gone. All of it lands in `duration` (paced): `onArrive`.
   */
  plague(from: { x: number; y: number; k: number; depth: number }, far: readonly FxSlot[], duration: number, onArrive: () => void) {
    let left = far.length * 3;
    if (!left) { this.scene.time.delayedCall(duration, onArrive); return; }
    far.forEach((s) => {
      for (let j = 0; j < 3; j++) {
        const lead = (duration * 0.18 * j);
        const to = { x: s.x + (j - 1) * s.bodyH * 0.18, y: s.bodyY - s.bodyH * 0.05 * j, k: s.k, depth: s.depth };
        this.scene.time.delayedCall(lead, () => this.skullShot(from, to, duration - lead, () => { if (--left === 0) onArrive(); }, 0.8));
      }
      this.scene.time.delayedCall(duration * 0.7, () => {
        // round 8, the developer: "mon_plague on the ground under the target as a pedestal, not over the figure -
        // it got in the way of the HP and SPD bars": lying on the floor, as the death knight's rune does
        this._pop("mon_plague", s.gx, s.footY, s.depth - 1, s.bodyH * 1.3, 900, { from: 0.4, ground: true });
      });
    });
  }

  /**
   * WITCH 3's CURSE (the developer: "many skulls turning round every enemy, on several tiers if you like";
   * 2026-10-11: "the skulls spin as she casts, then explode darkly - only then the damage"): round each of
   * `far`, MON_RING_TIERS rings of side skulls (wch_skull, each facing the way it circles) spin round the body
   * at different heights and in turn opposite ways - in front on the near side, behind on the far - faster
   * and tighter as `spinMs` (paced) runs out, violet flames rising from its feet. At `spinMs` - the hit's own
   * moment (BattleSpriteScene passes it from hitTiming.ts) - they burst: each skull flung outward and gone,
   * and a dark blast of smoke (impactVariety.ts) over the body.
   */
  skullRings(far: readonly FxSlot[], spinMs: number) {
    const side = this._art("wch_skull"), art = side ?? this._art("mon_skull");
    for (const s of far) {
      const skulls: { o: GameObject; tier: number; i: number; sc: number }[] = [];
      for (let tier = 0; tier < MON_RING_TIERS; tier++) {
        for (let i = 0; i < MON_RING_SKULLS; i++) {
          const o = art ? this.scene.add.image(s.gx, s.footY, art.key) : this.host._image("fx_soft", s.gx, s.footY, s.depth, MON_TINT.violet);
          const sc = art ? (s.bodyH * (0.17 - tier * 0.025)) / Math.max(art.frameW, art.frameH) : 1.2 * s.k;
          o.setScale(sc);
          o.setAlpha(0);
          skulls.push({ o, tier, i, sc });
        }
      }
      this._motes("mon_flame", s.gx, s.footY - 4, s, 10, { x: { min: -s.bodyH * 0.3, max: s.bodyH * 0.3 }, lifespan: { min: 500, max: 800 }, speedY: { min: -140 * s.k, max: -60 * s.k } }, 0.15);
      const at = (tier: number, i: number, t: number) => {
        const way = tier % 2 ? -1 : 1;
        // ever faster: the angle grows with t squared - the spin quickens towards the blast
        const a = way * (t * 0.6 + t * t * 1.4) * Math.PI * 2 + (i / MON_RING_SKULLS) * Math.PI * 2 + tier * 0.6;
        const rx = s.bodyH * (0.48 - tier * 0.08) * (1 - 0.25 * t), ry = rx * 0.32;
        return { a, way, x: s.gx + Math.cos(a) * rx, y: s.footY - s.bodyH * (0.3 + tier * 0.32) + Math.sin(a) * ry };
      };
      this.scene.tweens.addCounter({
        from: 0, to: 1, duration: spinMs, ease: "Linear",
        onUpdate: (tw: GameObject) => {
          const t = tw.getValue(), fade = Math.min(1, t / 0.15);
          for (const { o, tier, i, sc } of skulls) {
            const q = at(tier, i, t);
            o.setPosition(q.x, q.y);
            o.setDepth(Math.sin(q.a) > 0 ? s.depth + 6 : s.depth - 0.5);
            o.setAlpha(fade * (Math.sin(q.a) > 0 ? 1 : 0.7));
            // facing the way it circles: on the near side it runs one way across the screen, on the far the other
            const goesRight = q.way * -Math.sin(q.a) > 0;
            o.setScale(side && !goesRight ? -sc : sc, sc);
            o.setRotation(Math.cos(q.a) * 0.25 * q.way);
          }
        },
        onComplete: () => {
          const p = this.pace;
          for (const { o, sc } of skulls) {
            const dxo = o.x - s.gx, dyo = o.y - (s.footY - s.bodyH * 0.6), n = Math.hypot(dxo, dyo) || 1;
            this.scene.tweens.add({
              targets: o, x: o.x + (dxo / n) * s.bodyH * 0.5, y: o.y + (dyo / n) * s.bodyH * 0.35, alpha: 0,
              scaleY: sc * 1.4, scaleX: o.scaleX * 1.4, duration: L(220, p), ease: "Quad.Out", onComplete: () => o.destroy(),
            });
          }
          smokeImpact(this.scene, "imp_smoke", s.gx, s.footY - s.bodyH * 0.55, s.depth + 7, s.bodyH * WCH_BLAST_PX, { pace: p, satellites: 3, life: 700, rise: 0.2 });
          this._motes("mon_flame", s.gx, s.footY - s.bodyH * 0.55, s, 12, { lifespan: { min: 300, max: 520 }, speed: { min: 120 * s.k, max: 320 * s.k }, angle: { min: 0, max: 360 } }, 0.16);
        },
      });
    }
  }

  /**
   * BANSHEE 1's SCREAM (2026-10-08, the developer: "a scream, ghostly waves"):
   * BSH_WAVES crescents of spectral mist (bsh_wave) leave her mouth one after
   * another and fly at the one she screams at, each growing as it goes, the
   * crescent leading; wisps of ghost mist torn off at her mouth. All of it
   * reaches the target in `duration` (paced): `onArrive` then. Without the
   * picture nothing flies and the blow still lands on time.
   */
  shriek(mouth: { x: number; y: number; k: number; depth: number }, to: { x: number; y: number; k: number; depth: number }, duration: number, onArrive: () => void) {
    this.scene.time.delayedCall(duration, onArrive);
    const art = this._art("bsh_wave");
    if (!art) return;
    const d = Math.max(mouth.depth, to.depth) + 6, dx = to.x - mouth.x, dy = to.y - mouth.y;
    // the crescent is painted at the picture's left end with its mist trailing right: it leads when
    // the picture's left points where it flies
    const rot = Math.atan2(dy, dx) + Math.PI;
    const s0 = (80 * mouth.k) / art.frameW, s1 = (260 * to.k) / art.frameW;
    this._motes("bsh_wisp", mouth.x, mouth.y, { bodyH: 120 * mouth.k, depth: d - 8 } as FxSlot, 4,
      { lifespan: { min: 300, max: 520 }, speedX: { min: -50 * mouth.k, max: 50 * mouth.k }, speedY: { min: -60 * mouth.k, max: 10 * mouth.k } }, 0.3);
    for (let j = 0; j < BSH_WAVES; j++) {
      const lead = duration * BSH_WAVE_LEAD * j, fly = duration - lead, shrink = 1 - j * 0.14;
      const w = this.scene.add.image(mouth.x, mouth.y, art.key);
      w.setDepth(d - j * 0.1);
      w.setRotation(rot);
      w.setAlpha(0);
      w.setScale(s0 * shrink);
      this.scene.tweens.addCounter({
        from: 0, to: 1, delay: lead, duration: fly, ease: "Sine.In",
        onUpdate: (tw: GameObject) => {
          const t = tw.getValue(), s = (s0 + (s1 - s0) * t) * shrink;
          w.setPosition(mouth.x + dx * t, mouth.y + dy * t);
          w.setScale(s, s * (1 + 0.15 * Math.sin(t * Math.PI * 3)));
          w.setAlpha(Math.min(1, t * 6) * (t > 0.85 ? (1 - t) / 0.15 : 1) * (0.95 - j * 0.12));
        },
        onComplete: () => w.destroy(),
      });
    }
  }

  /**
   * BANSHEE 2's KEENING (the developer: "ghostly waves, veils"): to every one
   * of `far` a band of spectral mist (bsh_mist) rolls from her mouth, swelling
   * and rippling as it goes, a veil (bsh_veil) a step behind it; both arrive
   * in `duration` (paced) - `onArrive` - and stay a moment over the body,
   * drifting up and fading.
   */
  keen(mouth: { x: number; y: number; k: number; depth: number }, far: readonly FxSlot[], duration: number, onArrive: () => void) {
    this.scene.time.delayedCall(duration, onArrive);
    const p = this.pace;
    const layers = [
      { name: "bsh_mist" as PaintedName, lead: 0, size0: 60, size1: 1.5, dd: 0 },
      { name: "bsh_veil" as PaintedName, lead: 0.22, size0: 50, size1: 1.1, dd: -0.2 },
    ];
    for (const s of far) {
      const d = Math.max(mouth.depth, s.depth) + 6, dx = s.x - mouth.x, dy = s.bodyY - mouth.y;
      const tilt = Math.atan2(dy, dx) * 0.25;
      for (const ly of layers) {
        const art = this._art(ly.name);
        if (!art) continue;
        const big = Math.max(art.frameW, art.frameH), px0 = ly.size0 * mouth.k, px1 = s.bodyH * ly.size1;
        const lead = duration * ly.lead;
        const m = this.scene.add.image(mouth.x, mouth.y, art.key);
        m.setDepth(d + ly.dd);
        m.setAlpha(0);
        m.setRotation(tilt);
        m.setScale(px0 / big);
        this.scene.tweens.addCounter({
          from: 0, to: 1, delay: lead, duration: duration - lead, ease: "Sine.InOut",
          onUpdate: (tw: GameObject) => {
            const t = tw.getValue(), px = px0 + (px1 - px0) * t, ripple = Math.sin(t * Math.PI * 4);
            m.setPosition(mouth.x + dx * t, mouth.y + dy * t + Math.sin(t * Math.PI * 2) * 8 * s.k);
            m.setScale((px / big) * (1 + 0.12 * ripple), (px / big) * (1 - 0.1 * ripple));
            m.setAlpha(Math.min(1, t * 5) * 0.92);
          },
          onComplete: () => {
            // over the body a moment, then up and gone
            this.scene.tweens.add({ targets: m, y: m.y - s.bodyH * 0.35, alpha: 0, rotation: tilt + 0.15, duration: L(520, p), ease: "Quad.In", onComplete: () => m.destroy() });
          },
        });
      }
    }
  }

  /**
   * BANSHEE 3's DEATH VEIL (the developer: "veils"): a shroud of ghost mist
   * (bsh_veil) appears high over its one victim and falls onto it over
   * `duration` (paced), widening as it wraps the body, wisps falling with it;
   * her wailing face (bsh_wail) opens over the victim's chest as the veil
   * closes - over its head it sat under the HP bar and the effect pills - and
   * both fade after the blow (`onArrive`, at `duration`).
   */
  deathVeil(to: FxSlot, duration: number, onArrive: () => void) {
    this.scene.time.delayedCall(duration, onArrive);
    const p = this.pace, d = to.depth + 7, art = this._art("bsh_veil");
    if (art) {
      const big = Math.max(art.frameW, art.frameH), px = to.bodyH * 1.25;
      const y0 = to.footY - to.bodyH * 1.75, y1 = to.footY - to.bodyH * 0.55;
      const v = this.scene.add.image(to.gx, y0, art.key);
      v.setDepth(d);
      v.setAlpha(0);
      v.setScale((px / big) * 0.65, (px / big) * 1.1);
      this.scene.tweens.addCounter({
        from: 0, to: 1, duration, ease: "Quad.In",
        onUpdate: (tw: GameObject) => {
          const t = tw.getValue();
          v.setPosition(to.gx + Math.sin(t * Math.PI * 2) * to.bodyH * 0.04, y0 + (y1 - y0) * t);
          v.setScale((px / big) * (0.65 + 0.45 * t), (px / big) * (1.1 - 0.2 * t));
          v.setRotation(Math.sin(t * Math.PI * 3) * 0.08);
          v.setAlpha(Math.min(1, t * 3) * 0.95);
        },
        onComplete: () => this.scene.tweens.add({ targets: v, alpha: 0, y: v.y + to.bodyH * 0.1, duration: L(560, p), ease: "Quad.In", onComplete: () => v.destroy() }),
      });
      this.scene.time.delayedCall(duration * 0.3, () => this._motes("bsh_wisp", to.gx, y0 + (y1 - y0) * 0.4, to, 6,
        { x: { min: -to.bodyH * 0.3, max: to.bodyH * 0.3 }, lifespan: { min: 380, max: 640 }, speedY: { min: 40 * to.k, max: 140 * to.k } }, 0.18));
    }
    this.scene.time.delayedCall(duration * BSH_FACE_AT, () => {
      this._pop("bsh_wail", to.gx, to.footY - to.bodyH * 0.62, d + 2, to.bodyH * 0.85, 1000, { from: 0.4, turn: 0 });
    });
  }

  /**
   * BONE GOLEM 3's SLAM LANDING: the ground cracks open in a crater under the
   * one it falls on (bgl_quake, lying on the floor), a ring of the earth's
   * dust runs out over the floor round it, and the ground's dust goes up.
   */
  quake(slot: FxSlot) {
    const k = slot.k;
    this._pop("bgl_quake", slot.gx, slot.footY, slot.depth - 1, slot.bodyH * GOLEM_QUAKE_PX, 900, { from: 0.4, ground: true });
    const dust = this._art("bgl_dust");
    if (!dust) return;
    const sc = (slot.bodyH * 0.42) / Math.max(dust.frameW, dust.frameH);
    for (let i = 0; i < GOLEM_DUST_RING; i++) {
      const a = (i / GOLEM_DUST_RING) * Math.PI * 2, rx = slot.bodyH * 1.1, ry = rx * 0.36;
      const puff = this.scene.add.image(slot.gx, slot.footY, dust.key);
      puff.setDepth(Math.sin(a) > 0 ? slot.depth + 2 : slot.depth - 0.5);
      puff.setScale(sc * 0.4);
      puff.setAlpha(0.95);
      this.scene.tweens.add({
        targets: puff, x: slot.gx + Math.cos(a) * rx, y: slot.footY + Math.sin(a) * ry - 6 * k, scale: sc,
        alpha: 0, duration: L(700, this.pace), ease: "Quad.Out", onComplete: () => puff.destroy(),
      });
    }
  }

  /**
   * BONE GOLEM 3's LANDING (2026-10-11, the developer: "add dust on the landing"): as his feet come back to the
   * floor from his leap (spellLooks.ts GOLEM_LAND_AT) the ground's dust bursts out from under him - a ring of
   * it running out over the floor and puffs thrown up - at HIS feet, before the slam's own crater under the
   * one it falls on.
   */
  landDust(at: FxSlot) {
    const dust = this._art("bgl_dust");
    if (!dust) return;
    const k = at.k, sc = (at.bodyH * 0.5) / Math.max(dust.frameW, dust.frameH);
    for (let i = 0; i < GOLEM_LAND_PUFFS; i++) {
      const a = (i / GOLEM_LAND_PUFFS) * Math.PI * 2 + Math.random() * 0.4, rx = at.bodyH * 0.9, ry = rx * 0.34;
      const puff = this.scene.add.image(at.gx, at.footY, dust.key);
      puff.setDepth(Math.sin(a) > 0 ? at.depth + 2 : at.depth - 0.5);
      puff.setScale(sc * 0.35);
      puff.setAlpha(0.95);
      this.scene.tweens.add({
        targets: puff, x: at.gx + Math.cos(a) * rx, y: at.footY + Math.sin(a) * ry - 4 * k, scale: sc,
        alpha: 0, duration: L(620, this.pace), ease: "Quad.Out", onComplete: () => puff.destroy(),
      });
    }
    this._motes("bgl_dust", at.gx, at.footY - 6, at, 6, { x: { min: -at.bodyH * 0.4, max: at.bodyH * 0.4 }, lifespan: { min: 420, max: 700 }, speedY: { min: -160 * k, max: -50 * k } }, 0.3);
  }

  /**
   * BONE GOLEM 3's GATHERING (the developer: "a charged blow, with its charging
   * and a massive landing"): from his crouch to his leap the earth gathers
   * round him - a vortex of amber dust (bgl_charge) behind his body, growing
   * and turning ever faster, the ground's dust drawn up at his feet - and as
   * he leaps, `ms` later (paced), it bursts and is gone.
   */
  gather(at: FxSlot, ms: number) {
    const p = this.pace, art = this._art("bgl_charge");
    if (!art) return;
    const big = Math.max(art.frameW, art.frameH), px = at.bodyH * 1.45;
    const v = this.scene.add.image(at.x, at.bodyY, art.key);
    v.setDepth(at.depth - 1);
    v.setAlpha(0);
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration: ms, ease: "Linear",
      onUpdate: (tw: GameObject) => {
        const t = tw.getValue();
        v.setScale((px / big) * (0.4 + 0.6 * t));
        // ever faster: GOLEM_GATHER_TURNS turns in all, most of them at the end
        v.setRotation(-t * t * Math.PI * 2 * GOLEM_GATHER_TURNS);
        v.setAlpha(Math.min(1, t * 4) * 0.9);
      },
      onComplete: () => {
        this._motes("bgl_dust", at.x, at.footY - 6, at, 6, { x: { min: -at.bodyH * 0.35, max: at.bodyH * 0.35 }, lifespan: { min: 420, max: 700 }, speedY: { min: -220 * at.k, max: -80 * at.k } }, 0.3);
        this.scene.tweens.add({ targets: v, alpha: 0, scale: v.scaleX * 1.35, rotation: v.rotation - 1.2, duration: L(260, p), ease: "Quad.Out", onComplete: () => v.destroy() });
      },
    });
    this.scene.time.delayedCall(ms * 0.25, () => this._motes("bgl_dust", at.x, at.footY - 4, at, 4,
      { x: { min: -at.bodyH * 0.5, max: at.bodyH * 0.5 }, lifespan: { min: 500, max: 800 }, speedX: { min: -40 * at.k, max: 40 * at.k }, speedY: { min: -70 * at.k, max: -20 * at.k } }, 0.26));
  }

  /**
   * BONE GOLEM 2's WARD (the developer: "a defense buff as a bone aura or a
   * carapace"): as his DEF buff lands on a fighter, GOLEM_WARD_PLATES ribs
   * (bgl_rib - 2026-10-11, the developer: "the things like halved coffee beans
   * away or redone": they were bgl_plate) fly in from round it onto an upright
   * ring about its body, each laid along the ring, close into a cage, hold and fade. The
   * buff's own symbols and arrows (spellFx.ts buff) come with it as with every
   * buff. Without the picture there is no shell; the buff still shows.
   */
  ward(slot: FxSlot) {
    const p = this.pace, art = this._art("bgl_rib");
    if (!art) return;
    const big = Math.max(art.frameW, art.frameH), sc = (slot.bodyH * 0.5) / big;
    const cx = slot.gx, cy = slot.footY - slot.bodyH * 0.5, rx = slot.bodyH * 0.42, ry = slot.bodyH * 0.56;
    for (let i = 0; i < GOLEM_WARD_PLATES; i++) {
      const a = (i / GOLEM_WARD_PLATES) * Math.PI * 2 - Math.PI / 2;
      const x1 = cx + Math.cos(a) * rx, y1 = cy + Math.sin(a) * ry;
      const x0 = cx + Math.cos(a) * rx * 2.2, y0 = cy + Math.sin(a) * ry * 1.8;
      const plate = this.scene.add.image(x0, y0, art.key);
      // the plates on the ring's lower half pass before the body, the upper behind it
      plate.setDepth(Math.sin(a) > 0 ? slot.depth + 6 : slot.depth - 0.5);
      // the rib is painted standing: turned by its angle on the ring, it lies along the ring
      plate.setRotation(a);
      plate.setScale(sc * 0.6);
      plate.setAlpha(0);
      const delay = L(i * 40, p);
      this.scene.tweens.add({ targets: plate, x: x1, y: y1, scale: sc, alpha: 1, delay, duration: L(320, p), ease: "Back.Out" });
      this.scene.tweens.add({
        targets: plate, alpha: 0, scale: sc * 1.08, delay: delay + L(320 + GOLEM_WARD_HOLD_MS, p), duration: L(420, p), ease: "Quad.In",
        onComplete: () => plate.destroy(),
      });
    }
  }

  /**
   * THE DEATH KNIGHT'S DRAIN (the developer: "instead of today's wave, violet
   * lines go out to the enemies; when they arrive, violet spirals turn round
   * each of them; after a while quick lines run back to the knight and he is
   * healed by them"). `outMs`: from now until the lines arrive (paced);
   * `holdMs`: the spirals; `backMs`: the lines home. Drawn with the beams of
   * elementFx (dark) and the soul wisp (dk_soul).
   */
  drain(caster: FxSlot, far: readonly FxSlot[], outMs: number, holdMs: number, backMs: number) {
    const p = this.pace, el = this.host.el as { beam?: (...a: unknown[]) => unknown } | undefined;
    const at = { x: caster.x, y: caster.bodyY };
    for (const s of far) {
      el?.beam?.(at, { x: s.x, y: s.bodyY }, "dark", { k: caster.k, depth: Math.max(caster.depth, s.depth) + 5, growMs: outMs * p, holdMs: 60, fadeMs: 160, thick: 0.8 });
      this.scene.time.delayedCall(outMs, () => this.spiral(s, holdMs));
      this.scene.time.delayedCall(outMs + holdMs, () => this.soulHome(s, caster, backMs));
    }
    this.scene.time.delayedCall(outMs + holdMs + backMs, () => this.healFlash(caster));
  }

  /**
   * Violet spirals winding up round a fighter for `ms` (paced). Round 9: one
   * strand painted souls (dk_soul), the other painted dark puffs; a drawn
   * mote only where its picture is missing.
   */
  spiral(s: FxSlot, ms: number) {
    const rx = s.bodyH * 0.45, ry = rx * 0.32;
    for (let strand = 0; strand < 2; strand++) {
      // 2026-10-11: the dark strand is the impact's smoke, half seen and formless (it was puff_dark - "too visible")
      const smoke = strand ? this._art("imp_smoke") : null;
      const art = smoke ?? this._art(strand ? "puff_dark" : "dk_soul");
      for (let j = 0; j < 7; j++) {
        const m = art ? this.scene.add.image(s.gx, s.footY, art.key, smoke ? FRAMES.pick(smoke.key, smoke.frames) : undefined).setDepth(s.depth + 6) : this.host._image("fx_soft", s.gx, s.footY, s.depth + 6, strand ? 0xd2a8ff : MON_TINT.violet);
        m.setScale(art ? (s.bodyH * (smoke ? 0.3 : strand ? 0.12 : 0.16)) / Math.max(art.frameW, art.frameH) : 1.1 * s.k);
        if (smoke) m.setRotation(Math.random() * Math.PI * 2);
        m.setAlpha(0);
        this.scene.tweens.addCounter({
          from: 0, to: 1, delay: (ms * 0.08 * j), duration: ms * 0.9, ease: "Sine.Out",
          onUpdate: (tw: GameObject) => {
            const v = tw.getValue(), a = v * Math.PI * 4 + strand * Math.PI + j * 0.4;
            m.setPosition(s.gx + rx * Math.cos(a), s.footY - v * s.bodyH * 1.1 + ry * Math.sin(a));
            m.setDepth(Math.sin(a) > 0 ? s.depth + 6 : s.depth - 0.5);
            m.setAlpha(Math.sin(v * Math.PI) * (smoke ? DK_SMOKE_ALPHA : 1));
          },
          onComplete: () => m.destroy(),
        });
      }
    }
  }

  /** A soul wisp and a thin dark line racing from `s` back to the knight in `ms` (paced). */
  soulHome(s: FxSlot, caster: FxSlot, ms: number) {
    const art = this._art("dk_soul");
    const from = { x: s.x, y: s.bodyY }, to = { x: caster.x, y: caster.bodyY };
    const el = this.host.el as { beam?: (...a: unknown[]) => unknown } | undefined;
    el?.beam?.(from, to, "dark", { k: s.k, depth: Math.max(caster.depth, s.depth) + 5, growMs: ms * this.pace, holdMs: 40, fadeMs: 140, thick: 0.45 });
    const w = art ? this.scene.add.image(from.x, from.y, art.key) : this.host._image("fx_soft", from.x, from.y, s.depth + 6, 0xd2a8ff);
    w.setDepth(Math.max(caster.depth, s.depth) + 7);
    w.setScale(art ? (s.bodyH * 0.4) / Math.max(art.frameW, art.frameH) : 1.4 * s.k);
    w.setRotation(Math.atan2(from.y - to.y, from.x - to.x));
    this.scene.tweens.add({ targets: w, x: to.x, y: to.y, duration: ms, ease: "Quad.In", onComplete: () => w.destroy() });
  }

  /** The knight healed by what came back: a violet glow and motes rising off him. */
  healFlash(caster: FxSlot) {
    const p = this.pace, k = caster.k;
    const g = this.host._image("fx_glow", caster.x, caster.bodyY, caster.depth + 6, MON_TINT.violet);
    g.setScale((caster.bodyH * 1.3) / 128);
    this.scene.tweens.add({ targets: g, alpha: { from: 0.9, to: 0 }, scale: (caster.bodyH * 1.7) / 128, duration: L(DRAIN_GLOW_MS, p), ease: "Quad.Out", onComplete: () => g.destroy() });
    // round 9: the motes rising off him are painted dark puffs; drawn motes only without the picture
    const rise = { x: { min: -caster.bodyH * 0.3, max: caster.bodyH * 0.3 }, lifespan: { min: 240, max: 360 }, speedY: { min: -200 * k, max: -80 * k } };
    const smoke = this._art("imp_smoke");
    if (smoke) {
      // 2026-10-11: formless and half seen, as the drain's strand
      this.host._burst(caster.gx, caster.footY, smoke.key, caster.depth + 6, { ...rise, frame: Array.from({ length: smoke.frames }, (_, i) => i), rotate: { min: 0, max: 360 },
        scale: { start: (caster.bodyH * 0.3) / smoke.frameW, end: (caster.bodyH * 0.4) / smoke.frameW }, alpha: { start: DK_SMOKE_ALPHA, end: 0 } } as never, 8, true);
    } else if (!this._motes("puff_dark", caster.gx, caster.footY, caster, 12, rise, 0.13)) {
      this.host._burst(caster.gx, caster.footY, "fx_soft", caster.depth + 6, { ...rise, scale: { start: 1.2 * k, end: 0 }, alpha: { start: 1, end: 0 }, tint: [MON_TINT.violet, 0xd2a8ff] }, 16);
    }
  }

  /**
   * THE LICH'S SOUL BOLT (2026-10-09): a bolt of soul fire (lch_bolt) flown
   * from `from` to `to` in `duration` (paced), its head leading, growing a
   * little, souls (lch_soul) shed behind it; `onArrive` as it gets there.
   * Without the picture nothing flies and the blow still lands on time.
   */
  soulBolt(from: { x: number; y: number; k: number; depth: number }, to: { x: number; y: number; k: number; depth: number }, duration: number, onArrive: () => void) {
    this.scene.time.delayedCall(duration, onArrive);
    const art = this._art("lch_bolt");
    if (!art) return;
    const p = this.pace, d = Math.max(from.depth, to.depth) + 6, dx = to.x - from.x, dy = to.y - from.y;
    // painted with its head at the picture's right: it leads when the picture's right points where it flies
    const s0 = (LICH_BOLT_PX * from.k) / art.frameW;
    const b = this.scene.add.image(from.x, from.y, art.key);
    b.setDepth(d);
    b.setRotation(Math.atan2(dy, dx));
    b.setScale(s0 * 0.5);
    b.setAlpha(0);
    const soul = this._art("lch_soul");
    const trail = soul ? this.scene.add.particles(0, 0, soul.key, {
      lifespan: L(380, p), frequency: L(30, p), speed: { min: 6 * p, max: 26 * p },
      scale: { start: (22 * from.k) / Math.max(soul.frameW, soul.frameH), end: 0 }, alpha: { start: 0.85, end: 0 },
    }).setDepth(d - 1) : null;
    trail?.startFollow(b);
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Sine.In",
      onUpdate: (tw: GameObject) => {
        const t = tw.getValue();
        b.setPosition(from.x + dx * t, from.y + dy * t);
        b.setScale(s0 * (0.5 + 0.7 * Math.min(1, t * 2)) * ((from.k + (to.k - from.k) * t) / from.k));
        b.setAlpha(Math.min(1, t * 6));
      },
      onComplete: () => {
        if (trail) { trail.stop(); this.scene.time.delayedCall(L(420, p), () => trail.destroy()); }
        b.destroy();
      },
    });
  }

  /**
   * THE LICH'S BONE HANDS (2026-10-11, the developer: "Spell 2: at the end of the swing 2-3 grey bone hands grow
   * out of the ground by the target, hug it, and then the damage"): round each of `far`, 2 or 3 hands of bone
   * (lch_hand, a different hand each - its strip holds three) burst up out of the ground at its sides, grave
   * dirt thrown up, rise to their height over the first LICH_HANDS_GROW of `ms` (paced), then close in round the
   * body - leaning in and sliding towards it - for the rest. At `ms` they hold it: `onArrive` (the blow lands;
   * Battle.svelte holds the damage this long - spellLooks.ts LAND_DELAY_MS) and they sink back into the ground.
   * A hand on the far side stands behind the body, a near one in front of it.
   */
  boneHands(far: readonly FxSlot[], ms: number, onArrive: () => void) {
    this.scene.time.delayedCall(ms, onArrive);
    const p = this.pace, art = this._art("lch_hand");
    if (!art) return;
    for (const s of far) {
      const n = 2 + Math.round(Math.random()), hands: GameObject[] = [];
      const first = Math.floor(Math.random() * art.frames);
      for (let i = 0; i < n; i++) {
        // round the body on the floor's ellipse: left, right, and a third behind or in front
        const a = n === 2 ? (i ? 0 : Math.PI) : [Math.PI, 0, Math.random() < 0.5 ? -Math.PI / 2 : Math.PI / 2][i]!;
        const rx = s.bodyH * 0.34, ry = rx * 0.35, side = Math.cos(a) < -0.1 ? -1 : Math.cos(a) > 0.1 ? 1 : 0;
        const x0 = s.gx + Math.cos(a) * rx, y0 = s.footY + Math.sin(a) * ry;
        const h = this.scene.add.image(x0, y0 + 4 * s.k, art.key, art.frames > 1 ? (first + i) % art.frames : undefined);
        h.setOrigin(0.5, 0.96);
        h.setDepth(Math.sin(a) < 0 ? s.depth - 0.5 : s.depth + 6);
        // a right-hand one mirrored by a negative x scale, so every hand reaches in towards the body
        const sc = (s.bodyH * LICH_HAND_PX) / art.frameH, mirror = side > 0 ? -1 : 1;
        h.setScale(mirror * sc, 0);
        h.setRotation(side * 0.18);
        hands.push(h);
        const grow = ms * LICH_HANDS_GROW;
        this.scene.tweens.add({ targets: h, scaleY: sc, duration: grow, ease: "Back.Out" });
        // the hug: each leans in over the body and slides a little towards it
        this.scene.tweens.add({ targets: h, rotation: -side * 0.6, x: x0 - side * s.bodyH * 0.2, delay: grow, duration: ms - grow, ease: "Sine.InOut" });
        this._motes("mon_dirt", x0, y0 - 4, s, 4, { lifespan: { min: 300, max: 520 }, speedX: { min: -120 * s.k, max: 120 * s.k }, speedY: { min: -260 * s.k, max: -90 * s.k }, gravityY: 1000 * s.k, rotate: { min: 0, max: 360 } }, 0.12);
      }
      this.scene.time.delayedCall(ms, () => {
        for (const h of hands) {
          this.scene.tweens.add({ targets: h, scaleY: 0, alpha: 0.4, delay: L(140, p), duration: L(320, p), ease: "Quad.In", onComplete: () => h.destroy() });
        }
      });
    }
  }

  /**
   * THE LICH'S RAISING, HIS HALF (2026-10-09, the developer: "the revive
   * striking"): from the start of his take the sigil of the dead (lch_sigil)
   * opens on the floor under him, glowing, souls rising off it, and holds for
   * `ms` (paced) - his whole take - then flares and fades. Each fallen one
   * rises on its own (revive).
   */
  raiseSigil(at: FxSlot, ms: number) {
    const p = this.pace, art = this._art("lch_sigil");
    if (art) {
      const big = Math.max(art.frameW, art.frameH), px = at.bodyH * LICH_SIGIL_PX;
      const s = this.scene.add.image(at.gx, at.footY, art.key);
      s.setDepth(at.depth - 1);
      s.setAlpha(0);
      s.setScale((px / big) * 0.3);
      this.scene.tweens.addCounter({
        from: 0, to: 1, duration: ms, ease: "Linear",
        onUpdate: (tw: GameObject) => {
          const t = tw.getValue(), pulse = 1 + 0.06 * Math.sin(t * Math.PI * 6);
          s.setScale((px / big) * Math.min(1, 0.3 + t * 3) * pulse);
          s.setAlpha(Math.min(1, t * 5));
        },
        onComplete: () => this.scene.tweens.add({ targets: s, alpha: 0, scale: s.scaleX * 1.25, duration: L(420, p), ease: "Quad.Out", onComplete: () => s.destroy() }),
      });
    }
    const rise = { x: { min: -at.bodyH * 0.45, max: at.bodyH * 0.45 }, lifespan: { min: 600, max: 1000 }, speedY: { min: -160 * at.k, max: -60 * at.k } };
    for (let i = 0; i < 3; i++) this.scene.time.delayedCall((ms * i) / 3, () => this._motes("lch_soul", at.gx, at.footY - 4, at, 5, rise, 0.17));
  }

  /**
   * A FALLEN ONE RISES (the lich's raising, 2026-10-09; 2026-10-11, the developer: "a smaller pool; round each
   * raised ally, where it died, a black column grows, streams a while, falls - and only then the ally
   * appears"): under it a small sigil opens on the floor, a column of black smoke (lch_column) grows up out of
   * the ground where it lies (LICH_COLUMN_GROW), streams there (LICH_COLUMN_FLOW - smoke pouring off it) and
   * falls back into the ground (LICH_COLUMN_FALL). The scene keeps the raised one hidden until LICH_RISE_MS
   * (BattleSpriteScene _reviveAt); then a glow flashes over it and souls stream up round it.
   */
  revive(slot: FxSlot) {
    const p = this.pace, k = slot.k;
    this._pop("lch_sigil", slot.gx, slot.footY, slot.depth - 1, slot.bodyH * LICH_REVIVE_SIGIL_PX, LICH_RISE_MS + 300, { from: 0.3, turn: 0 });
    const col = this._art("lch_column") ?? this._art("lch_pillar");
    const grow = L(LICH_COLUMN_GROW, p), flow = L(LICH_COLUMN_FLOW, p), fall = L(LICH_COLUMN_FALL, p);
    if (col) {
      const sc = (slot.bodyH * LICH_PILLAR_PX) / Math.max(col.frameW, col.frameH);
      const c = this.scene.add.image(slot.gx, slot.footY + 4, col.key);
      c.setOrigin(0.5, 0.97);
      c.setDepth(slot.depth + 6);
      c.setScale(sc * 0.7, 0);
      c.setAlpha(0.97);
      this.scene.tweens.add({ targets: c, scaleY: sc, scaleX: sc, duration: grow, ease: "Quad.Out" });
      // streaming: it breathes - a little taller and narrower and back - while smoke pours off it
      this.scene.tweens.add({ targets: c, scaleY: sc * 1.06, scaleX: sc * 0.94, delay: grow, duration: flow / 2, yoyo: true, ease: "Sine.InOut" });
      this.scene.tweens.add({ targets: c, scaleY: 0, scaleX: sc * 1.15, alpha: 0.6, delay: grow + flow, duration: fall, ease: "Quad.In", onComplete: () => c.destroy() });
    }
    const smoke = this._art("imp_smoke");
    if (smoke) {
      this.scene.time.delayedCall(grow * 0.6, () => this.host._burst(slot.gx, slot.footY - slot.bodyH * 0.4, smoke.key, slot.depth + 5,
        { x: { min: -slot.bodyH * 0.18, max: slot.bodyH * 0.18 }, y: { min: -slot.bodyH * 0.6, max: slot.bodyH * 0.3 }, lifespan: { min: 420, max: 700 },
          speedY: { min: -150 * k, max: -60 * k }, frame: Array.from({ length: smoke.frames }, (_, i) => i), rotate: { min: 0, max: 360 },
          scale: { start: (slot.bodyH * 0.25) / smoke.frameW, end: (slot.bodyH * 0.4) / smoke.frameW }, alpha: { start: 0.7, end: 0 } } as never, 10, true));
    }
    this.scene.time.delayedCall(L(LICH_RISE_MS, p), () => {
      // under the painted parts, a plain soft glow (a code-drawn glow is allowed here)
      const g = this.host._image("fx_glow", slot.gx, slot.footY - slot.bodyH * 0.5, slot.depth + 5, 0x5ef0d8);
      g.setScale((slot.bodyH * 0.9) / 128);
      this.scene.tweens.add({ targets: g, alpha: { from: 0.85, to: 0 }, scale: (slot.bodyH * 1.6) / 128, duration: L(700, p), ease: "Quad.Out", onComplete: () => g.destroy() });
      this._motes("lch_soul", slot.gx, slot.footY - 4, slot, 12,
        { x: { min: -slot.bodyH * 0.35, max: slot.bodyH * 0.35 }, lifespan: { min: 600, max: 1100 }, speedX: { min: -30 * k, max: 30 * k }, speedY: { min: -260 * k, max: -90 * k } }, 0.2);
    });
  }
}

/** The lich's soul bolt, px at scale 1 (its length); his sigil and a raised one's column, in body heights. */
export const LICH_BOLT_PX = 170;
// 2026-10-11, the developer: "the pool smaller" - it was 2.1 under him and 1.5 under a raised one
export const LICH_SIGIL_PX = 1.3;
export const LICH_REVIVE_SIGIL_PX = 0.95;
/** A raised one's black column (1x ms): it grows, streams, falls; the raised one shows once it has fallen. */
export const LICH_COLUMN_GROW = 300;
export const LICH_COLUMN_FLOW = 520;
export const LICH_COLUMN_FALL = 280;
export const LICH_RISE_MS = LICH_COLUMN_GROW + LICH_COLUMN_FLOW + LICH_COLUMN_FALL;
/** The lich's bone hands: their height in body heights, and the share of their time they take to grow. */
export const LICH_HAND_PX = 0.8;
export const LICH_HANDS_GROW = 0.45;
export const LICH_PILLAR_PX = 1.9;

/** The knight's glow as he is healed, at 1x. */
export const DRAIN_GLOW_MS = 260;
/** The death knight's drain and heal smoke, at its most seen (2026-10-11: "blending in" - puff_dark was fully there). */
export const DK_SMOKE_ALPHA = 0.5;
/** Banshee 1's scream: this many waves, each leaving this share of the flight after the one before it. */
export const BSH_WAVES = 4;
export const BSH_WAVE_LEAD = 0.14;
/** Banshee 3's wailing face opens at this share of the veil's fall. */
export const BSH_FACE_AT = 0.6;
/** Witch 3's rings of skulls: this many tiers, this many skulls on each. */
export const MON_RING_TIERS = 3;
/** The bone golem's slam: its crater as a share of the struck body's height, and the dust puffs round it. */
export const GOLEM_QUAKE_PX = 1.9;
export const GOLEM_DUST_RING = 8;
/** His gathering vortex: how many times it turns from his crouch to his leap. */
export const GOLEM_GATHER_TURNS = 2.5;
/** His ward: the bone plates closing round a fighter, and how long the shell stands (1x). */
export const GOLEM_WARD_PLATES = 7;
export const GOLEM_WARD_HOLD_MS = 520;
/** The dust bursting from under him as he lands from his leap. */
export const GOLEM_LAND_PUFFS = 10;
export const MON_RING_SKULLS = 5;
/** Witch 1's skull in flight, px at scale 1 (2026-10-11: "smaller" - it was 70), and the share of the flight it takes to turn to its target. */
export const WCH_SKULL_PX = 46;
export const WCH_SKULL_TURN = 0.3;
/** Witch 3's dark blast where the skulls burst, as a share of the body's height. */
export const WCH_BLAST_PX = 1.5;
