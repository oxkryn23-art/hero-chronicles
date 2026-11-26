/**
 * Chapters: how far the story has got, and what that permits.
 *
 * `config.progression.chapters` says what a chapter IS (types.ts, ChapterDef).
 * This module answers the questions the rest of the game asks about them, and
 * it is the only place that reads `account.completedChapters`:
 *
 *   - which chapter a dungeon belongs to (by its region),
 *   - which chapter a dungeon FINISHES (it is that chapter's boss),
 *   - how far this account's heroes may level right now.
 *
 * Plain game code — imported by the client too, so no server state and no env.
 * Only the server ever WRITES a completion (see `recordChapterCompletion`,
 * called from settleRun): a chapter is finished by winning its boss on the
 * server's own battle, never by a client saying so.
 */

import type { Account, ChapterDef, DungeonDef, GameConfig } from "./types";

/** What the rules read. The server passes its own account. */
export interface ChapterFacts {
  completedChapters?: string[];
}

export function hasCompletedChapter(facts: ChapterFacts, chapterId: string): boolean {
  return (facts.completedChapters ?? []).includes(chapterId);
}

/** The chapter whose region this dungeon sits in, if any covers it. */
export function chapterForDungeon(dungeon: DungeonDef, config: GameConfig): ChapterDef | undefined {
  if (!dungeon.region) return undefined;
  return config.progression.chapters.find((c) => c.regionId === dungeon.region);
}

/** The chapter this dungeon ENDS — i.e. the one that names it as its boss. */
export function chapterEndedBy(dungeonId: string, config: GameConfig): ChapterDef | undefined {
  return config.progression.chapters.find((c) => c.bossDungeonId === dungeonId);
}

/**
 * Has this account reached the chapter at all? A chapter is reachable once the
 * chapter it requires is finished; the first one is reachable from the start.
 * Reached, NOT finished: the ceilings of the chapter you are playing are the
 * ones that apply, which is why beating a boss raises them rather than the
 * moment you set foot in the next region.
 */
export function chapterReached(facts: ChapterFacts, chapter: ChapterDef): boolean {
  return !chapter.requires || hasCompletedChapter(facts, chapter.requires);
}

/** Every chapter this account has reached, in config order. */
export function reachedChapters(facts: ChapterFacts, config: GameConfig): ChapterDef[] {
  return config.progression.chapters.filter((c) => chapterReached(facts, c));
}

/**
 * How far THIS account's heroes may level.
 *
 * The cap used to be `config.heroLevel.maxLevel` for everyone. It is the
 * furthest reached chapter's cap now, so finishing Nelychbo is what opens the
 * next stretch of levels rather than a config edit. A config with no chapters
 * at all falls back to the global ceiling, which is what every caller meant
 * before chapters existed.
 */
export function heroLevelCapFor(facts: ChapterFacts, config: GameConfig): number {
  const reached = reachedChapters(facts, config);
  if (!reached.length) return config.heroLevel.maxLevel;
  return Math.max(...reached.map((c) => c.heroLevelCap));
}

/**
 * Record a chapter as finished, if this win finished one. Mutates the account
 * and returns the chapter that was completed by THIS call (undefined when the
 * dungeon ends no chapter, or the chapter was already done).
 *
 * Idempotent on purpose: a settlement can be replayed (the idempotency store
 * makes that harmless everywhere else) and a player will farm the boss for its
 * loot long after the first clear.
 */
export function recordChapterCompletion(
  account: Account,
  dungeonId: string,
  config: GameConfig,
): ChapterDef | undefined {
  const chapter = chapterEndedBy(dungeonId, config);
  if (!chapter) return undefined;
  if (hasCompletedChapter(account, chapter.id)) return undefined;
  account.completedChapters = [...(account.completedChapters ?? []), chapter.id];
  return chapter;
}
