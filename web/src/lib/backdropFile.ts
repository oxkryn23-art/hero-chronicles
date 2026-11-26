/**
 * WHICH FILE OF A FIGHT'S MAP THE BROWSER FETCHES (2026-11-10).
 *
 * The developer's upscaled maps are JPEGs of 4096 x 2272 (or 3808 x 1632), ~2 MB each, and a fight draws one
 * behind the field - covering a 1920 window, that is half the file's width. At 200 KB/s the map alone took ~10 s
 * (the slow-network audit). tools/sprite_webp/make_light.py writes a copy at exactly half the width and height (the
 * same shape, so a published scene's figures stand where they did) as a WebP checked against the downscaled
 * original, listed in backdropHalf.json with the JPEG's fingerprint; a map it could not bring under its quality bar
 * is listed with `skip` and stays full.
 *
 * The copy is used where the browser decodes WebP and the picture is drawn no wider, in DEVICE pixels, than the
 * copy is - else the full JPEG. Once a fight has the full file it keeps it (`prev`): a window made smaller does not
 * fetch the map again at another size.
 */
import HALF from "./backdropHalf.json";
import { webpDecodes } from "./sheetFormat";

type Half = { sha: string; w?: number; h?: number; file?: string; skip?: string };
const LIST = HALF as Record<string, Half>;

const keyOf = (url: string): string => {
  const path = url.split("?")[0]!;
  try { return decodeURI(path); } catch { return path; }
};

/** The map's width / height from the list - known before any file is loaded - or 0 for a map not in it. */
export function backdropAspect(url: string | null | undefined): number {
  const e = url ? LIST[keyOf(url)] : undefined;
  return e?.w && e.h ? e.w / e.h : 0;
}

/**
 * The file to fetch for the map `url`, drawn `drawnDevicePx` device pixels wide: its half-size copy, or `url`.
 * `prev` is what this fight fetched for the same map before: a full file once fetched is kept.
 */
export function backdropFile(url: string, drawnDevicePx: number, prev: string | null = null): string {
  if (!url) return url;
  if (prev === url) return url;
  const e = LIST[keyOf(url)];
  if (!e?.file || !e.w || !webpDecodes()) return url;
  if (!(drawnDevicePx > 0) || drawnDevicePx > e.w) return url;
  return encodeURI(e.file);
}

/** test-only: the list */
export const _HALF = LIST;
