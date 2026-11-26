/**
 * Where a head avatar's EYES are, and how they are lit - the data half of
 * heroAvatarLook.ts, which reads these tables and is the only file in the game
 * that does (it re-exports them, so its importers need not know this file).
 *
 * WHY A FILE OF ITS OWN: it imports nothing. heroAvatarLook.ts imports types
 * from rampCanvas.ts, a browser-only module (WebGL, canvas, document), and the
 * root's Node-only `tsc` (lib ES2022, no DOM) follows a type import as far as a
 * value one. tests/tools/avatarOverlays.test.ts reads the eye boxes from the
 * root; importing them from here keeps rampCanvas.ts out of the root program.
 * Keep it that way: no import here may lead to the DOM.
 */

/** The avatar masks are 512 px square; the boxes below are written in those pixels. */
export const MASK_PX = 512;

/** Iris edge feather, mask texels. One rule for every hero that has an eye box. */
export const AVATAR_EYE_SOFT = 1;

/**
 * THE EYES, per BASE: x0, y0, x1, y1 in mask pixels, both eyes in one box,
 * read off each hero's own render. It must hold the irises and nothing else
 * painted as step 2 - heroAvatarLook.test.ts checks that against the masks.
 */
export const AVATAR_EYE_BOX: Readonly<Record<string, readonly [number, number, number, number]>> = {
  dagerna: [172, 298, 348, 352],
  feekin: [180, 240, 335, 282],
  flena: [180, 285, 355, 340],
  grayet: [180, 266, 330, 304],
  hanca: [185, 290, 345, 330],
  lena: [170, 296, 345, 340],
  longbo: [185, 266, 322, 302],
  memfis: [165, 270, 345, 322],
  mesna: [190, 262, 322, 294],
  mohan: [270, 265, 350, 305],
  ryass: [100, 270, 330, 345],
};

/**
 * THE EYES' OWN LIGHTNESS WINDOW, per HERO, where the row's window does not
 * suit an iris. A row's window is picked for hair and trims; a narrow one
 * stretches the iris's contrast with it and burns it out. feeklite's row holds
 * [0, 0.36] so his dark beard reads as light, and at that window one iris came
 * out flat white and the other a dark blotch (2026-10-02); sugrena's and
 * sansna's light rows did the same to 23-41% and 55-65% of their irises.
 * Each window is where both irises read light and even, with no iris pixel
 * burnt to white (bakedArt.test.ts holds that). Absent: the row's.
 */
export const AVATAR_EYE_WINDOW: Readonly<Record<string, readonly [number, number]>> = {
  feeklite: [0, 0.6],
  sugrena: [0.05, 0.42],
  sansna: [0, 1],
};

/**
 * THE TWO EYES LIT ALIKE, per BASE: the linear-light scale of the left and the
 * right iris, each to the pair's mean, measured on the shipped head over the
 * iris paint of its mask. feekin's render puts his right eye in shadow: L* 28.1
 * against 21.0 on the head, which the ramp kept as a light eye and a dark one
 * (2026-10-02); grayet's and hanca's right eyes are the lit ones, 7.0 and
 * 12.6 L* over the left. heroAvatarLook.test.ts measures them again and holds the table
 * to what the head and mask say. Absent: (1, 1).
 */
export const AVATAR_EYE_GAIN: Readonly<Record<string, readonly [number, number]>> = {
  feekin: [0.795, 1.348],
  grayet: [1.191, 0.862],
  hanca: [1.446, 0.764],
};
