/**
 * The ONE tint mechanism for the DOM windows.
 *
 * Phaser's `setTint` is a GPU multiply: every texel becomes `texel * colour`.
 * The kit's frame assets are already gold, so a tint only ever darkens or
 * shifts them — which is reproducible on a canvas in four lines, once per
 * (asset, colour) pair, and handed to CSS as an image url. A call site names a
 * colour and nothing else, exactly as it does today with `.setTint(GOLD)`.
 *
 * Verified against the live Phaser render at the pixel level (2026-09-18): the
 * tinted frame line came back [13 20 20] on both sides, the gold edge
 * [170 115 44] against [170 116 44].
 *
 * Tinting is ASYNCHRONOUS (the source has to decode first), so a window warms
 * the handful of pairs it uses before its first paint — `warmTints` — and then
 * reads them synchronously while rendering. An unwarmed pair renders untinted
 * rather than blank, so a missed warm is a wrong colour, never a hole.
 */
import { loadedImage } from "../assetPreload";
import { pngUrlOf } from "./pngEncode";

export const KIT_BASE = "/ui/equipment_v3";

/** A frame asset's url, by the same key the Phaser scenes use. */
export function frameSrc(key: string): string {
  return `${KIT_BASE}/frames/${key}.png`;
}

const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

const keyOf = (src: string, color: number) => `${src}:${color}`;

/**
 * The tinted url, or the untinted source when the pair has not been warmed.
 * Synchronous on purpose: rendering must not await.
 */
export function tinted(src: string, color: number | null | undefined): string {
  if (color === null || color === undefined) return src;
  return cache.get(keyOf(src, color)) ?? src;
}

/** Whether `tinted` would return the real thing for this pair. */
export function isTintReady(src: string, color: number): boolean {
  return cache.has(keyOf(src, color));
}

async function tintOne(src: string, color: number): Promise<string> {
  const key = keyOf(src, color);
  const ready = cache.get(key);
  if (ready) return ready;
  const already = pending.get(key);
  if (already) return already;

  const work = (async () => {
    // loaded, not merely waited for: see loadedImage
    const img = await loadedImage(src);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const tr = (color >> 16) & 255;
    const tg = (color >> 8) & 255;
    const tb = color & 255;
    const d = data.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = (d[i] * tr) / 255;
      d[i + 1] = (d[i + 1] * tg) / 255;
      d[i + 2] = (d[i + 2] * tb) / 255;
      // alpha untouched: a multiply tints the colour, never the coverage
    }
    ctx.putImageData(data, 0, 0);
    // encoded in a worker, not on the main thread (pngEncode.ts)
    const url = await pngUrlOf(canvas);
    cache.set(key, url);
    return url;
  })();
  pending.set(key, work);
  // A failed tint is forgotten, not kept: the next window asks again.
  void work.then(() => pending.delete(key), () => pending.delete(key));
  return work;
}

/**
 * Prepare every (asset, colour) pair a window draws. Failures resolve rather
 * than reject — a tint that could not be built falls back to the untinted
 * asset, which is a wrong colour on one frame instead of a window that never
 * opens.
 */
export async function warmTints(pairs: readonly (readonly [string, number])[]): Promise<void> {
  await Promise.all(pairs.map(([src, color]) => tintOne(src, color).catch(() => src)));
}

/** Frame keys + colours in one go, for the common case. */
export function framePairs(
  pairs: readonly (readonly [string, number])[],
): readonly (readonly [string, number])[] {
  return pairs.map(([key, color]) => [frameSrc(key), color] as const);
}
