/**
 * Clock abstraction — the single I/O boundary for "now". Domain logic takes a
 * timestamp (ms) as a plain argument; only the service reads the clock. This is
 * what makes "client time is never trusted" enforceable and energy regen
 * deterministic in tests.
 */

export interface Clock {
  /** Current server time in milliseconds since the epoch. */
  now(): number;
}

/** Real wall clock (the only place Date.now is allowed in this subsystem). */
export const systemClock: Clock = {
  now: () => Date.now(),
};

/** A controllable clock for tests; `set`/`advance` move it explicitly. */
export function fixedClock(start = 0): Clock & { set(t: number): void; advance(ms: number): void } {
  let t = start;
  return {
    now: () => t,
    set: (next) => {
      t = next;
    },
    advance: (ms) => {
      t += ms;
    },
  };
}
