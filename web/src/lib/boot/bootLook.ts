/**
 * The loading look's picture and title (index.html's boot splash, Loading.svelte, the landing): the landing's plate,
 * by the very srcset and sizes the landing asks for, so a browser picks the same file for all three and fetches it
 * once - the splash's preload is the landing's picture - and the title, which is TEXT ("HERO CHRONICLES" in Cinzel),
 * drawn by the one piece of markup below in all three. bootLook.test.ts holds index.html and Landing.svelte to these.
 */
export const V2 = "/landing/v2/";
export const PLATE_WIDTHS = [1280, 1920, 2560, 3840] as const;
export const PLATE_SRCSET = PLATE_WIDTHS.map((w) => `${V2}plate-${w}.webp ${w}w`).join(", ");
/** The painting's drawn width: the window's, or wider when the window is taller than 16:9 (Landing.svelte SIZES). */
export const PLATE_SIZES = "max(100vw, 177.7vh)";
export const PLATE_FALLBACK = `${V2}plate-1920.jpg`;

/**
 * The title: the game's name as text, in Cinzel (public/fonts/fonts.css, self-hosted), engraved silver - a vertical
 * chrome gradient (white at the caps' top, a darker band low in the letters, a bright bevel and a dark lip at the
 * foot), a thin dark outline under the fill, and under the words a thin silver rule either side of a four-point
 * star. An inline SVG with a 1028 x 131 view box - the box the title picture had - so it scales and shrinks exactly
 * as the picture did (width set, height from the box, `max-height: 100%`), and the splash, the loading screens and
 * the landing draw it at one size, in one place: the handover from the splash to the landing does not move it.
 * `textLength` holds the words to the box's width whatever the face, so nothing reflows when Cinzel arrives.
 *
 * index.html carries this very markup (no script may write it there - the CSP is script-src 'self');
 * bootLook.test.ts fails on any difference.
 */
export const TITLE_SVG =
  '<svg class="hc-title" viewBox="0 0 1028 131" width="1028" height="131" role="img" aria-label="Hero Chronicles">' +
  "<defs>" +
  '<linearGradient id="hc-title-silver" gradientUnits="userSpaceOnUse" x1="0" y1="12" x2="0" y2="80">' +
  '<stop offset="0" stop-color="#ffffff"/><stop offset=".1" stop-color="#eeeef0"/><stop offset=".4" stop-color="#d3d3d7"/>' +
  '<stop offset=".64" stop-color="#a6a6ac"/><stop offset=".82" stop-color="#8d8d95"/><stop offset=".9" stop-color="#bdbdc2"/>' +
  '<stop offset=".95" stop-color="#f4f3f2"/><stop offset="1" stop-color="#6c6e75"/>' +
  "</linearGradient>" +
  '<linearGradient id="hc-title-star" x1="0" y1="0" x2="0" y2="1">' +
  '<stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#c3c4ca"/><stop offset="1" stop-color="#f4f3f2"/>' +
  "</linearGradient>" +
  '<linearGradient id="hc-title-rule" x1="0" y1="0" x2="1" y2="0">' +
  '<stop offset="0" stop-color="#c9cdda" stop-opacity="0"/><stop offset=".35" stop-color="#e4e6ec" stop-opacity=".85"/><stop offset="1" stop-color="#f6f7fa"/>' +
  "</linearGradient>" +
  "</defs>" +
  '<text x="514" y="80" text-anchor="middle" textLength="1012" lengthAdjust="spacing" font-family="Cinzel, Georgia, serif" font-weight="600" font-size="96"' +
  ' fill="url(#hc-title-silver)" stroke="#23252c" stroke-opacity=".55" stroke-width="1.6" paint-order="stroke">HERO CHRONICLES</text>' +
  '<g class="hc-title-orn">' +
  '<rect x="286" y="109" width="212" height="2" fill="url(#hc-title-rule)"/>' +
  '<rect x="530" y="109" width="212" height="2" fill="url(#hc-title-rule)" transform="rotate(180 636 110)"/>' +
  '<path d="M514 97 L516.8 107.2 L527 110 L516.8 112.8 L514 123 L511.2 112.8 L501 110 L511.2 107.2 Z" fill="url(#hc-title-star)" stroke="#23252c" stroke-opacity=".45" stroke-width=".8"/>' +
  "</g>" +
  "</svg>";
/** The face the title waits for before it shows (the splash and the loading screen fade it in once it is there). */
export const TITLE_FONT = "600 96px Cinzel";
export const TITLE_TEXT = "HERO CHRONICLES";

/**
 * The file the splash's own plate picked, read while the splash is on the page (null without one). The landing and
 * the loading screens draw this very file rather than pick again: on a phone the stage (landscapeStage.ts) zooms the
 * page out, the same srcset then picks the 3840 plate, and the landing waited ~1 s for a second download of a picture
 * already on screen (2026-11-05, measured on the phone's stage at Fast 4G).
 */
let picked: { plate: string } | null | undefined;
export function splashPicked(): { plate: string } | null {
  if (picked !== undefined && picked !== null) return picked;
  if (typeof document === "undefined") return null;
  const s = document.getElementById("boot-splash");
  const plate = s?.querySelector<HTMLImageElement>("img.bl-plate")?.currentSrc;
  if (!plate) return null;
  picked = { plate };
  return picked;
}
/** Tests only: forget what was read. */
export function forgetSplashPicked(): void {
  picked = undefined;
}
