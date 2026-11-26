/**
 * The fight a region-menu ROW plays (DungeonDef.rows).
 *
 * Nelychbo's rows 1 and 2 both play `nelychbo-1`, and only row 1 - "1-1", the
 * tutorial's stage - fights differently: four enemies at a quarter of the HP
 * (the designer, 2026-10-03; half until 2026-10-19). Giving that row a dungeon id of its own would split
 * everything keyed on the id (quests, wins, autofarm, the price bands), so
 * the row keeps the dungeon and swaps only its enemies. Everything else about
 * the run - id, energy, loot, XP - is the dungeon's.
 */
import type { DungeonDef } from "./types";

export function dungeonForRow(dungeon: DungeonDef, row: number | undefined): DungeonDef {
  const fight = row === undefined ? undefined : dungeon.rows?.[row];
  if (!fight) return dungeon;
  const { rows: _rows, stages: _stages, ...rest } = dungeon;
  // A row without enemies of its own keeps the dungeon's waves and changes
  // only what else it sets - nelychbo-2's rows 3-7 set only their scenes'
  // levels (sceneLevels).
  const stages = fight.enemies ? fight.stages : dungeon.stages;
  return {
    ...rest,
    enemies: fight.enemies ?? dungeon.enemies,
    ...(stages?.length ? { stages } : {}),
    ...(fight.hpScale !== undefined ? { hpScale: fight.hpScale } : {}),
    ...(fight.spdScale !== undefined ? { spdScale: fight.spdScale } : {}),
    ...(fight.atkScale !== undefined ? { atkScale: fight.atkScale } : {}),
    ...(fight.defScale !== undefined ? { defScale: fight.defScale } : {}),
    ...(fight.locationLevel !== undefined ? { locationLevel: fight.locationLevel } : {}),
    ...(fight.dropsAtLocationLevel ? { dropsAtLocationLevel: true } : {}),
    ...(fight.noGearDrop ? { noGearDrop: true } : {}),
    ...(fight.alliesFirst ? { alliesFirst: true } : {}),
    ...(fight.sceneLevels ? { sceneLevels: fight.sceneLevels } : {}),
    ...(fight.sceneLevel !== undefined ? { sceneLevel: fight.sceneLevel } : {}),
  };
}
