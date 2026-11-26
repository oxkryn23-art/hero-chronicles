// MOVED OUT OF BattleSpriteScene.svelte, 2026-09-21, unchanged. It is the
// function that decides how big a fighter is drawn, and a component's
// instance scope cannot be imported — so it could only ever be tested by
// mounting Phaser, which meant the one thing worth pinning (every character
// comes out the same height) had no test at all. Same move, same reason, as
// offsetOf/manifestOffsetFor -> contentOffset.ts earlier that day.

export const BOX_W = 170;
export const BOX_H = 204;
const PLATE_LIFT = 16.5;
export const BOX_BOTTOM_CONST = BOX_H / 2 - PLATE_LIFT; // 85.5, verified live

/** Pure position/scale math for ONE unit — pulled out of buildRenderList()
 *  so the fast override-position path (fastPositionUpdate below) can
 *  reuse the EXACT same formula for the one moving unit instead of
 *  duplicating it by hand, which would risk the two drifting apart.
 *
 *  BOX_BOTTOM_CONST is ONLY valid for the DEFAULT (non-official) .fighter,
 *  whose CSS transform is centre-anchored — `topPct*containerH` lands
 *  near the box's own CENTRE, and this constant (85.5 = half the 204px
 *  box, minus the 16.5px plate-lift) converts that into the box's true
 *  bottom edge (verified live, see this file's own header comment).
 *
 *  A `.fighter.official` unit (Battle.svelte's `.fighter.official {
 *  transform: translate(-50%,-100%) ... }`, its own comment: "left/top is
 *  the figure's FEET → bottom-anchor the box") uses a BOTTOM-anchored
 *  transform instead — `topPct*containerH` is ALREADY the box's own
 *  bottom edge, directly, with nothing left to convert. Adding
 *  BOX_BOTTOM_CONST on top of that (the bug found + fixed 2026-08-27)
 *  double-counts the same box-height offset the CSS
 *  transform already applies, pushing the computed feetY (and the whole
 *  sprite, head included) ~85.5*scale px too far DOWN — while the DOM
 *  .barstack (a plain CSS `bottom:%`, unaffected by this JS math) stays
 *  correctly anchored to the TRUE feet position, so the bar visually
 *  "hangs" that same ~85px above the now-too-low head. Measured live
 *  across all 8 fighters of a real published (nelychbo-1-1) battle:
 *  gap ≈ 85.5*scale px on every single one, hero and monster alike —
 *  never a per-character CONTENT_OFFSET problem. */
export function positionFor(
  u: { leftPct: number; topPct: number; scale: number; bottomPad: number; xOffsetFrac: number; heightFrac: number; official?: boolean },
  frameHeight: number,
  cf: number,
  containerW: number,
  containerH: number,
) {
  const boxCenterX = (u.leftPct / 100) * containerW;
  const boxBottom = (u.topPct / 100) * containerH + (u.official ? 0 : BOX_BOTTOM_CONST * u.scale);
  const feetY = boxBottom - u.bottomPad * BOX_H * u.scale;
  const x = boxCenterX + u.xOffsetFrac * BOX_W * u.scale;
  const targetHeightPx = u.heightFrac * BOX_H * u.scale;
  const spriteScale = targetHeightPx / (frameHeight * cf);
  return { x, y: feetY, scale: spriteScale };
}
