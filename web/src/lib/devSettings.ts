/**
 * Persisting a dev tool's knobs WITHOUT freezing them at the day they were saved.
 *
 * The obvious way — stash the whole settings object and spread it over the
 * defaults on load — has a failure that is invisible from the outside: the
 * stored object has every key, so it overrides every default, and from then on
 * no change to the values in the source ever reaches anyone who has touched a
 * single slider. Nothing on screen says so, the tool works, and the numbers are
 * simply last week's.
 *
 * It cost a round of "the aura is gone" that turned out to be "you are looking
 * at settings saved before the tuning landed".
 *
 * So: store only what DIFFERS from the source. An untouched knob keeps
 * following the code; a touched one is a decision and is kept — and the caller
 * is expected to SHOW which ones those are, because a value that quietly wins
 * over the source is the whole bug however it is stored.
 */

/** The knobs whose value is not what the source says. Ordered like `defaults`. */
export function overridesOf<T extends Record<string, number>>(current: T, defaults: T): (keyof T)[] {
  return (Object.keys(defaults) as (keyof T)[]).filter((k) => current[k] !== defaults[k]);
}

/** Just those knobs, ready to store. Empty means "nothing to remember". */
export function toStore<T extends Record<string, number>>(current: T, defaults: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of overridesOf(current, defaults)) out[k] = current[k];
  return out;
}

/**
 * The defaults, with whatever was stored laid over them.
 *
 * Every value is checked for being a finite number rather than trusted: a knob
 * added since the blob was written arrives as `undefined`, and `undefined` in a
 * shader uniform is a black screen with no error. Anything unparseable falls
 * back to the defaults whole — a dev tool that will not open because its saved
 * settings are corrupt is worse than one that opens at its defaults.
 */
export function fromStore<T extends Record<string, number>>(defaults: T, raw: string | null): T {
  const out = { ...defaults };
  if (!raw) return out;
  try {
    const saved = JSON.parse(raw) as Partial<Record<keyof T, unknown>>;
    for (const k of Object.keys(defaults) as (keyof T)[]) {
      const v = saved[k];
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v as T[keyof T];
    }
  } catch { /* corrupt: the defaults are a fine place to start */ }
  return out;
}
