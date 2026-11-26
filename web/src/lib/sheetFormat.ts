/**
 * A PACKED SHEET AS LOSSLESS WEBP, WHERE THAT IS SAFE (2026-11-02).
 *
 * tools/sprite_webp/make_webp.py writes a lossless WebP beside every packed sheet and skin mask -
 * the same pixels, all four channels, checked before it is kept - and `webp.json`: each PNG's name and
 * the fingerprint of the PNG it was made from (the manifest's own `sha` / `maskSha`). A sheet is fetched
 * as WebP only when
 *   - this browser decodes a lossless WebP with alpha (probed once at boot, `probeWebp`; until the probe
 *     has answered, and wherever it says no, the PNG), and
 *   - webp.json's fingerprint is the manifest's: a repack that did not run make_webp.py leaves its sheets
 *     on PNG - never a WebP of the picture before.
 * The texture key is the sheet's either way; only the URL changes.
 *
 * The large UI pictures (the menus', the chest's, the summon's; make_webp.py UI_FILES) go the same way
 * through `uiPicture`, and a CSS background through `image-set(... type("image/webp"), ...)` after a
 * plain `url()` line for a browser that reads neither.
 *
 * A lossless WebP DECODES SLOWER than its PNG: in Chrome on the developer's PC 25-60 % (the chest's
 * reward-clock 40 -> 62 ms, close-x3 52 -> 88 ms, a sheet 85 -> 107 ms; measured 2026-11-02). A sheet
 * decodes off the main thread (phaserBitmaps.ts), but an <img> decodes into the frame that first shows
 * it - the rewards screen's worst frame grew by that much - so every <img> of one of these pictures
 * carries `decoding="async"`: the frame goes on, the picture lands when decoded (sheetFormat.test.ts).
 */
import WEBP from "../../public/sprites/packed/webp.json";
import WEBP_UI from "./webpUi.json";

const MADE_FROM = WEBP as Record<string, string>;

/**
 * The browser, as far as this module reads it - typed here because heroAnims.ts (which imports this) is
 * also compiled by the root typecheck, which has no DOM.
 */
const web = globalThis as unknown as {
  document?: { createElement(tag: "canvas"): { width: number; height: number; toDataURL(type: string): string } };
  navigator?: { userAgent: string };
  Image?: new () => { onload: (() => void) | null; onerror: (() => void) | null; src: string; width: number; height: number };
};

/**
 * Chrome, Edge, Firefox and Opera encode WebP on a canvas, which says at once - before any module's
 * constants are made (shopOffers.ts) - that they decode it. Safari decodes WebP but does not encode it:
 * there the boot's probe (probeWebp) says so a moment later.
 */
function encodesWebp(): boolean {
  try {
    if (!web.document || /jsdom/i.test(web.navigator?.userAgent ?? "")) return false;
    const c = web.document.createElement("canvas");
    c.width = c.height = 1;
    return c.toDataURL("image/webp").startsWith("data:image/webp");
  } catch {
    return false;
  }
}

let decodes = encodesWebp();

/** A 1x1 lossless WebP with alpha (from Google's WebP detection table). */
const PROBE = "data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";

/**
 * Find out, once, whether this browser decodes lossless WebP with alpha. Resolves whatever the answer;
 * never rejects. Called at boot (main.ts), long before a battle asks for a sheet.
 */
export function probeWebp(): Promise<boolean> {
  const Img = web.Image;
  if (!Img) return Promise.resolve(false);
  return new Promise((done) => {
    const img = new Img();
    img.onload = () => { decodes = decodes || (img.width === 1 && img.height === 1); done(decodes); };
    img.onerror = () => done(false);
    img.src = PROBE;
  });
}

/**
 * `file` (a packed PNG's name, "x_front_idle.png") as the browser should fetch it: its WebP when that is
 * safe (see the top), else the PNG. `pngSha` is the manifest's fingerprint of that PNG.
 */
export function packedFile(file: string, pngSha: string | undefined): string {
  if (!decodes || !pngSha || MADE_FROM[file] !== pngSha) return file;
  return file.replace(/\.png$/, ".webp");
}

const UI_MADE_FROM = WEBP_UI as Record<string, string>;

/**
 * A large UI picture's URL ("/chest/chestkaOpen.png?v=2") as the browser should fetch it: its lossless
 * WebP (make_webp.py UI_FILES, listed in webpUi.json) where this browser decodes one, else as given.
 * Its query stays. A picture not in the list is returned as it is.
 */
export function uiPicture(url: string): string {
  if (!decodes) return url;
  const q = url.indexOf("?");
  const path = q < 0 ? url : url.slice(0, q);
  if (!(path in UI_MADE_FROM)) return url;
  return path.replace(/\.png$/, ".webp") + (q < 0 ? "" : url.slice(q));
}

/** test-only: the UI pictures that have a WebP, by path */
export const _UI_WEBP = UI_MADE_FROM;

/** test-only: as if the probe had answered */
export function _setWebpDecodes(v: boolean) {
  decodes = v;
}

/** Whether this browser decodes lossless WebP with alpha, as far as is known now (see probeWebp). */
export function webpDecodes(): boolean {
  return decodes;
}
