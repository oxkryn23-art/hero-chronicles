/**
 * TEST HELPER - does a set of pixels read as an element?
 *
 * The ranges are written from what the elements ARE, never read off the
 * palettes: a check that took its range from ELEMENT_RAMPS would pass a
 * variant whose palette had drifted to the wrong colour, because the range
 * would have drifted with it. Measured and agreed 2026-10-02 over all 99
 * heroes (avatar, body, both battle views):
 *
 *   fire 340-45, water 195-250, wind 75-165, earth 10-75 (reddish brown to
 *   olive), ice 160-215, lightning 40-75 - HSV hue in degrees; at least half
 *   of the pixels coloured (saturation >= 0.15) and inside the range.
 *   light - bright and pale: mean L* >= 55 and median saturation <= 0.35.
 *   dark - violet, the element's colour in this game (hue 250-320, half the
 *   pixels), or near-black (mean L* <= 25).
 *
 * EYES are an iris with a pupil and lashes in it: judged on their coloured
 * pixels only, and light by a lower bar (L* >= 45).
 */

export type Element = "fire" | "water" | "wind" | "earth" | "ice" | "lightning" | "light" | "dark";

export const HUE: Readonly<Record<Exclude<Element, "light" | "dark">, readonly [number, number]>> = {
  fire: [340, 45], water: [195, 250], wind: [75, 165], earth: [10, 75], ice: [160, 215], lightning: [40, 75],
};
export const DARK_HUE = [250, 320] as const;
export const SAT_MIN = 0.15;
export const IN_RANGE_MIN = 0.5;
export const L_LIGHT_MIN = 55, S_LIGHT_MAX = 0.35, L_EYE_LIGHT_MIN = 45, L_DARK_MAX = 25;
/** Mean Lab distance under which a variant "stayed its base". */
export const SAME_AS_BASE_DE = 8;

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** sRGB bytes -> CIE Lab (D65). */
export function lab(r: number, g: number, b: number): [number, number, number] {
  const R = lin(r / 255), G = lin(g / 255), B = lin(b / 255);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B,
    Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

/** HSV hue (degrees) and saturation of sRGB bytes. */
export function hsv(r: number, g: number, b: number): [number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const s = mx > 0 ? d / mx : 0;
  if (d === 0) return [0, s];
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60; if (h < 0) h += 360;
  return [h, s];
}

const inHue = (h: number, [lo, hi]: readonly [number, number]) => (lo > hi ? h >= lo || h <= hi : h >= lo && h <= hi);

export interface Region { n: number; L: number; a: number; b: number; satMedian: number; share: number | null; ok: boolean }

/** Judge RGBA pixels (opaque ones only) against `element`. Null when there are none. */
export function judge(px: readonly [number, number, number][], element: Element, eyes = false): Region | null {
  if (!px.length) return null;
  let L = 0, A = 0, Bb = 0, coloured = 0, inRange = 0;
  const sats: number[] = [];
  for (const [r, g, b] of px) {
    const [l, a, bb] = lab(r, g, b); L += l; A += a; Bb += bb;
    const [h, s] = hsv(r, g, b); sats.push(s);
    if (s >= SAT_MIN) {
      coloured++;
      if (element === "dark" ? inHue(h, DARK_HUE) : element !== "light" && inHue(h, HUE[element])) inRange++;
    }
  }
  const n = px.length; L /= n; A /= n; Bb /= n;
  sats.sort((x, y) => x - y);
  const satMedian = sats[Math.floor(n / 2)]!;
  const share = element === "light" ? null : inRange / Math.max(eyes ? coloured : n, 1);
  let ok: boolean;
  if (element === "light") ok = L >= (eyes ? L_EYE_LIGHT_MIN : L_LIGHT_MIN) && satMedian <= S_LIGHT_MAX;
  else if (element === "dark") ok = share! >= IN_RANGE_MIN || L <= L_DARK_MAX;
  else ok = share! >= IN_RANGE_MIN;
  return { n, L, a: A, b: Bb, satMedian, share, ok };
}

export const deltaE = (p: Region, q: Region) => Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
