/**
 * What a hero's HEAD AVATAR draws differently from the hero's battle sprite.
 *
 * The colour of a variant is a row in src/game/variants.ts and both the battle
 * and the avatar read it through `rampFor`. This file is the rest: the things
 * only a face needs, because a face is the only place an iris, a pair of
 * glasses or a single strand of hair is bigger than a pixel. Nothing here is
 * read by the battle or the lab - rampCanvas.ts is the only binding that knows
 * these switches, and heroAvatarAura.ts the only caller that asks.
 *
 * THE EYES (developer's standing rule, 2026-09-29): an avatar recolours its eyes
 * fully, whatever the row's `level`, and feathers the iris edge by one mask
 * texel. Raising `level` in the row would do the first half and draw the trims'
 * seams in battle, because the sprite masks have no eyes.
 *
 * WHERE THE EYES ARE is per base, as a rectangle, because "step 2" does not
 * say it: step 2 is also the anti-aliased seam between two other steps and, on
 * grayet and mesna, whole painted parts of the costume. A base with no entry
 * gets no eye rule at all - its avatar is drawn as the row says. The boxes, and
 * the eyes' own window and gain, live in heroAvatarEyes.ts, which imports
 * nothing, so the root's Node-only tests can read them without this file's
 * browser-only types.
 *
 * PER HERO and PER VARIANT: glasses frames, the hair-tip fix and the ombre.
 * Those three tables are empty until a hero needs one, and an empty table is
 * the picture every avatar had before this file existed.
 *
 * THE ROW ITSELF, per variant (AVATAR_ROW): where the look the developer picked
 * on the face is one the battle sprite must not take, the avatar lays a floor,
 * a window or a palette over the row and the row stays as it is.
 */
import { VARIANT_BY_ID } from "../../../src/game/variants";
import type { RampRowOver } from "./combat/elementRamp";
import type { AvatarLook, FrameStyle } from "./combat/rampCanvas";
import { AVATAR_EYE_BOX, AVATAR_EYE_GAIN, AVATAR_EYE_SOFT, AVATAR_EYE_WINDOW, MASK_PX } from "./heroAvatarEyes";

export { AVATAR_EYE_BOX, AVATAR_EYE_GAIN, AVATAR_EYE_SOFT, AVATAR_EYE_WINDOW } from "./heroAvatarEyes";

/**
 * HAIR TIPS, per BASE: a hero whose thin strands catch the light and come out
 * a lighter shade than the rest of the hair. `ratio` is how far above the
 * typical hair a tip may stay, `ref` that typical hair as linear luminance -
 * the median over the hair of the hero's own avatar mask, measured when the
 * avatar is installed.
 */
export const AVATAR_HAIR_EVEN: Readonly<Record<string, { ratio: number; ref: number }>> = {
  // ryass: thin lit strands across his fringe came out pale on every variant.
  ryass: { ratio: 0.7, ref: 0.1886 },
};

/**
 * GLASSES FRAMES, per hero id - a base and each of its variants has its own
 * entry, because the frames take a dark shade of the variant's element.
 *
 * ryass (2026-09-30): the base's frames are a dark shade of his own ice, each
 * variant's a dark shade of its element - dark enough to read as frames on the
 * skin, coloured enough to belong to the variant.
 */
export const AVATAR_GLASSES: Readonly<Record<string, FrameStyle>> = {
  ryass: { kind: "stops", stops: [[0, 13, 18], [0, 33, 43], [2, 58, 74], [131, 153, 164]] },
  emryass: { kind: "stops", stops: [[30, 3, 0], [66, 4, 9], [103, 21, 30], [190, 137, 134]] },
  warys: { kind: "stops", stops: [[3, 10, 29], [0, 30, 62], [0, 53, 103], [135, 149, 188]] },
  wirys: { kind: "stops", stops: [[0, 14, 5], [0, 35, 17], [0, 62, 34], [126, 157, 137]] },
  solrys: { kind: "stops", stops: [[22, 8, 0], [50, 22, 5], [80, 43, 26], [172, 144, 132]] },
  icrys: { kind: "stops", stops: [[0, 13, 18], [1, 33, 43], [2, 58, 74], [121, 155, 170]] },
  thurys: { kind: "stops", stops: [[16, 10, 0], [39, 28, 0], [68, 50, 1], [164, 148, 119]] },
  sanrys: { kind: "stops", stops: [[13, 11, 7], [33, 29, 24], [57, 52, 45], [153, 149, 145]] },
  darys: { kind: "stops", stops: [[18, 6, 25], [38, 21, 60], [65, 41, 94], [160, 143, 177]] },
};

/**
 * OMBRE, per variant id: the tips palette and where down the picture it blends in.
 *
 * ryass (2026-09-30): the developer's design 1 on all eight - dark roots (the
 * `-roots` palettes his AVATAR_ROW names) into the element's bright colour at
 * the tips, between 38% and 85% of the way down the square.
 */
export const AVATAR_OMBRE: Readonly<Record<string, NonNullable<AvatarLook["ombre"]>>> = {
  emryass: { from: 0.38, to: 0.85, stops: [[27, 9, 0], [148, 45, 12], [253, 99, 49], [255, 193, 109]] },
  warys: { from: 0.38, to: 0.85, stops: [[0, 13, 21], [1, 76, 106], [42, 152, 204], [126, 224, 241]] },
  wirys: { from: 0.38, to: 0.85, stops: [[6, 17, 4], [46, 84, 44], [80, 167, 79], [197, 227, 120]] },
  solrys: { from: 0.38, to: 0.85, stops: [[23, 12, 2], [101, 61, 29], [189, 122, 68], [236, 191, 121]] },
  icrys: { from: 0.38, to: 0.85, stops: [[1, 22, 26], [3, 102, 121], [111, 189, 211], [209, 237, 241]] },
  thurys: { from: 0.38, to: 0.85, stops: [[23, 16, 0], [109, 83, 12], [204, 160, 46], [240, 222, 114]] },
  sanrys: { from: 0.38, to: 0.85, stops: [[30, 27, 22], [123, 114, 97], [199, 189, 172], [239, 235, 223]] },
  darys: { from: 0.38, to: 0.85, stops: [[20, 5, 25], [84, 39, 114], [156, 94, 196], [245, 169, 225]] },
};

/**
 * THE ROW, per hero id: what the AVATAR draws with in place of the row's own
 * floor, window or palette. Picked by the developer on 2026-09-30 off the whole
 * avatar in all eight variants, and kept out of src/game/variants.ts because
 * there it would move the battle too:
 *
 *   hanca - her rows hold floor 0.70 and window [0.05, 0.60], right for the
 *   sprite (dark leather, the hair's root-to-tip gradient) and wrong for the
 *   face, where the hair right of her parting is lit and everything above 0.60
 *   went to the palette's near-white stop. Floor 1.00 and the top opened: 1.0
 *   where the row's own palette stays, 0.9 on the soft set and on earth.
 *   HER BASE TOO - the one base here, because she is the one base with an
 *   avatar that BASE_RAMPS recolours: the same floor and [0.05, 1.0], her
 *   fire being a palette that stays.
 *
 *   mohan - his rows hold floor 0.40, chosen so his fur stays drawn hair in a
 *   fight. On the face 0.40 leaves his pale hair mostly its own colour: floor
 *   1.00 and the soft set (elementRamp.ts), earth on the row's own palette.
 *
 *   ryass - floor 1.00, lift 0.15 and the `-roots` palettes: the dark end of
 *   his ombre (AVATAR_OMBRE holds the tips). His rows keep the -hot palettes at
 *   the shared floor: the roots without the tips are too dark and too alike to
 *   tell eight elements apart on a sprite.
 */
export const AVATAR_ROW: Readonly<Record<string, RampRowOver>> = {
  hanca: { floor: 1.00, window: [0.05, 1.0] },
  fanca: { floor: 1.00, window: [0.05, 1.0] },
  lica: { floor: 1.00, window: [0.05, 1.0] },
  wianca: { floor: 1.00, window: [0.05, 0.9], ramp: "wind-soft" },
  bianca: { floor: 1.00, window: [0.05, 0.9] },
  solanca: { floor: 1.00, window: [0.05, 0.9], ramp: "ice-soft" },
  thianca: { floor: 1.00, window: [0.05, 1.0] },
  sanca: { floor: 1.00, window: [0.05, 0.9], ramp: "light-soft" },
  denca: { floor: 1.00, window: [0.05, 1.0] },

  emberhan: { floor: 1.00, ramp: "fire-soft" },
  wohan: { floor: 1.00, ramp: "water-soft" },
  wihan: { floor: 1.00, ramp: "wind-soft" },
  sohan: { floor: 1.00 },
  cyhan: { floor: 1.00, ramp: "ice-soft" },
  thocan: { floor: 1.00, ramp: "lightning-soft" },
  bohan: { floor: 1.00, ramp: "light-soft" },
  nightveil: { floor: 1.00, ramp: "dark-soft" },

  emryass: { floor: 1.00, ramp: "fire-roots", lift: 0.15 },
  warys: { floor: 1.00, ramp: "water-roots", lift: 0.15 },
  wirys: { floor: 1.00, ramp: "wind-roots", lift: 0.15 },
  solrys: { floor: 1.00, ramp: "earth-roots", lift: 0.15 },
  icrys: { floor: 1.00, ramp: "ice-roots", lift: 0.15 },
  thurys: { floor: 1.00, ramp: "lightning-roots", lift: 0.15 },
  sanrys: { floor: 1.00, ramp: "light-roots", lift: 0.15 },
  darys: { floor: 1.00, ramp: "dark-roots", lift: 0.15 },
};

export interface HeroAvatarLook {
  look: AvatarLook;
  glasses: FrameStyle | null;
  /** What the avatar lays over the hero's row, or null to draw the row as written. */
  row: RampRowOver | null;
}

/** The look of `heroId`'s avatar - a base's id or a variant's. Total: never null. */
export function avatarLookFor(heroId: string): HeroAvatarLook {
  const base = VARIANT_BY_ID[heroId]?.base ?? heroId;
  const box = AVATAR_EYE_BOX[base];
  return {
    look: {
      eyes: box
        ? {
          box: [box[0] / MASK_PX, box[1] / MASK_PX, box[2] / MASK_PX, box[3] / MASK_PX], soft: AVATAR_EYE_SOFT,
          ...(AVATAR_EYE_WINDOW[heroId] ? { window: AVATAR_EYE_WINDOW[heroId] } : {}),
          ...(AVATAR_EYE_GAIN[base] ? { gain: AVATAR_EYE_GAIN[base] } : {}),
        }
        : null,
      hairEven: AVATAR_HAIR_EVEN[base] ?? null,
      ombre: AVATAR_OMBRE[heroId] ?? null,
    },
    glasses: AVATAR_GLASSES[heroId] ?? null,
    row: AVATAR_ROW[heroId] ?? null,
  };
}
