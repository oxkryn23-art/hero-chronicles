/**
 * The chest's opening, in milliseconds from the moment it starts to open -
 * ONE place for the animation (ChestScene.svelte) and the sound laid over it
 * (ChestReward.svelte), so the creak cannot drift off the lid (2026-10-03).
 *
 *   0 ............ squash down, SQUASH_MS, and back up, SQUASH_MS
 *   LID_START .... the lid moves: closed -> half open (LID_MID_MS) -> open (LID_OPEN_MS)
 *   LID_END ...... open: the flash, the glow sound, the bounce
 *   + OPENED_HOLD_MS  the reward panel comes in
 *
 * The sound is two clips of sfx_chest_open.ogg (levels.ts CUE_CLIP): the
 * thump and creak, started CREAK_DELAY_MS in so the thump lands on the squash
 * and the creak on the lid, and the glow, started at LID_END.
 */
export const SQUASH_MS = 100;
export const LID_MID_MS = 200;
export const LID_OPEN_MS = 250;
export const OPENED_HOLD_MS = 600;

export const LID_START_MS = 2 * SQUASH_MS;
export const LID_END_MS = LID_START_MS + LID_MID_MS + LID_OPEN_MS;
export const OPENED_MS = LID_END_MS + OPENED_HOLD_MS;

/** When the thump-and-creak clip starts, after the chest starts to open. */
export const CREAK_DELAY_MS = 150;

/** The gold count waits at least this long after the last chest sound ends. */
export const AFTER_CHEST_SOUND_MS = 100;

/**
 * How long the reward waits for the chest scene to be drawn before it shows
 * its own "OPEN THE CHEST" button (ChestReward.svelte): the no-WebGL path, reached
 * on a slow connection or a scene that never boots. Without it the tutorial's
 * chest, which never opens itself, had nothing to press.
 */
export const CHEST_READY_MS = 6000;
