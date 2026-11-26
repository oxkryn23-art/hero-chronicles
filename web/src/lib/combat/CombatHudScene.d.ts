// The shape of CombatHudScene.js for the TypeScript side: its layout constants
// and pure layout functions exactly, the scene class loosely (it is driven
// through Phaser and its own scene data). Keep in step with the .js file.
import Phaser from "phaser";

export interface HudRect { x: number; y: number; w: number; h: number }
export interface HudZone extends HudRect { id: string }

export declare const GEAR: { x: number; y: number; size: number; iconBox: number };
export declare const TIME_BTN: { w: number; h: number; marginRight: number; y: number };
export declare const MAP_BTN: { w: number; h: number; gap: number; y: number };
export declare const SPEED: { w: number; h: number; gap: number; x: number; marginBottom: number };
export declare const AUTO_BTN: { x: number; w: number; h: number; marginBottom: number };
export declare const AUTO_LOCKED: { lockDy: number; lockScale: number; lockAlpha: number; textDy: number; textPx: string };
export declare const SKILLS: { size: number; gap: number; marginRight: number; marginBottom: number };
export declare const KILL_BTN: { x: number; w: number; h: number; marginBottom: number };
export declare const DEV_ROW2: { x: number; w: number; h: number; gap: number; rowGap: number };
export declare const EDGE: { gearGap: number };

/** The three skill slots at a live canvas size: slot size, each slot's x (data order), the row's y. */
export declare function skillRow(liveWidth: number, liveHeight: number): { size: number; y: number; xs: number[] };

/** Every always-visible button below the top plates; `edge` = the landscape stage's layout. */
export declare function setHudDevLift(px: number): void;
export declare function hudLayout(liveWidth: number, liveHeight: number, edge?: boolean): {
  speed: HudRect[];
  auto: HudRect;
  kill: HudRect;
  sethp1: HudRect;
  forcecrit: HudRect;
  lose: HudRect;
  skills: HudRect[];
};

/** The always-visible buttons' rects, the scene's own hit zones and the wrapper's DOM hotzones alike. */
export declare function hudHotzones(
  liveWidth: number,
  liveHeight: number,
  devTools?: boolean,
  interactiveSkills?: boolean,
  showSpeedAuto?: boolean,
  edge?: boolean,
  devLose?: boolean,
): HudZone[];

export declare class CombatHudScene extends Phaser.Scene {
  // driven through Phaser and its scene data; its fields are not typed here
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
