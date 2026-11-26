/**
 * WHAT THE BATTLE WILL ACTUALLY TAKE FROM A PUBLISHED SCENE.
 *
 * One rule, in one place, because it has two readers that must never drift:
 * `scene-dungeon.ts` applies it server-side when a battle starts, and Sprite
 * Lab's "Make live" applies it to WARN the developer, at publish time, about
 * the figures the battle is going to ignore. A second copy of the rule would
 * be a lie the moment either side changed — and the failure it produces is
 * the quiet kind: a scene that publishes cleanly and fields something else.
 *
 * The whole reason this exists: every way a figure gets dropped is silent.
 * An id the config does not know is skipped, a wave with nothing usable falls
 * back to the dungeon's own roster, and a region no dungeon routes to is
 * simply never looked up. Nothing is logged, and nothing comes back to the
 * client. So the lab has to say it up front.
 */
import { dungeonIdForStage, islandOfSceneRegion } from "./regionStages";
import type { DungeonDef, GameConfig } from "./types";

/**
 * Which region a dungeon's scene keys (`<region>-<location>-<part>`) live
 * under. Add a line here when a second region gets Sprite Lab content — never
 * let a caller supply this, or a client could point `location` at an
 * unrelated region's scenes.
 */
export const DUNGEON_REGION: Record<string, string> = {
  // Nelychbo's eight region-menu rows do not all run one dungeon: rows 1-2 run
  // nelychbo-1, 3-7 nelychbo-2 and 8 nelychbo-boss (regionStages.ts). Only
  // nelychbo-1 was listed here, so a scene authored for locations 3-8 published,
  // verified, and was then never looked up — the exact silent miss this table
  // is supposed to make impossible.
  "nelychbo-1": "nelychbo",
  "nelychbo-2": "nelychbo",
  "nelychbo-boss": "nelychbo",
};

/**
 * How many parts (waves) a region's scenes are authored in — matches Sprite
 * Lab's own per-region `parts` constant (SpriteLab.svelte's DUNGEONS array).
 */
export const REGION_PARTS: Record<string, number> = {
  nelychbo: 3,
};

/**
 * Does a published figure survive into the fight?
 *
 * `config.heroes` holds heroes and monsters in one map, so this deliberately
 * says yes to a HERO placed in an enemy slot: the lab offers them there
 * ("Flena (se start)"), and a hero fighting as an enemy is a legitimate thing
 * to author. It is worth SAYING, which `sceneRosterWarnings` does — it is just
 * not worth forbidding.
 */
export function battleAcceptsEnemy(id: string, config: GameConfig): boolean {
  return Boolean(config.heroes[id]);
}

/** Does any dungeon route battles to this region's scenes at all? */
export function regionIsFought(region: string): boolean {
  return Object.values(DUNGEON_REGION).includes(region);
}

/** The dungeon ids whose battles read a given region's scenes. */
export function dungeonsForRegion(region: string): string[] {
  return Object.keys(DUNGEON_REGION).filter((d) => DUNGEON_REGION[d] === region);
}

export type SceneRosterFigure = { id: string; slot: number };

/** How many waves a dungeon actually has — its own roster plus its stages. */
export function waveCountOf(dungeon: DungeonDef): number {
  return 1 + (dungeon.stages?.length ?? 0);
}

/** `<region>-<location>-<part>` → its three pieces, or null if it is not one. */
export function parseSceneKey(sceneKey: string): { region: string; location: number; part: number } | null {
  const m = /^(.+)-(\d+)-(\d+)$/.exec(sceneKey);
  if (!m) return null;
  return { region: m[1]!, location: Number(m[2]), part: Number(m[3]) };
}

/**
 * Will a battle STARTED FROM THIS LOCATION read this scene?
 *
 * The region table above answers per DUNGEON, and a region's stage rows do not
 * all run the same one — which is how locations 3-8 of Nelychbo published
 * cleanly for months and were never looked up. This answers per LOCATION, off
 * the same table the region menu itself uses (regionStages.ts).
 */
function locationWarnings(sceneKey: string, config: GameConfig): string[] {
  const parsed = parseSceneKey(sceneKey);
  if (!parsed) return [];
  const { region, location, part } = parsed;
  const island = islandOfSceneRegion(region);
  if (!island) return []; // the region-level warning already covers this
  const dungeonId = dungeonIdForStage(island, location);
  if (!dungeonId) {
    return [`Published, but no battle reads it: location ${location} runs no dungeon at all.`];
  }
  if (!DUNGEON_REGION[dungeonId]) {
    return [
      `Published, but no battle reads it: location ${location} routes to "${dungeonId}", ` +
        `which reads no scene. Add it to DUNGEON_REGION (sceneRoster.ts) to change that.`,
    ];
  }
  // It IS read — but a part beyond the dungeon's own waves does not replace a
  // wave, it appends one, and that wave has no config levels to inherit.
  const dungeon = config.dungeons[dungeonId];
  const waves = dungeon ? waveCountOf(dungeon) : 0;
  if (dungeon && part > waves) {
    return [
      `Part ${part} is past "${dungeonId}"'s own ${waves} wave${waves === 1 ? "" : "s"} — ` +
        `this ADDS a wave rather than replacing one, and its enemies fight at level ` +
        `${dungeon.enemies[0]?.level ?? 1} (a new wave has no config level to take).`,
    ];
  }
  return [];
}

/**
 * Everything the developer should be told about a scene they just published,
 * in the order it matters. An empty list means the battle takes the scene as
 * authored.
 *
 * `heroSlotIds` is the lab's own hero-slot list, so "this id is a hero" can be
 * said without this module knowing anything about the lab's catalog. Omit it
 * and the hero note is skipped rather than guessed at.
 */
export function sceneRosterWarnings(
  sceneKey: string,
  enemies: SceneRosterFigure[],
  config: GameConfig,
  heroSlotIds: readonly string[] = [],
): string[] {
  const out: string[] = [];
  // parseSceneKey, not a split on the first "-": nothing stops a region name
  // from carrying one, and getting the region wrong here would warn about a
  // scene that is perfectly fine.
  const region = parseSceneKey(sceneKey)?.region ?? "";

  // Per LOCATION first, because it is strictly more useful: it can name the
  // dungeon that row runs. The region-wide line below is the fallback for a
  // key whose region is not a region at all, where there is no row to look up.
  const perLocation = locationWarnings(sceneKey, config);
  if (perLocation.length > 0) {
    out.push(...perLocation);
  } else if (region && !regionIsFought(region)) {
    out.push(
      `Published, but no battle reads it: no dungeon routes to region "${region}". ` +
        `Today only ${Object.entries(DUNGEON_REGION).map(([d, r]) => `${d} → ${r}`).join(", ")}.`,
    );
  }

  const dropped = enemies.filter((f) => !battleAcceptsEnemy(f.id, config));
  for (const f of dropped) {
    out.push(`Enemy slot ${f.slot + 1}: "${f.id}" is not a character the game knows — the battle will drop it.`);
  }
  if (dropped.length > 0 && dropped.length === enemies.length) {
    out.push(`No usable enemy left in this scene — the battle will field the dungeon's own roster instead.`);
  }

  const heroes = enemies.filter((f) => battleAcceptsEnemy(f.id, config) && heroSlotIds.includes(f.id));
  if (heroes.length > 0) {
    out.push(
      `${heroes.length === 1 ? "A hero is" : `${heroes.length} heroes are`} standing in an enemy slot ` +
        `(${heroes.map((f) => `slot ${f.slot + 1}: ${f.id}`).join(", ")}) — they will fight as enemies. ` +
        `That is allowed; say so only in case it was not meant.`,
    );
  }

  return out;
}
