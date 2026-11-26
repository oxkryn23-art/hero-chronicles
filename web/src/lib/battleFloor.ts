/**
 * BATTLE FLOOR SPACE — the coordinate system the battle screen never had.
 *
 * WHY THIS EXISTS
 * Battle.svelte's `layout()` places fighters with hardcoded viewport percentages
 * (`top: isEnemy ? 42 + |off|*4 : 85`, `scale: isEnemy ? 0.8 : 1.0`). Those are
 * fine to LOOK at and impossible to MOVE through: there is no ground line, no
 * notion of "further back", nothing an approach/attack animation could
 * interpolate along. approachEngine.ts needs a `FloorSpace`; the battle had none.
 *
 * WHAT THIS IS *NOT*
 * Not a redesign. Every number below is REVERSE-DERIVED from the existing
 * layout so the same slots come out pixel-identical — this changes how the
 * numbers are computed, never which numbers come out. battleFloor.test.ts pins
 * that against a verbatim copy of the original function.
 *
 * THE MODEL
 * `fx` is horizontal viewport-percent (unchanged from screen — x never
 * foreshortens). `fy` is depth measured UP from the screen's bottom edge, in
 * the SAME up-positive sense officialScene's ground band uses, expanded out of
 * the compressed screen-y by DEPTH_SCALE (the 22° camera tilt shared with
 * approachEngine — imported, never re-declared, so the two can never disagree):
 *
 *     screenTopPct = 100 - fy * DEPTH_SCALE
 *     fy           = (100 - screenTopPct) / DEPTH_SCALE
 *
 * so a bigger `fy` really is "further away", which is what makes the ground
 * band + depthScaleAt work directly, with no sign gymnastics.
 *
 * DEPTH IS A PROPERTY OF THE ROW, NOT OF THE SLOT
 * The enemy arc (`+4% per |off|`) dips the outer enemies DOWN the screen, i.e.
 * visually nearer. It is a decorative bow within one row, not real depth — so
 * scale is computed from the ROW's own floor position, which is exactly why
 * every non-boss enemy today is 0.8 regardless of how far out it sits. Feeding
 * the dipped position into depthScaleAt would make the outer ones bigger and
 * break the match. FORMATION_MODE "row" removes the dip entirely.
 */
import { DEPTH_SCALE } from "./approachEngine";
import { depthScaleAt, type OfficialGround } from "./officialScene";
import type { FloorSpace } from "./approachEngine";

export { DEPTH_SCALE };

/**
 * "arc"  — the original look: allies in a straight row, enemies bowed so the
 *          outer ones sit lower (nearer) than the centre.
 * "row"  — the Summoners-War target: both sides a straight row, constant `top`
 *          per side, spacing straight from `spread`.
 *
 * SWITCHED ON 2026-08-23. `slotGeom()` takes no other input than this
 * constant to move between the two — `Battle.svelte`'s own `slotGeom(i, n,
 * isEnemy, isBoss)` call never passes a `mode`, so it always follows this
 * default; flipping it back to "arc" here is the whole revert, nothing else
 * needs touching.
 */
export type FormationMode = "arc" | "row";
export const FORMATION_MODE: FormationMode = "row";

// ── reverse-derived from the original layout() ─────────────────────────────
/** allies' row, viewport-% from the top (was the literal `85`) */
export const ALLY_ROW_TOP_PCT = 85;
/** enemies' row at its centre (was the literal `42`) */
export const ENEMY_ROW_TOP_PCT = 42;
/** how far each step away from centre dips an enemy toward the viewer, in
 *  viewport-% (was the literal `4`). Zero in "row" mode. */
export const ARC_DIP_PCT = 4;
/** horizontal spacing per slot, viewport-% — enemies tighten as the pack grows
 *  so four still fit on screen (was the inline `n >= 4 ? 19 : n === 3 ? 25 : 30`).
 *  Five and six since 2026-10-09: the lich raises the fallen of every wave into
 *  his own, and six at 19 stood at 2.5% and 97.5% - half off the screen, their
 *  HP bars cut (captured in Try Spells, Lord's Grave). 15 and 14 keep them
 *  inside 20..80% and 15..85%. Up to four, nothing moves. */
export const ALLY_SPREAD_PCT = 22;
export const enemySpreadPct = (n: number): number => (n >= 6 ? 14 : n === 5 ? 15 : n >= 4 ? 19 : n === 3 ? 25 : 30);
/** the boss is drawn bigger than its row's own depth would give it */
export const BOSS_SCALE = 1.2;

/**
 * HOW TALL AN ENEMY IS BESIDE A HERO. One number, and every screen that draws
 * a fight takes it from here.
 *
 * It used to be two numbers that did not agree and could not: the battle got
 * 0.8, as `scaleFar` on the ground band below, and Sprite Lab's height-match
 * button got 0.85, as its own `ROW_SCALE`. So a roster matched in the lab came
 * out a different size in the fight, and nothing said which one was the
 * intention. Both import this now.
 *
 * 0.9 is the developer's own call. It is a DELIBERATE, discrete shrink and not
 * an accident of perspective: the ground band already shrinks a figure that
 * stands farther back, and this is on top of that, so the enemy team reads as
 * smaller at a glance rather than marginally so.
 *
 * BOSS_SCALE is untouched by it — `slotGeom` gives a boss its own size instead
 * of the row's, so the crown is still bigger than what it leads.
 *
 * It does NOT reach a published scene. An authored scene carries its own
 * ground band (the Scale near/far sliders in Sprite Lab) and its own per-figure
 * size, because those belong to the map that was painted, not to the game.
 */
export const ENEMY_HEIGHT_RATIO = 0.9;

/** The hero row's own scale — the reference the ratio above is a fraction OF. */
const ALLY_SCALE = 1.0;

/** screen-% (top) → floor depth, and back. The two halves of one mapping. */
export const topPctToFloorY = (topPct: number): number => (100 - topPct) / DEPTH_SCALE;
export const floorYToTopPct = (fy: number): number => 100 - fy * DEPTH_SCALE;

/** the row each side stands on, in floor units */
export const ALLY_FLOOR_Y = topPctToFloorY(ALLY_ROW_TOP_PCT);
export const ENEMY_FLOOR_Y = topPctToFloorY(ENEMY_ROW_TOP_PCT);

/**
 * The ground band, in officialScene's own shape so depthT/depthScaleAt apply
 * unchanged — one implementation of the perspective, not two.
 *
 * Near edge = the ally row, far edge = the enemy row. Both rows sit exactly ON
 * an edge of the band, so `depthScaleAt` at the enemy row returns `scaleFar`
 * itself: the far edge IS the enemy:hero ratio, which is why it is written as
 * one rather than as a second independent number.
 */
export const BATTLE_GROUND: OfficialGround = {
  groundBottom: ALLY_FLOOR_Y,
  groundTop: ENEMY_FLOOR_Y,
  scaleNear: ALLY_SCALE,
  scaleFar: ALLY_SCALE * ENEMY_HEIGHT_RATIO,
};

export type BattleSlotGeom = {
  /** viewport-% from the left (what the DOM gets) */
  left: number;
  /** viewport-% from the top (what the DOM gets) */
  top: number;
  /** sprite scale multiplier */
  scale: number;
  /** floor-space position — NEW. Nothing reads this yet; it is what a later
   *  phase interpolates along when a fighter actually walks somewhere. */
  floorX: number;
  floorY: number;
};

/**
 * Where slot `index` of a `count`-strong side stands.
 * Pure — no DOM, no units, no combat state.
 */
export function slotGeom(
  index: number,
  count: number,
  isEnemy: boolean,
  isBoss: boolean,
  mode: FormationMode = FORMATION_MODE,
): BattleSlotGeom {
  const off = index - (count - 1) / 2; // -..0..+ around centre
  const spread = isEnemy ? enemySpreadPct(count) : ALLY_SPREAD_PCT;
  const floorX = 50 + off * spread;

  // the row's own depth decides SIZE...
  const rowFloorY = isEnemy ? ENEMY_FLOOR_Y : ALLY_FLOOR_Y;
  const scale = isBoss ? BOSS_SCALE : depthScaleAt(BATTLE_GROUND, rowFloorY);

  // ...while the arc dip only moves the sprite along the floor, toward the
  // viewer, without pretending it changed row.
  const dipPct = isEnemy && mode === "arc" ? ARC_DIP_PCT * Math.abs(off) : 0;
  const floorY = rowFloorY - dipPct / DEPTH_SCALE;

  return { left: floorX, top: floorYToTopPct(floorY), scale, floorX, floorY };
}

/**
 * The FloorSpace approachEngine asks for, bound to a live viewport.
 *
 * Units are viewport-PERCENT throughout (that is what the battle positions
 * with), so `pxToWorld` converts real screen pixels into percent-of-height and
 * needs the element's current height — pass it live so a resize is picked up.
 *
 * `zAt` returns a draw-order number that grows toward the viewer, matching the
 * screen: a fighter lower on screen is nearer and must paint on top.
 */
export function createBattleFloor(viewportHeightPx: () => number): FloorSpace {
  return {
    toFloor: (x, y) => ({ fx: x, fy: topPctToFloorY(y) }),
    toScreen: (fx, fy) => ({ x: fx, y: floorYToTopPct(fy) }),
    zAt: (y) => y,
    pxToWorld: (px) => (px / (viewportHeightPx() || 1)) * 100,
  };
}
