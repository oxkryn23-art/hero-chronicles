/**
 * Run a list of steps in the browser's idle time, as many in each idle period
 * as fit, never fewer than one - so a page that is never idle still gets there
 * (`timeout`), and no step is split or run twice. Used for the world map's
 * background load (Start.js, WorldMapScene.svelte): the village runs in front of it.
 */

/** A callback waits at most this long for an idle period (the village's loop leaves few). */
const IDLE_TIMEOUT_MS = 200;

interface IdleDeadline { timeRemaining(): number }

export type Idle = (run: (d: IdleDeadline) => void, opts: { timeout: number }) => void;

const browserIdle: Idle = (run, opts) => {
  const ric = (globalThis as { requestIdleCallback?: Idle }).requestIdleCallback;
  if (ric) ric(run, opts);
  else setTimeout(() => run({ timeRemaining: () => 0 }), 16);
};

/** One idle moment, for work that is one piece. */
export function nextIdle(idle: Idle = browserIdle): Promise<void> {
  return new Promise((resolve) => idle(() => resolve(), { timeout: IDLE_TIMEOUT_MS }));
}

export interface RunOpts {
  /** False once the work is no longer wanted: the rest is dropped. */
  alive?: () => boolean;
  /** True while someone waits on the result: no waiting for idle, a macrotask per step so frames still come. */
  rush?: () => boolean;
  idle?: Idle;
}

/** Resolves when the steps are through, or dropped. A step that throws rejects it. */
export function runInIdle(
  steps: ReadonlyArray<() => void>,
  { alive = () => true, rush = () => false, idle = browserIdle }: RunOpts = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    let i = 0;
    const next = () => {
      if (rush()) setTimeout(() => turn({ timeRemaining: () => 0 }), 0);
      else idle(turn, { timeout: IDLE_TIMEOUT_MS });
    };
    const turn = (d: IdleDeadline) => {
      try {
        do {
          if (i >= steps.length || !alive()) return resolve();
          steps[i++]!();
        } while (d.timeRemaining() > 0);
      } catch (e) {
        return reject(e);
      }
      if (i >= steps.length) return resolve();
      next();
    };
    next();
  });
}
