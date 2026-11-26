/**
 * What every location of every region SHOULD field, wave by wave - read for
 * tools/dungeon_walk/walk.cjs, which compares it with what a real fight shows.
 *
 *   npx tsx tools/dungeon_walk/expected.ts SCENES.json > expected.json
 *
 * Deliberately NOT the server's own resolver (`sceneDungeon`): a walk that
 * compared the fight with the function that built it would agree with any
 * mistake in it. A wave is the published scene's enemies in slot order when
 * the scene names any monster the game knows, else the config's own wave for
 * that row (`rows` first, then the dungeon's); its map is the scene's `bg`, or
 * null where no scene is published (the battle then picks one of its own).
 */
import { readFileSync } from "node:fs";
import { DEFAULT_CONFIG as config } from "../../src/game/config";
import { ISLANDS, LAST_STAGE, dungeonIdForStage, isChapterBossDungeon, sceneRegionOf } from "../../src/game/regionStages";
import { DUNGEON_REGION, REGION_PARTS } from "../../src/game/sceneRoster";

type Scene = { bg?: string; enemies?: { id: unknown; slot: unknown }[] };
const scenesFile = process.argv[2];
const scenes: Record<string, Scene> = scenesFile ? JSON.parse(readFileSync(scenesFile, "utf8")) : {};

const out = [];
for (const island of Object.keys(ISLANDS)) {
  for (let row = 1; row <= LAST_STAGE; row++) {
    const dungeonId = dungeonIdForStage(island, row);
    if (!dungeonId) continue;
    const d = config.dungeons[dungeonId]!;
    const fight = d.rows?.[row];
    // a row's own fight has only the waves it names: none after the first unless it lists `stages`;
    // a row that names no enemies keeps the dungeon's waves and changes only its other settings
    const configWaves = (fight?.enemies ? [fight.enemies, ...(fight.stages ?? [])] : [d.enemies, ...(d.stages ?? [])])
      .map((w) => w.map((e) => e.heroId));
    const sceneRegion = sceneRegionOf(island);
    // the server reads scenes only for a dungeon it maps to a region, and only that region's parts
    const scened = DUNGEON_REGION[dungeonId] === sceneRegion;
    const parts = scened ? (REGION_PARTS[sceneRegion] ?? 0) : 0;
    const waves = [];
    for (let i = 0; i < Math.max(configWaves.length, parts); i++) {
      const scene = i < parts ? scenes[`${sceneRegion}-${row}-${i + 1}`] : undefined;
      const fromScene = (scene?.enemies ?? [])
        .filter((f) => typeof f.id === "string" && Number.isInteger(f.slot) && (f.slot as number) >= 0)
        .sort((a, b) => (a.slot as number) - (b.slot as number))
        .map((f) => f.id as string)
        .filter((id) => !!config.heroes[id]);
      const enemies = fromScene.length ? fromScene : (configWaves[i] ?? []);
      if (!enemies.length) continue;
      // a fight's units carry their template's name, not its id
      const names = enemies.map((id) => config.heroes[id]!.name);
      waves.push({ source: fromScene.length ? "scene" : "config", enemies, names, bg: scene?.bg ?? null });
    }
    out.push({ island, sceneRegion, row, dungeonId, chapterBoss: isChapterBossDungeon(dungeonId), waves });
  }
}
process.stdout.write(JSON.stringify(out, null, 1));
