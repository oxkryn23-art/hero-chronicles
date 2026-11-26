/**
 * When each hit of a cast lands on screen (2026-10-05).
 *
 * The engine resolves a multi-hit spell as real hits, one `damage` event per
 * hit (`hitIndex`), and the crit decides how many (src/engine/hits.ts). The
 * battle used to show a whole cast at ONE moment — every number at once, at
 * the character's `releaseFracFor` fraction of the swing. Now each hit lands
 * on its own impact frame: the frame where the weapon or fist reaches its
 * extreme position at the end of that swing, MEASURED on the packed sheets
 * (the frames are below).
 *
 * A take with no row here, or whose row has a different number of hits than
 * the cast, keeps the old behaviour: every hit at the release fraction.
 * Presentation only — what anyone takes comes from the log, untouched.
 *
 * Keyed on the ART's owner (`artIdOf`), so an elemental variant, which plays
 * its base's sheets, plays its base's timing.
 */

import { artIdOf, framesOf, type AnimName } from "../heroAnims";

/** Measured impact frames per take, in order (frame index of the packed sheet). */
export const IMPACT_FRAMES: Record<string, Partial<Record<AnimName, number[]>>> = {
  // axe: the two quick swings out left then right
  mesna: { spell1_crit: [27, 39], spell3: [24, 43], spell3_crit: [16, 25, 38] },
  // spell1 and spell3 are the same sheet (the developer's repack mapping)
  dagerna: { spell1: [22, 33], spell3: [22, 33] },
  // spell3: four punches into the depth (fist highest); the crit takes are one blow each
  feekin: { spell1_crit: [27], spell3: [16, 23, 30, 36], spell3_crit: [25] },
  // two claw blows (leftmost point of the arm band, wings left out)
  gargoyle: { spell3: [31, 44] },
  // the kick (16-28 is the sword aim, not a hit)
  // Lunar Strike (2026-10-11): sword up f8-22, swept out forward f24-28 - the blow at f27, both views.
  // It was the release fraction's f18, the sword still raised behind him.
  mohan: { spell1_crit: [32], spell2: [27] },
  // the monsters (2026-10-08, the developer: "sounds and effects exactly on the impact"; measured on the frame
  // grids): the knight's sword down through at f32 and swept forward at f27 (both were the
  // release fraction's f41); the shovel's swing at f28 (spell1 and 2 one sheet), its slam forward at f41;
  // the witch's staff thrust at f32 (spell2 and 3 one sheet); the skeleton's fist at f20, its headbutt at
  // f22; the zombie's claws down at f20 (was f27), its lunge at f30
  // spell3 (the drain) holds the sword up throughout - no blow: its hit at f30 (it was f41), so the
  // lines out, the spirals and the lines home are over within his take, as the old souls nearly were
  deathknight: { spell1: [32], spell2: [27], spell3: [30] },
  // 2026-10-11, the developer: "the grave digger's spell 3 impact and sound earlier": f41 was the shovel already
  // swung through and held up; his overhead slam comes down to the ground at f24-25
  gravedigger: { spell1: [28], spell2: [28], spell3: [25] },
  witch: { spell2: [32], spell3: [32] },
  skeleton: { spell1: [20], spell2: [20], spell3: [22] },
  zombie: { spell1: [20], spell2: [20], spell3: [30] },
  // the banshee (2026-10-08, measured on her packed sheets - the leftmost column of her silhouette, frame
  // by frame): her scream leaves her as her arm is thrust out to its full reach, f23 of spell1 (93 px from
  // the frame's left, 116 at f19 - spell2 is the same sheet), and as both arms lunge out at f22 of spell3
  // (80 px, 123 at f15) - the shot leaves her there
  banshee: { spell1: [23], spell2: [23], spell3: [22] },
  // the bone golem (measured on his packed sheets, 56 frames since 2026-10-09 - the silhouette's extremes
  // frame by frame): his fist comes over his head at f26 of spell1 (top 6 px) and is flung out to its widest
  // at f28 (19 px from the frame's left, 559 from it on the right); his slam lands at f39 of spell3, both
  // fists at their lowest on the ground in front of him - measured as f24 of the 35 frames that kept his
  // leap's height (776 px), source frame 109 of 155, which is f39 here (spell3 is pinned to the floor now
  // and its lowest point no longer shows the fists; spellLooks.ts LEAP_LIFT). spell2 is a buff, no hit.
  bonegolem: { spell1: [28], spell3: [39] },
  // the lich (2026-10-09, measured on his packed sheets - the silhouette's extremes frame by frame, and
  // looked at): spell1's bolt leaves as the scythe snaps forward out of its wind-up at f22 (narrowest,
  // 89..211 px, after the swing at its widest f15); spell2's nova at f33, his hand at its highest (top
  // 37 px) with the scythe sweeping down; spell3's raising at f22, his hand at its highest (top 1-2 px).
  // spell3 deals no damage: its frame is when the fallen rise.
  lich: { spell1: [22], spell2: [33], spell3: [22] },
  // Piercing Shot (round 4, the developer: "the shot at the moment the string is
  // fully drawn"): he draws from f30, holds the string at his face to f48, and
  // lets go on f49 - the string hangs loose from f49 from behind and f50 from
  // the front. A ranged hit is the shot
  // leaving the bow: the number, the sound and the arrow, and the end of the
  // charge gathered at the bow (spellCast -> fireProjectile).
  // Longshot (2026-10-11, the developer: "every shot from the right moment of the take"): he raises the bow
  // f24-27, draws from f28, holds the string at his chin and lets go on f48 - the string hand flies back,
  // both views. It left at the default fraction, f18, with the bow still
  // down at his side. Arrow Rain (spell2, 41 frames): the bow upright, the string drawn f11-f19, loosed f20.
  longbo: { spell1: [48], spell2: [20], spell3: [49] },
  // the hand cannon's recoil (round 8, the developer: "move the shot - the ball leaving - and the shot's sound to
  // the moment of the hand cannon's recoil in the animation; measure it from the frames of both views"): she aims
  // f24-28, the barrel kicks up on f29 and is up by f30, front and back alike, in Cannon Shot and Heavy Blast.
  // It was the default release fraction, f18 - before she had aimed.
  hanca: { spell1: [29], spell3: [29] },
  // Grayet's bolt (2026-10-11): he swings the staff round and thrusts it out at its longest on f22, both views
  // (spell2 is the same take) - the line leaves its tip then (bowDraw.ts launchAt). It was f18, mid-swing.
  grayet: { spell1: [22], spell2: [22] },
  // Ryass's spark (2026-10-11): his arms up f14-24, his hand flung out at the target on f26 (was f18, arms up)
  ryass: { spell1: [26] },
  // Lena's smite (2026-10-11): her free hand thrust out at f30 - what her release fraction (0.5) gave, now
  // written down as the frame her shot leaves from (bowDraw.ts launchAt measures her hand there)
  lena: { spell1: [30] },
};

/**
 * A SKILL'S OWN impact frames, where two skills share one take and land at
 * different moments of it (2026-10-08, measured on the frame grids): keyed `<art>.<skill>` - an elemental variant's as
 * its base's. Checked before the take's row.
 *
 *   memfis.blade-strike  spell2 f20: the sword at its full reach up and right
 *                        (it landed at the release fraction, f18, while it was
 *                        still rising - "a few hundredths later")
 *   memfis.air-slash     spell2 f45: he turns, swings the sword out to the left
 *                        at f34 (AIR_SWEEP), and the wave has crossed the line
 *                        by f45 - every blow as it has passed
 *   memfis.crushing-slash spell3 f33: the overhead blow has come down and out
 *                        to the right (f18 was the sword still held up)
 *   dagerna.elbow-smash  spell2 f30: the elbow's touch (below)
 */
export const SKILL_IMPACT_FRAMES: Record<string, number[]> = {
  "memfis.blade-strike": [20],
  "memfis.air-slash": [45],
  "memfis.crushing-slash": [33],
  // the elbow (the developer: "the sound and the effect on the elbow's touch - about 200 ms late today"):
  // wound back to the left over f21-25, it drives forward into the target at f30 (652 ms, the release
  // fraction's f39 was 196 ms later)
  // ...and 50 ms sooner again (2026-10-11, the developer: "spell 2's sound and impact 50 ms earlier"): 50 ms
  // is 2.3 of her take's 21.7 ms frames
  "dagerna.elbow-smash": [27.7],
  // two hits (2026-10-08, round 5): his hands meet at f29 - the wave in has reached the middle - and are
  // out wide at f37 - the big wave out has reached both ends (spellLooks.ts PINCH). 2026-10-11, the developer:
  // "the first number during the first wave from the edges to the middle, the second (bigger) once the wave has
  // reached the middle and bursts out" - f24, the waves in crossing the enemies on their way (f15-29), and f31,
  // as his hands fly out and the big wave leaves the middle
  "ryass.glacial-burst": [24, 31],
  // the blessing as Lena's hand is fully up (2026-10-11): f21, both views - it was the release fraction's f30
  "lena.blessing": [21],
};

/** Fractions of the clip at which each of `hits` hits lands, or null when the take has no matching row. */
export function impactFracs(char: string, anim: AnimName, hits: number, skillId?: string | null): number[] | null {
  const own = skillId ? SKILL_IMPACT_FRAMES[`${artIdOf(char)}.${skillId.slice(skillId.indexOf(".") + 1)}`] : undefined;
  const frames = own ?? IMPACT_FRAMES[artIdOf(char)]?.[anim];
  if (!frames || frames.length !== hits) return null;
  const total = framesOf(char, anim, null);
  if (!total) return null;
  return frames.map((f) => f / total);
}

/**
 * When each hit lands, in 1x ms after the swing starts: the measured impact
 * frames when the take has one per hit, otherwise all of them together at the
 * character's release fraction (the behaviour before this existed).
 */
export function hitTimesMs(char: string, anim: AnimName, hits: number, swingMs: number, releaseFrac: number, skillId?: string | null): number[] {
  const fracs = impactFracs(char, anim, hits, skillId);
  if (fracs) return fracs.map((f) => swingMs * f);
  return Array.from({ length: Math.max(1, hits) }, () => swingMs * releaseFrac);
}

type Ev = { type: string } & Record<string, unknown>;

/**
 * A cast beat's events, split by the hit they belong to. Segment k holds
 * every `damage` with `hitIndex` k, and a `unit-defeated` goes with the hit
 * that killed (the damage just before it). Everything else — a drain's heal,
 * effects applied or resisted — resolves after the hits, so it goes with the
 * last one. Always at least one segment.
 */
export function splitByHit(events: Ev[]): Ev[][] {
  let last = 0;
  for (const e of events) if (e.type === "damage") last = Math.max(last, Number(e.hitIndex ?? 0));
  const segments: Ev[][] = Array.from({ length: last + 1 }, () => []);
  let current = 0;
  for (const e of events) {
    if (e.type === "damage") {
      current = Number(e.hitIndex ?? 0);
      segments[current]!.push(e);
    } else if (e.type === "unit-defeated") {
      segments[current]!.push(e);
    } else {
      segments[last]!.push(e);
    }
  }
  return segments;
}
