/**
 * The dungeon and quest ids before the rename of 2026-10-03, and how a saved
 * account is carried over to the new ones.
 *
 * The designer's call: a
 * dungeon id is `<region>-<n>`, because `forest-1` sat in region `nelychbo`
 * and `cave-2` in `hellvorge`. Ids are persisted - `Account.dungeonWins` is
 * keyed by them, and the three quest maps are keyed by quest ids that named
 * the dungeon - and they gate real things: the quick play unlock
 * (`quickPlay.unlockWins` per dungeon) and every quest's progress and claim. A
 * rename without this file silently resets every existing player.
 *
 * Three places use it, and nothing else may need to know an old id:
 *  - AccountRepository.hydrate moves each loaded account onto the new ids
 *    (migrateAccountIds), once, idempotently;
 *  - the server's routes read a dungeon id from a request through
 *    currentDungeonId, so a client from before the deploy
 *    still starts the right dungeon;
 *  - the web client copies its own `hc_best:<id>` best times once.
 *
 * Seeds: no dungeon id enters any RNG seed (runs are seeded from the account
 * and its run counter, seed.ts), so the rename changes no outcome.
 */
import type { Account } from "./types";

/** Old dungeon id -> new. */
export const LEGACY_DUNGEON_IDS: Readonly<Record<string, string>> = {
  "forest-1": "nelychbo-1",
  "forest-1b": "nelychbo-2",
  "forest-2": "windhaven-1",
  "cave-1": "verdanthia-1",
  "cave-2": "hellvorge-1",
};

/** Old quest id -> new (the quests that named a dungeon in their id). */
export const LEGACY_QUEST_IDS: Readonly<Record<string, string>> = {
  "daily-clear-forest1-5": "daily-clear-nelychbo1-5",
  "weekly-clear-forest1-25": "weekly-clear-nelychbo1-25",
  "monthly-clear-forest1-100": "monthly-clear-nelychbo1-100",
};

/** The id a request's dungeon id means today: an old id is translated, any
 *  other id is returned as it is (an unknown one still fails where it did). */
export function currentDungeonId(id: string): string {
  return LEGACY_DUNGEON_IDS[id] ?? id;
}

type ProgressEntry = { progress: number; claimed: boolean };

function moveQuestEntries(map: Record<string, ProgressEntry> | undefined): boolean {
  if (!map) return false;
  let moved = false;
  for (const [oldId, newId] of Object.entries(LEGACY_QUEST_IDS)) {
    const old = map[oldId];
    if (!old) continue;
    const cur = map[newId];
    // Both can only exist if the new id was ever written before this ran -
    // then neither loses: the further progress, and claimed if either was.
    map[newId] = cur
      ? { progress: Math.max(cur.progress, old.progress), claimed: cur.claimed || old.claimed }
      : old;
    delete map[oldId];
    moved = true;
  }
  return moved;
}

/**
 * Move a saved account onto the new ids: its dungeon wins and its quest
 * progress and claims. Idempotent - a second run finds nothing old and changes
 * nothing. Returns whether anything moved.
 */
export function migrateAccountIds(account: Account): boolean {
  let moved = false;
  const wins = account.dungeonWins;
  if (wins) {
    for (const [oldId, newId] of Object.entries(LEGACY_DUNGEON_IDS)) {
      const n = wins[oldId];
      if (n === undefined) continue;
      // Summed, not overwritten: wins are a count, and a count under both ids
      // is two parts of one total.
      wins[newId] = (wins[newId] ?? 0) + n;
      delete wins[oldId];
      moved = true;
    }
  }
  if (moveQuestEntries(account.dailyQuests)) moved = true;
  if (moveQuestEntries(account.weeklyQuests)) moved = true;
  if (moveQuestEntries(account.monthlyQuests)) moved = true;
  return moved;
}
