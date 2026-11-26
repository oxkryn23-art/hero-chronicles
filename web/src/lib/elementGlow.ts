import type { Element } from "./api";

// The CANONICAL element -> color map. Was two independently hand-typed
// copies (Battle.svelte's own `ELEMENT_GLOW`, and equipment/shared.js's own
// "exact copy... update this copy to match" duplicate) — moved here
// (2026-08-28, character-onboarding revision, Phase 1) so there is exactly
// one place to edit. Diffed byte-for-byte against both prior copies before
// this move: they agreed on every one of the 8 keys, no correction needed.
//
// A simple drop-shadow tint per element, per the developer's own approval
// message. Six are picked (pipetted) straight from the real icon files in
// web/public/elements/*.png (fire/water/wind/earth/ice/lightning); light and
// dark had no icon asset then (they have since 2026-11-12), so those two are hand-chosen: light
// bright/near-white so it unmistakably reads as "light", dark saturated
// purple so it doesn't vanish into the blue-black battle background.
//   fire/water/wind/ice/lightning: sampled as the icon's own dominant
//   saturated color (grid-averaged over opaque, non-gray pixels) — this
//   keeps each element's distinct HUE (not an outlier bright highlight
//   pixel, which for wind/ice in particular would collapse both into an
//   near-identical bright cyan and make them indistinguishable as auras).
//   earth (#656B26) came out the darkest/least-saturated of the six — the
//   same class of "too muted to read as a glow" issue the developer already
//   flagged for light/dark. Left as the raw pipette for now since it WAS
//   approved as one of the "six from icons" — flag it in the verification
//   report rather than silently brightening a color that was just approved.
export const ELEMENT_GLOW: Record<Element, string> = {
  fire: "#C05922",
  water: "#2E6AB1",
  wind: "#74B1A4",
  earth: "#656B26",
  ice: "#348DB9",
  lightning: "#B2911E",
  light: "#FFF4C2",
  dark: "#B24BFF",
};

/**
 * The soft glow round a hero's FULL BODY: a drop-shadow of this blur, in the
 * element's colour above, at full strength. Heroes draws it in CSS round the
 * picture; the summon platform bakes the same one into its picture
 * (bake/paintArt.ts platformGlow), scaled so it stands the same against
 * the body - one number, so the two cannot drift apart.
 */
export const BODY_GLOW_PX = 8;

/**
 * The same glow on the SUMMON PLATFORM, in the platform's own stage pixels
 * against a body PLATFORM_BODY_PX tall (heroArt.ts). Its own number, not
 * BODY_GLOW_PX scaled down: scaled to the body the platform's figure got
 * 3.5 px, which the developer found too faint (2026-10-01). PASSES draws the
 * shadow that many times over itself - the colour denser, the blur the same.
 * Picked on six heroes against 7 px and 10.5 px at one pass: 10.5 px, twice.
 */
export const PLATFORM_BODY_GLOW_PX = 10.5;
export const PLATFORM_BODY_GLOW_PASSES = 2;

/**
 * How STRONGLY a fighter's battle aura is drawn: the drop-shadow blur in px,
 * and the alpha appended to the element's hex above.
 *
 * ONE DEFAULT PLUS PER-CHARACTER ROWS, which is the same shape BASE_RAMPS uses
 * for the recolour and for the same reason: a character's look is that
 * character's own row, so tuning one of them cannot move anybody else. 5px/cc
 * is what every fighter has been drawn with since the aura shipped and what
 * the heroes were judged on, so it stays the default and the roster does not
 * move by a byte.
 *
 * NOT KEYED ON A ROLE. "is a monster" and "is the boss" both exist as ideas in
 * the battle already — Battle.svelte marks the wave's boss, and battleFloor.ts
 * draws that unit at BOSS_SCALE — and hanging the aura off the boss flag would
 * mean the GARGOYLE picks up the deathknight's aura on the two dungeons where
 * he is the one at the end (verdanthia-1, and the nelychbo boss stage). The strong
 * aura was chosen for the deathknight, so it was written against his id, and
 * moved to the lich's when the lich became the boss (2026-10-09).
 */
export const AURA_STRENGTH_DEFAULT = { blurPx: 5, alpha: "cc" };

/** A HINT of a glow, not a buff. The monsters still say which element is
 *  coming at you, without five of them lighting the arena like a party of
 *  buffed heroes — the developer's own word for what he wanted was "a hint". */
const MONSTER_HINT = { blurPx: 3, alpha: "88" };

export const AURA_STRENGTH: Record<string, { blurPx: number; alpha: string }> = {
  gargoyle: MONSTER_HINT,
  gravedigger: MONSTER_HINT,
  skeleton: MONSTER_HINT,
  witch: MONSTER_HINT,
  zombie: MONSTER_HINT,
  banshee: MONSTER_HINT,
  bonegolem: MONSTER_HINT,
  // An elite since 2026-10-09: a hint like every monster below the boss.
  deathknight: MONSTER_HINT,
  // The dungeon's boss, and the only fighter in the game drawn stronger than
  // the default: wider and more opaque than the heroes, so that walking into
  // the last stage looks like walking into something worse. The deathknight's
  // until 2026-10-09, when the lich took his place.
  lich: { blurPx: 8, alpha: "ee" },
};

/** The aura strength for a character id — its own row, or the default. */
export function auraStrengthFor(char: string | null | undefined): { blurPx: number; alpha: string } {
  return (char && AURA_STRENGTH[char]) || AURA_STRENGTH_DEFAULT;
}
