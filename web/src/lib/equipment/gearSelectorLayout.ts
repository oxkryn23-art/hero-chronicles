/**
 * The gear selector's metrics and its one rule, carried over from
 * gearSelector.js.
 *
 * THE COMPARISON IS SCOPED TO ONE SLOT. The developer's own correction: the
 * header shows what the PREVIOUS piece in this slot contributes, never the
 * hero's grand total across all six. "Current" is the hero's base stats with
 * only this slot's equipped piece folded in; a selected candidate adds the
 * delta that swapping OLD -> NEW would produce. It is simulated with the EXACT
 * applyGear math (shared.js's simulateStats, a port of gear.ts's own), never
 * an approximation.
 */
import { GEAR_STAT_LABEL, simulateStats, TILE_CAPTION_H } from "./shared.js";

/**
 * Narrowed to 648 with its right edge landing on the outer panel's own inner
 * edge (28 + 1616 - 26 = 1618). Every block inside is centred on this box.
 */
export const PANEL = { x: 970, y: 60, w: 648, h: 820 };

/** Mirrors the left column's own grouping, so the two read consistently. */
export const STAT_ROWS = [
  ["hp", "atk"], ["def", "spd"], ["critRate", "critDmg"], ["acc", "res"],
] as const;

/**
 * What is CENTRED here is label(col1) .. value(col2), not a run that includes
 * a reserved delta column — with nothing selected that reserved column made
 * the whole block read visibly off to one side. The delta hangs off its own
 * value instead. 94 + 170 + 120 + 170 + 94 = 648, so exactly 94px each side.
 */
const HEADER_MARGIN = 94;
const VALUE_IN = 170;
const COL_GUTTER = 120;
const DIFF_OUT = 72;
const COL1_LABEL = PANEL.x + HEADER_MARGIN;
const COL1_VALUE = COL1_LABEL + VALUE_IN;
const COL2_LABEL = COL1_VALUE + COL_GUTTER;
const COL2_VALUE = COL2_LABEL + VALUE_IN;

export const HEADER_STATS = {
  startY: PANEL.y + 110, gap: 40,
  col1: { labelX: COL1_LABEL, valueRightX: COL1_VALUE, diffRightX: COL1_VALUE + DIFF_OUT },
  col2: { labelX: COL2_LABEL, valueRightX: COL2_VALUE, diffRightX: COL2_VALUE + DIFF_OUT },
};
export const HEADER_TITLE = { y: PANEL.y + 44, cap: 20 };

/**
 * Four columns and three visible rows of a 110px tile.
 *
 * WHY 110, NOT THE PAPERDOLL'S 128: the level caption sits under each tile,
 * and three 128px rows with captions measure 462 against a 414px viewport —
 * the player saw two and a half rows and had to scroll for a few pixels. At
 * 110 three rows measure 408 and fit, so an inventory of twelve or fewer never
 * scrolls at all.
 */
const SELECTOR_TILE_SIZE = 110;
export const GRID = {
  size: SELECTOR_TILE_SIZE,
  spacing: SELECTOR_TILE_SIZE + 12,
  rowPitch: SELECTOR_TILE_SIZE + 12 + TILE_CAPTION_H,
  cols: 4,
  /** The MINIMUM rows always drawn, so a near-empty bag still reads as a grid. */
  rows: 3,
  startY: PANEL.y + 290,
};

export const BUTTONS = { w: 250, h: 52, y: PANEL.y + PANEL.h - 52 - 44, gap: 24 };
export const GRID_BOTTOM_GAP = 20;
export const DBL_CLICK_MS = 350;
export const PCT_STATS = new Set(["critRate", "critDmg", "acc", "res"]);

export const gridWidth = (GRID.cols - 1) * GRID.spacing + GRID.size;
export const gridX = PANEL.x + (PANEL.w - gridWidth) / 2;
/** The grid's scroll viewport stops short of the buttons, so no tile can ever
 *  reach them however far the list is scrolled. */
export const viewportH = BUTTONS.y - GRID_BOTTOM_GAP - GRID.startY;
export const buttonsX = PANEL.x + (PANEL.w - (BUTTONS.w * 2 + BUTTONS.gap)) / 2;

type Stats = Record<string, number>;

/**
 * What ONE piece contributes to each stat, in real applied units — not the
 * hero's total. The developer's own correction, twice over.
 *
 * `withPiece[stat] - base[stat]` through the exact applyGear math, so a flat
 * substat, a percent substat (a percent OF THE HERO'S base, not a free number)
 * and a weapon's baseDamage all fold into one honest figure. `null` means the
 * piece does not touch that stat: it renders as "X" and counts as zero in
 * every comparison. Nothing equipped yet is all-null, which is exactly right.
 */
export function gearContribution(
  baseStats: Stats | null,
  gear: unknown | null,
): Record<string, number | null> | null {
  if (!baseStats) return null;
  const out: Record<string, number | null> = {};
  const withPiece = gear ? (simulateStats(baseStats, [gear]) as Stats) : null;
  for (const key of Object.keys(baseStats)) {
    if (!withPiece) { out[key] = null; continue; }
    const delta = withPiece[key]! - baseStats[key]!;
    out[key] = delta === 0 ? null : delta;
  }
  return out;
}

/** The candidate being compared: a selected piece that is not the worn one.
 *  Equipping what is already equipped is a no-op, so there is no delta. */
export function candidateOf<T extends { id: string }>(
  selected: T | null,
  equipped: { id: string } | null,
): T | null {
  if (!selected) return null;
  return !equipped || selected.id !== equipped.id ? selected : null;
}

/** A header row's own value: "X" when the piece does not touch the stat. */
export function contributionLabel(value: number | null, pct: boolean): string {
  if (value === null) return "X";
  return `${value > 0 ? "+" : ""}${value}${pct ? "%" : ""}`;
}

/** The OLD -> NEW delta for one stat. An absent ("X") value on either side
 *  counts as zero — the developer's own explicit rule. */
export function contributionDiff(
  current: number | null,
  preview: number | null,
  pct: boolean,
): { text: string; positive: boolean } | null {
  const diff = (preview ?? 0) - (current ?? 0);
  if (diff === 0) return null;
  return {
    text: `${diff > 0 ? "+" : "−"}${Math.abs(diff)}${pct ? "%" : ""}`,
    positive: diff > 0,
  };
}

/** A stat's name. "atk" takes the hero's own class-relabelled one. */
export function statLabel(statKey: string, atkLabel?: string | null): string {
  if (statKey === "atk") return atkLabel || "Attack";
  return (GEAR_STAT_LABEL as Record<string, string>)[statKey] || statKey;
}

/** How many rows the grid draws: never fewer than the visible viewport's. */
export function rowsNeeded(itemCount: number): number {
  return Math.max(GRID.rows, Math.ceil(itemCount / GRID.cols));
}
