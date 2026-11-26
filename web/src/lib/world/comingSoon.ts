/**
 * The world map's closed regions: shown, dark, a COMING SOON tag on the
 * plaque, and no way in - no reveal, no fly-in, no region menu, so no Drop
 * Info, no chapter card and no fight.
 *
 * The list is the server's own switch, config.progression.comingSoonRegions
 * (src/game/regions.ts isComingSoon), read here rather than copied: the map
 * and the server cannot disagree about which region is closed, and taking an
 * id out of the config opens it on both sides at once. The server refuses
 * every way in on its own (stageGate.ts, regions.ts); this side only keeps
 * the map from offering one.
 *
 * The developer, 2026-11-12: Fenrirs (`hellvorge`) is not finished and will
 * not be at launch.
 */
import { DEFAULT_CONFIG } from "../../../../src/game/config";
// @ts-expect-error -- plain JS with no declarations, as MapLayer.svelte imports its neighbours
import { REGIONS, PLAQUES } from "./worldRegions.js";

/** The closed regions, by world-map id. */
export const COMING_SOON: readonly string[] = DEFAULT_CONFIG.progression.comingSoonRegions;

/** Not closed. */
export const open = (id: string): boolean => !COMING_SOON.includes(id);

/**
 * Which closed regions get the COMING SOON tag: only those whose plaque carries
 * a real name (Fenrirs). Windhaven's and Verdanthia's plaques already READ
 * "coming soon" (worldRegions.js), and a second "coming soon" under them would
 * say it twice.
 */
export const taggedSoon = (id: string): boolean =>
  !open(id) && !!(PLAQUES as Record<string, unknown>)[id] && REGIONS.some((r: { id: string; name: string }) => r.id === id && r.name.toLowerCase() !== "coming soon");

/** A save's unlocked regions without the closed ones (a save may have opened one before it closed). */
export const openRegions = (unlocked: readonly string[]): string[] => unlocked.filter(open);
