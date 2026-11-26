/**
 * Loading-screen tips. One is shown at a time and they rotate every
 * TIP_ROTATE_MS while a loading screen is up (see Loading.svelte).
 *
 * ⮕ EDIT FREELY — this is the ONLY place tips live. Add, remove, or reword.
 *   Keep each to a single short sentence: the box reserves two lines, and a
 *   third makes the progress bar jump when the tip rotates.
 *
 *   Anything stated here should be TRUE of the shipped game — a tip is the
 *   one place a player is told a rule outright, so a stale one actively
 *   misleads. The combat facts below are pinned to their real source:
 *   the element ring is src/engine/damage.ts's BEATS map (±ELEMENT_BONUS,
 *   30%), the spell-unlock levels are config.spellUnlock.tiers (5 / 10).
 *   A number the server can change is never written here: a tip that needs
 *   one is a function of the server's own facts (`setTipFacts`, from
 *   GET /api/account), and is left out until they are known. The autoplay
 *   tip said "5,000 Gold" long after config.autoplay.unlockCost became
 *   100,000.
 */

/** What a tip may quote from the server (AccountView's own fields). */
export interface TipFacts {
  autoplayUnlockCost: number;
}

/** A tip: a fixed sentence, or one made from the server's facts. */
export type Tip = string | ((f: TipFacts) => string);

let facts: TipFacts | null = null;

/** The server's numbers, as /api/account sent them (api.ts calls it on every account fetch). */
export function setTipFacts(f: TipFacts): void {
  facts = { autoplayUnlockCost: f.autoplayUnlockCost };
}

/** How long one tip stays up before the next is drawn (ms). */
export const TIP_ROTATE_MS = 3500;

export const TIPS: Tip[] = [
  // ── combat: the things that decide a fight ────────────────────────────────
  "Elements form a ring: Fire ▸ Ice ▸ Wind ▸ Earth ▸ Lightning ▸ Water ▸ Fire.",
  "Hitting the element you beat deals 30% more; being beaten costs you 30%.",
  "Light and Dark beat each other, and neither cares about the six-element ring.",
  "Speed decides turn order — a fast hero can act twice before a slow one moves.",
  "Big spells run on a cooldown: the strongest one is rarely the right one now.",
  "Check an enemy's element before you commit — tap it to see its stats.",

  // ── progression ───────────────────────────────────────────────────────────
  "A hero's 2nd spell unlocks at level 5, the 3rd at level 10 — both cost Gold.",
  "Fuse duplicate heroes into one you actually use — the fodder becomes hero XP.",
  "A hero in your active or defense team can't be used as fusion fodder.",
  "Gear rolls a required level: a low-level mythical can lose to a high-level epic.",
  "Only heroes that fought in a run earn hero XP — bench nobody you're levelling.",

  // ── quality of life ───────────────────────────────────────────────────────
  (f) => `Autoplay unlocks once for ${f.autoplayUnlockCost.toLocaleString("en-US")} Gold — then it's free forever.`,
  "Autoplay is per-turn: flip it off mid-fight and take over any single turn.",
  "Battle speed ×1/×2/×3 only changes playback — never the outcome.",
  "Energy regenerates over time, so spend it before it sits at the cap.",
  "Pity guarantees a legendary summon — and resets the moment you pull one.",
];

/** Every tip that can be said now: a fact-made one only once the server's facts are in. */
export function availableTips(f: TipFacts | null = facts): string[] {
  const out: string[] = [];
  for (const t of TIPS) {
    if (typeof t === "string") out.push(t);
    else if (f) out.push(t(f));
  }
  return out;
}

/** A random tip (safe if the list is ever empty). */
export function randomTip(): string {
  const list = availableTips();
  if (list.length === 0) return "";
  return list[Math.floor(Math.random() * list.length)]!;
}
