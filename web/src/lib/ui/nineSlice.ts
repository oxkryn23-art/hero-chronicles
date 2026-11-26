/**
 * Nine-slice frames for the DOM windows, as cached bitmaps.
 *
 * WHY NOT `border-image`: this project has already tried it on these exact
 * assets and the developer saw a dark seam at every rounded corner in their own
 * browser. `NineSliceFrame.svelte` exists because of that, and draws the nine
 * regions itself with plain `drawImage` — corners copied 1:1, edges stretched
 * on one axis, centre on both. That algorithm is repeated here verbatim; if
 * either is ever re-measured, both move together.
 *
 * WHY NOT `NineSliceFrame.svelte` ITSELF: it is one canvas element, one
 * ResizeObserver and one requestAnimationFrame loop PER FRAME. A window like
 * the Shop draws ~40 frames, and 40 rAF loops measuring themselves every frame
 * would hand back exactly the cost this rewrite exists to remove. The sizes
 * repeat heavily instead — every card is 232x274, every price chip is the same
 * box — so a frame is painted ONCE per (asset, tint, size) and every element
 * that wants it is a plain div with a `background-image`. The Shop's forty
 * frames come to seven bitmaps.
 */
import { loadedImage } from "../assetPreload";
import { tinted, warmTints } from "./tint";
import { pngUrlOf } from "./pngEncode";

/** Every frame asset's own 9-slice inset — kit rule #1, same 26 as Phaser. */
export const INSET = 26;

/**
 * An inset per side, for an asset that is not sliced squarely.
 *
 * `divider.png` is the one so far: Phaser nine-slices it 80/0/80/0 — two
 * fixed end-caps and a middle stretched horizontally only, with nothing to
 * protect top or bottom. A single number is the square case and stays the
 * default everywhere else.
 */
export interface Inset {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function insetOf(inset: number | Inset): Inset {
  return typeof inset === "number"
    ? { left: inset, top: inset, right: inset, bottom: inset }
    : inset;
}

/**
 * How much a frame has to shrink to fit a box smaller than its own corners.
 *
 * A 74x26 button is shorter than two 26px corners stacked, so the nine regions
 * cannot be laid out at all: the corners overlap and the frame comes out as
 * four clipped brackets. Phaser's own `nineFrame` (equipment/shared.js) has
 * always handled this by drawing the frame at the size it NEEDS and scaling
 * the whole thing down, corners included, and this is that same rule — both
 * renderers have to agree or a small button looks different in each.
 *
 * 1 for every box that fits, so nothing bigger changes by a pixel.
 */
export function frameShrink(w: number, h: number, inset: number | Inset = INSET): number {
  const i = insetOf(inset);
  const minW = i.left + i.right;
  const minH = i.top + i.bottom;
  return Math.min(1, minW > 0 ? w / minW : 1, minH > 0 ? h / minH : 1);
}

const bitmaps = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

// The resolution belongs in the key: the same frame at the same size is a
// DIFFERENT bitmap once the stage scales, and serving the cached one would
// hand back a soft frame built for a smaller window.
const keyOf = (src: string, w: number, h: number, inset: number | Inset, res: number) => {
  const i = insetOf(inset);
  return `${src}|${w}x${h}|${i.left},${i.top},${i.right},${i.bottom}|@${res}`;
};

/**
 * Resolutions are quantised to halves so that dragging a window edge does not
 * repaint every frame continuously — a resize only costs anything when it
 * crosses a step, and a half-step of extra resolution is invisible.
 */
export function stageResolution(scale: number): number {
  return Math.min(3, Math.max(1, Math.ceil(scale * 2) / 2));
}

/**
 * The painted frame's url, or "" when it has not been built yet. Synchronous:
 * rendering never awaits. A caller renders no background until it is ready,
 * which is a frame that appears a tick late rather than a wrongly-scaled one.
 */
export function frameBitmap(
  src: string, w: number, h: number, inset: number | Inset = INSET, res = 1,
): string {
  return bitmaps.get(keyOf(src, w, h, inset, res)) ?? "";
}

/**
 * Paint one frame at one size. `resolution` is the stage's own scale, so the
 * bitmap carries the device pixels it will actually occupy — the window is
 * drawn through a CSS transform, and a bitmap built at design size would be
 * upscaled by the browser and come out soft.
 */
export async function buildFrame(
  src: string,
  w: number,
  h: number,
  { inset = INSET, resolution = 1 }: { inset?: number | Inset; resolution?: number } = {},
): Promise<string> {
  const r = stageResolution(resolution);
  const key = keyOf(src, w, h, inset, r);
  const ready = bitmaps.get(key);
  if (ready) return ready;
  const already = pending.get(key);
  if (already) return already;

  const work = (async () => {
    // loaded, not merely waited for: a frame drawn from an image that has not
    // arrived is an empty bitmap, cached for the life of the page
    const img = await loadedImage(src);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * r);
    canvas.height = Math.round(h * r);
    const ctx = canvas.getContext("2d")!;
    // The frame is laid out at the size it needs and the whole drawing is
    // scaled to the box — see frameShrink. At 1 this is plain `r`.
    const shrink = frameShrink(w, h, inset);
    ctx.setTransform(r * shrink, 0, 0, r * shrink, 0, 0);

    const { left: l, top: t, right: r2, bottom: b } = insetOf(inset);
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const dw = w / shrink;
    const dh = h / shrink;
    const midSW = iw - l - r2;
    const midSH = ih - t - b;
    const midDW = dw - l - r2;
    const midDH = dh - t - b;

    // 4 corners — source size == dest size, never scaled. A zero-width or
    // zero-height inset simply draws nothing, which is what a divider wants.
    ctx.drawImage(img, 0, 0, l, t, 0, 0, l, t);
    ctx.drawImage(img, iw - r2, 0, r2, t, dw - r2, 0, r2, t);
    ctx.drawImage(img, 0, ih - b, l, b, 0, dh - b, l, b);
    ctx.drawImage(img, iw - r2, ih - b, r2, b, dw - r2, dh - b, r2, b);
    // 4 edges — stretched along one axis only.
    if (midDW > 0 && midSW > 0) {
      ctx.drawImage(img, l, 0, midSW, t, l, 0, midDW, t);
      ctx.drawImage(img, l, ih - b, midSW, b, l, dh - b, midDW, b);
    }
    if (midDH > 0 && midSH > 0) {
      ctx.drawImage(img, 0, t, l, midSH, 0, t, l, midDH);
      ctx.drawImage(img, iw - r2, t, r2, midSH, dw - r2, t, r2, midDH);
    }
    // centre — stretched both axes.
    if (midDW > 0 && midDH > 0 && midSW > 0 && midSH > 0) {
      ctx.drawImage(img, l, t, midSW, midSH, l, t, midDW, midDH);
    }

    // encoded in a worker, not on the main thread (pngEncode.ts)
    const url = await pngUrlOf(canvas);
    bitmaps.set(key, url);
    return url;
  })();
  pending.set(key, work);
  // A failed frame is forgotten, not kept: the next window asks again.
  void work.then(() => pending.delete(key), () => pending.delete(key));
  return work;
}

/** One frame request: the asset key's source, a tint, and the box it fills. */
export interface FrameSpec {
  src: string;
  tint?: number | null;
  w: number;
  h: number;
  inset?: number | Inset;
}

/**
 * Paint every frame a window needs, after its tints have been warmed. Failures
 * resolve: a frame that could not be painted renders as no background, which
 * is a missing border rather than a window that never opens.
 */
export async function warmFrames(specs: readonly FrameSpec[], resolution = 1): Promise<void> {
  await Promise.all(
    specs.map((f) =>
      buildFrame(tinted(f.src, f.tint), f.w, f.h, { inset: f.inset, resolution }).catch(() => ""),
    ),
  );
}

/** What a caller renders: the painted bitmap for this spec, or "". */
export function frameUrl(spec: FrameSpec, resolution = 1): string {
  return frameBitmap(
    tinted(spec.src, spec.tint), spec.w, spec.h, spec.inset ?? INSET, stageResolution(resolution),
  );
}

const asked = new Map<string, Promise<boolean>>();

/**
 * Paint a frame its window did not warm. True once the bitmap exists - the
 * caller then tells its readers to look again (Box.svelte: bumpPaint). A
 * window's warm list is a head start, not the only way in: a box missing
 * from it (Sacrifice's small frames, 2026-10-11) used to stay frameless for
 * good.
 *
 * One ask per frame: a broken image answers false once and is not asked
 * again, so a reader that re-renders on every paint cannot loop on it. No
 * Svelte here - the bake runs this file in Node.
 */
export function requestFrame(spec: FrameSpec, resolution = 1): Promise<boolean> {
  const res = stageResolution(resolution);
  const key = `${keyOf(spec.src, spec.w, spec.h, spec.inset ?? INSET, res)}|${spec.tint ?? ""}`;
  let p = asked.get(key);
  if (!p) {
    p = (async () => {
      if (spec.tint !== null && spec.tint !== undefined) await warmTints([[spec.src, spec.tint]]);
      await warmFrames([spec], res);
      return frameBitmap(tinted(spec.src, spec.tint), spec.w, spec.h, spec.inset ?? INSET, res) !== "";
    })();
    asked.set(key, p);
  }
  return p;
}
