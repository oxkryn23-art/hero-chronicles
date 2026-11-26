/**
 * The chapter card a region battle opens with when its loading screen goes
 * (LocationIntro.svelte; the developer's pick "A", 2026-10-19): letterbox bars,
 * "CHAPTER I" over a gold rule, the region's name large in its metal, the
 * location under it, the location's subtitle and a line in italics.
 *
 * A region with lettering of its own shows it (Nelychbo:
 * ui/nelychbo2/title-nelychbo.png); every other region writes its name in
 * Cinzel. The location is the region menu's row name (LOCATION_NAMES); the
 * chapter, the subtitle and the line are REGION_CARDS' (src/game/
 * regionStages.ts) - config, never written here.
 *
 * The first fight in a location gets the whole card; every later one a short
 * one (the name and the location, ~1 s) - remembered per account on this
 * device (`introSeen`).
 *
 * A fight with no region - the Tower, PvP - has no intro.
 */
import { REGION_CARDS, islandOfSceneRegion, locationName, regionName, romanNumeral } from "../../../src/game/regionStages";

/** Lettering drawn for a region, by SCENE region (`nelychbo`), under web/public. */
export const REGION_LETTERING: Readonly<Record<string, string>> = {
  nelychbo: "/ui/nelychbo2/title-nelychbo.png",
};

export type LocationIntroInfo = {
  /** `<scene region>-<location>`: what "seen" is remembered under. */
  key: string;
  name: string;
  part: string;
  lettering: string | null;
  /** "CHAPTER I", or null for a region that is no chapter. */
  chapter: string | null;
  subtitle: string | null;
  quote: string | null;
};

/** The intro for a fight started from region `official.region`'s row `official.location`, or null. */
export function locationIntroFor(official: { region: string; location: number } | null | undefined): LocationIntroInfo | null {
  if (!official) return null;
  const island = islandOfSceneRegion(official.region);
  if (!island) return null;
  const card = REGION_CARDS[island];
  const line = card?.cards?.[official.location - 1] ?? null;
  return {
    key: `${official.region}-${official.location}`,
    name: regionName(island),
    part: locationName(island, official.location),
    lettering: REGION_LETTERING[official.region] ?? null,
    chapter: card ? `CHAPTER ${romanNumeral(card.chapter)}` : null,
    subtitle: line?.subtitle ?? null,
    quote: line?.quote ?? null,
  };
}

/**
 * Which locations this device has shown an account's whole card for. Not
 * the server's: it decides nothing but how long a title shows, and a new
 * device showing the whole card once more costs nothing. Every read and write
 * survives storage that throws (a private window).
 */
const SEEN_KEY = "hc_intro_seen_v1";
function seenSet(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
export function introSeen(accountId: string, key: string): boolean {
  return seenSet().has(`${accountId}:${key}`);
}
export function markIntroSeen(accountId: string, key: string): void {
  try {
    const s = seenSet();
    s.add(`${accountId}:${key}`);
    localStorage.setItem(SEEN_KEY, JSON.stringify([...s]));
  } catch {
    // no storage: the next fight here shows the whole card again
  }
}

/**
 * A region's lettering, fetched AND decoded ahead of its intro (App, when a
 * fight starts - the loading screen covers it). Put on the page undecoded, it
 * arrived during the fly-in: the first frames drew the title with no picture
 * (45 px tall, then 180 - the location's name under it jumped 130 px) and the
 * decode stalled the frame after (headless Chrome, 2026-10-19). Once per url.
 */
const letterings = new Map<string, { ready: boolean; done: Promise<void> }>();
export function preloadLettering(url: string | null | undefined): Promise<void> {
  if (!url || typeof Image === "undefined") return Promise.resolve();
  let entry = letterings.get(url);
  if (!entry) {
    const img = new Image();
    img.src = url;
    const decoding: Promise<unknown> = typeof img.decode === "function" ? img.decode() : Promise.resolve();
    const e = { ready: false, done: Promise.resolve() };
    e.done = decoding.catch(() => {}).then(() => { e.ready = true; });
    letterings.set(url, e);
    entry = e;
  }
  return entry.done;
}

/** The lettering is decoded (or there is none): the intro may play at once. */
export function letteringReady(url: string | null | undefined): boolean {
  return !url || letterings.get(url)?.ready === true;
}

/**
 * The card's beats, ms: it flies in (ARRIVE), holds, and leaves (LEAVE); the
 * battle's first turn, its figures and its HUD come when it is gone. FULL is
 * ~2.5 s, SHORT (a location seen before) ~1 s. A click, Space or Esc sends it
 * off in SKIP_LEAVE.
 */
export const INTRO_MS = {
  FULL: { ARRIVE: 600, HOLD: 1300, LEAVE: 600 },
  SHORT: { ARRIVE: 300, HOLD: 400, LEAVE: 300 },
  SKIP_LEAVE: 250,
} as const;

/**
 * When the card may start to move: once the page draws QUIET.FRAMES frames in
 * a row, each at most QUIET.FRAME_MS after the one before, and never later
 * than QUIET.MAX_MS. The battle's first frames under it are the heaviest the
 * game draws (long tasks of 1.0-1.9 s at CPU x4, 34a871d4); a card moving
 * through them jerks however it is animated. It waits as a dark, still
 * screen, so a wait reads as the scene settling.
 */
export const QUIET = { FRAMES: 6, FRAME_MS: 40, MAX_MS: 2500 } as const;

/**
 * Resolves once `QUIET.FRAMES` frames in a row came at most `QUIET.FRAME_MS`
 * apart, or at `QUIET.MAX_MS` (true: quiet, false: gave up). `frame` and
 * `now` are the page's own (requestAnimationFrame, performance.now) unless a
 * test hands others; `cancel()` stops it.
 */
export function waitForQuiet(
  frame: (cb: () => void) => unknown = (cb) => requestAnimationFrame(() => cb()),
  now: () => number = () => performance.now(),
  q: { FRAMES: number; FRAME_MS: number; MAX_MS: number } = QUIET,
): { done: Promise<boolean>; cancel: () => void } {
  let stopped = false;
  let resolve!: (quiet: boolean) => void;
  const done = new Promise<boolean>((ok) => (resolve = ok));
  const start = now();
  let last = start;
  let run = 0;
  const tick = () => {
    if (stopped) return;
    const t = now();
    run = t - last <= q.FRAME_MS ? run + 1 : 0;
    last = t;
    if (run >= q.FRAMES) { stopped = true; resolve(true); return; }
    if (t - start >= q.MAX_MS) { stopped = true; resolve(false); return; }
    frame(tick);
  };
  frame(tick);
  return { done, cancel: () => { stopped = true; resolve(false); } };
}
