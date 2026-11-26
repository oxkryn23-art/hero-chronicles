/**
 * WHAT A REAL BATTLE FIELDS AT A SPRITE LAB SCENE (2026-10-09).
 *
 * Sprite Lab's scene picker is keyed `<region>-<location>-<part>`, and the
 * battle started at that location reads the same key (scene-dungeon.ts). But
 * the lab offered every location the same three parts, at level 5, with
 * whatever figures the developer last placed - none of which is what a fight
 * there fields. This answers it the way the server does, through the same
 * code Try Spells uses (trySpells.ts fightAt / wavesOf - the row's own fight,
 * then the published scenes over it, wave by wave): how many waves the
 * location has, each wave's monsters at their real level, the fallen of the
 * waves before it (the engine keeps them in the battle, dead), and who in the
 * wave raises (a skill with `revivePct` - the lich's Raise the Fallen, which
 * since ENGINE_VERSION 15 stands up only his own wave's fallen: the earlier
 * waves' stay down).
 */
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { islandOfSceneRegion } from "../../../src/game/regionStages";
import type { SceneReader } from "../../../src/game/scene-dungeon";
import { buildEnemyTeam } from "../../../src/game/heroes";
import { fightAt, wavesOf } from "./trySpells";

export interface RealFighter { heroId: string; name: string; level: number }
export interface RealWave {
  /** The location's fight has this part as a wave. False: the battle there never reaches it. */
  exists: boolean;
  /** How many waves the location's fight has. */
  waveCount: number;
  boss: boolean;
  enemies: RealFighter[];
  /** The earlier waves' monsters, lying dead when this wave starts. */
  fallen: RealFighter[];
  /** The monsters of this wave whose spell raises the fallen, and the share of HP they come back with. */
  raisers: { name: string; skill: string; revivePct: number }[];
}

const fighter = (e: { heroId: string; level: number }): RealFighter =>
  ({ heroId: e.heroId, name: DEFAULT_CONFIG.heroes[e.heroId]?.name ?? e.heroId, level: e.level });

/** What the battle fields at `<region>-<location>-<part>` (part 1-based), with the published scenes `scenes`. */
export function realWaveAt(region: string, location: number, part: number, scenes: SceneReader): RealWave {
  const island = islandOfSceneRegion(region) ?? region;
  const waves = wavesOf(fightAt(island, location, scenes));
  const w = waves[part - 1];
  if (!w) return { exists: false, waveCount: waves.length, boss: false, enemies: [], fallen: [], raisers: [] };
  // the spells the wave's monsters have at their level, as the battle builds them (a spell unlocks by level)
  const raisers = buildEnemyTeam(w.enemies, DEFAULT_CONFIG).flatMap((e) =>
    e.skills.filter((s) => (s.revivePct ?? 0) > 0).map((s) => ({ name: e.name, skill: s.name, revivePct: s.revivePct! })));
  return {
    exists: true,
    waveCount: waves.length,
    boss: w.boss,
    enemies: w.enemies.map(fighter),
    fallen: waves.slice(0, part - 1).flatMap((x) => x.enemies.map(fighter)),
    raisers,
  };
}
