// ===========================================================================
//  SummonResultScene.js — the summon reveal windows (single pull + the ×10
//  grid), rebuilt as a real Phaser scene reusing the SAME building blocks
//  (nineFrame + frame_rect/frame_slot, GEAR_TILE_SIZE/SPACING, GOLD/
//  GOLD_ACTIVE) as HeroesScene.js/EquipmentScene.js — per the developer's
//  explicit "give the ×10 and single-pull spell slots identical frames to
//  the hero tiles in the Equipment/Heroes scenes, and actually fix the
//  missing gold perimeter around both windows" ask.
//
//  Why Phaser, not CSS `border-image`: the previous version used the EXACT
//  SAME frame_rect.png/frame_slot.png source files via CSS border-image, but
//  a live side-by-side check (same browser, same session) showed the gold
//  line rendering far fainter there than Phaser's own NineSlice does with the
//  identical file — a real cross-technique rendering difference, not a
//  missing asset, wrong path, or stale build. Converting these two windows to
//  Phaser is what actually fixes it, and it also makes "identical frames"
//  literal — this is the SAME nineFrame()/frame_slot.png/GOLD tint code
//  HeroesScene's spell tiles and the roster bar already use, not a look-alike.
//
//  Scope: only the two RESULT windows change. The summon platform picker
//  screen (scroll cards, Summon/×10 buttons, pity bar) stays plain DOM/CSS —
//  no complaint was ever raised about those — and the ritual animation
//  (SummonScene.svelte, a separate Phaser scene) is untouched.
//
//  data (passed via scene.scene.add('SummonResult', SummonResultScene, true, data)):
//    mode: "single" | "grid"
//    images: { <textureKey>: HTMLImageElement } — pre-decoded by the wrapper
//    single mode — hero: {
//      name, rarity, element (string|null), classLabel, level,
//      stats: {hp,atk,def,spd,critRate,critDmg,acc,res} | null,
//      maxSpells, skillCount (how many of the hero's own skills are unlocked)
//    }
//    grid mode — pulls: [{ key, name, rarity, element (string|null), isBest, portraitKey (string|null), hasAvatar (bool) }]
//    onClose: () => void
// ===========================================================================

import {
  GOLD, GOLD_ACTIVE, TEXT_UNIFIED, RARITY_COLOR, GEAR_TILE_SIZE, GEAR_TILE_SPACING,
  nineFrame, createFramedPanel, fsFromCap, buildHeroTile, drawPadlock,
} from "../equipment/shared.js";
import { pcLayoutActive } from "../pcLayout";

// Two design spaces — one Phaser.Game per mode (the Svelte wrapper picks the
// matching pair before construction). A summon reveal is a rare, one-shot UI
// event (not a persistent scene), so booting a small fresh WebGL context per
// open follows the same precedent already set by the ritual's own
// SummonScene.svelte (mounted/torn down per pull).
export const SINGLE_DESIGN_W = 520;
export const SINGLE_DESIGN_H = 600;
// The x10 was 820x560 with 128 tiles; the developer found it too big
// (2026-11-12): 96 tiles and the room around them in proportion, drawn at the
// same scale (SummonResultScene.svelte), so every word keeps its size.
export const GRID_DESIGN_W = 660;
export const GRID_DESIGN_H = 496;
const GRID_TILE = 96;
const GRID_SPACING = GRID_TILE + 12;

const SINGLE_PANEL = { x: 4, y: 4, w: 512, h: 592 };
const GRID_PANEL = { x: 4, y: 4, w: 652, h: 488 };

const SKILL_ICON_KEYS = ["summon_spell1", "summon_spell2", "summon_spell3"];

export class SummonResultScene extends Phaser.Scene {
  constructor() {
    super("SummonResult");
  }

  init(data) {
    this.mode = data.mode;
    this.images = data.images || {};
    this.hero = data.hero || null;
    this.pulls = data.pulls || [];
    this.onClose = typeof data.onClose === "function" ? data.onClose : () => {};
    this._report = [];
  }

  create() {
    for (const [key, img] of Object.entries(this.images)) {
      // `img` is always a real Image() object here even when its src 404'd
      // (the svelte-side preload's onload/onerror both just resolve the same
      // promise — see SummonResultScene.svelte) — a naive `if (img && ...)`
      // would register a texture from a broken/zero-size image, and
      // `textures.exists(key)` would then WRONGLY report true for it (this
      // is exactly the risk an 8th Element value — light/dark, which had no
      // shipped icon PNG until 2026-11-12 — would hit for `element_sm_<element>`, the
      // only element-icon key this scene loads unconditionally off
      // `hero.element`, unlike EquipmentScene.svelte's allowlist-gated
      // ELEMENTS_USED). `complete && naturalWidth > 0` is the real signal a
      // load actually succeeded; skipping a failed one keeps `hasIcon`
      // (below) honest, so a missing icon draws nothing instead of a broken
      // texture — no code change needed once the real PNGs land.
      if (img && img.complete && img.naturalWidth > 0 && !this.textures.exists(key)) {
        this.textures.addImage(key, img);
      }
    }
    if (this.mode === "grid") this.renderGrid();
    else this.renderSingle();
    console.table(this._report);
  }

  report(element, asset, x, y, w, h) {
    this._report.push({ element, asset, x: Math.round(x), y: Math.round(y), w: Math.round(w || 0), h: Math.round(h || 0) });
  }

  // The window's frame. On the PC layout (the developer, 2026-10-31) it is the
  // style of every other window: antique gold, a fainter line inside it and a
  // bracket on each corner. The phone keeps the kit's panel as it was.
  resultFrame(P) {
    const frame = createFramedPanel(this, null, P.x, P.y, P.w, P.h, "frame_rect", { backdrop: true });
    if (!pcLayoutActive()) return;
    frame.setTint(0xdce8ff);
    const g = this.add.graphics();
    g.lineStyle(1, 0xdce8ff, 0.34);
    g.strokeRect(P.x + 9, P.y + 9, P.w - 18, P.h - 18);
    g.lineStyle(2, 0xe6eefc, 1);
    const L = 26, I = 9;
    for (const [cx, cy, dx, dy] of [
      [P.x + I, P.y + I, 1, 1], [P.x + P.w - I, P.y + I, -1, 1],
      [P.x + I, P.y + P.h - I, 1, -1], [P.x + P.w - I, P.y + P.h - I, -1, -1],
    ]) {
      g.beginPath();
      g.moveTo(cx, cy + dy * L);
      g.lineTo(cx, cy);
      g.lineTo(cx + dx * L, cy);
      g.strokePath();
    }
  }

  // The OK plate: the obsidian of the PC layout's buttons inside the frame's line.
  okPlate(x, y, w, h) {
    if (!pcLayoutActive()) {
      nineFrame(this, x, y, w, h, "frame_button_active");
      return "#fff6dd";
    }
    nineFrame(this, x, y, w, h, "frame_button_active").setTint(0xdce8ff);
    const g = this.add.graphics();
    // the PC layout's button: app.css --obsidian-fill and --obsidian-line
    g.fillGradientStyle(0x283650, 0x283650, 0x101828, 0x101828, 0.94, 0.94, 0.96, 0.96);
    g.fillRect(x + 4, y + 4, w - 8, h - 8);
    g.lineStyle(2, 0xdce8ff, 0.45);
    g.strokeRoundedRect(x + 4, y + 4, w - 8, h - 8, 6);
    return "#f6e2ae";
  }

  // The OK button's hit zone. It closes on RELEASE, like the village's and the
  // world map's zones, and only when the pointer did not travel (a drag that
  // ends on it is not a press). The tutorial points here
  // (SummonResultScene.svelte registers the target), and the coach counts a
  // press only when both its down and its up land on the target: closing on
  // pointerdown removed the target before the up, so the "summon-ok" step
  // never advanced and the tutorial stopped after the first x10 summon.
  addOkZone(x, y, w, h) {
    const okZone = this.add.zone(x, y, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
    okZone.on("pointerup", (p) => { if (p.getDistance() < 10) this.onClose(); });
    this.okZone = okZone;
    return okZone;
  }

  // ------------------------------------------------------------- single

  renderSingle() {
    const P = SINGLE_PANEL;
    const hero = this.hero || { name: "—", rarity: "common", element: null, classLabel: "—", level: 1, stats: null, maxSpells: 3, skillCount: 1 };
    const rarityColor = RARITY_COLOR[hero.rarity] || RARITY_COLOR.common;

    this.resultFrame(P);
    this.report("panel", "frame_rect.png", P.x, P.y, P.w, P.h);

    // header: element medallion + name, centred as one group (the same
    // content-centring approach shared.js's buildChip uses).
    const headerY = P.y + 50;
    const nameSize = fsFromCap(30);
    const nameText = this.add.text(0, 0, hero.name, {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: `${nameSize}px`, color: TEXT_UNIFIED, letterSpacing: 0.5,
    });
    const iconKey = hero.element ? `element_sm_${hero.element}` : null;
    const hasIcon = !!(iconKey && this.textures.exists(iconKey));
    const iconSize = 28;
    const gap = 10;
    const contentW = (hasIcon ? iconSize + gap : 0) + nameText.width;
    let cx = P.x + (P.w - contentW) / 2;
    if (hasIcon) {
      this.add.image(cx + iconSize / 2, headerY, iconKey).setOrigin(0.5).setDisplaySize(iconSize, iconSize);
      cx += iconSize + gap;
    }
    nameText.setPosition(cx, headerY - nameText.height / 2);
    this.report("hero name", "text", nameText.x, nameText.y, nameText.width, nameText.height);

    const rarityY = headerY + 40;
    const rarityText = this.add.text(P.x + P.w / 2, rarityY, hero.rarity.toUpperCase(), {
      fontFamily: "Manrope, sans-serif", fontStyle: "700", fontSize: "16px", color: rarityColor, letterSpacing: 2,
    }).setOrigin(0.5, 0);
    this.report("rarity", "text", rarityText.x, rarityText.y, rarityText.width, rarityText.height);

    // the same 5-row / 2-col stat block the Nelychbo unit popup uses
    const s = hero.stats;
    const rows = [
      ["Level", String(hero.level ?? 1), "Type", hero.classLabel || "—"],
      ["HP", s ? String(s.hp) : "—", "ATK", s ? String(s.atk) : "—"],
      ["DEF", s ? String(s.def) : "—", "SPD", s ? String(s.spd) : "—"],
      ["Crit Rate", s ? `${s.critRate}%` : "—", "Crit Dmg", s ? `${s.critDmg}%` : "—"],
      ["Accuracy", s ? `${s.acc}%` : "—", "Resistance", s ? `${s.res}%` : "—"],
    ];
    const statsStartY = rarityY + 40;
    const rowH = 38;
    const col1LabelX = P.x + 36, col1ValueRightX = P.x + 246;
    const col2LabelX = P.x + 276, col2ValueRightX = P.x + P.w - 36;
    rows.forEach((r, i) => {
      const y = statsStartY + i * rowH;
      this.add.text(col1LabelX, y, r[0], { fontFamily: "Manrope, sans-serif", fontStyle: "600", fontSize: "14px", color: "#8c9cb6" }).setOrigin(0, 0.5);
      this.add.text(col1ValueRightX, y, r[1], { fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "18px", color: TEXT_UNIFIED }).setOrigin(1, 0.5);
      this.add.text(col2LabelX, y, r[2], { fontFamily: "Manrope, sans-serif", fontStyle: "600", fontSize: "14px", color: "#8c9cb6" }).setOrigin(0, 0.5);
      this.add.text(col2ValueRightX, y, r[3], { fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "18px", color: TEXT_UNIFIED }).setOrigin(1, 0.5);
    });
    const statsEndY = statsStartY + rows.length * rowH;
    this.report("stat block", "text rows", col1LabelX, statsStartY, P.w - 72, statsEndY - statsStartY);

    // skill slots — the SAME frame_slot tile + GOLD/GOLD_ACTIVE tint
    // HeroesScene's own spell tiles use (identical construction, per the
    // developer's ask), at the ONE universal tile size (GEAR_TILE_SIZE).
    const skillsY = statsEndY + 26;
    const skillSize = GEAR_TILE_SIZE;
    const spacing = GEAR_TILE_SPACING;
    const totalW = spacing * 2 + skillSize;
    const skillX0 = P.x + (P.w - totalW) / 2;
    for (let i = 0; i < (hero.maxSpells || 3); i++) {
      const x = skillX0 + i * spacing;
      const unlocked = i < (hero.skillCount ?? 1);
      const tile = nineFrame(this, x, skillsY, skillSize, skillSize, "frame_slot");
      tile.setTint(unlocked ? GOLD_ACTIVE : GOLD);
      this.report(`skill slot ${i + 1}`, "frame_slot.png", x, skillsY, skillSize, skillSize);
      if (unlocked && this.textures.exists(`spell_icon_${i}`)) {
        // the spell's own socket (spellIconCanvas.ts), filling the
        // slot's opening inside its gold line (~6 % in), as Heroes' DOM slot
        const open = skillSize * 0.88;
        const icon = this.add.image(x + skillSize / 2, skillsY + skillSize / 2, `spell_icon_${i}`).setOrigin(0.5);
        icon.setDisplaySize(open, open);
      } else if (unlocked) {
        const key = SKILL_ICON_KEYS[i % SKILL_ICON_KEYS.length];
        if (this.textures.exists(key)) {
          const icon = this.add.image(x + skillSize / 2, skillsY + skillSize / 2, key).setOrigin(0.5);
          const tex = this.textures.get(key).getSourceImage();
          const target = skillSize * 0.62;
          icon.setScale(target / Math.max(tex.width, tex.height));
        }
      } else {
        // The padlock PNG exists since 2026-10-28 (the icon pack), so this is
        // equipment/shared.js's drawPadlock like every other locked thing: the
        // painted lock, centred where the dim-gold drawn one stood (its body
        // and arch spanned y -22..+8 about ly, 30 px - scale 1 is 31).
        const lx = x + skillSize / 2, ly = skillsY + skillSize * 0.56;
        drawPadlock(this, null, lx, ly - 7, { scale: 1, color: 0x8c7a4a });
      }
    }
    const skillsEndY = skillsY + skillSize;

    // OK
    const okW = 220, okH = 62;
    const okX = P.x + (P.w - okW) / 2;
    const okY = skillsEndY + 26;
    const okWord = this.okPlate(okX, okY, okW, okH);
    this.report("OK", "frame_button_active.png", okX, okY, okW, okH);
    this.add.text(okX + okW / 2, okY + okH / 2, "OK", {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "17px", color: okWord, letterSpacing: 2,
    }).setOrigin(0.5);
    this.addOkZone(okX, okY, okW, okH);
  }

  // -------------------------------------------------------------- grid

  renderGrid() {
    const P = GRID_PANEL;
    this.resultFrame(P);
    this.report("panel", "frame_rect.png", P.x, P.y, P.w, P.h);

    const title = this.add.text(P.x + P.w / 2, P.y + (pcLayoutActive() ? 22 : 40), `SUMMON ×${this.pulls.length}`, {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: `${fsFromCap(24)}px`, color: TEXT_UNIFIED, letterSpacing: 1,
    }).setOrigin(0.5, 0);
    this.report("title", "text", title.x, title.y, title.width, title.height);

    // Each card is the SAME frame_slot tile every hero/roster tile in the kit
    // uses (nineFrame + GOLD/GOLD_ACTIVE tint) — the best pull of the batch
    // gets the active tint, exactly like a selected hero tile elsewhere.
    const cols = 5;
    const size = GRID_TILE;
    const spacing = GRID_SPACING;
    const totalW = spacing * (cols - 1) + size;
    const gridX0 = P.x + (P.w - totalW) / 2;
    const gridY0 = P.y + 90;
    const rowGap = 148; // extra room below each tile for its name+rarity text

    this.pulls.forEach((p, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const x = gridX0 + col * spacing;
      const y = gridY0 + row * rowGap;
      // The shared hero tile — the best pull of the batch reads as selected.
      // Its own 8 px inset and 28 px letter, and no TILE aura: the art under
      // `portraitKey` is the pull's head avatar, which carries its element's
      // aura painted in (SummonResultScene.svelte, summon/gridAvatars.ts), or
      // the portrait of a hero that has no avatar.
      buildHeroTile(this, null, x, y, size,
        { name: p.name, portraitKey: p.portraitKey, element: p.element ?? null, hasAvatar: !!p.hasAvatar }, p.isBest, null, false,
        // the tile's own aura only when a hero's avatar failed to paint:
        // the avatar carries its aura painted in
        { inset: 8, glyphSize: 28, aura: !p.portraitKey && !!p.hasAvatar });
      this.report(`card ${i + 1} tile`, "frame_slot.png", x, y, size, size);

      if (p.isBest) {
        const bw = 56, bh = 20, bx = x + size / 2 - bw / 2, by = y - 14;
        if (this.textures.exists("ui_best_ribbon")) {
          // the painted ribbon (the icon pack of 2026-10-28): its band is
          // 99 x 46 of 128, so an 80 px picture makes a ~62 x 29 band over the
          // same centre; the word stays text, light on the red
          this.add.image(bx + bw / 2, by + bh / 2, "ui_best_ribbon").setOrigin(0.5, 0.56).setDisplaySize(80, 80);
          this.add.text(bx + bw / 2, by + bh / 2, "BEST", {
            fontFamily: "Cinzel, Georgia, serif", fontStyle: "800", fontSize: "11px", color: "#fff3d6", letterSpacing: 1,
            stroke: "#3a0a06", strokeThickness: 3,
          }).setOrigin(0.5);
        } else {
          const bg = this.add.graphics();
          bg.fillStyle(0xf2d795, 1);
          bg.fillRoundedRect(bx, by, bw, bh, 5);
          this.add.text(bx + bw / 2, by + bh / 2, "BEST", {
            fontFamily: "Cinzel, Georgia, serif", fontStyle: "800", fontSize: "10px", color: "#1a1408", letterSpacing: 1,
          }).setOrigin(0.5);
        }
      }

      this.add.text(x + size / 2, y + size + 8, p.name, {
        fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "13px", color: TEXT_UNIFIED,
      }).setOrigin(0.5, 0);
      this.add.text(x + size / 2, y + size + 26, p.rarity.toUpperCase(), {
        fontFamily: "Manrope, sans-serif", fontStyle: "700", fontSize: pcLayoutActive() ? "13px" : "10px", color: RARITY_COLOR[p.rarity] || RARITY_COLOR.common, letterSpacing: 1,
      }).setOrigin(0.5, 0);
    });

    const rowCount = Math.max(1, Math.ceil(this.pulls.length / cols));
    const gridBottom = gridY0 + (rowCount - 1) * rowGap + size + 40;

    const okW = 220, okH = 62;
    const okX = P.x + (P.w - okW) / 2;
    const okY = gridBottom + 20;
    const okWord = this.okPlate(okX, okY, okW, okH);
    this.report("OK", "frame_button_active.png", okX, okY, okW, okH);
    this.add.text(okX + okW / 2, okY + okH / 2, "OK", {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "17px", color: okWord, letterSpacing: 2,
    }).setOrigin(0.5);
    this.addOkZone(okX, okY, okW, okH);
  }
}
