/**
 * The world map as a layer of the village's own screen, on the PC layout
 * (MapLayer.svelte): one map, booted in the background
 * once the village is up, kept alive and asleep; Adventure drives it through
 * these stores instead of mounting its own. The phone keeps the screen
 * it always had, and so does the PC with featureFlags' ADVENTURE_IN_VILLAGE off.
 */
import { writable } from "svelte/store";
import { ADVENTURE_IN_VILLAGE } from "../featureFlags";

/** THE condition: does the map stand in the village on this layout? */
export const mapInVillage = (pc: boolean): boolean => ADVENTURE_IN_VILLAGE && pc;

/** What the open Adventure screen asks of the map. */
export interface MapHost {
  inert: boolean;
  flyInto: readonly string[];
  hoverInfo: Record<string, { title: string; kind: string; text: string; line: string; locked: boolean }>;
  onEnter: ((id: string) => void) | null;
  /** The regions whose screen is drawn over the map close up, with each one's focus (isleFrame.ts). */
  closeUps: Record<string, number>;
}
export const NO_MAP_HOST: MapHost = { inert: true, flyInto: [], hoverInfo: {}, onEnter: null, closeUps: {} };
export const mapHost = writable<MapHost>(NO_MAP_HOST);
/** WorldMapScene's `api`, null until the scene is up. */
export const mapApi = writable<any>(null);
export const mapReady = writable(false);
export const mapProgress = writable(0);
/** The camera's move between the village and the map (world/villageFly.js), press to rest. */
export const MAP_FLY_MS = 520;
/** That move is under way: the map takes no press, no reveal starts, no music changes. */
export const mapFlying = writable(false);
/** The village's Phaser game, for its canvas and camera. */
export const villageGame = writable<any>(null);
/**
 * "awake" keeps the village drawing until the flight has copied its picture; "sleep"
 * keeps its frame frozen until the move back has landed on it.
 */
export const villageHold = writable<"none" | "awake" | "sleep">("none");
