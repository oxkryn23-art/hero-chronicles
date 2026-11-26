/**
 * Rarity glows for the DOM windows.
 *
 * The painter itself is NOT reimplemented — `rarityGlow.ts` already returns a
 * plain canvas and is already shared with the DOM side (ChestReward uses it).
 * This only caches its output per (rarity, size) as an image url, the way
 * `rarityGlowKey` caches it per texture on the Phaser side.
 */
import { loadedImage } from "../assetPreload";
import { paintRarityGlow, itemSilhouette, keepClearGrow } from "../rarityGlow";
import { frameSrc } from "./tint";
import { INSET } from "./nineSlice";
import { bumpPaint } from "./stageContext.svelte";
import { pngUrlOf } from "./pngEncode";
import { paintInTurn } from "./paintTurns";

const cache = new Map<string, string>();
/** The glow is masked by frame_slot's own shape, so it needs that image. */
let slotImage: HTMLImageElement | null = null;

const keyOf = (rarity: string, size: number, full: boolean) => `${rarity}:${size}${full ? ":full" : ""}`;

/**
 * The icon a slot shows, where it shows it: the glow painted for it keeps its
 * shards off the item (the item panel's keep-clear mask, rarityGlow.ts), in
 * every slot rather than only the panel (the developer, 2026-10-12: the dots
 * must not lie over an item anywhere). `offsetY` as ItemTile's `iconOffsetY`.
 */
export interface GlowClear {
  iconUrl: string;
  iconSize: number;
  offsetY?: number;
}
const clearKeyOf = (rarity: string, size: number, c: GlowClear, full: boolean) =>
  `${keyOf(rarity, size, full)}:${c.iconUrl}:${c.iconSize}:${c.offsetY ?? 0}`;

/**
 * A painted glow as an image url, its PNG encoded in a worker (pngEncode.ts).
 * `toDataURL` encoded it on the main thread, ~110 ms of the Shop's first open
 * on a PC, and Chrome's `toBlob` does too, in idle tasks (2026-11-02,
 * tools/tutorial_walk --perf --profile). The same pixels either way.
 */
const pngUrl = pngUrlOf;

/** Glows asked for and not painted yet - each is painted once. */
const pending = new Set<string>();

/**
 * The glow's url, or "" before it has been built. Synchronous by design.
 *
 * A miss paints it: only the Shop used to warm its glows up front, so every
 * other window's slots (the gear grid, the equipped slots)
 * drew an item on a bare black slot unless the Shop had happened to paint the
 * same size first (found 2026-10-03, the equipment comparison). The paint
 * lands asynchronously and bumps `paintTick`, which every reader re-reads.
 *
 * `full`: the slot of a PC kit window, whose frame is a CSS line on its edge:
 * the glow is not cut to frame_slot's interior, which ends ~4 % in.
 */
export function glowUrl(rarity: string, size: number, clear: GlowClear | null = null, full = false): string {
  const key = keyOf(rarity, size, full);
  if (clear) {
    // The masked glow is per icon, so it waits on the icon too. Until it
    // lands the slot shows the plain glow, as the item panel does until its
    // icon loads; the paint then swaps it in.
    const ckey = clearKeyOf(rarity, size, clear, full);
    const curl = cache.get(ckey);
    if (curl !== undefined) return curl;
    if (!pending.has(ckey)) {
      pending.add(ckey);
      void paintClear(ckey, rarity, size, clear, full).then(bumpPaint, () => {}).finally(() => pending.delete(ckey));
    }
  }
  const url = cache.get(key);
  if (url !== undefined) return url;
  if (!pending.has(key)) {
    pending.add(key);
    void warmGlows([rarity], [size], full).then(bumpPaint, () => {}).finally(() => pending.delete(key));
  }
  return "";
}

async function paintClear(key: string, rarity: string, size: number, c: GlowClear, full: boolean): Promise<void> {
  if (!slotImage) slotImage = await loadedImage(frameSrc("frame_slot")).catch(() => null);
  if (!slotImage) return;
  const icon = await loadedImage(c.iconUrl).catch(() => null);
  try {
    // The icon's box exactly as ItemTile places it: centred, `iconSize`
    // square, shifted by `offsetY`. No icon to read: the plain glow.
    const box = { x: size / 2 - c.iconSize / 2, y: size / 2 - c.iconSize / 2 + (c.offsetY ?? 0), w: c.iconSize, h: c.iconSize };
    const frame = slotImage;
    // a frame of its own for the paint (paintTurns.ts): a window's slots arrive together
    const painted = await paintInTurn(() => {
      const mask = icon && icon.naturalWidth ? itemSilhouette(icon, size, size, box, keepClearGrow(size)) : null;
      return paintRarityGlow(rarity as never, size, size, full ? null : frame, INSET, mask);
    });
    cache.set(key, await pngUrl(painted));
  } catch {
    // As in warmGlows: no glow rather than no window.
  }
}

/** Paint every (rarity, size) a window shows, before its first render. */
export async function warmGlows(
  rarities: readonly string[],
  sizes: readonly number[],
  full = false,
): Promise<void> {
  // loaded, not merely waited for: every glow is cut by this image. One that
  // never loads leaves the slots plain, as a glow that fails to paint does.
  if (!slotImage) slotImage = await loadedImage(frameSrc("frame_slot")).catch(() => null);
  if (!slotImage) return;
  for (const size of sizes) {
    for (const rarity of rarities) {
      const key = keyOf(rarity, size, full);
      if (cache.has(key)) continue;
      try {
        const frame = slotImage;
        cache.set(key, await pngUrl(await paintInTurn(() => paintRarityGlow(rarity as never, size, size, full ? null : frame, INSET))));
      } catch {
        // A glow that cannot be painted leaves the slot plain rather than
        // stopping the window from opening.
      }
    }
  }
}
