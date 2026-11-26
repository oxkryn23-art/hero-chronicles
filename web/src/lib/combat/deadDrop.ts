/**
 * How far below its rest line a corpse is drawn, per frame of its death take.
 *
 * THE BUG (the developer, 2026-10-11): "the gargoyle, the witch and most of the
 * monsters fall down when they die, then rise and hang in the air". The sprite
 * never moved - recorded with tools/battle_positions, every corpse kept its x/y
 * from the blow to the end of its fade. It is in the frames: the Blender
 * render's grounding pass pins every frame's LOWEST point to the ground line,
 * and a figure lying on the floor, seen from a camera 10 degrees up, has its
 * lowest point at whatever lies nearest the camera - the witch's staff, the
 * death knight's sword, the gargoyle's tail. That tip is pinned to the floor
 * and the body lying behind it is drawn high above it. The witch lies on the
 * ground at frame 22; at 23 her staff swings toward the camera and her whole
 * body jumps ~90 px up and stays there.
 *
 * THE FIX is the same shape as LEAP_LIFT (spellLooks.ts): the frames stay as
 * rendered and the scene puts the height back. tools/dead_drop/measure.py
 * measures, per frame, how far the body's bottom (the lowest row at least a
 * quarter as wide as the frame's widest - a staff or a tail is narrow, a lying
 * body is the widest thing there) stands over the ground, on the frames where
 * the figure lies, and keeps the suffix minimum: a corpse only ever sinks, and
 * frame 0 is where the figure stood. Re-run it after any death take is
 * re-rendered or repacked; deadDrop.test.ts fails on a dead sheet the table
 * does not cover.
 *
 * Values are packed-sheet px; the scene multiplies by the sprite's scale.
 */
import table from "./deadDrop.json";

const DROPS = table as Record<string, number[]>;

/** Packed-sheet px the frame `frame` of sheet `key` is drawn below its rest line; 0 for any other sheet. */
export function deadDropPx(key: string, frame: number): number {
  const d = DROPS[key];
  if (!d || !d.length || !Number.isFinite(frame)) return 0;
  return d[Math.min(Math.max(0, Math.floor(frame)), d.length - 1)] ?? 0;
}

/** Every sheet the table covers. */
export const DEAD_DROP_KEYS: readonly string[] = Object.keys(DROPS);
