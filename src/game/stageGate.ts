/**
 * WHICH REGION-MENU ROWS A PLAYER MAY PLAY.
 *
 * The designer, 2026-10-11: a location (a region-menu row) opens ONLY by
 * clearing the one before it - never by player level, on normal or on hard.
 * Hard opens once the region's whole normal chain (its last row, the boss) is
 * cleared, and then chains the same way. Region row 1 opens when the region
 * itself does (regions.ts - the same rule the world map uses).
 *
 * The server owns this: `account.stageClears` is written only by a won run it
 * settled itself (`recordStageClear`), and every dungeon start goes through
 * `requireStageUnlocked`. The row table is regionStages.ts, the one the region
 * menu reads, so the menu and the server cannot disagree about which dungeon a
 * row runs.
 */
import { hasCompletedChapter } from "./chapters";
import { canUnlockRegion, isComingSoon, UNLOCKABLE_REGIONS } from "./regions";
import { ISLANDS, LAST_STAGE, dungeonIdForStage, locationName, regionName } from "./regionStages";
import type { Account, GameConfig } from "./types";
import { RunError } from "./types";

export type Difficulty = "normal" | "hard";

/** Highest row cleared per island, per difficulty (0 = none). */
export type StageClears = Record<string, { normal: number; hard: number }>;

/** An island's world-map region id (regions.ts) - only Nelychbo differs. */
const MAP_REGION_BY_ISLAND: Record<string, string> = { nightfallen: "nelychbo" };

export function mapRegionOf(island: string): string {
  return MAP_REGION_BY_ISLAND[island] ?? island;
}

/**
 * Row 1 of an island opens when its region does: the world map's own rule
 * (regions.ts). An island whose region has NO rule there (Windhaven and
 * Verdanthia: nobody has decided which chapter owns them) opens after the
 * first chapter, the way Hellvorge does - the map still keeps them dark, this
 * only keeps the server from refusing them for ever. A placeholder.
 */
function regionOpen(
  account: Pick<Account, "playerLevel" | "dungeonWins" | "completedChapters" | "tutorialDone">,
  island: string,
  config: GameConfig,
): boolean {
  const region = mapRegionOf(island);
  return UNLOCKABLE_REGIONS.includes(region)
    ? canUnlockRegion(region, account, config)
    : hasCompletedChapter(account, config.progression.chapters[0]!.id);
}

/** The island whose rows run `dungeonId`, or null (Tower floors, tests). */
export function islandOfDungeon(dungeonId: string): string | null {
  for (const island of Object.keys(ISLANDS)) {
    if (firstRowOf(island, dungeonId) !== null) return island;
  }
  return null;
}

/** The first row of `island` that runs `dungeonId`, or null if none does. */
export function firstRowOf(island: string, dungeonId: string): number | null {
  for (let row = 1; row <= LAST_STAGE; row++) {
    if (dungeonIdForStage(island, row) === dungeonId) return row;
  }
  return null;
}

/** How far `account` has cleared `island` (0 / 0 when it never played it). */
export function clearsOf(account: Pick<Account, "stageClears">, island: string): { normal: number; hard: number } {
  const c = account.stageClears?.[island];
  return { normal: c?.normal ?? 0, hard: c?.hard ?? 0 };
}

/** Hard mode of `island` is open: its whole normal chain is cleared. */
export function hardUnlocked(account: Pick<Account, "stageClears">, island: string): boolean {
  return clearsOf(account, island).normal >= LAST_STAGE;
}

/**
 * Whether row `row` of `island` is open on `difficulty`. One expression per
 * difficulty, so deleting a branch of the rule turns a test red.
 */
export function isRowUnlocked(
  account: Pick<Account, "stageClears" | "playerLevel" | "dungeonWins" | "completedChapters" | "tutorialDone">,
  island: string,
  row: number,
  difficulty: Difficulty,
  config: GameConfig,
): boolean {
  if (!Number.isInteger(row) || row < 1 || row > LAST_STAGE) return false;
  // A coming-soon region is shut on every row and both difficulties, whatever
  // the account cleared there before (an old save's backfilled stageClears).
  if (isComingSoon(mapRegionOf(island), config)) return false;
  const c = clearsOf(account, island);
  if (difficulty === "hard") return row === 1 ? c.normal >= LAST_STAGE : c.hard >= row - 1;
  return row === 1 ? regionOpen(account, island, config) : c.normal >= row - 1;
}

/**
 * The stage a start request names, checked. `row` omitted means "the first row
 * that runs this dungeon" (quickplay - a path that only ever
 * replay content already won). Returns null for a dungeon no island runs (a
 * generated Tower floor), which gates itself.
 */
export function requireStageUnlocked(
  account: Pick<Account, "stageClears" | "playerLevel" | "dungeonWins" | "completedChapters" | "tutorialDone">,
  dungeonId: string,
  row: number | undefined,
  difficulty: Difficulty,
  config: GameConfig,
): { island: string; row: number; difficulty: Difficulty } | null {
  const island = islandOfDungeon(dungeonId);
  if (!island) return null;
  const at = row ?? firstRowOf(island, dungeonId)!;
  if (dungeonIdForStage(island, at) !== dungeonId) {
    throw new RunError("BAD_STAGE", `row ${at} of ${island} does not run ${dungeonId}`);
  }
  if (!isRowUnlocked(account, island, at, difficulty, config)) {
    const why = isComingSoon(mapRegionOf(island), config)
      ? "it is coming soon"
      : difficulty === "hard" && at === 1
      ? "clear the region on normal first"
      : at === 1 ? "the region is not open yet" : `clear ${locationName(island, at - 1)} first`;
    // Named as the region menu names it, never by the island's id (src/game/displayNames.ts).
    throw new RunError("DUNGEON_LOCKED", `${regionName(island)} - ${locationName(island, at)} (${difficulty}) is locked: ${why}`);
  }
  return { island, row: at, difficulty };
}

/**
 * Refuse a dungeon whose region is coming soon - for the paths that replay
 * mastered content without naming a row (quickplay): it
 * check only `dungeonWins`, and an old save can hold wins in a region that is
 * closed now. The row gate (`isRowUnlocked`) already refuses everything else.
 */
export function requireRegionNotComingSoon(dungeonId: string, config: GameConfig): void {
  const island = islandOfDungeon(dungeonId);
  const region = config.dungeons[dungeonId]?.region ?? (island ? mapRegionOf(island) : null);
  if (region && isComingSoon(region, config)) {
    throw new RunError("REGION_COMING_SOON", `${regionName(island ?? region)} is coming soon`);
  }
}

/** A WON run of `stage` raises the island's mark; never lowers it. */
export function recordStageClear(
  account: Account,
  stage: { island: string; row: number; difficulty: Difficulty },
): void {
  const clears = (account.stageClears ??= {});
  const c = (clears[stage.island] ??= { normal: 0, hard: 0 });
  c[stage.difficulty] = Math.max(c[stage.difficulty], stage.row);
}

/**
 * A save made before `stageClears` existed. Those players reached rows by
 * level, and taking a row back from them would be a loss nobody chose, so
 * every row up to the furthest one whose dungeon they have won counts as
 * cleared (a finished chapter clears its whole region). Generous on purpose:
 * it can only open rows, never close one. Runs once, from the repository's
 * load, and only on an account that has no record yet.
 */
export function backfillStageClears(
  account: Pick<Account, "stageClears" | "dungeonWins" | "completedChapters">,
  config: GameConfig,
): void {
  if (account.stageClears) return;
  const clears: StageClears = {};
  for (const island of Object.keys(ISLANDS)) {
    let normal = 0;
    for (let row = 1; row <= LAST_STAGE; row++) {
      const id = dungeonIdForStage(island, row);
      if (id && (account.dungeonWins[id] ?? 0) > 0) normal = row;
    }
    const chapter = config.progression.chapters.find((c) => c.regionId === mapRegionOf(island));
    if (chapter && account.completedChapters?.includes(chapter.id)) normal = LAST_STAGE;
    if (normal > 0) clears[island] = { normal, hard: 0 };
  }
  account.stageClears = clears;
}
