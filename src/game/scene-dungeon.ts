import { DUNGEON_REGION, REGION_PARTS, battleAcceptsEnemy } from "./sceneRoster";
import type { DungeonDef, DungeonEnemy, GameConfig } from "./types";

/**
 * Server-side "does a published Sprite Lab scene change what this dungeon
 * fields" resolver. Combat resolves server-side — a scene supplies WHICH
 * monster and HOW MANY, per wave, and only when it actually covers that wave;
 * a level only as described below.
 *
 * Trust boundary: `location` is an opaque integer selecting AMONG this
 * dungeon's OWN already-published scenes. `region` is derived from
 * `baseDungeon.id` here (DUNGEON_REGION), never taken from the caller, so a
 * bogus/out-of-range/mismatched location can only ever miss (→ fall back to
 * config for that wave) — it can never pull in another dungeon's content.
 * Every `fig.id` is re-validated against `config.heroes` before use; an
 * unknown id drops just that one slot, never the whole wave/battle.
 *
 * LEVEL (2026-10-28, "units in a scene get a level of their own; the server is
 * the source of truth, the scene and the config"), first that applies:
 *   1. the figure's own `level`, when it is an integer 1..heroLevel.maxLevel -
 *      a scene is published only through DEV_TOOLS and travels in the release
 *      (content/officialScenes.json), so it is the developer's, and anything
 *      else (a string, 0, 999) is ignored, never clamped;
 *   2. the config's `sceneLevels[wave][heroId]` (DungeonDef.sceneLevels);
 *   3. the config's one level for the whole scene (DungeonDef.sceneLevel -
 *      Nelychbo's rows 2-8, 2026-10-29);
 *   4. the slot rule: config's own per-slot level (matching index, else that
 *      wave's slot 0, else the level of the dungeon's first enemy in any wave,
 *      else 1 - it was the dungeon's `unlockLevel` until dungeons stopped
 *      having one, 2026-10-11).
 * Until then it was always 3, so nelychbo-8-3's two bone golems stood at the
 * lone lich's 22.
 *
 * Fallback is PER WAVE, not all-or-nothing: a scene may cover only some of a
 * dungeon's parts (today: only part 1 of nelychbo/nelychbo-1's 3) — an
 * uncovered (or scene-covered-but-empty-of-valid-monsters) wave falls back
 * to that SAME wave's own config-authored roster, independently of every
 * other wave. This mirrors the existing per-stage bg/camera fallback in
 * officialScene.ts ("when nothing is published for a stage, the battle falls
 * back to its own arena").
 *
 * The BOSS comes from the config too (DungeonEnemy.boss), never from the
 * scene, which has no such field: a scene's figure is the boss when the
 * config's SAME wave marks that hero as its boss - nelychbo-8-3's lich, beside
 * two bone golems that are not. One figure per mark, the first by slot. A
 * scene wave without the config's boss hero has no boss at all (Nelychbo 3-7
 * end on death knights and witches, no lich), and nobody becomes one for
 * standing in the last wave.
 */

// DUNGEON_REGION, REGION_PARTS and the "will the battle take this figure"
// test all live in sceneRoster.ts now. Not for tidiness: Sprite Lab warns the
// developer at publish time about exactly the figures this function is about to
// drop, and a second copy of the rule would go quietly out of step — the lab
// would promise a fight that never happens.

interface SceneFigureLike {
  id: unknown;
  slot: unknown;
  level?: unknown;
}
interface OfficialSceneLike {
  enemies?: SceneFigureLike[];
}
/** Minimal read surface this function needs — matches OfficialSceneStore.get. */
export interface SceneReader {
  get(key: string): unknown;
}

type EnemyEntry = DungeonEnemy;

function isValidFigure(f: SceneFigureLike): f is { id: string; slot: number } {
  return typeof f.id === "string" && typeof f.slot === "number" && Number.isInteger(f.slot) && f.slot >= 0;
}

function wavesOf(dungeon: DungeonDef): EnemyEntry[][] {
  return [dungeon.enemies, ...(dungeon.stages ?? [])];
}

function levelForSlot(configWave: EnemyEntry[], slot: number, dungeon: DungeonDef): number {
  return configWave[slot]?.level ?? configWave[0]?.level ?? wavesOf(dungeon).flat()[0]?.level ?? 1;
}

const validLevel = (v: unknown, config: GameConfig): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= config.heroLevel.maxLevel;

/** A scene figure's level: its own, else the config's sceneLevels, else sceneLevel, else the slot rule (header). */
function levelFor(fig: { id: string; slot: number; level?: unknown }, part: number, configWave: EnemyEntry[], dungeon: DungeonDef, config: GameConfig): number {
  if (validLevel(fig.level, config)) return fig.level;
  const fromConfig = dungeon.sceneLevels?.[part]?.[fig.id];
  if (validLevel(fromConfig, config)) return fromConfig;
  if (validLevel(dungeon.sceneLevel, config)) return dungeon.sceneLevel;
  return levelForSlot(configWave, fig.slot, dungeon);
}

/**
 * Build a scene-aware DungeonDef for `baseDungeon` at `location`, or `null`
 * when nothing differs from config (no location given, this dungeon has no
 * mapped region, or every wave fell back) — callers should use the plain
 * config dungeon unchanged in that case.
 */
export function sceneDungeon(
  baseDungeon: DungeonDef,
  location: number | undefined,
  config: GameConfig,
  scenes: SceneReader,
): DungeonDef | null {
  if (location === undefined || !Number.isInteger(location) || location < 1) return null;
  const region = DUNGEON_REGION[baseDungeon.id];
  if (!region) return null;
  const parts = REGION_PARTS[region] ?? 0;
  if (parts < 1) return null;

  const configWaves = wavesOf(baseDungeon);
  const waves: EnemyEntry[][] = [];
  let anyFromScene = false;

  for (let part = 1; part <= parts; part++) {
    const configWave = configWaves[part - 1] ?? [];
    const raw = scenes.get(`${region}-${location}-${part}`) as OfficialSceneLike | undefined;
    const figures = raw?.enemies?.filter(isValidFigure) ?? [];

    // build the wave from the scene, dropping any unknown heroId
    const sceneWave: EnemyEntry[] = [];
    if (figures.length > 0) {
      const ordered = [...figures].sort((a, b) => a.slot - b.slot);
      // the config wave's boss marks still to be claimed, by hero
      const bossIds = configWave.filter((e) => e.boss).map((e) => e.heroId);
      for (const fig of ordered) {
        // the shared rule — the same call Sprite Lab makes to warn about this
        if (!battleAcceptsEnemy(fig.id, config)) continue; // unknown id — skip this slot, never crash
        const mark = bossIds.indexOf(fig.id);
        if (mark >= 0) bossIds.splice(mark, 1);
        sceneWave.push({
          heroId: fig.id,
          level: levelFor(fig, part, configWave, baseDungeon, config),
          ...(mark >= 0 ? { boss: true } : {}),
        });
      }
    }

    if (sceneWave.length > 0) {
      waves.push(sceneWave);
      anyFromScene = true;
    } else if (configWave.length > 0) {
      // nothing usable published for this wave — fall back to config's own
      waves.push(configWave);
    }
    // else: neither scene nor config has anything for this wave — skip it
    // entirely (a truly empty wave is meaningless to the engine).
  }

  if (!anyFromScene || waves.length === 0) return null;
  const [enemies, ...stages] = waves;
  // destructure baseDungeon's OWN stages out first — otherwise a case where
  // the newly-built `stages` is empty would leak the base dungeon's original
  // (unrelated) stages back through the object spread below.
  const { stages: _baseStages, ...baseRest } = baseDungeon;
  return { ...baseRest, enemies: enemies ?? [], ...(stages.length > 0 ? { stages } : {}) };
}
