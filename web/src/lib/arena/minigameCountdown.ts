/**
 * When the Arena's minigame card goes on screen, and what its countdown reads.
 *
 * The server owns the reveal (src/game/minigame.ts `revealAt`): it starts the
 * countdown once the screens should have played the turn before it (the turn
 * clock's allowance, at the Arena's default speed), the same moment for both
 * players. A screen can still be slower than that - a player who picked 1x, a
 * long replay - and the card used to wait for the replay to end, so the
 * countdown ran out unseen: 0.26 s of a 3 s countdown at 1x (2026-10-18).
 *
 * So the card waits for the replay only while more than the countdown is
 * left; from then on it is up whatever is playing under it. And it never counts
 * from more than the countdown: the allowance's spare time at 2x shows as a
 * longer first digit, not as a 4 or a 5.
 */
import type { MinigameView } from "../../../../src/game/minigame";

/** ms until the reveal at `now`, from the view the server sent at `receivedAt` (performance.now()). */
export function revealLeftMs(view: MinigameView, receivedAt: number, now: number): number {
  return view.revealInMs - (now - receivedAt);
}

/** Is the card due on screen at `now`? */
export function cardDue(view: MinigameView, receivedAt: number, now: number, replayPlaying: boolean): boolean {
  if (!replayPlaying || view.phase !== "countdown") return true;
  return revealLeftMs(view, receivedAt, now) <= view.countdownMs;
}

/** ms from `now` until a held card falls due (0 if it is due already). */
export function cardDueInMs(view: MinigameView, receivedAt: number, now: number): number {
  return Math.max(0, revealLeftMs(view, receivedAt, now) - view.countdownMs);
}

/** The digit the countdown shows: whole seconds left, at most the countdown's own. */
export function countdownDigit(view: MinigameView, receivedAt: number, now: number): number {
  const left = Math.max(0, Math.ceil(revealLeftMs(view, receivedAt, now) / 1000));
  return Math.min(Math.ceil(view.countdownMs / 1000), left);
}
