/**
 * The one WebGL mist, kept between the screens that show it (the developer's brief, 2026-11-05: the mist runs on the
 * loading screen already, and the way to the landing is seamless). It is made once, on index.html's boot splash
 * (boot/bootMist.ts), before the game's own script has even arrived; the landing takes that very canvas over when
 * the splash fades, and the loading screen after PLAY takes it from the landing - so the mist never starts again,
 * never jumps, never thins. Nobody taking it within KEEP_MS of its last screen going: it is destroyed (its context
 * given back), so the game's own WebGL never has a mist running beside it.
 *
 * Kept on `window`, not in this module: the splash's mist is made by a separate small bundle, and a stale copy of
 * that bundle must not hand over a Mist of another shape - VERSION says which shape this is.
 */
import type { Mist } from "./mist";

export const MIST_KEEPER_VERSION = 1;
/** How long a mist no screen shows is kept for the next one. */
export const KEEP_MS = 1500;

interface Held {
  version: number;
  mist: Mist;
  /** The splash still shows it: nobody may take it until the splash lets go (bootSplash finish). */
  owner: "splash" | null;
  drop: ReturnType<typeof setTimeout> | null;
}
type Win = { __hosMist?: Held | null };
const w = (): Win => (typeof window === "undefined" ? {} : (window as unknown as Win));

function current(): Held | null {
  const h = w().__hosMist;
  return h && h.version === MIST_KEEPER_VERSION && h.mist ? h : null;
}

/** The splash made it and shows it: kept for the landing, nobody else takes it while the splash is up. */
export function holdForSplash(mist: Mist): void {
  const old = current();
  if (old && old.mist !== mist) dropMist();
  w().__hosMist = { version: MIST_KEEPER_VERSION, mist, owner: "splash", drop: null };
}

/** The splash is going: its mist is free for the screen under it - and dropped if nobody takes it in time. */
export function releaseFromSplash(): void {
  const h = current();
  if (!h || h.owner !== "splash") return;
  h.owner = null;
  schedule(h);
}

/** A screen that showed it is going: kept, stopped (nothing sees it now), for the next screen - or dropped. */
export function holdMist(mist: Mist): void {
  const h = current();
  if (h && h.mist !== mist) dropMist();
  const held: Held = h && h.mist === mist ? h : { version: MIST_KEEPER_VERSION, mist, owner: null, drop: null };
  held.owner = null;
  w().__hosMist = held;
  mist.stop();
  schedule(held);
}

function schedule(h: Held): void {
  if (h.drop) clearTimeout(h.drop);
  h.drop = setTimeout(() => {
    if (w().__hosMist === h) dropMist();
  }, KEEP_MS);
}

/** The mist for a screen that will show it now (it starts it), or null (none kept, or the splash still shows it). */
export function takeMist(): Mist | null {
  const h = current();
  if (!h || h.owner === "splash") return null;
  if (h.drop) clearTimeout(h.drop);
  w().__hosMist = null;
  return h.mist;
}

/** Is there a mist the splash shows (the landing waits for it rather than make its own)? */
export function splashMist(): Mist | null {
  const h = current();
  return h && h.owner === "splash" ? h.mist : null;
}

/** Destroy whatever is kept. */
export function dropMist(): void {
  const h = w().__hosMist;
  if (!h) return;
  if (h.drop) clearTimeout(h.drop);
  w().__hosMist = null;
  try { h.mist.destroy(); } catch { /* another shape - nothing to give back */ }
}
