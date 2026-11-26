// ===========================================================================
//  RETIRED from spellFx.ts (2026-10-08, round 9). The developer: "the dead code (tide, airWave, soulStream,
//  the old cut): do not delete it, move it into a not_used folder beside it. Nothing imports it, it must not
//  get into the build, and the new drawn-shapes test ignores it." These were methods of SpellFx that nothing
//  in the battle reached any more: tide (no FLIGHT_LOOK is "tide"), airWave (Memfis 2 draws airSweep),
//  soulStream (the death knight's drain is monsterFx.ts drain), cut (every knife and axe cut has a BLADE_CUTS
//  row and is drawn by elementFx.ts cut). Kept as they were, inside a class so the methods read as before.
//  Excluded from web/tsconfig.json and vitest; it would not compile on its own.
// ===========================================================================
/* eslint-disable */
// @ts-nocheck

export class RetiredSpellFx {
  /**
   * CUT (Dagerna's knives, Mesna's axe - the developer 2026-10-07): a blade
   * drawn through the body as a line - no half circle. A white blade line
   * sweeps over from the side the blow came from with the element's glow
   * under it, a flash where it opened and sparks flung on along the cut.
   * `stroke` is how this one runs (spellLooks.ts CUT_STROKES: its slant,
   * height, direction and weight), by default the `nth` knife cut - every
   * second one lower and back the other way, so two hits read as two cuts.
   */
  cut(slot: Slot, fromLeft: boolean, tint: number, crit = false, nth = 0, stroke: CutStroke = cutStroke(null, nth)) {
    const p = this.pace, c = crit ? 1.3 : 1, w = stroke.weight, k = slot.k * c * w;
    const dir = fromLeft !== stroke.back ? 1 : -1;
    const len = slot.bodyH * 1.3 * c * w;
    const y = slot.bodyY + slot.bodyH * stroke.y;
    const tilt = (stroke.tilt * Math.PI) / 180;
    const angle = dir > 0 ? tilt : Math.PI - tilt;
    const x0 = slot.x - (Math.cos(angle) * len) / 2, y0 = y - (Math.sin(angle) * len) / 2;
    const glow = this._image("fx_streak", x0, y0, slot.depth + 5, tint);
    const blade = this._image("fx_streak", x0, y0, slot.depth + 6, 0xffffff);
    for (const [o, thick] of [[glow, 3.4], [blade, 1.1]] as const) {
      o.setOrigin(0, 0.5);
      o.setRotation(angle);
      o.setScale(0.05, thick * k);
    }
    this.scene.tweens.add({
      targets: [glow, blade], scaleX: len / FX_TEXTURES.fx_streak!, duration: 90 / p, ease: "Quad.Out",
      onComplete: () => this.scene.tweens.add({
        targets: [glow, blade], alpha: { from: 1, to: 0 }, duration: 260 / p, ease: "Quad.In",
        onComplete: () => { glow.destroy(); blade.destroy(); },
      }),
    });
    const flash = this._image("fx_glow", slot.x, y, slot.depth + 5, tint);
    flash.setRotation(angle);
    flash.setScale((slot.bodyH * 0.8 * c * w) / FX_TEXTURES.fx_glow!, (slot.bodyH * 0.35 * c) / FX_TEXTURES.fx_glow!);
    this.scene.tweens.add({ targets: flash, alpha: { from: 0.9, to: 0 }, duration: 220 / p, ease: "Quad.Out", onComplete: () => flash.destroy() });
    // sparks flung on along the cut, whichever way it slants
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const ex = slot.x + (ux * len) / 4, ey = y + (uy * len) / 4;
    const span = (a: number, b: number) => ({ min: Math.min(a, b), max: Math.max(a, b) });
    this._burst(ex, ey, "fx_shard", slot.depth + 6, {
      lifespan: { min: 200, max: 320 },
      speedX: span(ux * 160 * k - 60 * k * Math.abs(uy), ux * 380 * k + 60 * k * Math.abs(uy)),
      speedY: span(uy * 160 * k - 80 * k, uy * 380 * k + 80 * k),
      scale: { start: 1.3 * k, end: 0.3 * k }, alpha: { start: 1, end: 0 },
      rotate: (angle * 180) / Math.PI,
      tint,
    }, crit ? 14 : 9);
  }

  /**
   * RYASS 3's TIDE: a wave of the element as wide as the whole enemy line
   * and a little more, rolling from the caster towards the line and over it
   * - a broad band of the element with a white heart and white foam on
   * its leading edge throwing spray forward. Whichever way the line stands
   * from the caster (on the battle stage it stands above): its crest lies
   * along the line, from its leftmost fighter to its rightmost, and it rolls
   * square to that, away from him. It is over the furthest
   * of them in `duration` (paced) - `onArrive`, and every blow lands - then
   * rolls on TIDE_OVER of a fighter's height past them in TIDE_ROLL_MS
   * (paced), fading.
   */
  tide(from: Slot, far: readonly Slot[], tint: number, duration: number, onArrive: () => void) {
    if (!far.length) { this.scene.time.delayedCall(duration, onArrive); return; }
    const p = this.pace, k = from.k, h = from.bodyH;
    const row = this._row(far);
    const ox = from.x, oy = from.bodyY;
    // its crest along the line (leftmost fighter to rightmost), rolling square to it, away from him
    const byX = [...far].sort((p, q) => p.x - q.x);
    const l = byX[0]!, r = byX[byX.length - 1]!;
    const llen = Math.hypot(r.x - l.x, r.bodyY - l.bodyY);
    const tlen = Math.hypot(row.cx - ox, row.cy - oy) || 1;
    let vx = llen ? (r.x - l.x) / llen : -(row.cy - oy) / tlen, vy = llen ? (r.bodyY - l.bodyY) / llen : (row.cx - ox) / tlen;
    let ux = -vy, uy = vx;
    if (ux * (row.cx - ox) + uy * (row.cy - oy) < 0) { ux = -ux; uy = -uy; }
    if (!llen) { vx = -uy; vy = ux; }
    const along = (s: Slot) => (s.x - ox) * ux + (s.bodyY - oy) * uy;
    const across = (s: Slot) => (s.x - ox) * vx + (s.bodyY - oy) * vy;
    const a0 = h * 0.4, a1 = Math.max(...far.map(along)), a2 = a1 + h * TIDE_OVER;
    const c0 = Math.min(...far.map(across)) - h * 0.7, c1 = Math.max(...far.map(across)) + h * 0.7;
    const n = TIDE_BLOBS, depth = row.depth + 6, rot = Math.atan2(vy, vx);
    const at = (a: number, c: number) => ({ x: ox + ux * a + vx * c, y: oy + uy * a + vy * c });
    const cOf = (i: number) => c0 + ((c1 - c0) * i) / (n - 1);
    const band = Array.from({ length: n }, () => {
      const b = this._image("fx_glow", ox, oy, depth, tint);
      b.setRotation(rot);
      b.setScale((((c1 - c0) / (n - 1)) * 2.4) / FX_TEXTURES.fx_glow!, (h * 1.3) / FX_TEXTURES.fx_glow!);
      return b;
    });
    // its bright heart, a narrower white band riding in the middle of it
    const heart = Array.from({ length: n }, () => {
      const b = this._image("fx_glow", ox, oy, depth, 0xffffff);
      b.setRotation(rot);
      b.setScale((((c1 - c0) / (n - 1)) * 2.0) / FX_TEXTURES.fx_glow!, (h * 0.45) / FX_TEXTURES.fx_glow!);
      return b;
    });
    const foam = Array.from({ length: n }, () => {
      const f = this._image("fx_soft", ox, oy, depth + 1, 0xffffff);
      f.setScale(2.6 * k);
      return f;
    });
    const deg = (Math.atan2(uy, ux) * 180) / Math.PI;
    const sprays = [Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4)].map((i) => {
      const sp = this.scene.add.particles(0, 0, "fx_shard", {
        lifespan: 420 / p, frequency: 20 / p,
        angle: { min: deg - 40, max: deg + 40 }, speed: { min: 120 * p, max: 320 * p },
        scale: { start: 1.4 * k, end: 0.3 * k }, alpha: { start: 1, end: 0 },
        tint: [0xffffff, tint], blendMode: this.blend,
      }).setDepth(depth + 1);
      sp.startFollow(foam[i]);
      return sp;
    });
    const place = (a: number, alpha: number) => {
      band.forEach((b, i) => { const q = at(a, cOf(i)); b.setPosition(q.x, q.y); b.setAlpha(alpha); });
      heart.forEach((b, i) => { const q = at(a + h * 0.1, cOf(i)); b.setPosition(q.x, q.y); b.setAlpha(alpha * 0.7); });
      foam.forEach((f, i) => { const q = at(a + h * 0.3, cOf(i)); f.setPosition(q.x, q.y); f.setAlpha(alpha); });
    };
    place(a0, 1);
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Sine.In",
      onUpdate: (tw: GameObject) => place(a0 + (a1 - a0) * tw.getValue(), 1),
      onComplete: () => {
        onArrive();
        this.scene.tweens.addCounter({
          from: 0, to: 1, duration: TIDE_ROLL_MS / p, ease: "Sine.Out",
          onUpdate: (tw: GameObject) => { const t = tw.getValue(); place(a1 + (a2 - a1) * t, 1 - t); },
          onComplete: () => {
            for (const sp of sprays) sp.stop();
            this.scene.time.delayedCall(440 / p, () => { for (const sp of sprays) sp.destroy(); });
            for (const o of [...band, ...heart, ...foam]) o.destroy();
          },
        });
      },
    });
  }

  /**
   * MEMFIS 2, the air slash: a crescent of air leaves the sword, flies to the
   * enemy line and opens across all of it as it fades. `duration` is the
   * whole of it, already paced (the cast's own castMs + travelMs).
   * Stronger since 2026-10-07 (the developer): bigger, a second crescent close
   * behind it, both flying with their long side across the enemy line
   * (whichever way the line stands from him), and as it opens AIR_STREAKS
   * streaks of wind sweep the whole line from end to end.
   */
  airWave(from: Slot, far: readonly Slot[], duration: number) {
    if (!far.length) return;
    const row = this._row(far);
    const k = from.k;
    const wave = this._image("fx_crescent", from.x, from.bodyY, row.depth + 6, WIND_TINT);
    // its long side across the line (leftmost fighter to rightmost), bowing away from him
    const byX = [...far].sort((p, q) => p.x - q.x);
    const lineAngle = byX.length > 1 ? Math.atan2(byX[byX.length - 1]!.bodyY - byX[0]!.bodyY, byX[byX.length - 1]!.x - byX[0]!.x) : 0;
    const travel = Math.atan2(row.cy - from.bodyY, row.cx - from.x);
    let across = lineAngle + Math.PI / 2;
    if (Math.cos(across - travel) < 0) across -= Math.PI;
    wave.setRotation(across);
    wave.setScale(1.4 * k, 2.0 * k);
    const fly = duration * 0.55;
    const echo = this._image("fx_crescent", from.x, from.bodyY, row.depth + 5, WIND_TINT);
    echo.setRotation(across);
    echo.setScale(1.1 * k, 1.6 * k);
    echo.setAlpha(0);
    this.scene.tweens.add({
      targets: echo, x: row.cx, y: row.cy, alpha: { from: 0.55, to: 0 }, delay: duration * 0.12, duration: fly, ease: "Quad.In",
      onComplete: () => echo.destroy(),
    });
    const dir = Math.sign(row.cx - from.x) || 1;
    const xs = far.map((s) => s.x);
    const near = (dir > 0 ? Math.min(...xs) : Math.max(...xs)) - dir * from.bodyH * 0.6;
    const past = (dir > 0 ? Math.max(...xs) : Math.min(...xs)) + dir * from.bodyH * 0.6;
    for (let i = 0; i < AIR_STREAKS; i++) {
      const y = row.cy + (i / (AIR_STREAKS - 1) - 0.5) * from.bodyH * 0.9;
      const s = this._image("fx_streak", near, y, row.depth + 6, WIND_TINT);
      s.setRotation(dir > 0 ? 0 : Math.PI);
      s.setScale(2.6 * k, 1.8 * k);
      s.setAlpha(0);
      this.scene.tweens.add({
        targets: s, x: past, alpha: { from: 0.9, to: 0 }, delay: fly + ((duration - fly) * 0.15 * i) / AIR_STREAKS,
        duration: (duration - fly) * 0.85, ease: "Quad.Out", onComplete: () => s.destroy(),
      });
    }
    this.scene.tweens.add({
      targets: wave, x: row.cx, y: row.cy, duration: fly, ease: "Quad.In",
      onComplete: () => {
        this.scene.tweens.add({
          targets: wave, scaleY: (row.width + from.bodyH) / FX_TEXTURES.fx_crescent! * 1.1, scaleX: 1.6 * k,
          alpha: { from: 1, to: 0 }, duration: duration - fly, ease: "Quad.Out", onComplete: () => wave.destroy(),
        });
      },
    });
    const gust = this.scene.add.particles(0, 0, "fx_soft", {
      lifespan: 240 / this.pace, frequency: 20 / this.pace,
      scale: { start: 0.8 * k, end: 0 }, alpha: { start: 0.6, end: 0 },
      tint: WIND_TINT, blendMode: this.blend,
    }).setDepth(row.depth + 5);
    gust.startFollow(wave);
    this.scene.time.delayedCall(fly, () => gust.stop());
    this.scene.time.delayedCall(duration + 260 / this.pace, () => gust.destroy());
  }

  /**
   * DEATH KNIGHT 3's drain: from every fighter the dark wave hit, a stream of
   * souls back into him. Drawn as the blow lands; over `duration` ms (paced).
   */
  soulStream(targets: readonly Slot[], caster: Slot, duration: number) {
    targets.forEach((t, j) => {
      for (let i = 0; i < 5; i++) {
        const soul = this._image("fx_soft", t.x, t.bodyY, Math.max(t.depth, caster.depth) + 6, SOUL_TINT);
        soul.setScale(1.1 * t.k);
        const sway = (i % 2 ? 1 : -1) * t.bodyH * 0.25;
        this.scene.tweens.addCounter({
          from: 0, to: 1, duration: duration * 0.7, delay: (duration * 0.3 * i) / 5 + j * 10, ease: "Sine.In",
          onUpdate: (tw: GameObject) => {
            const v = tw.getValue();
            soul.setPosition(t.x + (caster.x - t.x) * v, t.bodyY + (caster.bodyY - t.bodyY) * v + Math.sin(v * Math.PI) * sway);
          },
          onComplete: () => soul.destroy(),
        });
      }
    });
  }
}
