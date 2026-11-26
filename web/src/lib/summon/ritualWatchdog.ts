/**
 * Has the ritual's render loop stopped?
 *
 * WHY THIS EXISTS. Phaser 3.88's RequestAnimationFrame asks for the next frame
 * AFTER it has called the game's step, not before (`src/dom/RequestAnimationFrame.js`):
 *
 *     _this.callback(time);
 *     if (_this.isRunning) { _this.timeOutID = window.requestAnimationFrame(step); }
 *
 * So one exception thrown anywhere inside a step — an act on the ritual's
 * timeline, a tween callback, a scene's update — does not skip a frame. It ends
 * the loop for good. The canvas stands there on its last drawn frame, no timer
 * ever runs again, and `showCard()` (the only thing that emits
 * `ritual-complete`) is never reached: the exact shape of the bug the developer
 * hit, where the ritual visibly played and then simply never finished.
 *
 * The scene cannot notice this about itself — noticing needs a frame. So the
 * host watches the frame counter from the outside and hands the player their
 * Heroes the moment it stops moving, instead of leaving them on the 25 s
 * safety timer that was the only net before.
 *
 * A HIDDEN TAB IS NOT A STALL. The browser stops `requestAnimationFrame` for a
 * backgrounded tab, so the counter legitimately freezes there: time spent
 * hidden is not counted, or every player who alt-tabs during a summon would
 * have their ritual declared dead.
 */
export interface FrameStallOptions {
  /** How long the counter may stand still, in watched (non-hidden) ms. */
  stallMs: number;
}

export interface FrameStallDetector {
  /**
   * Feed one observation. Returns true the first time the loop counts as dead,
   * and keeps returning true after that — the caller acts once and stops.
   */
  sample(frame: number, nowMs: number, hidden: boolean): boolean;
}

export function frameStallDetector({ stallMs }: FrameStallOptions): FrameStallDetector {
  let lastFrame: number | null = null;
  /** When the counter last moved — in the same clock the caller samples with. */
  let lastAdvanceMs = 0;
  let wasHidden = false;
  let dead = false;

  return {
    sample(frame, nowMs, hidden) {
      if (dead) return true;
      // Re-anchor rather than judge on: the first look; any look while hidden;
      // the first look AFTER being hidden, because the gap that straddles the
      // return was not watched either and nothing says when rAF resumed inside
      // it; and every look where the counter did move.
      if (lastFrame === null || hidden || wasHidden || frame !== lastFrame) {
        lastFrame = frame;
        lastAdvanceMs = nowMs;
        wasHidden = hidden;
        return false;
      }
      wasHidden = false;
      dead = nowMs - lastAdvanceMs >= stallMs;
      return dead;
    },
  };
}
