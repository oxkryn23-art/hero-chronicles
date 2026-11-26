// ===========================================================================
//  battleClock.ts - the battle's figures run on the clock Battle.svelte times
//  their hits by (2026-10-11).
//
//  Battle.svelte times every hit, every shot and every cast sound from the
//  moment a take starts, on the REAL clock (performance.now). Two things let a
//  take run ahead of that clock on a character's first cast of a battle, and
//  so loose its shot 200-300 ms past its own frame - recorded in Try Spells:
//  Hanca's ball at f43 for f29, Longbo's arrow at f57
//  for f48, while the same cast repeated was on time. Main had it too.
//
//   1. Phaser's delta smoothing: a long frame (the take's sheet coming off the
//      loader, ~170 ms) was spread over the next ten frames, so a take that had
//      just started jumped from f1 to f9 in 46 ms of real time. The battle's
//      game runs on raw deltas (BATTLE_FPS).
//   2. A take started in the middle of a frame took that frame's whole delta on
//      its first update, the time before play() included (startOwnClock).
//
//  The third, in BattleSpriteScene.svelte: the take's start is reported to
//  Battle before the spell's first cast builds its textures, not after.
// ===========================================================================

/** The battle game's fps settings: raw deltas, no smoothing - the battle's clock is the real one. */
export const BATTLE_FPS = { smoothStep: false } as const;

/** What startOwnClock needs of a sprite's animation state: Phaser's own accumulator. */
export interface AnimClock { accumulator: number }

/**
 * A take just started counts from NOW, not from the start of the frame it started in: the time already gone in
 * this frame (`now` minus `stepAt`, the loop's current step's timestamp) is taken off the animation's
 * accumulator, so its first update does not jump it ahead. At `speed` the take counts that much faster.
 * Returns the ms taken off (0 when nothing was).
 */
export function startOwnClock(anims: AnimClock | null | undefined, stepAt: number | null | undefined, now: number, speed = 1): number {
  if (!anims || typeof stepAt !== "number" || typeof anims.accumulator !== "number") return 0;
  const gone = now - stepAt;
  if (!(gone > 0)) return 0;
  anims.accumulator -= gone * Math.max(1, speed);
  return gone;
}
