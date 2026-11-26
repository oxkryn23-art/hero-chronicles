/**
 * The monsters' head avatars (2026-10-03).
 *
 * A monster is drawn as its HEAD, the way a hero is - not the old .jpg crop of
 * its sprite sheet. The head is rendered by tools/blender/render_avatar.py
 * (the recipe per monster is in its config's `_note_avatar`,
 * tools/blender/configs/) and lands at `/heroes/avatars/<id>.png`; the picture a screen
 * shows is BAKED from it (bakedArt.ts, tools/bake_variants) by the monster
 * painter, monsterAvatarAura.ts.
 *
 * WHAT DIFFERS FROM A HERO. A monster has no elemental variants and no
 * painted recolour mask: its head is drawn through the SAME ramp the battle
 * draws its sprite with (BASE_RAMPS in combat/elementRamp.ts), over the whole
 * head, so the avatar and the figure on the field are one colour - all but a
 * glow a mask keeps (MONSTER_MASKS, below). Behind it is not an element's aura
 * with lightning but the monsters' own background - a thin crimson smoke, the
 * same for every monster (the developer's pick of 2026-10-03, out of three
 * rounds of trials) - and the boss has one of his own (BACKDROP, below).
 *
 * Nothing here is read at run time but the ids: the head (and a mask) is read
 * by the bake only, so it carries no ?v= (a re-rendered head changes its baked
 * files' fingerprint, and those carry BAKED_REV).
 */

/** Every monster with a head avatar. */
export const MONSTER_AVATAR_ART: ReadonlySet<string> = new Set([
  "banshee", "bonegolem", "deathknight", "gargoyle", "gravedigger", "lich", "skeleton", "witch", "zombie",
]);

export const isMonsterAvatar = (id: string): boolean => MONSTER_AVATAR_ART.has(id);

/** The monster's head render, or null for an id that is not a monster with one. */
export function monsterHeadOf(id: string): string | null {
  return isMonsterAvatar(id) ? `/heroes/avatars/${id}.png` : null;
}

/**
 * The monsters whose head ships a MASK beside it, `<id>_mask.png`: red where
 * the render keeps its own colour through the recolour. Made by
 * tools/blender/monster_glow_mask.py from the head it sits beside.
 *
 * The deathknight (2026-10-04): his eyes are a blue glow in the helmet, the
 * brightest thing in the render, and his ramp turned them a flat white. The
 * developer wants them blue - his own eyes - so the mask keeps them. The
 * gargoyle the same day, for his red ones.
 */
export const MONSTER_MASKS: ReadonlySet<string> = new Set(["deathknight", "gargoyle"]);

/** The monster's head mask, or null when the whole head is recoloured (the black mask). */
export function monsterMaskOf(id: string): string | null {
  return isMonsterAvatar(id) && MONSTER_MASKS.has(id) ? `/heroes/avatars/${id}_mask.png` : null;
}

/**
 * Which background each monster is painted on (monsterAvatarAura.ts's
 * MONSTER_BACKDROPS): the BOSS has his own, a red corona; everyone else the
 * thin crimson smoke. The bone golem's smoke is OPEN BELOW (2026-10-09): his
 * head render is cut through his chest and reaches the square's bottom edge,
 * and the smoke's dark corners showed as black gaps under him.
 *
 * THE CORONA MOVED TO THE LICH on 2026-10-09, when he took the boss's place;
 * the deathknight, an elite since, is painted on the smoke like the others
 * (his boss head is parked in web/_legacy_prerepack/heroes/avatars/).
 */
type BackdropName = "smoke" | "smokeOpen" | "corona";
const BACKDROP: Readonly<Record<string, BackdropName>> = { lich: "corona", bonegolem: "smokeOpen" };

export const monsterBackdropOf = (id: string): BackdropName => BACKDROP[id] ?? "smoke";

/**
 * GLOWING EYES painted onto a head that has none of its own to keep - empty
 * sockets, white eyeballs, eyes under hair (2026-10-04, the developer's picks).
 * Each eye is `[x, y, r]` in the head render's own 512 px: the centre of the
 * socket or the eyeball, and the glow's radius. The painter darkens the socket
 * under it and lays the glow over the recoloured head (monsterAvatarAura.ts,
 * EYE_GLOWS), so it is the one thing on the head not in its battle colour.
 *
 * The numbers are read off the head render each one sits on: re-render a head
 * and its eyes move with it (tools/blender/README.md, section 4).
 * The deathknight and the gargoyle are not here - their eyes are in their
 * renders, and a mask keeps them (MONSTER_MASKS).
 *
 * THE BATTLE SHEETS carry glowing eyes too (2026-10-09) - rendered, not
 * painted, with a mask on every sheet that keeps them out of the battle ramp:
 * tools/blender/configs/eyes/ and tools/pack_monster_eyes.py.
 */
export type EyeGlowName = "ember" | "red" | "white" | "ice";
export interface MonsterEyes { glow: EyeGlowName; eyes: readonly (readonly [number, number, number])[] }

export const MONSTER_EYES: Readonly<Record<string, MonsterEyes>> = {
  // a faint ember centred in each empty socket
  skeleton: { glow: "ember", eyes: [[193, 256, 24], [322, 258, 24]] },
  // a round glow over each eyeball - the faint ember: the red was too bright
  zombie: { glow: "ember", eyes: [[196, 254, 18], [317, 256, 18]] },
  witch: { glow: "ember", eyes: [[232, 348, 11], [288, 345, 11]] },
  // a speck under the edge of his hair, which hides nearly all of his eyes
  gravedigger: { glow: "ember", eyes: [[228, 216, 4.5], [286, 216, 4.5]] },
  // the bone golem (2026-10-09): an ember in each sunken socket of his skull. Painted on the avatar
  // only: in battle his skull is ~5 px and rendered eyes did not read (no eyes in his sheets)
  bonegolem: { glow: "ember", eyes: [[234, 276, 11], [278, 277, 11]] },
  // the lich (2026-10-09, the developer's pick "ice r5" of white/ice at r5/r6): a frosty blue glow round a
  // white core in each socket of his skull, small - the render's own pale glints are where the glows sit
  lich: { glow: "ice", eyes: [[229, 221, 5], [284, 224, 5]] },
};

/** The monster's painted eyes, or null for one that has none (or keeps its own). */
export const monsterEyesOf = (id: string): MonsterEyes | null => MONSTER_EYES[id] ?? null;
