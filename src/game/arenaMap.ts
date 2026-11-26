/**
 * Which map an Arena match is fought on (2026-10-17).
 *
 * The Arena stands on the published Nelychbo scenes (Sprite Lab's "Make
 * live", OfficialSceneStore): every distinct map of the region, one scene key
 * per picture. The SERVER picks it, from the match's own seed, so both players
 * of a live match see the same map and nothing about it comes from a client;
 * the map either player saw in their previous Arena match is left out, so the
 * maps rotate (`Account.lastArenaMap`).
 *
 * A map is cosmetic: the pick never reaches the engine, and a pool that is
 * empty (no scene published, a test server) gives `null` - the Arena's default
 * formation over the backdrop pool, exactly as before.
 *
 * The client lays the opponent's heroes on the scene's ENEMY spots at the
 * location's hero scale (officialScene.ts `arenaFormation`); a scene authored
 * for fewer than four monsters gets its 4th spot there too. This module only
 * chooses the key.
 */
import { Rng } from "../engine/rng";
import { seedFor } from "./seed";

/** What the pick reads from OfficialSceneStore. */
export interface ArenaSceneReader {
  all(): Record<string, unknown>;
}

/** The region whose maps the Arena uses (the designer, 2026-10-17: all of Nelychbo's). */
export const ARENA_REGION = "nelychbo";

type SceneShape = { bg?: unknown; heroes?: unknown; enemies?: unknown };

/** A stored scene's body: a scene, or the `{ scene }` wrapper an older publish wrote. */
function sceneOf(v: unknown): SceneShape | null {
  if (!v || typeof v !== "object") return null;
  const inner = (v as { scene?: unknown }).scene;
  return (inner && typeof inner === "object" ? inner : v) as SceneShape;
}

const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);

/** `nelychbo-3-2` -> [3, 2]; null for any other key. */
function partsOf(key: string): [number, number] | null {
  const m = new RegExp(`^${ARENA_REGION}-(\\d+)-(\\d+)$`).exec(key);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/**
 * The Arena's maps: one scene key per distinct picture among the region's
 * published scenes, in location order. Of the scenes that share a picture the
 * first with four enemy spots wins, else the first - the spots the client
 * fills with the opponent's four heroes. A scene with no hero spots or no
 * enemy spots cannot field a match and is left out.
 */
export function arenaMapPool(scenes: ArenaSceneReader): string[] {
  const all = scenes.all();
  const keys = Object.keys(all)
    .map((k) => ({ k, p: partsOf(k) }))
    .filter((e): e is { k: string; p: [number, number] } => e.p !== null)
    .sort((x, y) => x.p[0] - y.p[0] || x.p[1] - y.p[1])
    .map((e) => e.k);
  const byBg = new Map<string, string>();
  for (const k of keys) {
    const s = sceneOf(all[k]);
    if (!s || typeof s.bg !== "string" || !s.bg || count(s.heroes) === 0 || count(s.enemies) === 0) continue;
    const held = byBg.get(s.bg);
    if (held === undefined || (count(sceneOf(all[held])?.enemies) < 4 && count(s.enemies) >= 4)) byBg.set(s.bg, k);
  }
  return [...byBg.values()];
}

/**
 * The map of a match whose seed is `matchSeed`: a seeded draw from `pool`
 * without the maps in `exclude` (each player's previous Arena map). When the
 * exclusions would leave nothing, the whole pool is drawn from. Null for an
 * empty pool. Deterministic: the same seed, pool and exclusions always give
 * the same map.
 */
export function pickArenaMap(
  salt: string,
  matchSeed: string,
  pool: readonly string[],
  exclude: ReadonlyArray<string | undefined>,
): string | null {
  if (pool.length === 0) return null;
  const left = pool.filter((k) => !exclude.includes(k));
  const from = left.length > 0 ? left : pool;
  return from[new Rng(seedFor(salt, "arena-map", matchSeed)).int(from.length)]!;
}
