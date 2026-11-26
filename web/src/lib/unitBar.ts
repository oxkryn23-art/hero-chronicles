/**
 * unitBar.ts — HP + speed(ATB) bar over a unit, AFK-Arena style (v2).
 *
 * ARCHITECTURE: the developer sent this as a Phaser 3 `Container`
 * (`UnitStatusBar.phaser.js`, kept beside this file as the reference). The live
 * Sprite Lab combat scene ("Test Official") is THREE.js, not Phaser — a Phaser
 * GameObject can't live in it. So this is a faithful port of that class's
 * VISUAL + API to a Canvas-2D element that overlays the Three.js canvas:
 * slanted (parallelogram) bars, darker green HP, yellow ATB, light border,
 * doomed-grey chunk on damage, bright heal preview, floating numbers
 * (grey hit / red crit / green heal), death fade + revive.
 *
 * Colours / dimensions / slant are the developer's — do not change.
 *
 * v3 adds the buff/debuff ICON ROW above the bar (developer's UnitStatusBar v4
 * `setEffects`, ported): placeholder icons = coloured frame (buff blue / debuff
 * red) + short label + turns (bottom-right) + ×stacks (top-right). Fed by
 * `unitEffects.ts` (`UnitEffects.attachBar` → `bar.setEffects(sorted())`).
 */

import type { ActiveEffect } from "./unitEffects";
import { EFFECTS } from "./unitEffects";

export interface UnitBarOpts {
  maxHp?: number;
  hp?: number;
  barWidth?: number;
  hpHeight?: number;
  atbHeight?: number;
  gap?: number;
  slant?: number;
  hold?: number; // ms the doomed/heal preview holds before catching up
  autoAtb?: number; // ms to auto-fill ATB (0 = driven by setATB only)
  iconSize?: number; // buff/debuff icon size (px)
  iconBackplate?: boolean; // dark plate + light edge under each icon (default true)
  iconGlow?: boolean; // soft glow around the icon (default false)
  iconTexture?: string; // atlas base name — loads /combat/<name>.png + <name>.json
                         // (TexturePacker "hash" format, frame names = effect keys);
                         // omit to keep the old per-file /combat/<key>.png icons
}

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const COL = {
  track: 0x171a1e,
  hpMain: 0x2f8a3f, // darker green
  atbMain: 0xffce33, // yellow
  border: 0xdfe4ea, // light border
  doom: [0x8a, 0x8a, 0x8a] as const,
  doomFlash: [0xf0, 0xf0, 0xf0] as const,
  heal: [0x6e, 0xe0, 0x8a] as const,
  healFlash: [0xff, 0xff, 0xff] as const,
};
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerpRGB = (a: readonly [number, number, number], b: readonly [number, number, number], t: number) =>
  `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
const easeInCubic = (t: number) => t * t * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
// Back.easeOut (icon pop-in overshoot), matching Phaser's default
const C1 = 1.70158, C3 = C1 + 1;
const backOut = (t: number) => 1 + C3 * Math.pow(t - 1, 3) + C1 * Math.pow(t - 1, 2);
const EFFECT_LABEL: Record<string, string> = {
  "atk-up": "A+", "def-up": "D+", "spd-up": "S+",
  "atk-down": "A-", "def-down": "D-", "spd-down": "S-",
  "dot-burn": "Bu", "dot-poison": "Po", "dot-bleed": "Bl", "stun": "St",
};
const shortLabel = (k: string) => EFFECT_LABEL[k] ?? k.slice(0, 2).toUpperCase();

// lazy-loaded effect icon art (developer's `/combat/<key>.png`). Returns the
// image only once it's decoded; until then the placeholder frame+label shows and
// the next redraw picks the art up (the bar loop runs every frame).
const iconImgCache = new Map<string, HTMLImageElement>();
function iconImage(key: string): HTMLImageElement | null {
  if (typeof Image === "undefined") return null;
  let img = iconImgCache.get(key);
  if (!img) { img = new Image(); img.src = `/combat/${key}.png`; iconImgCache.set(key, img); }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

// lazy-loaded icon ATLAS (one shared sheet + a TexturePacker "hash" JSON,
// frame names = effect keys — developer's `fx_icons.png`/`fx_icons.json`, the
// framed icon set). Cached per texture name so every bar reuses the same
// decoded image/frame table instead of re-fetching.
interface AtlasFrame { x: number; y: number; w: number; h: number }
interface AtlasData { img: HTMLImageElement; frames: Record<string, AtlasFrame>; ready: boolean }
const atlasCache = new Map<string, AtlasData>();
function getAtlas(name: string): AtlasData | null {
  if (typeof Image === "undefined" || typeof fetch === "undefined") return null;
  let atlas = atlasCache.get(name);
  if (!atlas) {
    const img = new Image();
    img.src = `/combat/${name}.png`;
    atlas = { img, frames: {}, ready: false };
    atlasCache.set(name, atlas);
    fetch(`/combat/${name}.json`)
      .then((r) => r.json())
      .then((data) => {
        const frames: Record<string, AtlasFrame> = {};
        for (const [key, f] of Object.entries<any>(data?.frames ?? {})) frames[key] = f.frame;
        atlas!.frames = frames;
        atlas!.ready = true;
      })
      .catch(() => { /* atlas unavailable — drawIcon falls back to the placeholder */ });
  }
  return atlas;
}
// resolves the drawable source for one effect key: an atlas sub-rect if
// `iconTexture` is set (and that frame + the sheet are both ready), else the
// old per-file lookup, else null (draws the placeholder for this frame).
function iconSource(key: string, iconTexture: string | undefined): { img: HTMLImageElement; frame?: AtlasFrame } | null {
  if (iconTexture) {
    const atlas = getAtlas(iconTexture);
    const frame = atlas?.frames[key];
    if (atlas && frame && atlas.img.complete && atlas.img.naturalWidth > 0) return { img: atlas.img, frame };
    return null;
  }
  const img = iconImage(key);
  return img ? { img } : null;
}

export type PopType = "hit" | "crit" | "heal";
export interface UnitBar {
  el: HTMLCanvasElement;
  setMaxHp(max: number): void;
  applyDamage(amount: number, opts?: { crit?: boolean; pop?: boolean }): void;
  heal(amount: number, opts?: { pop?: boolean }): void;
  setHp(current: number): void;
  /** current HP — lets a caller predict whether an incoming hit is LETHAL
   *  (so it can play `dead` straight away instead of hit-then-dead). */
  getHp(): number;
  setATB(ratio: number): void;
  setEffects(list: ActiveEffect[]): void; // buff/debuff icon row (from UnitEffects)
  /** turn-order marker (v4): "active" recolours the bar's OWN border line
   *  (never a second outline) to the highlight gold; "next" keeps the
   *  normal border but adds a small queue-position number in the bar's own
   *  top-right corner; "none" clears both. `order` is only read for "next". */
  setTurnState(state: "none" | "active" | "next", order?: number): void;
  setScreenPos(x: number, y: number): void; // centre of the bar, in px
  update(nowMs: number): void; // advance tweens + redraw
  onEmpty?: (() => void) | null; // fires once when HP hits 0 (after the doomed catch-up)
  fadeOut(ms?: number, onDone?: () => void): void; // hide (NOT destroy) with a fade
  revive(hp?: number | null, ms?: number): void; // show again + set HP + empty ATB
  isDead(): boolean;
  debug(): { hp: number; hpRatio: number; doomRatio: number; healRatio: number; atbRatio: number; dead: boolean; turnState: "none" | "active" | "next"; turnOrder: number };
  destroy(): void;
}

export function createUnitBar(opts: UnitBarOpts = {}): UnitBar {
  const maxHp0 = opts.maxHp ?? 10000;
  const barW = opts.barWidth ?? 108;
  const hpH = opts.hpHeight ?? 10;
  const atbH = opts.atbHeight ?? 5;
  const gap = opts.gap ?? 2;
  const slant = opts.slant ?? 7; // total slant across the WHOLE stack (shared diagonal)
  const hold = opts.hold ?? 430;
  const autoAtb = opts.autoAtb ?? 3000;

  const iconSize = opts.iconSize ?? 22;
  const iconBackplate = opts.iconBackplate ?? true; // dark plate + light edge (default ON)
  const iconGlow = opts.iconGlow ?? false; // soft glow around the icon (default OFF)
  const iconTexture = opts.iconTexture; // atlas base name, e.g. 'fx_icons' (undefined = per-file icons)
  const PLATE_PAD = 2; // plate extends this far past the icon box
  const iconRows = 3; // reserved icon rows above the bar (bigger icons → ~4/row → 3 rows for up to 12)
  // with the backplate the plates need breathing room so neighbours don't merge
  const ICON_SP = iconBackplate ? 5 : 2, ICON_GAP = 3; // between icons / above the bar
  const ICON_TOP = iconRows * (iconSize + ICON_SP) + ICON_GAP;

  const totalH = hpH + gap + atbH;
  const PAD = 8; // room for the shared-diagonal overhang (±slant/2) + border
  const cw = barW + PAD * 2;
  const ch = totalH + PAD * 2 + ICON_TOP; // + reserved icon row(s) at the top

  const canvas = document.createElement("canvas");
  const dpr = Math.min(2, (typeof window !== "undefined" ? window.devicePixelRatio : 1) || 1);
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  canvas.style.position = "absolute";
  canvas.style.left = "0"; canvas.style.top = "0";
  canvas.style.pointerEvents = "none";
  canvas.style.willChange = "transform, opacity";
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);

  const s = {
    maxHp: maxHp0, hp: opts.hp ?? maxHp0,
    hpRatio: (opts.hp ?? maxHp0) / maxHp0,
    doomRatio: (opts.hp ?? maxHp0) / maxHp0,
    healRatio: (opts.hp ?? maxHp0) / maxHp0,
    atbRatio: 0,
    doomActive: false, doomStartAt: 0, doomFrom: 0, doomTo: 0,
    healActive: false, healStartAt: 0, hpFrom: 0, hpTo: 0,
    emptyPending: false, // fire onEmpty after doomed settles
    lastNow: 0,
    dead: false,
    scrX: 0, scrY: 0,
    effects: [] as ActiveEffect[],
    turnState: "none" as "none" | "active" | "next",
    turnOrder: 2,
  };

  // ── ONE continuous diagonal across the WHOLE stack (v3): both bars share it,
  // so left + right edges lie on a single symmetric diagonal. off(y) = the
  // horizontal offset at screen-y `y` (+slant/2 at the top → −slant/2 at the
  // bottom of the stack). Bars sit BELOW the reserved icon row.
  const stackTop = PAD + ICON_TOP, stackBot = PAD + ICON_TOP + totalH;
  const off = (y: number) => slant * (stackBot - y) / totalH - slant / 2;
  // parallelogram between rows [y0,y1] filled to fraction f, sheared by off(y)
  function fillQ(color: string, x: number, w: number, y0: number, y1: number, f: number) {
    if (f <= 0) return;
    const oT = off(y0), oB = off(y1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + oT, y0); ctx.lineTo(x + oT + f * w, y0);
    ctx.lineTo(x + oB + f * w, y1); ctx.lineTo(x + oB, y1);
    ctx.closePath(); ctx.fill();
  }
  function strokeQ(x: number, w: number, y0: number, y1: number, color?: string) {
    const oT = off(y0), oB = off(y1);
    ctx.strokeStyle = color ?? hex(COL.border); ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + oT, y0); ctx.lineTo(x + oT + w, y0);
    ctx.lineTo(x + oB + w, y1); ctx.lineTo(x + oB, y1);
    ctx.closePath(); ctx.stroke();
  }
  // turn-order marker (v4, setTurnState): the ACTIVE unit's own border line
  // is recoloured — same line the bar already draws, never a second outline
  // or glow (the project's own standing rule). Everything else about the bar
  // (fills, colours) is untouched; only the two strokeQ() calls below read this.
  const TURN_ACTIVE_COLOR = "#F5D696";
  const hpColor = () => (s.hpRatio <= 0.12 ? "#c93636" : s.hpRatio <= 0.28 ? "#d98a2e" : hex(COL.hpMain));

  // ── buff/debuff icon row (placeholder icons) ──────────────────────────────
  const fxPop = new Map<string, number>(); // key → pop-in start (ms)
  function setEffects(list: ActiveEffect[]) {
    const prev = new Set(s.effects.map((e) => e.key));
    s.effects = list ? list.slice() : [];
    const cur = new Set(s.effects.map((e) => e.key));
    for (const e of s.effects) if (!prev.has(e.key)) fxPop.set(e.key, s.lastNow); // pop new
    for (const k of [...fxPop.keys()]) if (!cur.has(k)) fxPop.delete(k); // drop gone
  }
  // corner number — no backing plate, just a bigger number with a thin black
  // outline, pinned right at the icon's own corner (developer's v7
  // UnitStatusBar spec: fontSize ICON*0.44, strokeThickness 2, text anchored
  // flush to the corner via text-align/baseline, no badge/pill).
  function drawCornerNum(text: string, size: number, half: number, corner: "br" | "tr", color: string) {
    const fs = Math.round(size * 0.44);
    ctx.font = `bold ${fs}px sans-serif`;
    ctx.textAlign = "right";
    ctx.textBaseline = corner === "br" ? "bottom" : "top";
    const y = corner === "br" ? half : -half;
    ctx.lineWidth = 2; ctx.strokeStyle = "#000"; ctx.lineJoin = "round";
    ctx.strokeText(text, half, y);
    ctx.fillStyle = color;
    ctx.fillText(text, half, y);
  }
  function drawIcon(eff: ActiveEffect, cx: number, cy: number, size: number, scale: number, alpha: number) {
    const def = EFFECTS[eff.key];
    const half = size / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    // backplate — dark rounded plate + light edge so icons read on the dark
    // battlefield (developer spec; Canvas port of his Phaser _makeIcon). Tuning
    // mirrors his knobs: fillStyle(0x0d1014, 0.72) → the fill below,
    // lineStyle(1.5, 0xcbd0d6, 0.9) → the stroke below.
    if (iconBackplate) {
      const p = PLATE_PAD, ps = size + p * 2;
      if (iconGlow) { ctx.shadowColor = "rgba(255,255,255,0.35)"; ctx.shadowBlur = 6; }
      ctx.fillStyle = "rgba(13,16,20,0.72)"; // 0x0d1014 @ 0.72
      ctx.beginPath(); ctx.roundRect(-half - p, -half - p, ps, ps, 6); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(203,208,214,0.9)"; // 0xcbd0d6 @ 0.9
      ctx.beginPath(); ctx.roundRect(-half - p, -half - p, ps, ps, 6); ctx.stroke();
    }
    const src = iconSource(eff.key, iconTexture);
    if (src) {
      // real art, rounded-clipped to the icon box (a plain per-file image, or
      // one sub-rect of the shared atlas when iconTexture is set)
      ctx.save();
      ctx.beginPath(); ctx.roundRect(-half, -half, size, size, 4); ctx.clip();
      if (src.frame) {
        ctx.drawImage(src.img, src.frame.x, src.frame.y, src.frame.w, src.frame.h, -half, -half, size, size);
      } else {
        ctx.drawImage(src.img, -half, -half, size, size);
      }
      ctx.restore();
    } else {
      // placeholder until the art decodes: dark frame + short label
      ctx.fillStyle = "#14181d";
      ctx.beginPath(); ctx.roundRect(-half, -half, size, size, 4); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = `bold ${Math.round(size * 0.5)}px sans-serif`;
      ctx.fillText(shortLabel(eff.key), 0, 0);
    }
    // coloured border ring — buff blue / debuff red (kept even with art, so the
    // buff/debuff class reads at a glance)
    ctx.lineWidth = 2; ctx.strokeStyle = def?.type === "buff" ? "#3b82c4" : "#d04a4a";
    ctx.beginPath(); ctx.roundRect(-half, -half, size, size, 4); ctx.stroke();
    // turns remaining (bottom-right) + stacks (top-right, only >1) — bigger
    // number, thin black outline, no backing plate (developer's v7 spec).
    drawCornerNum(String(eff.turns), size, half, "br", "#fff");
    if ((eff.stacks || 1) > 1) drawCornerNum("×" + eff.stacks, size, half, "tr", "#ffe066");
    ctx.restore();
  }
  function drawEffects(now: number) {
    const list = s.effects;
    if (!list.length) return;
    const ICON = iconSize, SP = ICON_SP, gapAbove = ICON_GAP;
    const perRow = Math.max(1, Math.floor((barW + SP) / (ICON + SP)));
    list.forEach((eff, i) => {
      const row = Math.floor(i / perRow), inRow = i % perRow;
      // LEFT-aligned: every row starts at the bar's left edge, fills rightward
      const x = PAD + inRow * (ICON + SP) + ICON / 2;
      const y = stackTop - gapAbove - ICON / 2 - row * (ICON + SP);
      let scale = 1;
      const p = fxPop.get(eff.key);
      if (p != null) { const t = clamp((now - p) / 180, 0, 1); scale = 0.4 + 0.6 * backOut(t); }
      const alpha = eff.turns <= 1 ? 0.7 + 0.3 * Math.sin(now / 90) : 1; // blink when expiring
      drawIcon(eff, x, y, ICON, scale, alpha);
    });
  }

  function redraw(flashVal: number) {
    ctx.clearRect(0, 0, cw, ch);
    const W = barW, H = hpH, AH = atbH;
    const left = PAD, hpY = stackTop, atbY = stackTop + H + gap;

    // bg glow — a soft backing box behind BOTH bars. FOUND BUG: this used to be
    // a plain axis-aligned ctx.roundRect(), left over from before the bars got
    // their v3 sheared-parallelogram shape — everything drawn on TOP of it
    // (every fillQ/strokeQ call below) already followed the shear via off(y),
    // but this one box never did, so its own straight corners poked out past
    // the diagonal bar edges (visible as a grey rectangular sliver at the
    // corners — the developer's report). Fixed by drawing it with the SAME
    // fillQ() shear, padded the same 4px past the stack on every side; off(y)
    // is linear in y so it extrapolates cleanly a few px past [stackTop,
    // stackBot] and keeps tracing the exact same diagonal.
    fillQ("rgba(0,0,0,0.42)", left - 4, W + 8, stackTop - 4, stackBot + 4, 1);

    // ── HP ──
    fillQ(hex(COL.track), left, W, hpY, hpY + H, 1);
    if (s.doomRatio > s.hpRatio)
      fillQ(s.doomActive && s.doomStartAt > s.lastNow ? lerpRGB(COL.doom, COL.doomFlash, flashVal) : `rgb(${COL.doom.join(",")})`,
        left, W, hpY, hpY + H, s.doomRatio);
    if (s.healRatio > s.hpRatio)
      fillQ(s.healActive && s.healStartAt > s.lastNow ? lerpRGB(COL.heal, COL.healFlash, flashVal) : `rgb(${COL.heal.join(",")})`,
        left, W, hpY, hpY + H, s.healRatio);
    fillQ(hpColor(), left, W, hpY, hpY + H, s.hpRatio);
    fillQ("rgba(255,255,255,0.16)", left, W, hpY, hpY + H * 0.4, s.hpRatio);
    fillQ("rgba(0,0,0,0.16)", left, W, hpY + H * 0.72, hpY + H, s.hpRatio);
    strokeQ(left, W, hpY, hpY + H, s.turnState === "active" ? TURN_ACTIVE_COLOR : undefined);

    // ── ATB ──
    fillQ(hex(COL.track), left, W, atbY, atbY + AH, 1);
    fillQ(hex(COL.atbMain), left, W, atbY, atbY + AH, s.atbRatio);
    fillQ("rgba(255,255,255,0.28)", left, W, atbY, atbY + AH * 0.45, s.atbRatio);
    if (s.atbRatio > 0.02) {
      const f = s.atbRatio, oT = off(atbY), oB = off(atbY + AH);
      ctx.strokeStyle = "rgba(255,246,204,0.95)"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(left + oT + f * W, atbY); ctx.lineTo(left + oB + f * W, atbY + AH); ctx.stroke();
    }
    strokeQ(left, W, atbY, atbY + AH, s.turnState === "active" ? TURN_ACTIVE_COLOR : undefined);

    // ── buff/debuff icons (above the bar) ──
    drawEffects(s.lastNow);

    // ── turn-order badge ("next in line") — a plain number inset from the
    // HP bar's own top-right corner, never a second frame/glow. The ACTIVE
    // unit gets no badge (it has the floating arrow + the recoloured border
    // instead — SpriteLab.svelte's own job); only ONE "next" unit is ever
    // marked, matching the single best-guess this project's ATB approximation
    // already computes (there's no ranked 3rd/4th slot to show yet). ──
    if (s.turnState === "next") {
      const fs = 13;
      ctx.font = `800 ${fs}px sans-serif`;
      ctx.textAlign = "right"; ctx.textBaseline = "top";
      const bx = left + W - 2, by = hpY + 2;
      ctx.lineWidth = 2.5; ctx.strokeStyle = "#000"; ctx.lineJoin = "round";
      ctx.strokeText(String(s.turnOrder), bx, by);
      ctx.fillStyle = TURN_ACTIVE_COLOR;
      ctx.fillText(String(s.turnOrder), bx, by);
    }
  }

  // ── floating numbers (grey hit / red crit / green heal) ─────────────────
  function popNumber(value: number, type: PopType) {
    const parent = canvas.parentElement; if (!parent) return;
    const colors: Record<PopType, string> = { hit: "#d0d0d0", crit: "#ff4040", heal: "#5ce06a" };
    const el = document.createElement("div");
    el.textContent = (type === "heal" ? "+" : "-") + Math.round(value).toLocaleString();
    el.style.cssText = `position:absolute;left:0;top:0;pointer-events:none;font:800 ${type === "crit" ? 24 : 17}px sans-serif;`
      + `color:${colors[type]};text-shadow:0 0 3px #000,0 0 3px #000;white-space:nowrap;z-index:10;`
      + `transform:translate(${Math.round(s.scrX + (Math.random() * 20 - 10))}px,${Math.round(s.scrY - 6)}px);`
      + `transition:transform 0.85s cubic-bezier(0.2,0.8,0.3,1),opacity 0.85s;opacity:1`;
    parent.appendChild(el);
    // next frame → animate up + fade
    requestAnimationFrame(() => {
      el.style.transform = `translate(${Math.round(s.scrX + (Math.random() * 20 - 10))}px,${Math.round(s.scrY - 42)}px)`;
      el.style.opacity = "0";
    });
    setTimeout(() => el.remove(), 900);
  }

  function applyDamage(amount: number, o: { crit?: boolean; pop?: boolean } = {}) {
    if (s.dead) return;
    const old = s.hpRatio;
    s.hp = clamp(s.hp - amount, 0, s.maxHp);
    const target = s.hp / s.maxHp;
    s.hpRatio = target;
    s.doomRatio = Math.max(s.doomRatio, old);
    s.healRatio = s.hpRatio;
    s.doomActive = true; s.doomFrom = s.doomRatio; s.doomTo = target;
    s.doomStartAt = s.lastNow + hold; s.healActive = false;
    if (s.hp <= 0) s.emptyPending = true;
    if (o.pop !== false) popNumber(amount, o.crit ? "crit" : "hit");
  }
  function heal(amount: number, o: { pop?: boolean } = {}) {
    if (s.dead) return;
    const target = clamp((s.hp + amount) / s.maxHp, 0, 1);
    s.hp = target * s.maxHp;
    s.healRatio = target; s.doomRatio = s.hpRatio;
    s.healActive = true; s.hpFrom = s.hpRatio; s.hpTo = target;
    s.healStartAt = s.lastNow + hold; s.doomActive = false;
    if (o.pop !== false) popNumber(amount, "heal");
  }
  function setHp(current: number) {
    const c = clamp(current, 0, s.maxHp);
    if (c < s.hp) applyDamage(s.hp - c); else if (c > s.hp) heal(c - s.hp);
  }

  function update(now: number) {
    const dt = s.lastNow ? now - s.lastNow : 0;
    if (s.doomActive && now >= s.doomStartAt) {
      const t = clamp((now - s.doomStartAt) / 320, 0, 1);
      s.doomRatio = s.doomFrom + (s.doomTo - s.doomFrom) * easeInCubic(t);
      if (t >= 1) {
        s.doomActive = false; s.doomRatio = s.doomTo;
        if (s.emptyPending) { s.emptyPending = false; const cb = api.onEmpty; api.onEmpty = null; cb?.(); }
      }
    }
    if (s.healActive && now >= s.healStartAt) {
      const t = clamp((now - s.healStartAt) / 320, 0, 1);
      s.hpRatio = s.hpFrom + (s.hpTo - s.hpFrom) * easeOutCubic(t);
      if (t >= 1) { s.healActive = false; s.hpRatio = s.hpTo; s.doomRatio = s.hpTo; s.healRatio = s.hpTo; }
    }
    if (autoAtb > 0 && !s.dead && dt > 0) { s.atbRatio += dt / autoAtb; if (s.atbRatio >= 1) s.atbRatio -= 1; }
    const holding = (s.doomActive && now < s.doomStartAt) || (s.healActive && now < s.healStartAt);
    const flashVal = holding ? 0.5 + 0.5 * Math.sin(now / 45) : 0;
    s.lastNow = now;
    if (!s.dead) redraw(flashVal);
  }

  redraw(0);

  const api: UnitBar = {
    el: canvas,
    onEmpty: null,
    setMaxHp: (max) => { s.maxHp = max; },
    applyDamage, heal, setHp,
    getHp: () => s.hp,
    setATB: (ratio) => { s.atbRatio = clamp(ratio, 0, 1); },
    setEffects,
    setTurnState: (state, order = 2) => { s.turnState = state; s.turnOrder = order; },
    // Anchor the BAR centre (not the canvas centre) at the head — icons float
    // above, in the reserved ICON_TOP band, so they never push the bar off-head.
    setScreenPos: (x, y) => { s.scrX = x; s.scrY = y; const barCY = stackTop + totalH / 2; canvas.style.transform = `translate(${Math.round(x - cw / 2)}px, ${Math.round(y - barCY)}px)`; },
    update,
    // fade the BAR out + hide (NOT destroy — revive can bring it back). The
    // caller fades the 3D mesh alongside it (Three.js, handled in SpriteLab).
    fadeOut: (ms = 400, onDone) => {
      s.dead = true;
      canvas.style.transition = `opacity ${ms}ms linear`;
      canvas.style.opacity = "0";
      setTimeout(() => { canvas.style.display = "none"; onDone?.(); }, ms);
    },
    revive: (hp = null, ms = 300) => {
      const h = hp != null ? hp : s.maxHp * 0.5;
      s.hp = clamp(h, 0, s.maxHp);
      const r = s.hp / s.maxHp;
      s.hpRatio = s.doomRatio = s.healRatio = r;
      s.atbRatio = 0; s.doomActive = s.healActive = s.emptyPending = false; s.dead = false;
      setEffects([]); // clear any lingering buffs/debuffs on revive
      redraw(0);
      canvas.style.display = "";
      canvas.style.transition = "none"; canvas.style.opacity = "0";
      void canvas.offsetWidth; // reflow
      canvas.style.transition = `opacity ${ms}ms linear`; canvas.style.opacity = "1";
    },
    isDead: () => s.dead,
    debug: () => ({ hp: Math.round(s.hp), hpRatio: +s.hpRatio.toFixed(3), doomRatio: +s.doomRatio.toFixed(3), healRatio: +s.healRatio.toFixed(3), atbRatio: +s.atbRatio.toFixed(3), dead: s.dead, turnState: s.turnState, turnOrder: s.turnOrder }),
    destroy: () => { canvas.remove(); },
  };
  return api;
}
