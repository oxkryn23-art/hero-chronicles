/**
 * When a world-map region unlocks - the one set of rules both the map and the
 * server use.
 *
 * The map (web/src/lib/world/Start.js) used to hold these rules alone, decide a
 * region was unlocked, and post the id to POST /api/account/unlock-region, which
 * stored any string it was sent. The server now checks the
 * same rules against its own copy of the account before storing an id, and the
 * map asks this module rather than keeping a copy.
 *
 * Plain game code, imported by the client too: no server state, no env.
 * Region ids are the world map's own (Start.js REGIONS).
 */
import { hasCompletedChapter } from "./chapters";
import type { GameConfig } from "./types";
import { isArenaOpen } from "./arenaGate";

/** What the rules look at - the server passes its own account. */
export interface RegionFacts {
  playerLevel: number;
  dungeonWins: Record<string, number>;
  /** Chapters finished (account.completedChapters) — server-written only. */
  completedChapters?: string[];
  /** The onboarding tutorial is finished (account.tutorialDone). */
  tutorialDone?: boolean;
}

/**
 * The region a finished chapter opens. One table, read by the hellvorge rule
 * below and by `chapterOpensComingSoon` - so the "next chapter is coming soon"
 * notice and the region it stands in for cannot drift apart.
 */
const OPENED_BY_CHAPTER: Record<string, string> = { hellvorge: "nelychbo" };

const RULES = new Map<string, (facts: RegionFacts, config: GameConfig) => boolean>([
  // The first region, part of the tutorial: open as soon as the map is.
  ["nelychbo", () => true],
  // The second region opens when the FIRST CHAPTER is finished - i.e. its own
  // final boss has been beaten on the server. It used to
  // be one win in the tutorial dungeon, which any new account could do in
  // minutes: a whole region was gated on the game's easiest fight.
  ["hellvorge", (f) => hasCompletedChapter(f, OPENED_BY_CHAPTER.hellvorge!)],
  // The Arena opens when the tutorial is finished - its last step is the walk
  // back to the adventure map (the designer, 2026-10-11; it used to be player
  // level 10). The same fact its PvP modes are gated on (arenaGate.ts).
  ["arena", (f) => isArenaOpen(f)],
  // Every other region has no rule yet and stays locked.
]);

/**
 * Shown on the map but closed to everyone (config.progression.comingSoonRegions,
 * the designer's switch of 2026-11-12). Asked before any rule: a player who has
 * finished everything still gets no further in.
 */
export function isComingSoon(regionId: string, config: GameConfig): boolean {
  return config.progression.comingSoonRegions.includes(regionId);
}

/**
 * Whether finishing `chapterId` would open a region, and every region it would
 * open is coming soon - the player has reached the end of what exists and is
 * told so (run.ts `chapterNotice`).
 */
export function chapterOpensComingSoon(chapterId: string, config: GameConfig): boolean {
  const opened = Object.entries(OPENED_BY_CHAPTER).filter(([, ch]) => ch === chapterId).map(([region]) => region);
  return opened.length > 0 && opened.every((r) => isComingSoon(r, config));
}

/** Whether `regionId` is a region with a rule, and that rule holds for `facts`. */
export function canUnlockRegion(regionId: string, facts: RegionFacts, config: GameConfig): boolean {
  if (isComingSoon(regionId, config)) return false;
  const rule = RULES.get(regionId);
  return rule ? rule(facts, config) : false;
}

/** The regions that have an unlock rule at all, in the map's order. */
export const UNLOCKABLE_REGIONS: readonly string[] = [...RULES.keys()];
