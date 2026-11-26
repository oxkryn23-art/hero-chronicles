/**
 * WHICH DUNGEON A REGION-MENU STAGE ROW ACTUALLY RUNS.
 *
 * Moved out of Adventure.svelte unchanged, because it stopped being only the
 * region menu's business: Sprite Lab publishes a scene under
 * `<region>-<location>-<part>` and has to be able to say whether a battle
 * started from that location will read it. It can only answer that by knowing
 * which dungeon the row runs — the same table the menu itself uses. Two copies
 * of it would let the tool promise a fight that never happens, the same way a
 * second copy of `battleAcceptsEnemy` would (see sceneRoster.ts).
 *
 * The server does not consult this today: a client sends `dungeonId` and
 * `location` together and `sceneDungeon` derives the region from the dungeon,
 * so the pairing is never re-checked against this table. That is safe — a
 * mismatched pair can only reach that dungeon's OWN scenes — but it does mean
 * this file is, for now, shared between the menu and the lab rather than
 * between client and server.
 */

import type { ChapterDef } from "./types";

/** The region menu's last stage row — Lord's Grave, the chapter boss. */
export const LAST_STAGE = 8;

export type IslandDungeons = {
  dungeon?: string;
  lateDungeon?: string;
  lateFrom?: number;
  bossDungeon?: string;
};

/**
 * `dungeon` is the region's DEFAULT (region-menu stages 1-2). `lateDungeon`,
 * when present, takes over from `lateFrom` onward — that is how a region's
 * later stages get their own, harder content. `bossDungeon` is the LAST stage
 * alone: for Nelychbo that is Lord's Grave, the fight that finishes the
 * chapter (config.progression.chapters — the server records the win, and the
 * level cap and the next region hang off it). So: stages 1-2 tutorial, 3-7 the
 * harder dungeon, 8 the chapter boss.
 *
 * The 8 stage rows all ran the SAME dungeon before any of this; that is why
 * the region menu could not express difficulty at all.
 */
export const ISLANDS: Record<string, IslandDungeons> = {
  frosthold: {},
  dragonscar: {},
  verdanthia: { dungeon: "verdanthia-1" },
  aurelium: {}, // Tower
  sunderash: {},
  arena: {}, // Arena
  mirehollow: {},
  windhaven: { dungeon: "windhaven-1" },
  nightfallen: { dungeon: "nelychbo-1", lateDungeon: "nelychbo-2", lateFrom: 3, bossDungeon: "nelychbo-boss" },
  hellvorge: { dungeon: "hellvorge-1" },
};

/**
 * An island's INTERNAL key is not the key its scenes are published under:
 * Nelychbo's island is `nightfallen` (its regions_paint.png palette name) and
 * its scenes are `nelychbo-*`. Everything else uses one name for both.
 */
export const SCENE_REGION_BY_ISLAND: Record<string, string> = { nightfallen: "nelychbo" };

/** The scene-key region an island publishes under. */
export function sceneRegionOf(islandKey: string): string {
  return SCENE_REGION_BY_ISLAND[islandKey] ?? islandKey;
}

/** The island a scene-key region belongs to, or null if none does. */
export function islandOfSceneRegion(region: string): string | null {
  for (const [island, r] of Object.entries(SCENE_REGION_BY_ISLAND)) if (r === region) return island;
  return region in ISLANDS ? region : null;
}

/**
 * The dungeon ids a stage row would run, best first.
 *
 * A LIST rather than one id because the region menu falls back when the
 * server's dungeon list is missing one — never leave a row dead. The caller
 * picks the first it actually has; `dungeonIdForStage` below is the plain
 * "what is this row meant to run" answer for callers with no such list.
 */
export function stageDungeonCandidates(islandKey: string, stageNo: number): string[] {
  const isle = ISLANDS[islandKey];
  if (!isle) return [];
  const out: string[] = [];
  if (isle.bossDungeon && stageNo === LAST_STAGE) {
    out.push(isle.bossDungeon);
    if (isle.lateDungeon) out.push(isle.lateDungeon);
    if (isle.dungeon) out.push(isle.dungeon);
    return out;
  }
  if (isle.lateDungeon && isle.lateFrom && stageNo >= isle.lateFrom) {
    out.push(isle.lateDungeon);
    if (isle.dungeon) out.push(isle.dungeon);
    return out;
  }
  if (isle.dungeon) out.push(isle.dungeon);
  return out;
}

/**
 * Is this dungeon a chapter's boss fight (Nelychbo's Lord's Grave,
 * `nelychbo-boss`)? The battle shows its boss bar on such a fight's last
 * wave only (2026-10-06): every OTHER last wave - 1-1's only wave, nelychbo-1's
 * third - showed a "boss" too, picked as the enemy with the most HP. The
 * server's own list is `config.progression.chapters`' `bossDungeonId`;
 * tests/regionStages.test.ts holds the two to the same dungeons.
 */
export function isChapterBossDungeon(dungeonId: string | null | undefined): boolean {
  return !!dungeonId && Object.values(ISLANDS).some((isle) => isle.bossDungeon === dungeonId);
}

/**
 * The boss a location's fight ends on, as its picture should show him: the
 * entry `fight` marks `boss` (DungeonEnemy.boss), when `fight` is a chapter's
 * boss fight (`config.progression.chapters`' `bossDungeonId`) - otherwise
 * null. `fight` is the fight the location really fields
 * (GameService.fightAt), so a published scene's boss is the one shown, and a
 * scene that leaves him out shows none (scene-dungeon.ts takes the mark only
 * from the config's same wave and hero).
 *
 * Only the chapter's finale shows a boss: Windhaven's, Hellvorge's and
 * Verdanthia's dungeons mark a gargoyle or a lich in their last wave, and
 * every row of theirs would then have shown the boss window. The team
 * select's boss square was "lich" for row 8 of every region, and the world
 * map's Lord's Grave pin drew the dungeon's first wave-1 enemy, until
 * 2026-10-18.
 */
export function fightBoss<E extends { boss?: boolean }>(
  fight: { id: string; enemies: readonly E[]; stages?: readonly (readonly E[])[] },
  chapters: readonly Pick<ChapterDef, "bossDungeonId">[],
): E | null {
  if (!chapters.some((c) => c.bossDungeonId === fight.id)) return null;
  return [fight.enemies, ...(fight.stages ?? [])].flat().find((e) => e.boss) ?? null;
}

/** What a stage row is MEANT to run, ignoring availability fallbacks. */
export function dungeonIdForStage(islandKey: string, stageNo: number): string | undefined {
  return stageDungeonCandidates(islandKey, stageNo)[0];
}

/**
 * The player-facing REGION name (a proper noun) for an island key — distinct
 * from the dungeon's own internal/balance name, which is never a screen title.
 *
 * Moved here from Adventure.svelte because the victory screen needs the same
 * answer and had no way to ask for it: it printed the DUNGEON name instead,
 * which is how a fight the knight calls Nelychbo finished on a screen reading
 * "Whispering Forest I".
 */
export const REGION_NAMES: Record<string, string> = {
  nightfallen: "Nelychbo", windhaven: "Windhaven", verdanthia: "Verdanthia", hellvorge: "Hellvorge",
};

/** `islandKey`'s proper name, or the key itself when it has none yet. */
export function regionName(islandKey: string | null): string {
  return islandKey ? (REGION_NAMES[islandKey] ?? islandKey) : "";
}

/**
 * An island's own location names — the stage rows of its region menu.
 *
 * Nelychbo's eight (Outskirts … Lord's Grave) describe THAT island, and every
 * other island wore them only because the list was hardcoded in the region
 * menu with no region to hang it on — a Gloom Cave island with a "Left Wing"
 * row. The designer's call (2026-09-27): the eight are Nelychbo's, and the
 * rest read "Stage n" until he names them.
 *
 * Every region a fight can be started in has eight of its own since
 * 2026-10-12 (the designer: the location intro names the place in every
 * region, as it does in Nelychbo). Windhaven's, Verdanthia's and Hellvorge's
 * are PLACEHOLDERS, two words at most like Nelychbo's. An island with no fight yet
 * still reads "Stage n".
 *
 * Keyed by ISLAND key (`nightfallen`), not by the scene region (`nelychbo`) —
 * `islandOfSceneRegion` converts for a caller holding the other one.
 */
export const LOCATION_NAMES: Record<string, readonly string[]> = {
  nightfallen: ["Outskirts", "South", "East", "Paths", "Left Wing", "Right Wing", "Square", "Lord's Grave"],
  windhaven: ["Gale Steps", "Cliff Road", "Mill Hill", "Sky Bridge", "Feather Pass", "Storm Ridge", "Eagle Crag", "Tempest Spire"],
  verdanthia: ["Mossy Glade", "Fern Hollow", "Old Grove", "Rootway", "Thorn Thicket", "Bloom Vale", "Elder Copse", "Heartwood"],
  hellvorge: ["Ash Gate", "Cinder Road", "Brimstone Pits", "Smoke Fields", "Lava Steps", "Burnt Keep", "Ember Forge", "Hellmouth"],
};

/**
 * The chapter card a region's fights open with (web/src/lib/LocationIntro.svelte,
 * the designer's pick "A", 2026-10-19): "CHAPTER I", the region's name, the
 * location, and under it the location's own subtitle and a line of dread.
 *
 * Every number, subtitle and line here is a PLACEHOLDER
 * (Nelychbo's eight rewritten on 2026-11-02). Nelychbo is the game's first
 * chapter (config.progression.chapters); the other three regions are not
 * chapters yet and are numbered by how hard their fights are (Windhaven,
 * Verdanthia, Hellvorge). A region shows only its chapter and its name until
 * its locations have lines of their own.
 *
 * Keyed by ISLAND key, as LOCATION_NAMES; `cards[n - 1]` is stage row n.
 */
export interface RegionCard {
  chapter: number;
  cards?: readonly { subtitle: string; quote: string }[];
}
export const REGION_CARDS: Record<string, RegionCard> = {
  nightfallen: {
    chapter: 1,
    cards: [
      { subtitle: "The Corpse Road", quote: "The dead were carried out this road. They are walking back." },
      { subtitle: "The Shallow Graves", quote: "Every grave here was dug in haste, and dug shallow." },
      { subtitle: "The Plague Gate", quote: "No bell has rung here since the plague. Pray none does." },
      { subtitle: "The Gallows Crossroads", quote: "Every road here forks. Every fork ends in a grave." },
      { subtitle: "The Bone Chapel", quote: "They stacked the bones high. The bones kept count." },
      { subtitle: "Hall of Cold Lanterns", quote: "Nobody has lived here for a century. The lamps are lit." },
      { subtitle: "The Mourners' Square", quote: "The whole town gathered here to mourn. It never went home." },
      { subtitle: "The Barrow Throne", quote: "They buried him a lord. He rose a king of the dead." },
    ],
  },
  windhaven: { chapter: 2 },
  verdanthia: { chapter: 3 },
  hellvorge: { chapter: 4 },
};

/** A chapter number as the card writes it: 1 -> "I", 14 -> "XIV". */
export function romanNumeral(n: number): string {
  const table: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  let left = Math.max(0, Math.floor(n));
  for (const [v, s] of table) while (left >= v) { out += s; left -= v; }
  return out;
}

/** What stage row `stageNo` (1-based) is called on `islandKey`. */
export function locationName(islandKey: string, stageNo: number): string {
  return LOCATION_NAMES[islandKey]?.[stageNo - 1] ?? `Stage ${stageNo}`;
}

/**
 * The title a finished fight is announced under: "Nelychbo — Outskirts".
 *
 * Takes the SCENE region the battle was started with (`nelychbo`), which is
 * what the client carries through a run, and answers null for a region it
 * cannot place — the caller then falls back to the dungeon's own name.
 */
export function battleTitle(sceneRegion: string, stageNo: number): string | null {
  const island = islandOfSceneRegion(sceneRegion);
  if (!island) return null;
  return `${regionName(island)} — ${locationName(island, stageNo)}`;
}
