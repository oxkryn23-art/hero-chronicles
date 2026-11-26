/**
 * WHERE A MELEE ATTACKER STANDS TO STRIKE (the developer, rounds 3 and 4).
 *
 * Round 3 made the blow land on the target, standing it beside the target on
 * the side it faces; the developer, round 4: "it lands, but they walk up too
 * close and to the side. I want a more personal duel: the attacker stands in
 * FRONT of the target, facing it, with a gap between the bodies - two
 * fighters facing each other - not glued on and not moved beside it. If the
 * weapon does not reach, a short lunge only as it strikes."
 *
 * So, on the screen (an ally attacks from below, an enemy from above):
 * - IN FRONT: on the attacker's side of the target - nearer the camera for an
 *   ally, further for an enemy - by the two torsos' depth (their half-widths)
 *   and a gap of MELEE_DEPTH_GAP of their mean body height between them, all
 *   on the floor, seen through the camera's tilt (DEPTH_SCALE);
 * - FACING IT: across by only MELEE_SIDE of its own body height, to the side
 *   away from where it faces (a melee figure is never mirrored: a back view -
 *   an ally - faces right, a front view - an enemy - left), so it looks at the
 *   target's middle;
 * - REACHING IT: the swing's furthest point and the attacker's torso height
 *   are measured on the frames (tools/melee_reach/measure.py ->
 *   meleeReach.json); when the swing from there would end short of the
 *   target's torso, or pass above or below it, `lunge` is the step that puts
 *   it on the torso, taken only as each blow lands (lungeAt).
 */
import data from "./meleeReach.json";
import { DEPTH_SCALE } from "../approachEngine";

/** Across: the attacker stands this share of its own body height off the target's middle, away from where it faces. */
export const MELEE_SIDE = 0.12;
/** In front: the gap between the two torsos on the floor, as a share of their mean body height. */
export const MELEE_DEPTH_GAP = 0.5;
/** The torso: from this share of the body height up from the feet to that one (measure.py's band). */
export const TORSO_BAND = [0.35, 0.75] as const;
/** A lunge: how long it takes to go out and to come back, at 1x, around each blow's moment. */
export const LUNGE_IN_MS = 110;
export const LUNGE_OUT_MS = 170;
/** At the blow, the two torso bands overlap by at least this share of the band (else the lunge up makes up the rest). */
export const MELEE_STRIKE_OVERLAP = 0.45;
/** A lunge shorter than this (px) is not taken. */
export const LUNGE_MIN_PX = 2;

type Entry = { body: { left: number; right: number }; faces?: "left" | "right"; reach?: Record<string, number> };
const CHARS = (data as unknown as { chars: Record<string, Record<string, Entry>> }).chars;

/**
 * Where `a` stands to strike `t` with `anim`, as px from `t`'s standing column
 * and feet (+y down the screen), and the lunge it takes as each blow lands
 * (0, 0 when the blow reaches from there). `fromBelow`: the attacker comes up
 * from the near side (an ally) - false for one coming down (an enemy). Null
 * when either is unmeasured.
 */
export function meleeFront(
  a: { art: string; view: string; anim: string | null; bodyPx: number },
  t: { art: string; view: string; bodyPx: number },
  fromBelow: boolean,
): { dx: number; dy: number; lunge: { dx: number; dy: number } } | null {
  const ea = CHARS[a.art]?.[a.view], et = CHARS[t.art]?.[t.view];
  if (!ea?.faces || !ea.reach || !et) return null;
  const reach = ((a.anim ? ea.reach[a.anim] : undefined) ?? ea.reach.spell1 ?? Math.max(...Object.values(ea.reach))) * a.bodyPx;
  const facing = ea.faces === "right" ? 1 : -1;
  const half = (e: Entry, px: number) => ((e.body.left + e.body.right) / 2) * px;
  const depth = (half(ea, a.bodyPx) + half(et, t.bodyPx) + MELEE_DEPTH_GAP * (a.bodyPx + t.bodyPx) / 2) * DEPTH_SCALE;
  const dx = -facing * MELEE_SIDE * a.bodyPx;
  const dy = (fromBelow ? 1 : -1) * depth;
  // does the swing reach the torso from here? across: from its own front to its furthest point
  const near = facing > 0 ? -et.body.left * t.bodyPx : et.body.right * t.bodyPx; // the torso's edge it faces, from t's middle
  const tip = dx + facing * reach;
  const shortBy = Math.max(0, facing * (near - tip) + 0.25 * half(et, t.bodyPx));
  // up and down: its torso band against the target's (feet at dy against 0)
  const [lo, hi] = TORSO_BAND;
  const aTop = dy - hi * a.bodyPx, aBottom = dy - lo * a.bodyPx;
  const tTop = -hi * t.bodyPx, tBottom = -lo * t.bodyPx;
  const overlap = Math.min(aBottom, tBottom) - Math.max(aTop, tTop);
  const need = MELEE_STRIKE_OVERLAP * (hi - lo) * Math.min(a.bodyPx, t.bodyPx);
  const liftBy = overlap >= need ? 0 : need - overlap;
  // a step under LUNGE_MIN_PX would not be seen: none
  const step = (v: number) => (Math.abs(v) < LUNGE_MIN_PX ? 0 : v);
  return { dx, dy, lunge: { dx: step(facing * shortBy), dy: step(liftBy ? -Math.sign(dy) * Math.min(liftBy, Math.abs(dy)) : 0) } };
}

/** How far into its lunge an attacker is at `now`: 0 away from every blow, up to 1 at a blow's moment (`strikes`, ms). */
export function lungeAt(now: number, strikes: readonly number[], pace = 1): number {
  let best = 0;
  for (const s of strikes) {
    const d = now - s;
    const v = d < 0 ? 1 + d / (LUNGE_IN_MS / pace) : 1 - d / (LUNGE_OUT_MS / pace);
    if (v > best) best = Math.min(1, v);
  }
  return best;
}

/** The measured entry, for the tests. */
export const meleeEntry = (art: string, view: string): Entry | undefined => CHARS[art]?.[view];
