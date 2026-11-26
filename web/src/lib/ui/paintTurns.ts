/**
 * ONE PAINTED PICTURE A FRAME (2026-11-02).
 *
 * A rarity glow and its keep-clear silhouette are pixel work on the CPU (rarityGlow.ts), a few to tens
 * of ms each. They are asked for when their images arrive - and a window's images arrive together - so
 * the Shop's slots, or the chest's drops, were painted as one task: the Shop's and the rewards' worst
 * frames, 130-160 ms on a PC (walk.cjs --perf --profile). Each paint now waits for a frame of its own,
 * after every paint queued before it. Nothing waits on a glow - the slot shows its item until its glow
 * lands - so only when each one appears moves, by a frame or so.
 */

let tail: Promise<unknown> = Promise.resolve();

const nextFrame = () => new Promise<void>((done) => {
  if (typeof requestAnimationFrame !== "function") { done(); return; }
  // a hidden page draws no frames: a paint queued there still runs, a beat later
  const t = setTimeout(done, 100);
  requestAnimationFrame(() => { clearTimeout(t); done(); });
});

/** Run `paint` in a frame of its own, after every paint queued before it; its result, or its throw. */
export function paintInTurn<T>(paint: () => T): Promise<T> {
  const turn = tail.then(nextFrame).then(paint);
  tail = turn.catch(() => {});
  return turn;
}
