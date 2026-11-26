/**
 * The floating damage / heal numbers over the battle units.
 *
 * Until 2026-10-05 the battle had ONE floater slot: every hit, DoT tick and
 * heal overwrote it. An AoE beat wrote each target's damage into it in turn,
 * so only the last target ever showed a number, and a second DoT tick 90ms
 * after the first replaced it long before its float had finished. Now every
 * number is its own floater, lives for its whole float, and numbers on the
 * same unit at the same time take separate lanes so none is drawn over
 * another.
 *
 * Presentation only: the values come straight from the battle log the engine
 * already produced.
 */

/** Matches `.floater`'s `float` animation (Battle.svelte). */
export const FLOAT_MS = 850;
/** Matches `.floater.crit`'s `critfloat` animation (Battle.svelte). */
export const CRIT_FLOAT_MS = 1200;
/** Matches `.floater.kill`'s `killfloat` animation (Battle.svelte). */
export const KILL_FLOAT_MS = 1300;

export type FloaterKind = "dmg" | "dot" | "heal";

export interface Floater {
  key: number;
  /** The unit it floats over. */
  id: string;
  text: string;
  kind: FloaterKind;
  crit: boolean;
  /** 0 = the usual spot; each further lane sits one step higher. */
  lane: number;
  bornAt: number;
  lifeMs: number;
  /** The killcam's blow (combat/killcam.ts, look b): drawn big. */
  kill?: boolean;
}

type LogEvent = { type: string } & Record<string, unknown>;

/** The floater a log event shows, or null for an event with no number. */
export function floaterFor(e: LogEvent, key: number): Omit<Floater, "lane" | "bornAt"> | null {
  if (e.type === "damage") {
    const crit = !!e.crit;
    return { key, id: String(e.targetId), text: `-${e.amount}`, kind: "dmg", crit, lifeMs: crit ? CRIT_FLOAT_MS : FLOAT_MS };
  }
  if (e.type === "effect-tick") {
    return { key, id: String(e.targetId), text: `-${e.amount}`, kind: "dot", crit: false, lifeMs: FLOAT_MS };
  }
  if (e.type === "heal") {
    return { key, id: String(e.targetId), text: `+${e.amount}`, kind: "heal", crit: false, lifeMs: FLOAT_MS };
  }
  // a revive (the lich's raising): its bar comes back from nothing - with its number, as a heal's
  if (e.type === "unit-revived") {
    return { key, id: String(e.unitId), text: `+${e.hp}`, kind: "heal", crit: false, lifeMs: FLOAT_MS };
  }
  return null;
}

/** Drop every floater whose float has finished by `now`. */
export function pruneFloaters(list: Floater[], now: number): Floater[] {
  return list.filter((f) => now < f.bornAt + f.lifeMs);
}

/**
 * Add one floater at `now`: expired ones are dropped, and the new one takes
 * the lowest lane no live floater on the same unit is using.
 */
export function addFloater(list: Floater[], f: Omit<Floater, "lane" | "bornAt">, now: number): Floater[] {
  const live = pruneFloaters(list, now);
  const used = new Set(live.filter((o) => o.id === f.id).map((o) => o.lane));
  let lane = 0;
  while (used.has(lane)) lane++;
  return [...live, { ...f, lane, bornAt: now }];
}
