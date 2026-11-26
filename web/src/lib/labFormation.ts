/**
 * SPRITE LAB'S OWN FORMATION GEOMETRY — the part with no scene in it.
 *
 * In its own module rather than inside SpriteLab.svelte because a component's
 * instance scope cannot be imported, and this is arithmetic worth pinning: it
 * decides where every figure in an authored scene ends up standing. Same move,
 * and the same reason, as positionFor -> combat/spriteLayout.ts.
 */

/** The flat single-row-per-team x positions, in world units. Its own gaps are
 *  2.6 / 3.2 / 2.6 — a wider hole in the middle, kept as it has always been for
 *  the placement of a NEW slot (defaultSpot). Line up does not use these
 *  directly; see LINE_UP_X. */
export const FLAT_X = [-4.2, -1.6, 1.6, 4.2];

/**
 * The x positions Line up stands a side on: the SAME SPAN as FLAT_X, divided
 * evenly. FLAT_X's own middle gap is 0.6 world units wider than its outer two,
 * and "equal spacing" is the whole point of lining a team up — so the span is
 * what is inherited, and the gaps are made uniform inside it.
 * Derived, not typed out, so it follows FLAT_X if that ever moves.
 */
export const LINE_UP_X: number[] = (() => {
  const first = FLAT_X[0]!;
  const last = FLAT_X[FLAT_X.length - 1]!;
  const step = (last - first) / (FLAT_X.length - 1);
  return FLAT_X.map((_, i) => +(first + i * step).toFixed(6));
})();

/** Line up's gap between neighbours today, in world units: LINE_UP_X's own step. */
export const LINE_UP_GAP = +(LINE_UP_X[1]! - LINE_UP_X[0]!).toFixed(6);

/** A gap as a share of the map's width (`mapAspect` its width / height; the map is 10 world units tall), and back. */
export const gapWorldToPct = (gap: number, mapAspect: number): number => (100 * gap) / (10 * mapAspect);
export const gapPctToWorld = (pct: number, mapAspect: number): number => (pct / 100) * 10 * mapAspect;

/**
 * LINE UP ROUND AN ANCHOR (the developer, round 3: "I click the figure I
 * want as the anchor, Line up, and it stays put - the others line up round
 * it; a gap I can set"). `points` are one side's figures in slot order; the
 * `anchor`-th stays exactly where it is, every other one stands `gap` world
 * units on from its neighbour - slot order left to right - on the row
 * through the anchor tilted by `tiltDeg` (y = y_anchor + (x - x_anchor) *
 * tan), and inside `bounds` when given: the old Line up's fixed x
 * positions knew nothing of the map and could stand a figure off it.
 */
export function lineUpAround(
  points: readonly { x: number; y: number }[],
  anchor: number,
  gap: number,
  tiltDeg: number,
  bounds?: { minX: number; maxX: number; minY: number; maxY: number },
): { x: number; y: number }[] {
  const a = points[anchor];
  if (!a) return points.map((p) => ({ ...p }));
  const slope = Math.tan((tiltDeg * Math.PI) / 180);
  const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
  return points.map((p, i) => {
    if (i === anchor) return { x: a.x, y: a.y };
    const x = a.x + (i - anchor) * gap;
    const y = a.y + (x - a.x) * slope;
    return bounds ? { x: clamp(x, bounds.minX, bounds.maxX), y: clamp(y, bounds.minY, bounds.maxY) } : { x, y };
  });
}

/** Which of a side's figures stays put when nobody is picked: the one nearest the middle of the map. */
export function middleMost(points: readonly { x: number }[]): number {
  let best = 0;
  points.forEach((p, i) => { if (Math.abs(p.x) < Math.abs(points[best]!.x)) best = i; });
  return best;
}

/**
 * LINE UP — four figures side by side on ONE depth per side, the way
 * Summoners War stands a team, instead of the chessboard's alternating
 * depth. Built on FLAT_X: the same four x positions the flat layout has
 * always used, so the spacing is the one already in the file rather than a
 * new set of numbers.
 *
 * The row is TILTED rather than flat, because the right angle depends on the
 * map's own painted perspective and no single number fits every background:
 *   y_i = y0 + x_i * tan(angle)
 * At 0 degrees this is a perfectly flat row. The default 6 degrees is the
 * developer's own starting estimate.
 *
 * y0 is the side's CURRENT MEAN depth, not a constant, so the depth the
 * developer has already tuned for this map survives and only the scatter goes.
 * For a freshly placed chessboard that mean is exactly the centre the
 * stagger was applied around (-0.4 enemies, -3.6 heroes), so a straight
 * "place, then line up" lands on the flat layout's own rows. FLAT_X is
 * symmetric about zero, so the tilt pivots around that mean and does not
 * drag the side nearer or further as the angle changes.
 *
 * Pure, and exported-by-position only: the caller applies the result to
 * whatever it has loaded. That keeps it testable without a scene.
 */
export function lineUpSpots(currentYs: number[], tiltDeg: number): { x: number; y: number }[] {
  const n = currentYs.length;
  if (n === 0) return [];
  const y0 = currentYs.reduce((a, b) => a + b, 0) / n;
  const slope = Math.tan((tiltDeg * Math.PI) / 180);
  return currentYs.map((_, i) => {
    const x = LINE_UP_X[i] ?? LINE_UP_X[LINE_UP_X.length - 1]!;
    return { x, y: y0 + x * slope };
  });
}
