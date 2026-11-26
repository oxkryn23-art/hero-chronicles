/**
 * Where the world map stands behind the PC region menu, in window px: the region's band
 * filling the height, its bottom on the window's bottom, its `focus` point in the middle of
 * the space left of the menu, and no taller than lets the pins and their labels fit there.
 * One source for the two things that must agree to the pixel: the pins' box (Adventure's
 * `.isleimg`) and the map's camera at the end of the flight onto the region (Start.js).
 *
 * With the map in the village the region's screen stands in the world map's rectangle
 * (pcLayout.ts pcMapRect, the developer, 2026-11-01), as the fight does: `regionBox` is that
 * screen scaled into it, `isleBoxFrame` the map behind it. The team select keeps the whole
 * window (`isleFrame`), as does the PC with ADVENTURE_IN_VILLAGE off.
 */
import { PC_HUD, pcMapRect } from "../pcLayout";

const MAP_ASPECT = 4096 / 2284;
/** The share of the map's height Nelychbo's band takes, and of its width its pins do. */
const BAND_H = 0.4295;
const PINS_W = 0.2328;
const LABEL_ROOM = 160;
/** The region menu's width (Adventure's --rm-w): 560 px, or what its top and foot leave of the height. */
const menuWidth = (H: number): number => Math.min(560, (H - (PC_HUD.top + 18 + 64 + 14) - 18) * (1728 / 2304));

/**
 * Nelychbo's close-up: the middle of its pins, and each pin on its landmark (fractions of
 * the map). Pin 2 stands below the plaque, clear of its frame in every look at every size:
 * the pins are px, the map's distances shrink with the window.
 */
export const NELYCHBO_ISLE = {
  focus: 0.4694,
  plaque: "nelychbo",
  pins: [
    { x: 0.353, y: 0.9065 }, { x: 0.4483, y: 0.945 }, { x: 0.5858, y: 0.8727 }, { x: 0.5282, y: 0.825 },
    { x: 0.4106, y: 0.7614 }, { x: 0.5703, y: 0.7693 }, { x: 0.4882, y: 0.7972 }, { x: 0.5148, y: 0.7017 },
  ],
} as const;

export interface IsleFrame { mh: number; mw: number; left: number; top: number; free: number }

export function isleFrame(W: number, H: number, focus: number): IsleFrame {
  // the width left of the menu: its own, and .regionwrap's padding
  const free = W - menuWidth(H) - 0.03 * W;
  const mh = Math.min(H / BAND_H, (free - LABEL_ROOM) / (PINS_W * MAP_ASPECT));
  const mw = mh * MAP_ASPECT;
  return { mh, mw, left: free / 2 - focus * mw, top: H - mh, free };
}

export interface RegionBox {
  /** The world map's rectangle, the very one (pcMapRect). */
  rect: { left: number; top: number; width: number; height: number };
  /** The whole-window screen's scale into it. */
  k: number;
  /** The menu's width and its `.regionwrap` padding. */
  menuW: number;
  pad: { top: number; side: number; bottom: number };
  /** The Drop Info panel's width. */
  dropW: number;
}

/** The region's screen as on the whole window, scaled into the map's rectangle; the top bar's height is the box's own edge. */
export function regionBox(W: number, H: number): RegionBox {
  const rect = pcMapRect(W, H);
  const k = Math.min(rect.width / W, rect.height / H);
  return {
    rect, k,
    menuW: menuWidth(H) * k,
    pad: { top: (18 + 64 + 14) * k, side: 0.03 * W * k, bottom: 18 * k },
    dropW: Math.min(440 * k, 0.9 * rect.height * (2048 / 3040)),
  };
}

/** The space left of the menu in that box: a region with no close-up is flown to its middle (Start.js flyTarget). */
export function regionFree(W: number, H: number): { cx: number; cy: number; w: number; h: number } {
  const b = regionBox(W, H);
  const w = b.rect.width - b.menuW - b.pad.side;
  return { cx: b.rect.left + w / 2, cy: b.rect.top + b.rect.height / 2, w, h: b.rect.height };
}

/**
 * The map behind that screen: the whole-window frame's rules in the box, its foot on the box's
 * bottom (the developer, 2026-11-01: lower, about the box's middle, nothing blurred under it). Pins
 * 1 and 2 stand where the open chat would, so the chat folds to its button here (World.svelte).
 */
export function isleBoxFrame(W: number, H: number, focus: number): IsleFrame {
  const { rect, k, menuW, pad } = regionBox(W, H);
  const free = rect.width - menuW - pad.side;
  const mh = Math.min(rect.height / BAND_H, (free - LABEL_ROOM * k) / (PINS_W * MAP_ASPECT));
  const mw = mh * MAP_ASPECT;
  return { mh, mw, left: rect.left + free / 2 - focus * mw, top: rect.top + rect.height - mh, free };
}

/** The camera that draws a map box (world px) in that frame, on a W x H canvas. */
export function isleView(
  f: IsleFrame,
  map: { x: number; y: number; w: number; h: number },
  W: number,
  H: number,
): { x: number; y: number; zoom: number } {
  const zoom = f.mw / map.w;
  return { zoom, x: map.x + (W / 2 - f.left) / zoom, y: map.y + map.h - (f.top + f.mh - H / 2) / zoom };
}
