/**
 * The EQUIPMENT screen's metrics and its rules, carried over from
 * EquipmentScene.js.
 *
 * THE SCREEN NEVER REFLOWS. The gear selector is a pure overlay: opening it
 * moves nothing — not the hero render, not the paperdoll, not the roster. That
 * was the developer's explicit ask and it is the reason the selector's own box
 * (x970..1618) is simply allowed to cover the paperdoll's right column.
 *
 * The stat diff in the left column is CUMULATIVE SINCE THE SCREEN WAS OPENED,
 * against a baseline captured the first time each hero is viewed — never
 * against the last change. Equip a piece and take it off again and the diff
 * correctly disappears.
 */
import {
  DESIGN_W, DESIGN_H, GEAR_TILE_SIZE, GEAR_TILE_SPACING, TILE_CAPTION_H,
} from "./shared.js";

export { DESIGN_W, DESIGN_H };

export const BACK = { x: 1548, y: 56, size: 58 };
export const LEFT_X = 88;
export const LV = { y: 268, cap: 21 };
export const BAR = { x: 88, y: 312, w: 410, h: 10, track: "#142138" };

/**
 * The 2-column stat block. Both columns share the same shape (icon, label,
 * value, diff) so the diffs line up. valueRightX/diffRightX sit where they do
 * to keep a long label like "Intelligence" from touching its own number.
 */
export const STAT = {
  startY: 372, gap: 49, iconSize: 34,
  col1: { iconX: 88, labelX: 130, valueRightX: 300, diffRightX: 356 },
  col2: { iconX: 385, labelX: 427, valueRightX: 597, diffRightX: 653 },
  dividerX: 362, dividerTop: 368, dividerBottom: 560, dividerColor: "#182842",
};

export interface StatDef {
  statKey: string;
  icon: string;
  label?: string;
  /** The hero's own class-relabelled name for "atk" (e.g. Intelligence). */
  labelFrom?: string;
  pct?: boolean;
}

export const STAT_ROWS: StatDef[][] = [
  [{ statKey: "atk", icon: "stat_intelligence", labelFrom: "atkLabel" }, { statKey: "def", icon: "stat_defense", label: "Defense" }],
  [{ statKey: "hp", icon: "stat_health", label: "Health" }, { statKey: "spd", icon: "stat_speed", label: "Speed" }],
  [{ statKey: "critRate", icon: "stat_crit_rate_v2", label: "Crit Rate", pct: true }, { statKey: "critDmg", icon: "stat_crit_damage_v2", label: "Crit Dmg", pct: true }],
  [{ statKey: "acc", icon: "stat_accuracy", label: "Accuracy", pct: true }, { statKey: "res", icon: "stat_resistance", label: "Resistance", pct: true }],
];

export const RENDER = { x: 1165, y: 132, h: 470 };

/**
 * The paperdoll. Rows sit one tile spacing PLUS the slot caption apart — the
 * caption is UNDER each tile, because at ITEM_ICON_SIZE the item fills the
 * tile and a caption on it would cover the item. The column is centred on the
 * same vertical axis (367) the old, larger column was.
 */
export const SLOT_ROW_PITCH = GEAR_TILE_SPACING + TILE_CAPTION_H;
const SLOTS_ROW_START = 367 - (2 * SLOT_ROW_PITCH + GEAR_TILE_SIZE + TILE_CAPTION_H) / 2;
export const SLOTS = {
  size: GEAR_TILE_SIZE,
  colLeftX: 790,
  colRightX: 1390,
  rowY: [SLOTS_ROW_START, SLOTS_ROW_START + SLOT_ROW_PITCH, SLOTS_ROW_START + 2 * SLOT_ROW_PITCH],
  emptyIcon: 62,
};

/** The developer's own final column assignment. */
export const EQUIP_SLOTS = [
  { slot: "helmet", icon: "eq_helmet", label: "Helmet", col: "right", row: 0 },
  { slot: "armor", icon: "eq_armor", label: "Armor", col: "right", row: 1 },
  { slot: "boots", icon: "eq_boots", label: "Boots", col: "right", row: 2 },
  { slot: "weapon", icon: "eq_weapon", label: "Weapon", col: "left", row: 0 },
  { slot: "gloves", icon: "eq_gloves", label: "Gloves", col: "left", row: 1 },
  { slot: "ring", icon: "eq_ring", label: "Ring", col: "left", row: 2 },
] as const;

export function slotX(def: { col: string }): number {
  return def.col === "left" ? SLOTS.colLeftX : SLOTS.colRightX;
}

/**
 * The item panel's fixed home. The developer's own ask: always on the left so
 * it stays out of the grid's way, rather than floating beside whichever tile
 * opened it. A preview opened while a detail is up sits to ITS left —
 * "left = what you are looking at, right = what you have selected".
 */
export const DETAIL_HOME = { x: 660, y: 300 };

/** Every slot tile's own rectangle, in the order EQUIP_SLOTS declares them. */
export function slotRects(): { x: number; y: number; w: number; h: number }[] {
  return EQUIP_SLOTS.map((def) => ({
    x: slotX(def), y: SLOTS.rowY[def.row]!, w: SLOTS.size, h: SLOTS.size,
  }));
}

/**
 * Is this press ON a slot tile?
 *
 * NOT `slotsBounds()`. That box spans from the left column to the right one,
 * so its middle 472px is the hero render and the gaps around it — decoration
 * with nothing to click. Testing a press against the box treated all of that
 * as "the slot's to handle", and an open item panel stayed open there while
 * closing everywhere else on the screen: a click just right of the left column
 * did nothing, a click further right closed it. Empty space is empty space
 * wherever it sits, so the test is the tiles themselves.
 */
export function onAnySlot(x: number, y: number): boolean {
  return slotRects().some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
}

/** The paperdoll's own bounds — used where the whole area IS the question:
 *  reaching into the paperdoll must not close the gear selector. */
export function slotsBounds(): { x: number; y: number; w: number; h: number } {
  return {
    x: SLOTS.colLeftX,
    y: SLOTS.rowY[0]!,
    w: SLOTS.colRightX + SLOTS.size - SLOTS.colLeftX,
    h: SLOTS.rowY[2]! + SLOTS.size - SLOTS.rowY[0]!,
  };
}

/** How full the level bar is. There is no per-level XP in the API, so this is
 *  the honest level/maxLevel ratio rather than a fabricated one. */
export function levelFraction(level: number, maxLevel: number): number {
  if (!(maxLevel > 0)) return 0;
  return Math.max(0, Math.min(1, level / maxLevel));
}

/** A stat as the left column prints it: "—" when the hero has none. */
export function statValue(raw: number | null | undefined, pct?: boolean): string {
  if (raw == null) return "—";
  return pct ? `${raw}%` : `${raw}`;
}

/**
 * The cumulative diff against the baseline, or null when there is nothing to
 * say. U+2212 for the minus, per the developer's own literal spec.
 */
export function statDiff(
  raw: number | null | undefined,
  base: number | null | undefined,
  pct?: boolean,
): { text: string; positive: boolean } | null {
  if (raw == null || base == null) return null;
  const diff = raw - base;
  if (diff === 0) return null;
  return {
    text: `${diff > 0 ? "+" : "−"}${Math.abs(diff)}${pct ? "%" : ""}`,
    positive: diff > 0,
  };
}
