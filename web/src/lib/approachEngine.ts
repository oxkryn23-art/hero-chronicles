/**
 * APPROACH ENGINE — the Summoners-War-style attack move, as a renderer-free module.
 *
 * WHY THIS EXISTS
 * The mechanism (walk up → swing → walk back, melee anchored beside the target,
 * ranged firing from its own slot) was built and tuned inside SpriteLab.svelte's
 * `onMount` closure, where it could reach `toFloor`/`toScreen`/`zAt`/`pxToWorld`,
 * the THREE scene and the Fig objects directly. That made it impossible to reuse
 * anywhere else. This module is that same code with every scene dependency
 * turned into a parameter — the logic is unchanged, only its reach is.
 *
 * WHAT IT DELIBERATELY DOES *NOT* KNOW
 * No THREE, no Phaser, no DOM, no sprite sheets, no HP bars. It moves ONE thing
 * along a path and tells the caller when a phase boundary is crossed; the caller
 * owns everything else (playing the swing clip, spawning a projectile, applying
 * damage, reverting facing). That is what lets the same engine drive a Three.js
 * scene today and a Phaser one later, where there is no `z` but there is `depth`.
 *
 * THE TWO IDEAS WORTH KEEPING STRAIGHT
 * 1. FLOOR SPACE. The scene is drawn as if by a camera tilted `CAM_ELEV` down,
 *    so a step "up" the screen covers far more ground than the same number of
 *    screen pixels sideways. Every distance, direction and interpolation here
 *    happens in floor space (`FloorSpace.toFloor`) and is projected back to
 *    screen every frame — never interpolated on already-projected endpoints.
 * 2. DEPTH IS SCALE, NEVER Y. Walking toward the back must make the figure
 *    SMALLER (`falloffAt`), not lift it up the screen — a figure whose y drifts
 *    off the ground line reads as flying. `z`/draw-order is recomputed from the
 *    CURRENT y every frame, so passing behind a nearer figure works at every
 *    point of the path, not just at its endpoints.
 */

/** How the caller's scene converts between screen space and floor space. */
export interface FloorSpace {
  /** screen (x,y) → floor (fx,fy) */
  toFloor(x: number, y: number): { fx: number; fy: number };
  /** floor (fx,fy) → screen (x,y) */
  toScreen(fx: number, fy: number): { x: number; y: number };
  /** draw-order / depth for a figure standing at screen-y `y` */
  zAt(y: number): number;
  /** screen pixels → world units (live, so it survives a canvas resize) */
  pxToWorld(px: number): number;
}

/** The one thing the engine moves. Deliberately tiny: a Phaser sprite can
 *  implement this with `setPosition` + `setDepth` + `setScale` just as easily
 *  as a Three.js pivot can. */
export interface ApproachTarget {
  setPosition(x: number, y: number, z: number): void;
  /** multiplier applied on top of the figure's own base scale (never `*=`) */
  setScaleMul(m: number): void;
}

export type AttackKind = "melee" | "ranged";
export type ApproachPhase = "out" | "hold" | "back";
export type Dir4 = "ne" | "nw" | "se" | "sw";

// ── tuning (all screen px unless stated) ───────────────────────────────────
/** camera tilt — screenY = floorY × DEPTH_SCALE */
export const CAM_ELEV = (22 * Math.PI) / 180;
export const DEPTH_SCALE = Math.sin(CAM_ELEV); // ≈ 0.375
export const APPROACH_MS = 260; // walk-up, Cubic.easeOut
export const RETURN_MS = 320;   // walk-back, Cubic.easeIn
/** a dead-straight walk reads as mechanical — bow it sideways by this much at
 *  the midpoint, zero at both ends (a plain parabola in the eased progress) */
export const ARC_PEAK_PX = 15;
/** melee stops BESIDE the target, never on it: sideways away from the
 *  attacker's own approach side, and forward. The Y offset is deliberately
 *  smaller than a formation's row stagger so the anchor can never land on a
 *  unit standing one row over. */
export const MELEE_ANCHOR_X_PX = 70;
export const MELEE_ANCHOR_Y_PX = 40;
/** how much smaller the figure gets at the far end of its own walk */
export const SCALE_FALLOFF_DEFAULT = 0.12;

/**
 * THE SCALE AN ATTACKER ARRIVES AT, as a multiplier on its own (the developer,
 * round 4: "an attacker that runs up to its target has the target's scale
 * there"). Each figure's on-screen scale is its own size (`sizeMul`: a boss's
 * BOSS_SCALE, a published scene's scaleMult and size) times the depth it
 * stands at; at the target it stands at the TARGET's depth, keeping its own
 * size: a hero beside a boss is not made a boss. Two figures of the same size
 * come out exactly equal. It used to shrink to a fixed 0.88 of its own scale
 * wherever it went - an enemy coming down to a hero ended smaller than it.
 */
export function arrivalScaleMul(
  from: { scale: number; sizeMul?: number },
  to: { scale: number; sizeMul?: number },
): number {
  if (!(from.scale > 0) || !(to.scale > 0)) return 1;
  const targetDepth = to.scale / (to.sizeMul || 1);
  return (targetDepth * (from.sizeMul || 1)) / from.scale;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Shrink factor for the walk's CURRENT PROGRESS `e` (0 at the start, 1 at the
 * stop point). ABSOLUTE — recomputed from `e` every call, never accumulated.
 *
 * Keyed on PROGRESS, not on a y-position comparison: an earlier y-based version
 * returned a flat 1 (no shrink at all) whenever the target didn't happen to sit
 * at a strictly larger screen-y than the start. "The farthest point of the walk"
 * means the walk's own endpoint, not a direction check — the figure must end up
 * smaller there regardless of which way it actually walked.
 */
export function falloffAt(e: number, falloff = SCALE_FALLOFF_DEFAULT, enabled = true): number {
  if (!enabled) return 1;
  return 1 - falloff * clamp01(e);
}

/**
 * Which of the 4 rendered atlases faces a target at (toFx,toFy).
 *
 * TAKES FLOOR-SPACE COORDINATES (a FloorSpace.toFloor() output — `fx`/`fy`,
 * NOT raw screen x/y). This function has no way to know which screen-y
 * convention a caller uses (SpriteLab's Three.js `pivot.position.y`, where
 * bigger = further away, vs. Battle's DOM `top%`, where SMALLER = further
 * away/up-screen) — floor space is the one convention every caller's own
 * `FloorSpace.toFloor()` already normalizes to (bigger fy = further away, in
 * BOTH implementations: SpriteLab's own `y / DEPTH_SCALE` needs no inversion
 * since its y is already "bigger = away"; Battle's `(100 - y) / DEPTH_SCALE`
 * supplies the inversion DOM top% needs). Passing raw screen coordinates
 * here instead (as `planAttack` briefly did, and `BattleSpriteScene.svelte`'s
 * warm-list still did until 2026-09-02) silently picks the OPPOSITE quadrant
 * for any caller whose y increases toward the camera, not away from it —
 * every ne/nw pick becomes se/sw and vice versa. x is never touched by this,
 * only the y-axis half of the bucket.
 *
 * Bucket centres were verified by rendering test stills at each view's real
 * Blender yaw and projecting the character's own facing vector through the
 * same camera: ne→up-right, nw→up-left, se→down-left, sw→down-right — "up"
 * meaning bigger floor-y (further away), matching this function's own input
 * convention.
 */
export function dirTo(fromFx: number, fromFy: number, toFx: number, toFy: number): Dir4 {
  const dx = toFx - fromFx;
  const dy = toFy - fromFy;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (ang >= 0 && ang < 90) return "ne";
  if (ang >= 90 && ang <= 180) return "nw";
  if (ang >= -90 && ang < 0) return "sw";
  return "se";
}

/** Raw attacker→target angle in floor space, in degrees — the fine sub-offset
 *  within whichever bucket dirTo() already picked (used to choose a yaw-tagged
 *  render). Same formula as dirTo, deliberately: they must not disagree. Takes
 *  the SAME floor-space (fx,fy) inputs dirTo() does — see its own doc comment
 *  for why raw screen coordinates are not safe to pass here. */
export function angleToTargetDeg(fromFx: number, fromFy: number, toFx: number, toFy: number): number {
  return (Math.atan2(toFy - fromFy, toFx - fromFx) * 180) / Math.PI;
}

/**
 * Which frame of a swing clip is its moment of impact.
 * Clamped into [0, total-1] so a frac of 1 can never index past the last frame.
 */
export function strikeFrameFor(total: number, frac: number): number {
  const last = Math.max(0, total - 1);
  return Math.min(last, Math.max(0, Math.round(total * frac)));
}

export type AttackPlan = {
  /** where the attacker starts (and returns to) — screen space */
  fromX: number; fromY: number; fromZ: number;
  /** where it stops to swing — screen space (== from* for a ranged attacker) */
  toX: number; toY: number; toZ: number;
  fromFloorX: number; fromFloorY: number;
  toFloorX: number; toFloorY: number;
  /** floor distance to the TARGET (not to the stop point) — for logs/timing */
  distFloor: number;
  /** unit vector (screen space) pointing away from the target — a ranged
   *  attacker's recoil kicks back along the line it just fired */
  awayX: number; awayY: number;
  /** which rendered atlas faces the target (directional characters only) */
  facingDir: Dir4;
  /** raw floor-space angle to the target, for picking a yaw-tagged render */
  angDeg: number;
  /** mirror the sprite? (2-view characters only — a directional one must never
   *  be mirrored: it would show a backwards bow/quiver) */
  flip: boolean;
};

/**
 * Everything decided BEFORE the walk starts. Pure — no scene access, nothing
 * mutated. The caller applies whatever parts of it its own renderer needs
 * (facing, yaw-tagged sheet, walk clip) and then calls `startApproach`.
 */
export function planAttack(opts: {
  from: { x: number; y: number; z: number };
  target: { x: number; y: number };
  attackKind: AttackKind;
  floor: FloorSpace;
  meleeAnchorXPx?: number;
  meleeAnchorYPx?: number;
  /**
   * The melee stop worked out from the two bodies (combat/meleeReach.ts,
   * Battle.svelte), as px from the target - `x` already scaled the way
   * meleeAnchorXPx is. Overrides the anchors and their side.
   */
  meleeStopPx?: { x: number; y: number };
}): AttackPlan {
  const { from, target, attackKind, floor } = opts;
  const anchorX = opts.meleeAnchorXPx ?? MELEE_ANCHOR_X_PX;
  const anchorY = opts.meleeAnchorYPx ?? MELEE_ANCHOR_Y_PX;

  const aF = floor.toFloor(from.x, from.y);
  const bF = floor.toFloor(target.x, target.y);

  const awayLen = Math.hypot(from.x - target.x, from.y - target.y) || 1;
  const awayX = (from.x - target.x) / awayLen;
  const awayY = (from.y - target.y) / awayLen;

  let toX: number, toY: number, toZ: number, stopFx: number, stopFy: number;
  if (attackKind === "ranged") {
    // Ranged fires from its own slot. Stop point == start point, which makes
    // every lerp/arc term in stepApproach's "out" phase degenerate to "stay
    // put" with no special-casing (the arc's perpX/perpY are 0 when dx=dy=0).
    toX = from.x; toY = from.y; toZ = from.z;
    stopFx = aF.fx; stopFy = aF.fy;
  } else {
    if (opts.meleeStopPx) {
      toX = target.x + floor.pxToWorld(opts.meleeStopPx.x);
      toY = target.y + floor.pxToWorld(opts.meleeStopPx.y);
    } else {
      const sign = from.x >= target.x ? 1 : -1;
      toX = target.x + sign * floor.pxToWorld(anchorX);
      toY = target.y + floor.pxToWorld(anchorY);
    }
    toZ = floor.zAt(toY);
    const stopF = floor.toFloor(toX, toY);
    stopFx = stopF.fx; stopFy = stopF.fy;
  }

  const distFloor = Math.hypot(bF.fx - aF.fx, bF.fy - aF.fy) || 1;

  return {
    fromX: from.x, fromY: from.y, fromZ: from.z,
    toX, toY, toZ,
    fromFloorX: aF.fx, fromFloorY: aF.fy,
    toFloorX: stopFx, toFloorY: stopFy,
    distFloor, awayX, awayY,
    // aF/bF (already floor.toFloor() output, computed above) — NOT from.y/
    // target.y directly. dirTo()/angleToTargetDeg() need floor-space input
    // (see their own doc comments); this caller's `floor` is the ONE thing
    // that knows whether from.y/target.y need the DOM top% inversion
    // (Battle.svelte) or not (SpriteLab's own Three.js y) — reusing the
    // aF/bF this function already computed guarantees facingDir can never
    // silently fall back to raw, un-converted coordinates again.
    facingDir: dirTo(aF.fx, aF.fy, bF.fx, bF.fy),
    angDeg: angleToTargetDeg(aF.fx, aF.fy, bF.fx, bF.fy),
    flip: target.x < from.x,
  };
}

/** The live tween. `A` is whatever the caller wants to carry along (the target
 *  figure, the swing's animation name, …) — the engine never inspects it. */
export type ApproachState<A> = AttackPlan & {
  phase: ApproachPhase;
  t: number;
  outDur: number;
  backDur: number;
  frameCount: number;
  attackKind: AttackKind;
  /** caller-owned payload, passed straight back with every event */
  data: A;
};

export function startApproach<A>(
  plan: AttackPlan,
  attackKind: AttackKind,
  data: A,
  opts?: { approachMs?: number; returnMs?: number },
): ApproachState<A> {
  return {
    ...plan,
    phase: "out",
    t: 0,
    outDur: (opts?.approachMs ?? APPROACH_MS) / 1000,
    backDur: (opts?.returnMs ?? RETURN_MS) / 1000,
    frameCount: 0,
    attackKind,
    data,
  };
}

/** What just happened, so the caller can do its own scene work. */
export type ApproachEvent =
  /** reached the stop point — play the swing and schedule the strike frame */
  | { type: "arrived" }
  /** fully home again — revert facing, drop the tween, hand over to the counter */
  | { type: "returned" };

/**
 * Advance one frame. Writes position + scale through `target`, returns a phase
 * event when a boundary is crossed (otherwise null).
 *
 * `isSwingDone` is the caller's business: the engine has no idea what an
 * animation is, so it asks. In practice this is "the one-shot clip finished and
 * the figure fell back to idle".
 */
export function stepApproach<A>(
  ap: ApproachState<A>,
  dt: number,
  floor: FloorSpace,
  target: ApproachTarget,
  opts: {
    isSwingDone: () => boolean;
    falloff?: (e: number) => number;
    arcPeakPx?: number;
  },
): ApproachEvent | null {
  const fall = opts.falloff ?? ((e: number) => falloffAt(e));
  const arcPeak = opts.arcPeakPx ?? ARC_PEAK_PX;
  ap.t += dt;

  if (ap.phase === "out") {
    const p = Math.min(1, ap.t / ap.outDur);
    const e = 1 - Math.pow(1 - p, 3); // Cubic.easeOut — a brisk approach

    // Interpolate in FLOOR space and project THIS frame's point. Never lerp the
    // already-projected screen endpoints: toFloor/toScreen only scale y by a
    // constant today, so a screen lerp happens to trace the same line — but
    // that is an algebraic coincidence of the transform being linear, not
    // something to lean on.
    const dxF = ap.toFloorX - ap.fromFloorX;
    const dyF = ap.toFloorY - ap.fromFloorY;
    const lenF = Math.hypot(dxF, dyF) || 1;
    // rotate the path 90° for the arc offset; which side is arbitrary, just consistent
    const perpX = -dyF / lenF, perpY = dxF / lenF;
    const arc = 4 * e * (1 - e) * floor.pxToWorld(arcPeak);
    const floorX = ap.fromFloorX + dxF * e + perpX * arc;
    const floorY = ap.fromFloorY + dyF * e + perpY * arc;
    const scr = floor.toScreen(floorX, floorY);

    target.setPosition(scr.x, scr.y, floor.zAt(scr.y));
    target.setScaleMul(fall(e));
    ap.frameCount++;

    if (p >= 1) {
      target.setPosition(ap.toX, ap.toY, floor.zAt(ap.toY));
      target.setScaleMul(fall(1)); // arrived — the walk's endpoint, always the smallest point
      ap.phase = "hold";
      ap.t = 0;
      return { type: "arrived" };
    }
    return null;
  }

  if (ap.phase === "hold") {
    // Re-anchor EVERY frame: recoil/shake effects further down a caller's own
    // pipeline ADD to whatever position is already there, so without this they
    // would compound onto their own previous frame instead of composing fresh
    // against a stable base.
    target.setPosition(ap.toX, ap.toY, floor.zAt(ap.toY));
    target.setScaleMul(fall(1));
    if (opts.isSwingDone()) { ap.phase = "back"; ap.t = 0; }
    return null;
  }

  // "back"
  const p = Math.min(1, ap.t / ap.backDur);
  const eBack = p * p * p; // Cubic.easeIn — a settling return
  const floorX = ap.toFloorX + (ap.fromFloorX - ap.toFloorX) * eBack;
  const floorY = ap.toFloorY + (ap.fromFloorY - ap.toFloorY) * eBack;
  const scr = floor.toScreen(floorX, floorY);

  target.setPosition(scr.x, scr.y, floor.zAt(scr.y));
  // mirrored: fully shrunk at eBack=0 (still at the stop point, matching where
  // "hold" left off) → full size at eBack=1 (fully home)
  target.setScaleMul(fall(1 - eBack));
  ap.frameCount++;

  if (p >= 1) {
    // snap to the EXACT starting values — no drift after repeated attacks
    target.setPosition(ap.fromX, ap.fromY, ap.fromZ);
    target.setScaleMul(1);
    return { type: "returned" };
  }
  return null;
}
