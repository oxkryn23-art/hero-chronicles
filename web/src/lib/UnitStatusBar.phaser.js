// UnitStatusBar.js — HP + speed(ATB) bar nad jednotkou (AFK Arena styl)
// A smooth skew across both bars, a darker green, a yellow speed bar, a light outline,
// floating numbers, death with a fade + revive, and A ROW OF BUFF/DEBUFF ICONS above the bar.
// Phaser 3.88.
// import Phaser from 'phaser'; // depending on your setup, or a global Phaser
import { EFFECTS } from './Effects.js';

export default class UnitStatusBar extends Phaser.GameObjects.Container {
  constructor(scene, config = {}) {
    super(scene, 0, 0);
    scene.add.existing(this);

    this.maxHp  = config.maxHp   ?? 10000;
    this.hp     = config.hp      ?? this.maxHp;
    this.barW   = config.barWidth  ?? 108;
    this.hpH    = config.hpHeight  ?? 15;
    this.atbH   = config.atbHeight ?? 9;
    this.gap    = config.gap       ?? 2;
    this.slant  = config.slant     ?? 7;
    this.margin = config.margin    ?? 14;
    this.hold   = config.hold      ?? 430;

    // efekt ikony
    this.iconTexture   = config.iconTexture   ?? null; // atlas key; frame = the effect's key (e.g. 'atk-up')
    this.iconSize      = config.iconSize      ?? 20;
    this.iconBackplate = config.iconBackplate ?? true;  // a dark plate with a light edge = the icons read better
    this.iconGlow      = config.iconGlow      ?? false; // a soft glow around the icon (WebGL), for extra separation

    // barvy
    this.colTrack  = 0x171a1e;
    this.hpMain    = 0x2f8a3f;
    this.atbMain   = 0xffce33;
    this.colBorder = 0xdfe4ea;

    // stav
    this.hpRatio   = this.hp / this.maxHp;
    this.doomRatio = this.hpRatio;
    this.healRatio = this.hpRatio;
    this.atbRatio  = 0;
    this.flashVal  = 0;
    this.flashDoom = false;
    this.flashHeal = false;

    this.onEmpty = null;
    this.deadSprite = null;

    this.effectIcons = [];
    this._prevKeys = [];

    this.gfx = scene.add.graphics();
    this.add(this.gfx);
    this.setDepth(1000);

    this._onUpdate = this.syncPos.bind(this);
    this.redraw();
  }

  attachTo(target, offsetY = null) {
    this.target = target;
    this.fixedOffset = offsetY;
    this.scene.events.on('update', this._onUpdate);
    this.syncPos();
    return this;
  }

  syncPos() {
    if (!this.target || !this.target.active) return;
    const off = this.fixedOffset != null
      ? this.fixedOffset
      : this.target.displayHeight * this.target.originY + this.margin;
    this.x = this.target.x;
    this.y = this.target.y - off;
    this.setDepth(1000 + this.target.y);
  }

  // ---------- HP ----------
  applyDamage(amount, opts = {}) {
    const old = this.hpRatio;
    this.hp = Phaser.Math.Clamp(this.hp - amount, 0, this.maxHp);
    const target = this.hp / this.maxHp;
    this._stop();

    this.hpRatio = target;
    this.doomRatio = Math.max(this.doomRatio, old);
    this.healRatio = this.hpRatio;

    this.flashDoom = true; this.flashVal = 0;
    this.flashTween = this.scene.tweens.add({
      targets: this, flashVal: 1, duration: 110, yoyo: true, repeat: -1,
      onUpdate: () => this.redraw()
    });
    this.doomTween = this.scene.tweens.add({
      targets: this, doomRatio: target, delay: this.hold, duration: 320, ease: 'Cubic.easeIn',
      onStart: () => { this.flashDoom = false; if (this.flashTween) this.flashTween.stop(); },
      onUpdate: () => this.redraw(),
      onComplete: () => {
        this.redraw();
        if (this.hp <= 0 && this.onEmpty) { const cb = this.onEmpty; this.onEmpty = null; cb(this); }
      }
    });

    if (opts.pop !== false) this.popNumber(amount, opts.crit ? 'crit' : 'hit');
    this.redraw();
  }

  heal(amount, opts = {}) {
    const target = Phaser.Math.Clamp((this.hp + amount) / this.maxHp, 0, 1);
    this.hp = target * this.maxHp;
    this._stop();

    this.healRatio = target;
    this.doomRatio = this.hpRatio;

    this.flashHeal = true; this.flashVal = 0;
    this.flashTween = this.scene.tweens.add({
      targets: this, flashVal: 1, duration: 110, yoyo: true, repeat: -1,
      onUpdate: () => this.redraw()
    });
    this.healTween = this.scene.tweens.add({
      targets: this, hpRatio: target, delay: this.hold, duration: 320, ease: 'Cubic.easeOut',
      onStart: () => { this.flashHeal = false; if (this.flashTween) this.flashTween.stop(); },
      onUpdate: () => this.redraw(),
      onComplete: () => { this.doomRatio = this.hpRatio; this.healRatio = this.hpRatio; this.redraw(); }
    });

    if (opts.pop !== false) this.popNumber(amount, 'heal');
    this.redraw();
  }

  setHp(current, opts = {}) {
    const c = Phaser.Math.Clamp(current, 0, this.maxHp);
    (c < this.hp) ? this.applyDamage(this.hp - c, opts) : this.heal(c - this.hp, opts);
  }

  // ---------- floating numbers ----------
  popNumber(value, type = 'hit') {
    const colors = { hit: '#d0d0d0', crit: '#ff4040', heal: '#5ce06a' };
    const prefix = type === 'heal' ? '+' : '-';
    const size = type === 'crit' ? 24 : 17;
    const txt = this.scene.add.text(
      this.x + Phaser.Math.Between(-10, 10), this.y - 4,
      prefix + Math.round(value).toLocaleString(),
      { fontFamily: 'sans-serif', fontSize: size + 'px', color: colors[type] || '#d0d0d0',
        fontStyle: 'bold', stroke: '#000000', strokeThickness: 3 }
    ).setOrigin(0.5).setDepth(3000);
    if (type === 'crit') txt.setScale(0.6);
    this.scene.tweens.add({
      targets: txt, y: txt.y - 36, alpha: 0, scale: type === 'crit' ? 1.25 : 1,
      duration: 850, ease: 'Cubic.easeOut', onComplete: () => txt.destroy()
    });
  }

  // ---------- buff / debuff ikony ----------
  // list = [{ key, turns, stacks }] (UnitEffects.sorted() is the one to pass)
  setEffects(list) {
    this.effectIcons.forEach(o => o.destroy());
    this.effectIcons = [];
    if (!list || !list.length) { this._prevKeys = []; return; }

    const ICON = this.iconSize, SP = 2, gapAbove = 3;
    const totalH = this.hpH + this.gap + this.atbH, hpY = -totalH / 2;
    const perRow = Math.max(1, Math.floor((this.barW + SP) / (ICON + SP)));
    const rows = Math.ceil(list.length / perRow);
    const newKeys = list.map(e => e.key);

    list.forEach((eff, i) => {
      const row = Math.floor(i / perRow), inRow = i % perRow;
      const countThisRow = (row === rows - 1) ? (list.length - row * perRow) : perRow;
      const rowW = countThisRow * ICON + (countThisRow - 1) * SP;
      const x = -rowW / 2 + inRow * (ICON + SP) + ICON / 2;   // the icon's centre
      const y = hpY - gapAbove - ICON - row * (ICON + SP) + ICON / 2;

      const icon = this._makeIcon(eff, ICON);
      icon.setPosition(x, y);
      this.add(icon);
      this.effectIcons.push(icon);

      if (!this._prevKeys.includes(eff.key)) {
        icon.setScale(0.4);
        this.scene.tweens.add({ targets: icon, scale: 1, duration: 180, ease: 'Back.easeOut' });
      }
      if (eff.turns <= 1) {
        this.scene.tweens.add({ targets: icon, alpha: 0.4, duration: 350, yoyo: true, repeat: -1 });
      }
    });

    this._prevKeys = newKeys;
  }

  _makeIcon(eff, ICON) {
    const def = EFFECTS[eff.key] || {};
    const c = this.scene.add.container(0, 0);

    // a plate with a light edge - makes the icon stand out on a dark background
    if (this.iconBackplate) {
      const r = ICON * 0.24;
      const g = this.scene.add.graphics();
      g.fillStyle(0x0d1014, 0.72); g.fillRoundedRect(-ICON / 2, -ICON / 2, ICON, ICON, r);
      g.lineStyle(1.5, 0xcbd0d6, 0.9); g.strokeRoundedRect(-ICON / 2, -ICON / 2, ICON, ICON, r);
      c.add(g);
    }

    const inner = this.iconBackplate ? ICON * 0.84 : ICON;
    const hasTex = this.iconTexture
      && this.scene.textures.exists(this.iconTexture)
      && this.scene.textures.get(this.iconTexture).has(eff.key);

    if (hasTex) {
      const img = this.scene.add.image(0, 0, this.iconTexture, eff.key).setDisplaySize(inner, inner);
      if (this.iconGlow && img.postFX) img.postFX.addGlow(0xffffff, 2, 0);
      c.add(img);
    } else {
      const frameCol = def.type === 'buff' ? 0x3b82c4 : 0xd04a4a;
      const g = this.scene.add.graphics();
      g.fillStyle(0x14181d, 1); g.fillRoundedRect(-inner / 2, -inner / 2, inner, inner, 4);
      g.lineStyle(2, frameCol, 1); g.strokeRoundedRect(-inner / 2, -inner / 2, inner, inner, 4);
      c.add(g);
      c.add(this.scene.add.text(0, -1, this._shortLabel(eff.key), {
        fontFamily: 'sans-serif', fontSize: Math.round(inner * 0.5) + 'px',
        color: '#ffffff', fontStyle: 'bold'
      }).setOrigin(0.5));
    }

    // the turns left (bottom-right corner) and the stacks (top-right)
    if (eff.turns != null) this._cornerNum(c, String(eff.turns), ICON, 'br', '#ffffff');
    if ((eff.stacks || 1) > 1)  this._cornerNum(c, '×' + eff.stacks, ICON, 'tr', '#ffe066');
    return c;
  }

  _cornerNum(c, text, ICON, corner, color) {
    const fs = Math.round(ICON * 0.44);
    const x = ICON / 2;
    const y = corner === 'br' ? ICON / 2 : -ICON / 2;
    c.add(this.scene.add.text(x, y, text, {
      fontFamily: 'sans-serif', fontSize: fs + 'px', color, fontStyle: 'bold',
      stroke: '#000000', strokeThickness: 2
    }).setOrigin(1, corner === 'br' ? 1 : 0));
  }

  _shortLabel(key) {
    const m = {
      'atk-up': 'A+', 'def-up': 'D+', 'spd-up': 'S+',
      'atk-down': 'A-', 'def-down': 'D-', 'spd-down': 'S-',
      'dot-burn': 'Bu', 'dot-poison': 'Po', 'dot-bleed': 'Bl', 'stun': 'St'
    };
    return m[key] || key.slice(0, 2).toUpperCase();
  }

  // ---------- smrt / revive ----------
  fadeOutWith(sprite, duration = 400) {
    this.deadSprite = sprite || null;
    const targets = sprite ? [this, sprite] : [this];
    this.scene.tweens.add({
      targets, alpha: 0, duration, ease: 'Linear',
      onComplete: () => { this.setVisible(false); if (sprite) sprite.setVisible(false); }
    });
  }

  revive(hpAmount = null, fadeIn = 300) {
    const hp = hpAmount != null ? hpAmount : this.maxHp * 0.5;
    this._stop();
    this.hp = Phaser.Math.Clamp(hp, 0, this.maxHp);
    const r = this.hp / this.maxHp;
    this.hpRatio = this.doomRatio = this.healRatio = r;
    this.atbRatio = 0;
    this.flashDoom = this.flashHeal = false;
    this.setEffects([]);

    this.setVisible(true).setAlpha(0);
    const sprite = this.deadSprite;
    if (sprite) sprite.setVisible(true).setAlpha(0);
    const targets = sprite ? [this, sprite] : [this];
    this.scene.tweens.add({ targets, alpha: 1, duration: fadeIn, ease: 'Linear' });

    this.deadSprite = null;
    this.redraw();
    return this;
  }

  // ---------- ATB ----------
  setATB(ratio) { this.atbRatio = Phaser.Math.Clamp(ratio, 0, 1); this.redraw(); }

  runAtb(fillMs = 3000, onTurn) {
    this.atbRatio = 0; this.redraw();
    this.atbTween = this.scene.tweens.add({
      targets: this, atbRatio: 1, duration: fillMs, ease: 'Linear',
      onUpdate: () => this.redraw(),
      onComplete: () => { if (onTurn) onTurn(this); this.runAtb(fillMs, onTurn); }
    });
  }

  // ---------- drawing the bars ----------
  redraw() {
    const g = this.gfx; g.clear();
    const W = this.barW, H = this.hpH, AH = this.atbH, gap = this.gap;
    const left = -W / 2, totalH = H + gap + AH, hpY = -totalH / 2, atbY = hpY + H + gap;
    const stackBot = hpY + totalH, SK = this.slant;
    const off = (y) => SK * (stackBot - y) / totalH - SK / 2;

    g.fillStyle(0x000000, 0.42);
    g.fillRoundedRect(left - 4, hpY - 4, W + 8, totalH + 8, 4);

    g.fillStyle(this.colTrack, 1); this._fillQ(g, left, W, hpY, hpY + H, 1, off);
    if (this.doomRatio > this.hpRatio) {
      g.fillStyle(this.flashDoom ? this._lerp(0x8a8a8a, 0xf0f0f0, this.flashVal) : 0x8a8a8a, 1);
      this._fillQ(g, left, W, hpY, hpY + H, this.doomRatio, off);
    }
    if (this.healRatio > this.hpRatio) {
      g.fillStyle(this.flashHeal ? this._lerp(0x6ee08a, 0xffffff, this.flashVal) : 0x6ee08a, 1);
      this._fillQ(g, left, W, hpY, hpY + H, this.healRatio, off);
    }
    g.fillStyle(this._hpColor(), 1); this._fillQ(g, left, W, hpY, hpY + H, this.hpRatio, off);
    g.fillStyle(0xffffff, 0.16); this._fillQ(g, left, W, hpY, hpY + H * 0.4, this.hpRatio, off);
    g.fillStyle(0x000000, 0.16); this._fillQ(g, left, W, hpY + H * 0.72, hpY + H, this.hpRatio, off);
    g.lineStyle(1.5, this.colBorder, 1); this._strokeQ(g, left, W, hpY, hpY + H, off);

    g.fillStyle(this.colTrack, 1); this._fillQ(g, left, W, atbY, atbY + AH, 1, off);
    g.fillStyle(this.atbMain, 1); this._fillQ(g, left, W, atbY, atbY + AH, this.atbRatio, off);
    g.fillStyle(0xffffff, 0.28); this._fillQ(g, left, W, atbY, atbY + AH * 0.45, this.atbRatio, off);
    if (this.atbRatio > 0.02) {
      const f = this.atbRatio, oT = off(atbY), oB = off(atbY + AH);
      g.lineStyle(2.5, 0xfff6cc, 0.95);
      g.lineBetween(left + oT + f * W, atbY, left + oB + f * W, atbY + AH);
    }
    g.lineStyle(1.5, this.colBorder, 1); this._strokeQ(g, left, W, atbY, atbY + AH, off);
  }

  _fillQ(g, x, w, y0, y1, f, off) {
    if (f <= 0) return;
    const oT = off(y0), oB = off(y1);
    g.fillPoints([
      { x: x + oT,         y: y0 },
      { x: x + oT + f * w, y: y0 },
      { x: x + oB + f * w, y: y1 },
      { x: x + oB,         y: y1 }
    ], true);
  }
  _strokeQ(g, x, w, y0, y1, off) {
    const oT = off(y0), oB = off(y1);
    g.strokePoints([
      { x: x + oT,     y: y0 },
      { x: x + oT + w, y: y0 },
      { x: x + oB + w, y: y1 },
      { x: x + oB,     y: y1 }
    ], true);
  }
  _hpColor() {
    if (this.hpRatio <= 0.12) return 0xc93636;
    if (this.hpRatio <= 0.28) return 0xd98a2e;
    return this.hpMain;
  }
  _lerp(a, b, t) {
    const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
    const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
    return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
  }
  _stop() { ['flashTween', 'doomTween', 'healTween'].forEach(k => this[k] && this[k].stop()); }

  destroy(fromScene) {
    this.scene.events.off('update', this._onUpdate);
    ['flashTween', 'doomTween', 'healTween', 'atbTween'].forEach(k => this[k] && this[k].stop());
    this.effectIcons.forEach(o => o.destroy());
    super.destroy(fromScene);
  }
}
