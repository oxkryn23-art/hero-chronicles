/**
 * A busy indicator that only appears if the wait is long enough to be worth
 * showing.
 *
 * Measured on the rewritten windows (Chrome, 2026-09-18): against a local
 * server the data they wait for arrives in 17-58ms, so the overlay was on
 * screen for a few frames — a flicker, not a state. Over a 300ms link the same
 * wait is ~330ms, where an indicator is the honest thing to show.
 *
 * Removing it instead is NOT the answer, and that was measured too: the window
 * renders from whatever props it has, so Friends showed "FRIENDS · 0 — No
 * friends yet" for a third of a second to a player who has forty. A missing
 * indicator is a gap; an empty window is a false statement.
 *
 * So the gate holds the indicator back for `delayMs`. A fast wait never shows
 * one; a slow wait shows one after the delay and clears it the moment the data
 * lands.
 */

/** Long enough to clear the fast path (58ms measured) with room to spare, and
 *  short enough that a real wait is not silent. */
export const BUSY_DELAY_MS = 150;

export interface BusyGate {
  /** A wait has begun. Nothing is shown yet. */
  start(): void;
  /** The wait is over — cancels a pending indicator, or hides a shown one. */
  stop(): void;
}

export function createBusyGate(
  setShown: (shown: boolean) => void,
  delayMs: number = BUSY_DELAY_MS,
): BusyGate {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return {
    start() {
      // Restarting an in-flight wait must not leave the first timer running,
      // or an indicator appears for a wait that already ended.
      clear();
      timer = setTimeout(() => {
        timer = null;
        setShown(true);
      }, delayMs);
    },
    stop() {
      clear();
      setShown(false);
    },
  };
}
