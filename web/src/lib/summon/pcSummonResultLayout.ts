/**
 * The PC summon result's numbers, in the design space (1672x941), relative to
 * its window. Text keeps to the kit's floor (PC_TEXT_FLOOR).
 */
import { DESIGN_W, DESIGN_H } from "../equipment/shared.js";
import { PC_HEADER_H } from "../ui/pcKit";

export const PCR_OK = { w: 220, h: 60, bottom: 26 } as const;

/**
 * 84 is a tile size the bake paints (bakedArt.ts AVATAR_KINDS), the PC Heroes
 * roster's. The window was 900x622 with 128 tiles; the developer found it too big
 * (2026-11-12): 636x516 now, the text still at the kit's floor.
 */
export const PCR_GRID = { cols: 5, tile: 84, gapX: 34, side: 40, top: PC_HEADER_H + 40, pitchY: 160, nameY: 6, rarityY: 32, okGap: 20 } as const;

function gridRows(count: number): number {
  return Math.max(1, Math.ceil(count / PCR_GRID.cols));
}

/** Centred in the design space, its height from its rows. */
export function gridRect(count: number): { x: number; y: number; w: number; h: number } {
  const w = PCR_GRID.side * 2 + PCR_GRID.cols * PCR_GRID.tile + (PCR_GRID.cols - 1) * PCR_GRID.gapX;
  const lastRowEnd = PCR_GRID.top + (gridRows(count) - 1) * PCR_GRID.pitchY + PCR_GRID.tile + PCR_GRID.rarityY + 22;
  const h = lastRowEnd + PCR_GRID.okGap + PCR_OK.h + PCR_OK.bottom;
  return { x: Math.round((DESIGN_W - w) / 2), y: Math.round((DESIGN_H - h) / 2), w, h };
}

/** A pull's tile, in the window. A short last row is centred. */
export function gridCell(i: number, count: number): { x: number; y: number } {
  const rowOf = Math.floor(i / PCR_GRID.cols);
  const inRow = Math.min(PCR_GRID.cols, count - rowOf * PCR_GRID.cols);
  const rowW = inRow * PCR_GRID.tile + (inRow - 1) * PCR_GRID.gapX;
  const w = gridRect(count).w;
  return {
    x: (w - rowW) / 2 + (i % PCR_GRID.cols) * (PCR_GRID.tile + PCR_GRID.gapX),
    y: PCR_GRID.top + rowOf * PCR_GRID.pitchY,
  };
}

export const PCR_SINGLE = {
  w: 520, pad: 26, statPad: 18, kindY: PC_HEADER_H + 14, kindH: 34, statsY: PC_HEADER_H + 56, rowH: 44, spellsY: PC_HEADER_H + 306, spell: 100, spellGap: 14,
} as const;

/**
 * Beside the summon platform, where the hero stands: its right half is the
 * platform's edge, as the Phaser window had it. On the window's vertical centre.
 */
export function singleRect(): { x: number; y: number; w: number; h: number } {
  const h = PCR_SINGLE.spellsY + PCR_SINGLE.spell + 28 + PCR_OK.h + PCR_OK.bottom;
  return { x: 1016, y: Math.round((DESIGN_H - h) / 2), w: PCR_SINGLE.w, h };
}

/** The spell slots' row, centred; slots shrink to fit a hero with more than three. */
export function spellSlots(n: number): { x: number; size: number }[] {
  const room = PCR_SINGLE.w - PCR_SINGLE.pad * 2;
  const size = Math.min(PCR_SINGLE.spell, Math.floor((room - (n - 1) * PCR_SINGLE.spellGap) / n));
  const total = n * size + (n - 1) * PCR_SINGLE.spellGap;
  const x0 = (PCR_SINGLE.w - total) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (size + PCR_SINGLE.spellGap), size }));
}
