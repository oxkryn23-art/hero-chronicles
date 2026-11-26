/**
 * The player's best times are kept in this browser under `hc_best:<dungeon
 * id>` (Battle.svelte). The dungeon ids were renamed on 2026-10-03
 * (src/game/legacyDungeonIds.ts), so a best time saved before then sits under
 * the old id. Moved once, at start: the new key keeps the faster of the two
 * if both exist, and the old key goes. A storage that throws (a private
 * window) is left as it is - a best time is a nicety, never a reason to fail.
 */
import { LEGACY_DUNGEON_IDS } from "../../../src/game/legacyDungeonIds";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function migrateBestTimes(storage: Storage): void {
  try {
    for (const [oldId, newId] of Object.entries(LEGACY_DUNGEON_IDS)) {
      const old = storage.getItem(`hc_best:${oldId}`);
      if (old === null) continue;
      const cur = Number(storage.getItem(`hc_best:${newId}`) ?? NaN);
      const prev = Number(old);
      const best = Number.isFinite(cur) && Number.isFinite(prev) ? Math.min(cur, prev) : Number.isFinite(prev) ? prev : cur;
      if (Number.isFinite(best)) storage.setItem(`hc_best:${newId}`, String(best));
      storage.removeItem(`hc_best:${oldId}`);
    }
  } catch {
    /* no storage - nothing to move */
  }
}
