/**
 * THE PUBLISHED BATTLE SCENES TRAVEL IN THE RELEASE (2026-10-18).
 *
 * A Sprite Lab scene ("Make live") is the truth for a location's waves, maps,
 * positions and boss (scene-dungeon.ts, Battle.svelte). It is authored on the
 * designer's own machine, where publishing is a DEV_TOOLS route, so a live
 * server can never author one. Until this file, the only way a scene reached
 * a live server was a manual scenes import: a deploy without it, a fresh
 * server, or a restored backup older than the scenes, and the live game
 * quietly fielded the config's waves on the default maps.
 *
 * So the scenes are content, committed as `content/officialScenes.json`
 * (`npm run scenes:export` writes it from the designer's local data), and
 * every boot - production or dev, fresh or restored - adopts them into the
 * scene store: a scene the store lacks is added, a scene the release holds
 * NEWER (`savedAt`) replaces the stored one, and a stored scene that is the
 * same age or newer stays - so a scene published locally since the last
 * export, or imported with scripts/scenes/import-scenes.ts between releases, is not
 * thrown back to the release's copy on the next boot.
 *
 * The file must be there: a release without it would run without its scenes,
 * which is exactly the silent miss this exists to end. A missing or damaged
 * file stops the boot.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** content/officialScenes.json, beside src/ in every checkout and release. */
export const RELEASE_SCENES_FILE = fileURLToPath(new URL("../../content/officialScenes.json", import.meta.url));

/** The scene map inside a store file or a combined snapshot (`{ officialScenes }`). */
export function scenesFrom(doc: unknown): Record<string, unknown> {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("not a JSON object");
  const inner = (doc as { officialScenes?: unknown }).officialScenes;
  const map = inner && typeof inner === "object" && !Array.isArray(inner) ? inner : doc;
  for (const [key, scene] of Object.entries(map)) {
    if (!scene || typeof scene !== "object") throw new Error(`scene ${key} is not an object`);
  }
  return map as Record<string, unknown>;
}

/** The release's scenes. Throws when the file is missing or is not a scene map. */
export function readReleaseScenes(file: string = RELEASE_SCENES_FILE): Record<string, unknown> {
  try {
    return scenesFrom(JSON.parse(readFileSync(file, "utf8")));
  } catch (err) {
    throw new Error(`the release's battle scenes (${file}) do not read: ${(err as Error).message}`);
  }
}

const savedAtOf = (scene: unknown): number => {
  const t = (scene as { savedAt?: unknown } | undefined)?.savedAt;
  return typeof t === "number" && Number.isFinite(t) ? t : 0;
};

/** What the scene store reads and writes here - OfficialSceneStore's own methods. */
export interface SceneStoreLike {
  get(key: string): unknown;
  set(key: string, scene: unknown): void;
}

/** The release's scenes into `store`: missing added, older replaced, the rest kept. */
export function adoptReleaseScenes(
  store: SceneStoreLike,
  release: Record<string, unknown>,
): { added: string[]; replaced: string[]; kept: string[] } {
  const added: string[] = [];
  const replaced: string[] = [];
  const kept: string[] = [];
  for (const [key, scene] of Object.entries(release)) {
    const held = store.get(key);
    if (held === undefined) {
      store.set(key, scene);
      added.push(key);
    } else if (savedAtOf(scene) > savedAtOf(held)) {
      store.set(key, scene);
      replaced.push(key);
    } else {
      kept.push(key);
    }
  }
  return { added, replaced, kept };
}
