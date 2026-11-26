import type { DungeonDef } from "./types";

/**
 * Bare monster ids appearing in `stages` (wave 2..N) but NOT in `enemies`
 * (wave 1) — i.e. "what this dungeon will ALSO need that isn't already being
 * fetched for wave 1". Display-only prefetch hint for the client's sprite
 * warm-up (BattleSpriteScene.js's warmChars(), 2026-08-29 warmUp fix): no
 * level/stats/skills, since pre-loading a texture doesn't care about any of
 * that — this is deliberately the SMALLEST shape that does the one job. A
 * client that ignores this field loses nothing (the pre-fix behavior);
 * never read by anything that resolves combat.
 *
 * A small, standalone module (not inlined in `src/server/index.ts`, which
 * calls this from its `/api/dungeons` route) specifically so it can be unit-
 * tested without importing that file — `index.ts` starts a real HTTP
 * listener as a MODULE-LOAD side effect, which a test importing it directly
 * would trip over (a port conflict with any already-running server, or an
 * unwanted listener left dangling in CI).
 */
export function laterWaveHeroIds(d: Pick<DungeonDef, "enemies" | "stages">): string[] {
  return [
    ...new Set(
      (d.stages ?? []).flat().map((e) => e.heroId)
        .filter((id) => !d.enemies.some((e2) => e2.heroId === id)),
    ),
  ];
}
