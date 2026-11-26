/**
 * The loading ring's arithmetic, kept out of the component so it can be held
 * to account on its own.
 */

/** How fast the ring closes the gap to the real progress: about 63% of the
 *  remaining gap in this many ms, so a jump reads as a quick sweep, not a snap. */
export const EASE_MS = 220;

/** One frame of easing from `shown` towards `target`. Never moves backwards:
 *  a caller whose fraction drops (a new loader batch) must not empty the ring. */
export function easeProgress(shown: number, target: number, dtMs: number): number {
  if (target <= shown) return shown;
  const next = shown + (target - shown) * (1 - Math.exp(-dtMs / EASE_MS));
  return target - next < 0.002 ? target : next;
}

/**
 * How a loading screen ENDS (the developer, 2026-10-12): the line runs to 100%,
 * stays there for a beat, and the screen fades - and only then does what it
 * covered begin (a battle's location title and its sound, a scene's music).
 * It used to vanish wherever the line happened to be, with the title already
 * coming up underneath. FILL_MS is the run from empty; a line that is nearly
 * full runs the rest in proportion, never quicker than MIN_FILL_MS.
 */
export const FINISH = { FILL_MS: 320, MIN_FILL_MS: 90, HOLD_MS: 160, FADE_MS: 260 } as const;

/** How long the run to 100% takes from `from`. */
export function finishFillMs(from: number): number {
  return Math.max(FINISH.MIN_FILL_MS, Math.round(FINISH.FILL_MS * (1 - Math.min(1, Math.max(0, from)))));
}

/** The line `elapsed` ms into its run from `from` to 100%: ease-out, and exactly 1 at the end. */
export function finishFill(from: number, elapsedMs: number): number {
  const t = Math.min(1, Math.max(0, elapsedMs / finishFillMs(from)));
  return from + (1 - from) * (1 - (1 - t) ** 3);
}

/** How long from the screen being told it is done to it being gone. */
export function finishTotalMs(from: number): number {
  return finishFillMs(from) + FINISH.HOLD_MS + FINISH.FADE_MS;
}

/** How slowly the ring creeps inside a stage that reports nothing. */
export const CREEP_MS = 2500;
/** The share of a silent stage the creep may cover; the rest waits for the
 *  stage to really end. */
export const CREEP_SHARE = 0.85;

/**
 * One frame of the ring, given what is KNOWN: `floor` is the progress the
 * caller has measured, `ceiling` the end of the stage it is in now (null: no
 * stage, the floor is all there is).
 *
 * Some stages say nothing while they run - the engine's own 6.5 MB module
 * download, measured as the longest wait of a cold boot, cannot report bytes.
 * Inside such a stage the ring creeps toward the stage's end and slows as it
 * nears it, so it never stands still and never passes a point the load has
 * not reached: CREEP_SHARE of the stage is the most it can claim. The floor
 * always wins - a real measurement moves it at once.
 */
export function ringProgress(shown: number, floor: number, ceiling: number | null, dtMs: number): number {
  let v = easeProgress(shown, floor, dtMs);
  if (ceiling !== null && ceiling > floor) {
    const cap = floor + (ceiling - floor) * CREEP_SHARE;
    if (v < cap) v = Math.min(cap, v + (cap - v) * (1 - Math.exp(-dtMs / CREEP_MS)));
  }
  return v;
}

/**
 * How far a Phaser loader is through its current batch, counting the BYTES of
 * the files still in flight - not only the files that have finished, which is
 * all Phaser's own PROGRESS event counts. With three big sheets that event
 * says 0, 33, 67 and sits on each for as long as a multi-megabyte sheet takes.
 * 1 when the loader has nothing queued.
 */
export function loaderFraction(load: {
  totalToLoad: number;
  totalComplete: number;
  inflight?: unknown;
}): number {
  if (!load.totalToLoad) return 1;
  let partial = 0;
  for (const f of inflightFiles(load.inflight)) partial += Math.min(1, Math.max(0, f.percentComplete ?? 0));
  return Math.min(1, (load.totalComplete + partial) / load.totalToLoad);
}

type LoaderFile = { key?: string; percentComplete?: number };
/**
 * The files a loader has in flight, as an array. Phaser keeps them in its own
 * `Phaser.Structs.Set`, which is NOT iterable - its items are `.entries` - and
 * a `for...of` over it throws (found live: the village's preload died on it
 * and the village never came up). Anything iterable is taken as it is.
 */
export function inflightFiles(inflight: unknown): LoaderFile[] {
  if (!inflight) return [];
  const entries = (inflight as { entries?: unknown }).entries;
  if (Array.isArray(entries)) return entries as LoaderFile[];
  if (Array.isArray(inflight)) return inflight as LoaderFile[];
  if (typeof (inflight as { [Symbol.iterator]?: unknown })[Symbol.iterator] === "function") return [...(inflight as Iterable<LoaderFile>)];
  return [];
}
