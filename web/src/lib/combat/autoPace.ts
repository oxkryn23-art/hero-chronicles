/**
 * Auto's pace (the developer, 2026-10-28: "auto sends a step every ~900 ms
 * without waiting for the animations - make it wait for the animation to
 * finish; it must not slow the server's logic or break speed x2/x3").
 *
 * App's runAutoLoop asked the server for the next auto step `DELAYS[speed]`
 * ms after the last answer, whatever the screen was still playing: on
 * Nelychbo 8 the server finished the fight whole waves before the screen
 * had. Now the next step waits until
 * the screen has played every event of the log it has (Battle.svelte
 * `onPlayed`, its `screenSettled`), and never comes sooner than it used to:
 * the old delay is the floor. The speed stays the screen's own - 2x and 3x
 * play the beats faster, so the wait shortens with them - and the server
 * plays a step exactly as before; only WHEN the client asks moves.
 *
 * The cap is the way out for a screen that never reports (unmounted, or a
 * stall the beat queue's own watchdog did not catch): after it, auto goes on
 * as it did before. Generous on purpose - one step can hold several enemy
 * turns, ~2.5 s each at 1x.
 */
export const AUTO_SCREEN_CAP_MS = 60_000;
const POLL_MS = 25;

export interface PaceOpts {
  /** The least time after the step's answer, as before: DELAYS[speed]. */
  floorMs: number;
  /** Has the screen played the whole log of the step's answer? */
  caughtUp: () => boolean;
  /** Auto still on, the same fight still awaiting a move. */
  active: () => boolean;
  capMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Wait until the next auto step may be asked for: why the wait ended. */
export async function paceAutoStep(o: PaceOpts): Promise<"caught-up" | "cap" | "stopped"> {
  const now = o.now ?? (() => performance.now());
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const cap = o.capMs ?? AUTO_SCREEN_CAP_MS;
  const start = now();
  for (;;) {
    if (!o.active()) return "stopped";
    const waited = now() - start;
    if (waited >= o.floorMs && o.caughtUp()) return "caught-up";
    if (waited >= Math.max(cap, o.floorMs)) return "cap";
    await sleep(waited < o.floorMs ? Math.min(POLL_MS, o.floorMs - waited) : POLL_MS);
  }
}
