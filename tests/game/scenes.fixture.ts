/**
 * The scene readers a test's GameService is built with (GameServiceDeps
 * `officialScenes` is required since 2026-10-18).
 *
 * NO_SCENES: a world where nothing is published - every location fields its
 * config waves. For tests about something else than which monsters a
 * location fields.
 *
 * RELEASE_SCENES: the scenes every server adopts at boot
 * (content/officialScenes.json, src/server/releaseScenes.ts) - what a player
 * meets. For tests about a real fight at a real location.
 */
import type { SceneReader } from "../../src/game/scene-dungeon";
import { readReleaseScenes } from "../../src/server/releaseScenes";

export const NO_SCENES: SceneReader = { get: () => undefined };

const release = readReleaseScenes();
export const RELEASE_SCENES: SceneReader = { get: (key) => release[key] };
