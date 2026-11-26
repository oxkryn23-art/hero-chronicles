// ===========================================================================
//  shared.js — common building blocks for HeroesScene.js and, through the
//  values it exports, the DOM EQUIPMENT and SACRIFICE screens,
//  built against the developer's `overlord_ui_kit_v3` (its README and
//  reference/scena{1,2}_*_CIL.png, both 1672x941 — every literal
//  coordinate below is copied straight from that spec, in that same space).
//
//  Kit rule ("jeden ram, jedna linka" — one frame, one line): every panel/
//  slot/button in both scenes is ONE of 4 assets (frame_rect, frame_rect_fill,
//  frame_slot, frame_button), always 9-sliced with inset 26, NEVER setScale()'d.
//  A single gold (#D6B06C) — no other frame color anywhere. Same module-scope-
//  class-free, no-Phaser-import convention as world/Start.js — only ever
//  loaded after `globalThis.Phaser` is set (see EquipmentScene.svelte).
// ===========================================================================

import { gearFitsClass } from "../../../../src/game/types";
import { paintRarityGlow, RARITY_COLOR } from "../rarityGlow";
import { backdropTextureSize, paintPanelBackdrop, BACKDROP_DOWNSCALE } from "../panelBackdrop";
import { DESIGN_W, DESIGN_H, GOLD_HEX } from "../ui/designSpace";

// the design space - its values in ui/designSpace.ts, typed
export { DESIGN_W, DESIGN_H };
export const INSET = 26; // every frame asset's own 9-slice inset (kit rule #1)

// ONE universal frame_slot size for every tile that holds a HERO PORTRAIT or
// an ITEM ICON, across every scene in this kit (roster tiles, Collection's
// hero grid, the paperdoll's 6 equipment
// slots, the item-detail popup's own icon) — the developer's own explicit
// "don't have a different size everywhere, ONE universal size" ask. Change
// this ONE constant to resize every one of them at once. Rarity/identity is
// communicated by the ART itself (a future asset concern, per the developer's
// note that rarity should show in the picture's interior/background), never
// by frame size.
// 128 = Collection's own grid size, which the developer approved and then asked
// to apply everywhere else too.
// One exception (2026-09-15): the gear selector's inventory grid uses a
// smaller tile, so three rows fit with the level caption under each tile —
// see SELECTOR_TILE_SIZE in equipment/gearSelectorLayout.ts.
export const GEAR_TILE_SIZE = 128;
// The project-wide glued-frame rule ("size+12", never "size-10") applied to
// this one universal size.
export const GEAR_TILE_SPACING = GEAR_TILE_SIZE + 12;
// An item's icon inside a GEAR_TILE_SIZE slot — the developer's pick (110 of
// 128, 2026-09-15), leaving the rarity glow a visible border around the item.
// A slot of any other size scales it in proportion (buildItemTile).
export const ITEM_ICON_SIZE = 110;
// Height reserved UNDER an item tile for its one-line caption (a paperdoll
// slot's name, a selector piece's required level). A caption never sits over
// the item: at ITEM_ICON_SIZE the icon fills the tile.
export const TILE_CAPTION_H = 18;

// The ONE global Phaser-depth scale for this whole UI kit (the developer's
// own explicit "establish ONE clear scale and hold to it everywhere" ask,
// prompted by a Shop confirm-dialog rendering BEHIND its own item grid).
// Every scene's own in-scene content (paperdoll, roster, tabs, etc.) stays
// under DEPTH_CONTENT_MAX; a MODAL WINDOW (Ranking/Guild/Friends/Event/
// Quests, or EquipmentScene's own gear-selector overlay) sits at
// DEPTH_MODAL_WINDOW, its own dim scrim just under it at DEPTH_MODAL_OVERLAY;
// a CONFIRM DIALOG floating on top of an already-open window (Shop's own
// buy-confirm, an item-detail popup) sits higher still at DEPTH_DIALOG, with
// its own optional dim scrim at DEPTH_DIALOG_OVERLAY.
export const DEPTH_CONTENT_MAX = 100;
export const DEPTH_MODAL_OVERLAY = 900;
export const DEPTH_MODAL_WINDOW = 1000;
export const DEPTH_DIALOG_OVERLAY = 1050;
export const DEPTH_DIALOG = 1100;
// A CONFIRM WINDOW (equipment/confirmWindow.js) is always spawned BY something
// already on screen — and that something is routinely a detail popup already
// sitting at DEPTH_DIALOG (EquipmentScene.detailGroup, HeroesScene.detailGroup
// both do). Reusing DEPTH_DIALOG for the confirm would leave the two ordered by
// add-order alone, so a confirm could render UNDER the very window whose button
// opened it. Its own pair, above everything else:
export const DEPTH_CONFIRM_OVERLAY = 1150;
export const DEPTH_CONFIRM = 1200;

export const GOLD = 0xd6b06c;
export { GOLD_HEX }; // ui/designSpace.ts
// A brighter gold for the "this one's selected/active" state — tinting the
// SAME already-existing frame brighter, instead of drawing a separate
// highlight shape on top of it (the developer's own ask: the highlight
// should follow the existing frame's real ornate silhouette, not a plain
// rectangle that doesn't match it).
export const GOLD_ACTIVE = 0xeec778;
export const GOLD_TEXT_DARK = "#785c2e"; // Change Equipment's own darker-gold label
export const TEXT_PRIMARY = "#d7e0ec";
export const TEXT_SECONDARY = "#8c9cb6";
// One unified text color for both scenes (the developer's own ask), the same
// white the hero's own name ("AQUA") already used — EVERY other label/value/
// heading/placeholder switches to this, with exactly two exceptions: the
// bottom "HEROES" heading (stays gold) and the rarity label (e.g. "EPIC",
// stays its own RARITY_COLOR — it's a real gameplay signal, not decoration).
export const TEXT_UNIFIED = "#ffffff";

// The rarity colours live in rarityGlow.ts, next to the glow table — one
// place, so a scene cannot keep a stale copy. Re-exported for the scenes that
// have always imported them from here.
export { RARITY_COLOR };
/**
 * The ONE way a Phaser scene in this app may create a modal overlay
 * rectangle. It is ALWAYS invisible (an input blocker, never a visible dim):
 * every game here boots with Scale.FIT, so the canvas itself letterboxes
 * inside its DOM wrapper at any non-design aspect — an in-canvas rectangle,
 * even a camera-sized one, ENDS AT THE CANVAS EDGE and reads as a floating
 * translucent box over the undimmed strips around it. That artifact shipped
 * three times (modals, the summon ritual, nearly the chest) before this
 * helper existed. Visible darkening belongs on the DOM wrapper layer
 * (`.sociallayer`/`.equiplayer`/... backgrounds), which genuinely covers the
 * viewport.
 *
 * Camera-sized, resize-tracked, listener cleaned up on destroy AND scene
 * shutdown. Returns the rectangle (callers toggle visible/destroy it).
 */
export function addOverlayBlocker(scene, depth = DEPTH_MODAL_OVERLAY) {
  const cam = scene.cameras.main;
  const dim = scene.add.rectangle(0, 0, cam.width, cam.height, 0x000000, 0)
    .setOrigin(0).setScrollFactor(0).setDepth(depth).setInteractive();
  const onResize = (size) => dim.setSize(size.width, size.height);
  scene.scale.on("resize", onResize);
  dim.once("destroy", () => scene.scale.off("resize", onResize));
  scene.events.once("shutdown", () => { if (dim.active) dim.destroy(); });
  return dim;
}

/** "#RRGGBB" -> 0xRRGGBB, for tinting a NineSlice/Image by a hex-string colour
 *  — Phaser tints want a number, not a CSS string. */
export function hexToInt(hex) {
  return parseInt(String(hex).replace("#", ""), 16);
}
// A dimmed gold + dimmed text pair for a "known but not owned yet" preview —
// used by Collection's own grid tiles AND heroDetail.js's quick-preview
// window, so both share the exact same muted look instead of each inventing
// its own dark treatment. Deliberately still gold-family (a muted shade of
// the same GOLD, not a re-tint to gray/blue), matching "show the same, just
// dimmed" rather than a visually distinct locked/broken state.
export const GOLD_DIM = 0x6b5a3a;
export const TEXT_DIM = "#7c8698";
// Positive/negative comparison colors (gear stat diffs, running totals) — the
// developer's own explicit palette addition, used by the gear selector +
// item-detail popup + the left-panel running-total diff column.
export const DIFF_POSITIVE = "#6AC87A";
export const DIFF_NEGATIVE = "#D65C54";

// Rarity sort order (mythical first) — shared by Collection's own grid and
// the gear selector's inventory grid, so both use the exact same ranking
// table instead of each keeping their own copy.
export const RARITY_RANK = { mythical: 0, legendary: 1, epic: 2, rare: 3, common: 4 };

/**
 * The pieces the gear selector lists for one slot of one hero.
 *
 * Only the hero's own class: `equipGear` on the server refuses any other
 * (GEAR_WRONG_CLASS), so listing them offered pieces that could never go on.
 * The comparison is the server's own, so a hero without a class (a monster)
 * gets an empty list.
 *
 * Sorted by `requiredLevel`, highest first — the level printed under every
 * tile — then by rarity, best first (RARITY_RANK ascending), then by
 * enhancement level. The sort used to lead with the ENHANCEMENT level, which
 * no tile shows, so the list looked unsorted.
 */
export function gearForSelector(gear, slot, heroClass) {
  return gear
    // The class rule is the SERVER's own (src/game/types.ts), imported rather
    // than restated: a ring any class can wear must never be filtered out of
    // the one screen that offers it.
    .filter((g) => g.slot === slot && gearFitsClass(slot, g.class, heroClass))
    .sort((a, b) =>
      (b.requiredLevel ?? 0) - (a.requiredLevel ?? 0)
      || (RARITY_RANK[a.rarity] ?? 9) - (RARITY_RANK[b.rarity] ?? 9)
      || (b.level ?? 0) - (a.level ?? 0));
}

// Notification-badge red — the SAME value as RARITY_COLOR.mythical (the
// developer's own explicit "same red as mythical rarity" spec for both the
// Quests window and this whole social-windows batch) — reused, not
// reintroduced as a second literal.
export const BADGE_RED = hexToInt(RARITY_COLOR.mythical);
export const BADGE_TEXT = "#ffecec";

/**
 * The one notification-badge component — a small red circle (radius 10) +
 * a centered count, drawn ONLY when count > 0 (never a zero badge). Used by
 * the Quests window's own tab badges AND every window in the social batch
 * (Friends' REQUESTS tab) — built once here so nobody re-implements it.
 */
export function buildNotificationBadge(scene, group, x, y, count) {
  if (!(count > 0)) return;
  const circle = scene.add.circle(x, y, 10, BADGE_RED);
  group.add(circle);
  const num = scene.add.text(x, y, `${count}`, {
    fontFamily: "Manrope, sans-serif", fontStyle: "700", fontSize: "13px", color: BADGE_TEXT,
  }).setOrigin(0.5);
  group.add(num);
}

// The hero-block's own class->label map (chip1 in buildHeroBlock currently
// shows the raw element, chip2 the raw class name) is separate from THIS
// one: gear items carry their OWN `class` field (independent of whichever
// hero is being viewed), and their "atk" substat should be labeled per the
// ITEM's own class (e.g. a mage-class ring's "atk" substat reads
// "Intelligence"), matching the same relabeling already applied to a
// class's ATK stat everywhere else in this project (EquipmentScene.svelte's
// own atkLabel; the DOM screen that also did it, Character.svelte, is
// deleted).
export const CLASS_ATK_LABEL = { mage: "Intelligence", warrior: "Strength", hunter: "Dexterity", cleric: "Holy" };
// Base stat labels — identical strings to equipmentLayout.ts's own STAT_ROWS
// labels (Health/Defense/Speed/Crit Rate/Crit Dmg/Accuracy/Resistance), so a
// gear piece's own substat rows read consistently with the geared-unit
// stat block on the left panel.
export const GEAR_STAT_LABEL = {
  hp: "Health", def: "Defense", spd: "Speed",
  critRate: "Crit Rate", critDmg: "Crit Dmg", acc: "Accuracy", res: "Resistance",
};
/** Display label for one of a gear piece's own (stat, percent) substats —
 *  "atk" is relabeled per the PIECE's own class (not any particular hero's);
 *  a percent-flavor substat gets a " %" suffix so it reads as a distinct
 *  identity from its flat counterpart (a piece can legitimately have both). */
export function labelForSubstat(sub, gearClass) {
  const base = sub.stat === "atk" ? (CLASS_ATK_LABEL[gearClass] || "Attack") : (GEAR_STAT_LABEL[sub.stat] || sub.stat);
  return sub.percent ? `${base} %` : base;
}
/** "+120" for a flat substat, "+8%" for a percent one. */
export function formatSubstatValue(sub) {
  return sub.percent ? `+${sub.value}%` : `+${sub.value}`;
}

// The 8 combat stats, in display order (2-col layout: col1 = hp/atk paired
// with col2 = def/spd, matching equipmentLayout.ts's own STAT_ROWS grouping).
export const STAT_KEYS = ["hp", "atk", "def", "spd", "critRate", "critDmg", "acc", "res"];
const CORE_STATS = new Set(["hp", "atk", "def", "spd"]);

/**
 * Simulate a hero's FULL 8-stat block from `baseStats` (the hero's own
 * pre-gear stats — server-computed `HeroView.baseStats`, statsAtLevel +
 * applyClassMods, BEFORE any gear) plus a set of equipped GearEntry pieces —
 * a byte-for-byte JS port of gear.ts's own `applyGear` (flat add, percent-of-
 * base, HP/ATK/DEF/SPD floor at 1, the rest floor at 0). Runs entirely
 * client-side (no network round-trip) so a hover/selection preview updates
 * instantly — this is exact math, not an approximation, since it mirrors the
 * server's own formula precisely against the real pre-gear base.
 */
export function simulateStats(baseStats, equippedPieces) {
  const flat = { hp: 0, atk: 0, def: 0, spd: 0, critRate: 0, critDmg: 0, acc: 0, res: 0 };
  const pct = { hp: 0, atk: 0, def: 0, spd: 0, critRate: 0, critDmg: 0, acc: 0, res: 0 };
  for (const g of equippedPieces) {
    if (!g) continue;
    for (const s of g.substats || []) {
      if (s.percent) pct[s.stat] += s.value;
      else flat[s.stat] += s.value;
    }
    if (g.baseDamage) flat.atk += g.baseDamage;
  }
  const bump = (stat, v) => Math.max(CORE_STATS.has(stat) ? 1 : 0, Math.floor(v + flat[stat] + (v * pct[stat]) / 100));
  const out = {};
  for (const k of STAT_KEYS) out[k] = bump(k, baseStats[k] ?? 0);
  return out;
}
// Gear slot -> display label. GearInstance has no `name` field at all (gear
// in this game has always been generic slot+rarity+class pieces, never a
// named item) — gearDisplayName() below is a deterministic label computed
// from real, already-existing fields (rarity + slot), not a fabricated
// value, matching the developer's own subtitle format ("Legendary · Helmet ·
// Lv. 12") which itself implies rarity+slot IS the item's identity.
export const GEAR_SLOT_LABEL = {
  weapon: "Weapon", armor: "Armor", boots: "Boots", gloves: "Gloves", helmet: "Helmet", ring: "Ring",
};
/** "Legendary Ring" — the closest thing this game's gear has to a name. */
export function gearDisplayName(g) {
  const rarity = (g.rarity || "common");
  const rarityLabel = rarity.charAt(0).toUpperCase() + rarity.slice(1);
  return `${rarityLabel} ${GEAR_SLOT_LABEL[g.slot] || g.slot}`;
}
// Elements the live game actually uses are fire/water/wind — light/dark are
// staged here (per the kit's own palette) in case a future hero needs them.
// UNUSED today (no importer anywhere) — kept as-is, not the source for the
// tile-aura work below (see ELEMENT_GLOW, which is the real, battle-matched
// palette and covers all 8 elements, not just 5).
export const ELEMENT_TINT = { water: 0x4fd3e8, fire: 0xff5533, wind: 0x8fd46b, light: 0xebd277, dark: 0xa06be0 };

// The CANONICAL element->color map now lives in ../elementGlow.ts (moved
// there 2026-08-28, character-onboarding revision, Phase 1 — this file's
// own copy and Battle.svelte's were diffed byte-for-byte first and agreed on
// every key, so nothing needed reconciling). Re-exported here, unchanged,
// so every existing `import { ELEMENT_GLOW } from "./shared.js"` (e.g.
// HeroesScene.js) keeps working without touching its own import line.
// NOTE: this is an `import` + a separate `export`, NOT the shorter
// `export { ELEMENT_GLOW } from "../elementGlow"`. A re-export forwards the
// binding to importers but creates NO local binding in this module — and
// buildHeroTile() below uses ELEMENT_GLOW itself, so the short form threw
// `ReferenceError: ELEMENT_GLOW is not defined` at runtime the moment the
// Heroes/Equipment scene rendered a hero tile. Not caught by the test suite:
// buildHeroTile is Phaser scene code that only runs in a real WebGL browser,
// never under jsdom.
import { ELEMENT_GLOW } from "../elementGlow";
export { ELEMENT_GLOW };

/** cap-height -> fontSize (Cinzel/Manrope cap ratio ~0.72), same conversion
 *  used throughout this project's other Phaser-text work. */
export const fsFromCap = (cap) => Math.round(cap / 0.72);

// icon_home.png's own frame-to-icon ratio, as originally built in
// HeroesScene.js (frame_slot 58x58 + icon_home 34x34) — kept as a fixed
// RATIO (not a literal 34) so buildHomeButton below can reproduce the exact
// same look at any frame size, never a different proportion per caller.
const HOME_ICON_RATIO = 34 / 58;

/**
 * The ONE home-button component — a frame_slot 9-slice (gold-tinted) with
 * icon_home.png centered inside it, sized by HOME_ICON_RATIO so it always
 * matches HeroesScene's own original 58x58 construction at any requested
 * frame size (every OTHER modal in this kit uses 52, per the developer's own
 * spec — HeroesScene itself keeps 58). icon_home.png is ALREADY recolored to
 * the kit's own gold by the developer — deliberately NOT tinted here (tinting
 * an already-colored image only darkens it further and flattens its own
 * baked-in shading, the exact "Change Equipment" bug from an earlier slice).
 * Replaces every back-arrow button in a MODAL window (arrow_back.png is no
 * longer used by any modal — only EquipmentScene's own Heroes<->Equipment
 * scene-switch back-arrow, which is a different, non-"close" action and
 * stays as-is).
 */
export function buildHomeButton(scene, group, x, y, size, onClick) {
  const frame = nineFrame(scene, x, y, size, size, "frame_slot").setTint(GOLD);
  if (group) group.add(frame);
  const iconSize = Math.round(size * HOME_ICON_RATIO);
  const icon = scene.add.image(x + size / 2, y + size / 2, "icon_home").setOrigin(0.5);
  icon.setDisplaySize(iconSize, iconSize);
  if (group) group.add(icon);
  frame.setInteractive({ useHandCursor: true });
  frame.on("pointerdown", () => onClick());
  return frame;
}

// arrow_back.png's own frame-to-icon ratio, as originally built in
// EquipmentScene.js (frame_slot 58x58 + arrow_back 32x32) — kept as a fixed
// RATIO (not a literal 32) so buildBackButton below reproduces the exact same
// look at any frame size.
const BACK_ICON_RATIO = 32 / 58;

/**
 * A "go back one level" button — a frame_slot 9-slice (gold-tinted) with
 * arrow_back.png centered inside it, ALSO tinted gold (unlike icon_home.png,
 * arrow_back.png is a plain white/gray mask that needs the tint to read as
 * this kit's own gold, not an already-colored asset). Use this instead of
 * buildHomeButton for any "window within a window" close action — a house
 * icon should only ever point at the base village screen; a nested popup
 * (e.g. Collection, opened over HeroesScene) goes back one level, not home,
 * so an arrow reads correctly there.
 */
export function buildBackButton(scene, group, x, y, size, onClick) {
  const frame = nineFrame(scene, x, y, size, size, "frame_slot").setTint(GOLD);
  if (group) group.add(frame);
  const iconSize = Math.round(size * BACK_ICON_RATIO);
  const icon = scene.add.image(x + size / 2, y + size / 2, "arrow_back").setOrigin(0.5).setTint(GOLD);
  icon.setDisplaySize(iconSize, iconSize);
  if (group) group.add(icon);
  frame.setInteractive({ useHandCursor: true });
  frame.on("pointerdown", () => onClick());
  return frame;
}

/** The texture key a scene preloads the painted padlock under (ui/uiIcons.ts
 *  UI_ICON.padlock, the icon pack of 2026-10-28). */
export const PADLOCK_TEXTURE = "ui_padlock";

/**
 * The padlock. Since 2026-10-28 the painted one (`PADLOCK_TEXTURE`), as tall
 * as the drawn shape below at the same `scale` (a 48 px box at scale 1, the
 * painted lock filling 65 % of it - ui/uiIcons.ts PADLOCK_BOX), in its own
 * colours: `opts.color` tints only the drawn fallback, which a scene that
 * did not load the picture still gets.
 *
 * The drawn one: a gray padlock in Graphics. Extracted
 * from ProfileScene.js's own `buildAchievementTile` (still inline there,
 * unchanged — this is the shared version future callers should use, not a
 * retrofit of every existing usage). `cx`/`cy` are the padlock's own center;
 * `opts.scale` (default 1) scales the whole shape uniformly around that
 * center, `opts.color` (default the same muted gray every locked tile in
 * this kit already uses) tints both the body and the shackle.
 */
export function drawPadlock(scene, group, cx, cy, opts = {}) {
  const scale = opts.scale ?? 1;
  const color = opts.color ?? 0x5c6a80;
  // `alpha` came from CombatHudScene.js's own drawLock() when that copy was
  // folded in (2026-09-03) — its locked-AUTO button draws the padlock at 0.5.
  // Default 1 = what every other caller already did.
  const alpha = opts.alpha ?? 1;
  if (scene.textures?.exists?.(PADLOCK_TEXTURE)) {
    const img = scene.add.image(cx, cy, PADLOCK_TEXTURE).setOrigin(0.5).setAlpha(alpha);
    img.setDisplaySize(48 * scale, 48 * scale);
    if (group) group.add(img);
    return img;
  }
  const gfx = scene.add.graphics();
  gfx.fillStyle(color, alpha);
  gfx.fillRoundedRect(cx - 12 * scale, cy - 3 * scale, 24 * scale, 20 * scale, 4 * scale);
  gfx.lineStyle(4 * scale, color, alpha);
  gfx.beginPath();
  gfx.arc(cx, cy - 4 * scale, 8 * scale, Math.PI, 0);
  gfx.strokePath();
  if (group) group.add(gfx);
  return gfx;
}

// ------------------------------------------------------------------ layout

/** The one outer panel both scenes share — x 28, y 28, w 1616, h 885. */
export const PANEL = { x: 28, y: 28, w: 1616, h: 885 };

/** Hero name/rarity/chips block, top-left, x=88 — identical in both scenes. */
export const HERO_BLOCK = {
  x: 88,
  nameY: 92, nameCap: 44,
  rarityY: 162, rarityCap: 20,
  chipY: 216, chipH: 38,
  chip1X: 88, chip1W: 134,
  chip2X: 238, chip2W: 122,
};

/**
 * The bottom HEROES pass — heading + divider + 9 tiles + chevron.
 * `spacing` used to be `tileSize - 10` (a NEGATIVE gap — tiles overlapped by
 * 10px so their gold borders would "fuse"), which the developer flagged as
 * reading like a messy overlap, not a clean shared line. Then briefly
 * `tileSize + 8`; now the project-wide rule (see the "gluing frames" note at
 * this file's own bottom): every glued-frame spacing is `size + 12` — a real
 * 12px gap so no tile's own frame ever intrudes into its neighbor's line.
 *
 * tileSize is now GEAR_TILE_SIZE (110) — the developer's own later, broader
 * ask supersedes the earlier "match the skill/spell tiles (152)" rule for
 * this bar specifically: these tiles hold HERO PORTRAITS, so they follow the
 * universal hero/item size instead. Spell tiles (SPELLS.size in
 * HeroesScene.js) are skill icons, not hero/item content, and stay 152.
 */
export const HEROES_BAR = {
  // headingCap: 18 read too small on a second look — bumped to 20 (between
  // the original 22, which ran into the divider, and 18). dividerY equals
  // headingY so the divider sits on the exact same vertical axis as the
  // heading's own center (both use setOrigin(0,0.5)).
  headingX: 88, headingY: 646, headingCap: 20,
  dividerX: 232, dividerY: 646, dividerW: 1330,
  // The whole row (prev arrow + 10 tiles + next arrow) is CENTERED in the
  // outer panel's own inner width, which is what makes the two arrows sit
  // the same distance from the tiles they flank — the developer asked for
  // the left and right arrows to sit equally far out, symmetrically, which
  // meant nudging it slightly to the right.
  //
  // Solved, not eyeballed. Outer panel inner edges are 54 and 1618 (PANEL
  // 28..1644 minus the frame's own 26 inset). With ARROW_GAP between an
  // arrow's edge and its nearest tile, and MARGIN between an arrow's outer
  // edge and the panel's inner edge:
  //     54 + M + 36 + G + 1388 + G + 36 = 1618 - M   ->   M + G = 52
  // Taking G = 20 (a real, visible gap — comfortably above the 12px
  // glued-frame minimum) gives M = 32, so:
  //     prev arrow  86..122   (center 104)
  //     tiles      142..1530  (10 tiles: 9*140 + 128 = 1388 wide)
  //     next arrow 1550..1586 (center 1568)
  // 32px of panel margin on BOTH sides, 20px of tile gap on BOTH sides.
  // The row shifting right (tileX 88 -> 142) is the same ask's second half;
  // the HEROES heading/divider above it are their own row and stay put.
  tileX: 142, tileY: 712, tileSize: GEAR_TILE_SIZE,
  spacing: GEAR_TILE_SPACING,
  // tileCount is simply the most tiles that fit between the two arrows at
  // the universal size — 10 * 128 + 9 * 12 of gap = 1388 wide.
  tileCount: 10,
  chevronX: 1568, chevronW: 36,
  // A "previous page" arrow — the SAME chevron_next texture, rotated 180°
  // (the developer's own ask), mirrored to the left of the first tile.
  chevronPrevX: 104,
};

// -------------------------------------------------------------- primitives

/**
 * Size an Image to fit inside a box WITHOUT distorting it — scale by the
 * smaller of the two axis ratios, so a non-square glyph keeps its own shape.
 *
 * `setDisplaySize(n, n)` on a non-square source squashes it, which is exactly
 * how the gear/speaker icons ended up looking wrong. It also fixes the other
 * half of that bug: these icons are alpha-cropped to their own glyph, so the
 * box genuinely IS the glyph's size — no more "the same displaySize renders a
 * visually much smaller icon because that PNG happens to have more empty
 * padding baked around it" (icon_settings filled only 49% of its canvas,
 * icon_home 78%, so at an identical displaySize the gear looked half-sized).
 */
export function fitImage(img, boxW, boxH = boxW) {
  const src = img.texture.getSourceImage();
  const s = Math.min(boxW / src.width, boxH / src.height);
  img.setDisplaySize(Math.round(src.width * s), Math.round(src.height * s));
  return img;
}

/**
 * A 9-sliced frame at inset 26, drawn at its natural size whenever it fits.
 *
 * A 9-slice cannot be drawn smaller than its own corners: its minimum is
 * `leftWidth + rightWidth` by `topHeight + bottomHeight` — INSET * 2 = 52 here
 * — and Phaser's `updateVertices` does not clamp (its own class doc states the
 * minimum). Below it the top and bottom edge slices each span the whole box and
 * paint over each other: a second line inside the frame. That is what put two
 * frames on the 26 px COPY button, the 36 px guild search field and the 44 px
 * delete-account field (developer, 2026-09-16).
 *
 * So a box under that floor is drawn at the smallest honest size and scaled
 * down to the size asked for — the frame keeps its one line, with corners
 * proportionally smaller. The kit's old rule ("NEVER setScale()'d") held only
 * as long as nobody asked for a box this small; scaling is what keeps the line
 * single. A frame at or above 52 px is untouched, as before.
 */
export function nineFrame(scene, x, y, w, h, key) {
  const min = INSET * 2;
  const scale = Math.min(1, w / min, h / min);
  const frame = scene.add
    .nineslice(x, y, key, null, w / scale, h / scale, INSET, INSET, INSET, INSET)
    .setOrigin(0, 0);
  return scale < 1 ? frame.setScale(scale) : frame;
}

// ---------------------------------------------------------------------------
// TILE AURA — a soft color hint INSIDE a frame_slot tile, replacing the old
// outer preFX.addGlow (which lit the icon's own OUTER edge, opposite of the
// developer's reference: the frame stays gold, the colour is inside). The frame
// keeps its one gold line always; this draws a subtle colored radial wash
// BEHIND the portrait/icon instead. One grayscale texture, generated once,
// tinted per call — a tint on a pure-white source reproduces the target
// color exactly, so this never needs one texture per color.
//
// WHY THE PORTRAIT'S OWN INSET HAD TO SHRINK A LITTLE: hero portraits are
// opaque .jpg photos (no alpha channel a JPG could even carry) that already
// filled the tile edge-to-edge at the old 10px inset — an aura drawn behind
// a same-size, fully-opaque image is invisible by construction, regardless
// of z-order. AURA_INSET (6) sits closer to the frame than the portrait's
// own inset (16, see buildHeroTile below) specifically so a ~10px ring of
// the tinted background is visible around the portrait — the only way this
// effect can show at all against a full-bleed square photo with no cutout.
export const AURA_ALPHA = 0.45; // start low, per the developer's own ask — tune here
const AURA_TEX_SIZE = 128;
function auraTextureKey(scene) {
  const key = "tile_aura_radial";
  if (!scene.textures.exists(key)) {
    const cv = document.createElement("canvas");
    cv.width = cv.height = AURA_TEX_SIZE;
    const ctx = cv.getContext("2d");
    const c = AURA_TEX_SIZE / 2;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    // Stops at 0/0.75/1, NOT a plain center->edge fade. The portrait/icon
    // ALWAYS covers roughly the inner ~80% of this texture's own radius (its
    // own inset sits closer to the frame than the aura's — see the header
    // comment above) — a plain radial fade wastes its brightest paint on the
    // part nobody ever sees and leaves only its already-faded tail for the
    // one ring that actually shows, which is what an earlier pixel-probe of
    // the live render caught (the visible ring measured barely brighter than
    // the plain frame fill). Plateau to 0.75 so the color stays at FULL
    // strength right up to just past the portrait's own edge, then fades
    // only over the outer 25% so it still meets the frame's inner border
    // softly, not as a hard-edged square.
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.75, "rgba(255,255,255,1)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, AURA_TEX_SIZE, AURA_TEX_SIZE);
    scene.textures.addCanvas(key, cv);
  }
  return key;
}
/**
 * Draws (or skips) the tile aura at the tile's own box (x,y,size) — NOT yet
 * inset, `inset` is applied here. `colorHex` may be a "#RRGGBB" string or a
 * 0xRRGGBB int; `null`/`undefined` draws nothing at all — a hero/item with
 * no element or rarity data never gets a stray gradient, never crashes.
 * Call this AFTER the frame (nineFrame) and BEFORE the portrait/icon, so it
 * paints behind the visible content, never on top of the frame's own line.
 */
export function applyTileAura(scene, group, x, y, size, colorHex, opts = {}) {
  if (colorHex == null) return null;
  const inset = opts.inset ?? 6;
  const alpha = opts.alpha ?? AURA_ALPHA;
  const color = typeof colorHex === "string" ? hexToInt(colorHex) : colorHex;
  const key = auraTextureKey(scene);
  const img = scene.add.image(x + size / 2, y + size / 2, key).setOrigin(0.5);
  const target = size - inset * 2;
  img.setDisplaySize(target, target);
  img.setTint(color);
  img.setAlpha(alpha);
  if (group) group.add(img);
  return img;
}

// ---------------------------------------------------------------------------
// GENERATED TEXTURES, KEPT FOR THE PAGE. A window's Phaser game is destroyed
// when the window closes, and its texture manager with it, so a texture
// painted at runtime (a rarity glow, a panel backdrop) used to be painted
// again on every open. Measured on the Shop (real Chrome, 1920x1080): its
// create() took ~160-230 ms per open, and the largest single cost in the
// profile was exactly this — painting the backdrop's stripes pixel by pixel
// and `addCanvas`, whose CanvasTexture reads every pixel back with
// getImageData.
//
// Each of these textures is a pure function of its key, so the finished
// canvas is kept here, once per page, and handed to every later game. It is
// added with `addImage`, not `addCanvas`: a plain texture uploads the canvas
// as it is and skips CanvasTexture's pixel read. None of these is ever drawn
// into again after it is painted. Sharing one canvas between games is safe:
// destroying a texture only resets canvases from Phaser's own CanvasPool,
// and these are not from it.
//
// The cost is memory, kept until the page is left. A panel backdrop is
// painted at 1/BACKDROP_DOWNSCALE of its size for exactly that reason (see
// buildPanelBackdrop): all of them together are ~1.6 MB, not the ~25 MB they
// were at full size once every window had been opened.
const generatedCanvases = new Map();

function addGeneratedTexture(scene, key, paint) {
  if (!scene.textures.exists(key)) {
    let canvas = generatedCanvases.get(key);
    if (!canvas) {
      canvas = paint();
      generatedCanvases.set(key, canvas);
    }
    scene.textures.addImage(key, canvas);
  }
  return key;
}

/**
 * The rarity glow for an item slot of this size, as a texture key — painted
 * once per (rarity, size) per page by rarityGlow.ts (see addGeneratedTexture
 * above). Needs the scene's own `frame_slot` texture: the glow is cut to that
 * asset's interior so it meets the gold line exactly.
 */
export function rarityGlowKey(scene, rarity, w, h) {
  return addGeneratedTexture(scene, `rarity_glow_${rarity}_${w}x${h}`, () =>
    paintRarityGlow(rarity, w, h, scene.textures.get("frame_slot").getSourceImage(), INSET));
}

/**
 * The ONE item slot: the gold frame_slot, the rarity glow over its interior
 * (rarityGlow.ts), and the item's icon on top. `item` may be null for an empty
 * slot — the frame alone. `item.rarity` is a gear piece's rarity, or "neutral"
 * for an item that has none (a scroll, a material, a shop offer). Items only:
 * a hero tile is buildHeroTile, whose colour is its element, never its rarity.
 *
 * opts: frameTint (default GOLD — a selected slot recolours its own line),
 *       iconSize (default ITEM_ICON_SIZE at GEAR_TILE_SIZE, in proportion),
 *       iconOffsetY (default 0).
 * Returns the frame.
 */
export function buildItemTile(scene, group, x, y, size, item, opts = {}) {
  const frame = nineFrame(scene, x, y, size, size, "frame_slot").setTint(opts.frameTint ?? GOLD);
  group?.add(frame);
  if (!item) return frame;
  if (item.rarity && scene.textures.exists("frame_slot")) {
    const glow = scene.add.image(x, y, rarityGlowKey(scene, item.rarity, size, size)).setOrigin(0, 0);
    group?.add(glow);
  }
  if (item.iconKey && scene.textures.exists(item.iconKey)) {
    const iconSize = opts.iconSize ?? Math.round((size * ITEM_ICON_SIZE) / GEAR_TILE_SIZE);
    const icon = scene.add.image(x + size / 2, y + size / 2 + (opts.iconOffsetY ?? 0), item.iconKey).setOrigin(0.5);
    icon.setDisplaySize(iconSize, iconSize);
    group?.add(icon);
  }
  return frame;
}

// Painted once per size per page (see addGeneratedTexture above), so the
// panel's texture is generated at most once. The recipe and the downscale live
// in ../panelBackdrop, shared with the DOM kit's own ui/backdrop.ts — the two
// renderers fill the same panels and must not drift apart.
//
// The filtering of that stretch is LINEAR because Phaser's `antialias`
// defaults to true and no window turns it off; with NEAREST it would show as
// blocks.
export function buildPanelBackdrop(scene, group, x, y, w, h) {
  const key = addGeneratedTexture(scene, `panel_grad_${w}x${h}`, () => {
    const { tw, th } = backdropTextureSize(w, h);
    const cv = document.createElement("canvas");
    cv.width = tw; cv.height = th;
    paintPanelBackdrop(cv.getContext("2d"), tw, th);
    return cv;
  });
  // The texture is small; drawn at the panel's full size.
  const img = scene.add.image(x, y, key).setOrigin(0, 0).setDisplaySize(w, h);
  if (group) group.add(img);
  return img;
}

// The ONE offset every framed panel/tile in this kit uses between a frame
// asset's own outer edge and where its printed line actually sits — measured
// directly off the source PNGs (frame_rect.png AND frame_slot.png both:
// transparent 0-3px in from the edge, the bright line itself at 4-5px), not
// guessed. A fill drawn INSET by this much on every side lands its own edge
// exactly under where the line begins, so it can never peek out past it —
// the bug this constant exists to prevent (see FRAME_FILL_INSET's own use in
// createFramedPanel below, and NineSliceFrame.svelte's identical fillInset
// default on the DOM side, which must stay numerically the same).
export const FRAME_FILL_INSET = 4;

// A flat inset alone only fixes the STRAIGHT edges — a sharp rectangular
// fill can never sit under a ROUNDED corner's own arc, however much it's
// inset: too little inset and the fill's sharp corner pokes past the arc;
// too much and a gap opens along the straight sides. The fill must be
// rounded to the SAME corner radius the frame's own printed line curves at,
// minus the inset (so its own rounded edge tracks just inside the line's
// curve, same margin as the straight sides).
//
// Measured, not guessed, via PowerShell + System.Drawing.Bitmap.GetPixel on
// the raw source PNGs: for each of frame_rect.png / frame_slot.png /
// frame_button.png, find the row/column where the line reaches its own
// steady-state (peak-alpha) position well past any corner (sampled at
// x=128/y=128, safely interior on a 256x256 asset), then scan inward from
// each of the 4 edges along that steady row/column for the first pixel with
// alpha >= 250 ("fully covered", not an anti-aliased partial edge) — that
// distance from the corner IS the line's own arc radius. Ran across all 4
// corners of all 3 files (24 measurements total): every single one read
// EXACTLY 10px, confirming one uniform radius across this entire asset
// family (not per-type, as the corner-cutting/tinting work on these same
// files never varied their line geometry, only their color).
export const FRAME_LINE_RADIUS = 10;
// FRAME_FILL_RADIUS = FRAME_LINE_RADIUS - FRAME_FILL_INSET = 10 - 4 = 6. The
// fill's own inset (4px) already pulls it in from the line's outer edge on
// every straight side; subtracting that same amount from the line's radius
// keeps the fill's rounded corner tracking parallel to the line's own curve
// at that same 4px margin, instead of a mismatched radius that would either
// poke out (too large) or leave a visible gap (too small) right at the arc.
export const FRAME_FILL_RADIUS = FRAME_LINE_RADIUS - FRAME_FILL_INSET;

/**
 * Clip `img` to one or more rounded-rect boxes — a plain {x,y,w,h}, or an
 * array of them for a multi-panel fill (see social/GuildDetail.svelte /
 * ShopScene.js's own sidebar+content pairs, both of which share ONE gradient
 * image across two separate frame_rect panels with a real gap between them).
 * Multiple boxes drawn into the SAME Graphics object naturally union: two
 * boxes with a gap between them stay two independent rounded islands, with
 * the gap left unmasked; two OVERLAPPING boxes would blend into one shape with
 * no rounding where they overlap. No caller overlaps its panels any more —
 * the guild detail screen did, and hiding that join under hand-drawn rectangles never
 * worked (2026-09-16) — but the union behaviour is simply what a Graphics mask
 * does, so callers never pick between "union" and "independent masks" by
 * hand: they pass their own panels' boxes and the geometry decides.
 */
export function maskRounded(scene, group, img, boxes, radius = FRAME_FILL_RADIUS) {
  const list = Array.isArray(boxes) ? boxes : [boxes];
  const g = scene.add.graphics().setVisible(false);
  g.fillStyle(0xffffff, 1);
  for (const b of list) g.fillRoundedRect(b.x, b.y, b.w, b.h, radius);
  img.setMask(g.createGeometryMask());
  // The mask Graphics MUST join the group too, for the exact same reason
  // buildHeroTile's own portrait-clipping mask rectangle does (see that
  // function's own comment) — left on the scene root it would survive a
  // `group.removeAll(true)` rebuild and leak one invisible object per call.
  if (group) group.add(g);
  return g;
}

/**
 * The ONE way a Phaser scene may pair a frame asset with its own backing
 * fill — draws the fill FIRST, inset by FRAME_FILL_INSET on every side (so
 * it always lands under the frame's own printed line, never past it) and
 * rounded to FRAME_FILL_RADIUS (so it never pokes past the line's own
 * curved corners either — a flat inset alone only solves the straight
 * edges, see FRAME_FILL_RADIUS's own comment above), then the frame itself
 * on top. Two fill modes:
 *   - `fillOptions.backdrop: true` (default) — the shared radial-gradient
 *     panel texture (buildPanelBackdrop), for a `frame_rect`-style asset
 *     whose own interior is fully transparent and genuinely needs one —
 *     masked to a rounded-rect shape via maskRounded().
 *   - `fillOptions.color: 0xRRGGBB` — a flat rounded-rect fill instead (via
 *     Graphics.fillRoundedRect, not a plain Rectangle) — for a solid
 *     backing with no gradient.
 *   - `fillOptions` omitted/false — no separate fill at all, just the frame
 *     (correct for frame_slot/frame_button, whose own source PNG already
 *     bakes a flat fill into its corners/edges/centre — a second, separate
 *     fill layer under those would be pure redundancy, not a bug fix).
 * Returns the frame (its own NineSlice), matching every existing caller's
 * own `nineFrame(...)`-shaped return value.
 */
export function createFramedPanel(scene, group, x, y, w, h, frameKey, fillOptions = null) {
  if (fillOptions) {
    const inset = fillOptions.inset ?? FRAME_FILL_INSET;
    const fx = x + inset, fy = y + inset, fw = w - inset * 2, fh = h - inset * 2;
    const radius = fillOptions.radius ?? FRAME_FILL_RADIUS;
    if (fillOptions.color !== undefined) {
      const g = scene.add.graphics();
      g.fillStyle(fillOptions.color, fillOptions.alpha ?? 1);
      g.fillRoundedRect(fx, fy, fw, fh, radius);
      if (group) group.add(g);
    } else {
      const img = buildPanelBackdrop(scene, group, fx, fy, fw, fh);
      maskRounded(scene, group, img, { x: fx, y: fy, w: fw, h: fh }, radius);
    }
  }
  const frame = nineFrame(scene, x, y, w, h, frameKey);
  if (group) group.add(frame);
  return frame;
}

/** The one shared outer panel — frame_rect (transparent interior) with the
 *  radial gradient drawn 4px smaller/inset underneath, so the blue ends
 *  exactly under the gold line and never peeks past it. */
export function buildMainPanel(scene, group) {
  return createFramedPanel(scene, group, PANEL.x, PANEL.y, PANEL.w, PANEL.h, "frame_rect", { backdrop: true });
}

/**
 * A frame_button chip (element/class chips, tabs, etc.) with its content
 * (an optional icon + text) CENTERED as one group — not a fixed offset —
 * per the spec's explicit "centre chips by computation, not a fixed offset".
 */
export function buildChip(scene, group, x, y, w, h, opts = {}) {
  const frame = nineFrame(scene, x, y, w, h, "frame_button");
  if (opts.active) frame.setTint(GOLD_ACTIVE);
  group.add(frame);

  const hasIcon = !!(opts.iconKey && scene.textures.exists(opts.iconKey));
  if (opts.iconKey && !hasIcon && opts.missing) opts.missing.add(opts.missingLabel || opts.iconKey);

  const iconSize = opts.iconSize || 14;
  const gap = 8;
  const label = scene.add.text(0, 0, opts.text || "", {
    fontFamily: "Manrope, sans-serif", fontStyle: opts.bold === false ? "500" : "700",
    fontSize: `${opts.fontSize || 15}px`, color: opts.color || TEXT_UNIFIED, letterSpacing: 1,
  });
  const contentW = (hasIcon ? iconSize + gap : 0) + label.width;
  let cx = x + (w - contentW) / 2;
  const cy = y + h / 2;
  if (hasIcon) {
    const icon = scene.add.image(cx + iconSize / 2, cy, opts.iconKey).setOrigin(0.5);
    icon.setDisplaySize(iconSize, iconSize);
    if (opts.iconTint) icon.setTint(opts.iconTint);
    group.add(icon);
    cx += iconSize + gap;
  }
  label.setPosition(cx, cy - label.height / 2);
  group.add(label);
  return frame;
}

/** The shared name/rarity/element+class-chip block, top-left of both scenes. */
export function buildHeroBlock(scene, group, hero, missing) {
  const B = HERO_BLOCK;
  group.add(scene.add.text(B.x, B.nameY, hero.name, {
    fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: `${fsFromCap(B.nameCap)}px`, color: TEXT_UNIFIED,
  }).setOrigin(0, 0));

  group.add(scene.add.text(B.x, B.rarityY, (hero.rarity || "common").toUpperCase(), {
    fontFamily: "Manrope, sans-serif", fontStyle: "600", fontSize: `${fsFromCap(B.rarityCap)}px`,
    color: RARITY_COLOR[hero.rarity] || RARITY_COLOR.common, letterSpacing: 1,
  }).setOrigin(0, 0));

  buildChip(scene, group, B.chip1X, B.chipY, B.chip1W, B.chipH, {
    // iconSize was defaulting to a tiny 14px (buildChip's own fallback) —
    // the developer's "Water's icon looks small and weird" — a detailed
    // circular medallion just doesn't read at 14px. Bumped to 24. No
    // runtime iconTint anymore either: the element PNGs (web/public/
    // elements/*.png) are already individually colored per element, not
    // plain white masks meant for tinting — multiplying a second tint on
    // top of an already-colored icon was very likely the "weird" part.
    iconKey: hero.element ? `element_sm_${hero.element}` : null,
    iconSize: 24,
    text: hero.element ? hero.element.toUpperCase() : "—",
    missing, missingLabel: hero.element,
  });
  // No class icon exists in the kit (per spec) — text only. Capslock now,
  // matching the element chip's own ALL-CAPS style (was Title-Case only).
  buildChip(scene, group, B.chip2X, B.chipY, B.chip2W, B.chipH, {
    text: hero.heroClass ? hero.heroClass.toUpperCase() : "—",
  });
}

// --------------------------------------------------------------- bottom bar

export function buildTile(scene, group, x, y, size, selected, tint) {
  const frame = nineFrame(scene, x, y, size, size, "frame_slot");
  // Selected = a brighter tint on the SAME frame, not a separate overlay
  // shape (the developer's ask — the highlight should follow the frame's
  // own real silhouette, not a generic rectangle drawn on top of it).
  frame.setTint(tint ?? (selected ? GOLD_ACTIVE : GOLD));
  group?.add(frame);
  return frame;
}

// showDot: an OPTIONAL small filled circle in the tile's top-right corner —
// a SECONDARY yes/no fact about the hero, whatever the caller's current mode
// needs it to be, drawn without touching the frame's own tint (which already
// carries the tile's PRIMARY selected/unselected meaning) or adding a second
// outline/star/checkmark. HeroesScene uses it for "also on your activeTeam"
// under the DEFENSE tab and for "favourite" in every other tab; the two never
// appear at the same time, so one dot covers both (see that file's own
// renderRoster comment). This project tried both of those before (a
// checkmark+outline, then a star badge) and reverted both as visual noise —
// see this file's own history. A dot is the smallest addition that reuses
// existing language (GOLD_ACTIVE, the same color "selected" already uses)
// rather than inventing a new one. Every other caller omits it (default
// false), so nothing changes for them.
//
// THE ONE HERO TILE. Every hero portrait in a frame_slot is drawn here — the
// roster bars, Collection's grid, the skill panel, Sacrifice, the summon
// result grid — so the portrait's inset and mask exist once, not four times.
// Sharing the code must not change how any of them looked, so what differed
// between them is an option, not a new common value:
//   opts.dim       a not-owned / locked hero — dim frame, greyed portrait, no aura
//   opts.inset     portrait inset in px (default 16, the roster's own)
//   opts.aura      false for a grid that never had the element aura (Collection)
//   opts.glyphSize the "?" letter's px size (default 0.24 of the tile)
// `group` may be null for a scene that adds straight to its display list.
export function buildHeroTile(scene, group, x, y, size, hero, selected, onClick, showDot = false, opts = {}) {
  const dim = !!opts.dim;
  buildTile(scene, group, x, y, size, selected, dim ? GOLD_DIM : undefined);
  // The art under `portraitKey` is whatever the caller loaded: the summon grid
  // hands it the pull's painted head avatar (summon/gridAvatars.ts), anything
  // else a portrait. The DOM tile (ui/HeroTile.svelte) paints avatars itself.
  // Element aura — characters → element (never rarity), per the developer's own
  // color-mapping rule. Drawn BEFORE the portrait, at a SMALLER inset than
  // the portrait itself (see applyTileAura's own header comment for why
  // the portrait's inset had to widen a little — an opaque photo fully
  // covering the aura would make it invisible regardless of z-order).
  // hero.element is null for both an unelemented entry and every roster
  // placeholder — applyTileAura already no-ops on null, so nothing extra
  // to guard here.
  if (!dim && opts.aura !== false) applyTileAura(scene, group, x, y, size, hero.element && ELEMENT_GLOW[hero.element]);
  const inset = opts.inset ?? 16;
  const key = hero.portraitKey;
  if (key && scene.textures.exists(key)) {
    const img = scene.add.image(x + size / 2, y + size / 2, key).setOrigin(0.5);
    const tex = scene.textures.get(key).getSourceImage();
    const target = size - inset * 2;
    const scale = Math.max(target / tex.width, target / tex.height);
    img.setScale(scale);
    if (dim) img.setTint(0x555a66);
    const maskRect = scene.add.rectangle(x + size / 2, y + size / 2, target, target, 0xffffff).setVisible(false);
    img.setMask(maskRect.createGeometryMask());
    group?.add(img);
    // The mask rect MUST join the group too. `scene.add.rectangle` puts it on
    // the scene ROOT, and this bar/grid is rebuilt on every selection/page/
    // filter change via `group.removeAll(true)` — which only destroys the
    // group's own children. Left on the root it survived every rebuild and
    // accumulated one invisible object per portrait, forever (confirmed live:
    // scene.children.list grew by 1 on every single Collection open/close).
    group?.add(maskRect);
  } else if (!hero.hasAvatar) {
    // A hero WITH a head avatar has no portrait (heroArt.ts portraitOf); if
    // its avatar did not arrive, the tile stays an empty frame on its aura
    // rather than a letter pretending to be its art.
    // The "?" glyph — kept as a harmless placeholder ("leave it there as
    // a placebo") for BOTH a real hero missing its own art AND a roster-
    // padding placeholder tile. The developer's real ask was narrower than
    // "hide the ?": just don't let it pretend to BE a hero avatar and don't
    // let it be clickable — handled below, not by hiding the glyph itself.
    group?.add(scene.add.text(x + size / 2, y + size / 2, (hero.name || "?").charAt(0).toUpperCase(), {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: `${opts.glyphSize ?? Math.round(size * 0.24)}px`,
      color: dim ? TEXT_DIM : TEXT_UNIFIED,
    }).setOrigin(0.5));
  }
  addHeroTileExtras(scene, group, x, y, size, hero, onClick, showDot);
}

/** What every hero tile draws over its art, whatever the art is: the "other
 *  team" dot and the click target. */
function addHeroTileExtras(scene, group, x, y, size, hero, onClick, showDot) {
  if (showDot) {
    // Drawn AFTER the portrait so it sits visibly on top of it, not hidden
    // underneath. A plain vector primitive (Arc), not a texture — same class
    // of small UI element TAB_BRIDGE/the Collection dim overlay already use.
    group?.add(scene.add.circle(x + size - 14, y + 14, 7, GOLD_ACTIVE));
  }
  // No stars anywhere in this kit's Heroes bar (explicit spec: "no stars").
  // Placeholder tiles aren't clickable — there's no real hero behind them
  // (the developer: "they're just there, but you can't click on them"). A
  // caller can ALSO pass onClick=null for a real (non-placeholder) hero to
  // mean "show this tile, but it's not interactive" — HeroesScene's DEFENSE
  // tab summary slots do this on purpose. Guard on typeof, not just
  // isPlaceholder: Phaser's EventEmitter.on() throws a TypeError on a
  // non-function listener, which would otherwise abort the caller's own
  // render loop mid-way (found live — a filled DEFENSE slot silently
  // truncated the whole tab's render on every account refresh).
  if (!hero.isPlaceholder && typeof onClick === "function") {
    const hit = scene.add.zone(x, y, size, size).setOrigin(0, 0).setInteractive({ useHandCursor: true });
    hit.on("pointerdown", onClick);
    group?.add(hit);
  }
}

/**
 * Clicking outside the shared gold-framed PANEL (in the now-transparent
 * margin/letterbox that reveals the village behind it — see the developer's
 * own "click outside the window to close it" ask) closes the whole screen
 * back to the village. A plain scene-level pointerdown listener, additive
 * to every object's own per-zone handler (Phaser fires the global scene
 * listener AND any hit object's own listener for the same click — this
 * never suppresses button/tile clicks, it only ever fires ITS OWN callback
 * when the click landed outside PANEL's bounds).
 *
 * `isBlocked` (optional, defaults to never-blocked) — a scene-level raw
 * `pointerdown` listener runs on EVERY click regardless of what specific
 * game object was also hit (unlike an object's own `.on('pointerdown')`,
 * which Phaser's default `topOnly` hit-testing already restricts to
 * whichever interactive object is topmost at that point). A modal opened
 * on top of the scene (HeroesScene's own Collection window) therefore needs
 * an explicit way to suppress this specific listener while it's up, even
 * though its own buttons/tiles are already correctly shielded from the
 * scene's OTHER (per-zone) listeners just by being drawn on top.
 */
export function setupClickOutsideToClose(scene, onClose, isBlocked = () => false) {
  const onDown = (pointer) => {
    if (isBlocked()) return;
    const inside = pointer.x >= PANEL.x && pointer.x <= PANEL.x + PANEL.w
      && pointer.y >= PANEL.y && pointer.y <= PANEL.y + PANEL.h;
    if (!inside) onClose();
  };
  scene.input.on("pointerdown", onDown);
  scene.events.once("shutdown", () => scene.input.off("pointerdown", onDown));
}

/**
 * Swipe-to-page over the tile row, listening on the scene's own input
 * plugin (not a dedicated overlapping zone) so it can never fight the
 * individual tiles' own hit zones for pointer priority.
 *
 * `isBlocked` (optional, see setupClickOutsideToClose's own doc comment for
 * why this is needed) — HeroesScene's Collection window sits taller than
 * just the skill panel and its own y-range overlaps the roster row's own
 * y712-864 band, so without this a drag inside the open Collection window
 * could otherwise be misread as a roster swipe.
 */
export function setupHeroesBarSwipe(scene, onSwipeNext, isBlocked = () => false) {
  const B = HEROES_BAR;
  const top = B.tileY, bottom = B.tileY + B.tileSize;
  let startX = null;
  const onDown = (p) => { if (isBlocked()) return; if (p.y >= top && p.y <= bottom) startX = p.x; };
  const onUp = (p) => {
    if (isBlocked()) return;
    if (startX == null) return;
    const dx = p.x - startX;
    startX = null;
    if (dx > 40) onSwipeNext();
  };
  scene.input.on("pointerdown", onDown);
  scene.input.on("pointerup", onUp);
  scene.events.once("shutdown", () => {
    scene.input.off("pointerdown", onDown);
    scene.input.off("pointerup", onUp);
  });
}
