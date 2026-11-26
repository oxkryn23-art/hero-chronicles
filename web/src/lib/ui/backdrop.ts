/**
 * The panel backdrop for the DOM windows, cached by size.
 *
 * The recipe itself lives in ../panelBackdrop — shared with the Phaser side's
 * `buildPanelBackdrop`, so the two renderers cannot drift apart. This file owns
 * only the canvas and the cache.
 *
 * Measured against the live Phaser render at 1672x941 (2026-09-18): the
 * sidebar's empty area came back a mean difference of 0.00 with a maximum of
 * 0 — byte-identical.
 */
import { backdropTextureSize, paintPanelBackdrop } from "../panelBackdrop";

const cache = new Map<string, string>();

/**
 * A backdrop's url for a box of this size. Cheap enough to build on demand —
 * the texture is a sixteenth of the area and the result is cached — so unlike
 * frames and tints this needs no warming step.
 */
export function backdropUrl(w: number, h: number): string {
  const key = `${Math.round(w)}x${Math.round(h)}`;
  const ready = cache.get(key);
  if (ready) return ready;

  const { tw, th } = backdropTextureSize(w, h);
  const canvas = document.createElement("canvas");
  canvas.width = tw;
  canvas.height = th;
  paintPanelBackdrop(canvas.getContext("2d")!, tw, th);

  const url = canvas.toDataURL("image/png");
  cache.set(key, url);
  return url;
}

/**
 * Two panels that sit side by side share ONE gradient across the seam — a
 * gradient per panel would centre its own brightness and the two edges meeting
 * at the gap would be two different colours. Phaser paints one image and masks
 * it to both boxes (`maskRounded`); in DOM the same image is positioned once
 * per box and the box itself clips it, which is what these offsets are for.
 */
export interface SeamSlice {
  /** The shared gradient's url — the same one for every box in the span. */
  url: string;
  /** Where the shared image sits relative to this box's own top-left. */
  left: number;
  top: number;
  width: number;
  height: number;
}

export function seamSlice(
  span: { x: number; y: number; w: number; h: number },
  box: { x: number; y: number },
): SeamSlice {
  return {
    url: backdropUrl(span.w, span.h),
    left: span.x - box.x,
    top: span.y - box.y,
    width: span.w,
    height: span.h,
  };
}
