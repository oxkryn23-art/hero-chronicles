/**
 * Whether a fresh paint differs from the file it would replace only by NOISE.
 *
 * The bake is not bit-for-bit repeatable: run it twice on the same inputs and
 * a handful of framed hero tiles come out a few pixels apart - 1 to 3 pixels,
 * each off by 1 to 5 (measured on the full rebakes of 2026-10-03 and -04;
 * where it comes from in the browser's canvas pipeline was not found). Every
 * full bake then left those files changed in git for nothing. So the bake
 * keeps a file whose new paint is within NOISE of it - the old bytes stay and
 * only the fingerprint is renewed - and writes everything else.
 *
 * The limits are far from any real change: the zombie's eye moving 3 px
 * changed thousands of pixels of his 176 square, a re-tinted row every
 * pixel of a head.
 */
import type { Png } from "../../web/src/lib/test/readPng";

export const NOISE = {
  /** At most this many pixels may differ at all... */
  maxPixels: 16,
  /** ...and none of them by more than this in any channel (5 was seen, twice that is allowed). */
  maxDelta: 8,
} as const;

export function onlyNoise(a: Png, b: Png): boolean {
  if (a.w !== b.w || a.h !== b.h) return false;
  let differing = 0;
  for (let i = 0; i < a.px.length; i += 4) {
    let worst = 0;
    for (let c = 0; c < 4; c++) worst = Math.max(worst, Math.abs(a.px[i + c]! - b.px[i + c]!));
    if (worst === 0) continue;
    if (worst > NOISE.maxDelta || ++differing > NOISE.maxPixels) return false;
  }
  return true;
}
