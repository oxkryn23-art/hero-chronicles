/**
 * The timings of a step that asks the player to LOOK at something rather than
 * press it (TutorialStep.look): the stats panel, the reward slots. Pressing
 * one of those does nothing, so a step that waited for a press left players
 * looking at a ring around a panel, wondering what to do (the developer,
 * 2026-10-19).
 */

/** The step ends on its own once its target has been on screen this long (the developer's 5 s). */
export const LOOK_MS = 5000;

/**
 * A mouse that RESTS on the target this long ends the step. Not the first
 * pixel of it: a cursor that only crosses the panel on its way somewhere, or
 * that already sat where the panel opened, has not looked at anything yet.
 */
export const HOVER_MS = 400;
