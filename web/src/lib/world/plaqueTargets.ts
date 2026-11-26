/**
 * The world map's region plaques as tutorial targets (`map-<region>`,
 * tutorial/targets.ts). WorldMapScene.svelte registers one per region and
 * reports `plaqueEntered` from Start.js's own `region:enter`; the two halves
 * live here, side by side, because the second is the only way the first's
 * step can end.
 *
 * Why the plaque reports its own press (`reportsAct`) instead of letting the
 * coach count one: Phaser hit-tests a press against the camera of the frame
 * it last DREW, while the ring is projected from the camera as it is now. The
 * unlock reveal on the tutorial's first map open can leave the two apart — on
 * a slow frame rate its timed-out races hand input back while the camera's
 * pan and zoom are still running, and the camera snaps to rest and is pulled
 * back to the island over the next frames. A press on the ring then counted
 * as "Select Nelychbo" while Phaser found nothing under it, and the next step
 * pointed into a region menu that never opened (found live on 2026-10-04).
 */
import { phaserTarget, targetActed, type CameraLike, type TargetProbe } from "../tutorial/targets";

export const plaqueTargetId = (regionId: string): string => `map-${regionId}`;

interface CameraEffect {
  isRunning?: boolean;
}

type MapCamera = CameraLike & {
  scrollX: number;
  scrollY: number;
  panEffect?: CameraEffect;
  zoomEffect?: CameraEffect;
};

/** The slice of Start.js's scene the plaque targets read. */
export interface PlaqueScene {
  cameras?: { main?: MapCamera };
  plaques?: Record<string, { hit?: { active?: boolean; getBounds(): { x: number; y: number; width: number; height: number } } } | undefined>;
  locked?: Set<string>;
  input?: { enabled?: boolean };
  events?: { on(event: string, fn: () => void): unknown };
}

/**
 * The main camera as Phaser last DREW it, per scene. Phaser hit-tests a press
 * against that frame. A camera changed outside the game loop — the reveal's
 * `finally` setting zoom 1 from a timer — is not drawn until the next frame,
 * and a press in between found nothing where the ring was (seen live once the
 * reveal's own effects were reset, 2026-10-04).
 */
const drawn = new WeakMap<object, { zoom: number; scrollX: number; scrollY: number }>();
const tracked = new WeakSet<object>();

function trackDrawn(scene: PlaqueScene): void {
  if (tracked.has(scene) || !scene.events) return;
  tracked.add(scene);
  // Phaser emits `render` right after the scene's cameras have drawn.
  scene.events.on("render", () => {
    const cam = scene.cameras?.main;
    if (cam) drawn.set(scene, { zoom: cam.zoom, scrollX: cam.scrollX, scrollY: cam.scrollY });
  });
}

function drawnAsIs(scene: PlaqueScene, cam: MapCamera | undefined): boolean {
  const d = drawn.get(scene);
  return !!cam && !!d && d.zoom === cam.zoom && d.scrollX === cam.scrollX && d.scrollY === cam.scrollY;
}

interface GameLike {
  canvas: HTMLCanvasElement;
  scale: { width: number; height: number };
}

/**
 * Would a press on `regionId`'s plaque act right now? Not while it is locked
 * (it says "locked" instead), not while the scene's input is off (Start.js
 * turns it off for the whole unlock cutscene), not while the camera is still
 * panning or zooming, and not while the camera differs from the frame Phaser
 * last drew: in both of those the plaque is not where the ring is drawn.
 */
export function plaqueWillAct(scene: PlaqueScene, regionId: string): boolean {
  const cam = scene.cameras?.main;
  return !scene.locked?.has(regionId)
    && scene.input?.enabled !== false
    && !cam?.panEffect?.isRunning
    && !cam?.zoomEffect?.isRunning
    && drawnAsIs(scene, cam);
}

/**
 * `regionId`'s plaque as a target: its hit zone, projected by the main camera.
 * The first call for a scene starts remembering how its camera was drawn, so
 * a plaque is never ready before the scene's first frame after that.
 */
export function plaqueProbe(game: GameLike, scene: PlaqueScene, regionId: string): TargetProbe | null {
  trackDrawn(scene);
  const probe = phaserTarget(
    game,
    () => scene.cameras?.main,
    () => scene.plaques?.[regionId]?.hit,
    () => plaqueWillAct(scene, regionId),
  )();
  return probe && { ...probe, reportsAct: true };
}

/** Start.js handed `regionId` on (`region:enter`): the plaque's press acted. */
export function plaqueEntered(regionId: string): void {
  targetActed(plaqueTargetId(regionId));
}
