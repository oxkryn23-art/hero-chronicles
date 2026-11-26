/**
 * Where a modal window sits. Both the window itself and the stage's
 * click-outside test need this rectangle, and they must not derive it
 * separately — a window drawn in one place and closing as if it were in
 * another is exactly the sort of split this kit exists to prevent.
 */
import { DESIGN_W, DESIGN_H } from "../equipment/shared.js";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Centred in the design space, horizontally and vertically — unless the
 * window was given a position of its own.
 *
 * QUESTS is the one that was: the developer specified (300, 140) literally
 * against his own reference render, and 140 is nine pixels below centre. An
 * override rather than a second rectangle, so the window and the stage's
 * click-outside test still read the same one.
 */
export function modalRect(width: number, height: number, at?: { x: number; y: number } | null): Rect {
  return {
    x: at ? at.x : Math.round((DESIGN_W - width) / 2),
    y: at ? at.y : Math.round((DESIGN_H - height) / 2),
    w: width,
    h: height,
  };
}
