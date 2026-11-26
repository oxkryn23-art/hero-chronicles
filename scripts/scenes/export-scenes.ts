/**
 * Writes the published battle scenes into the release: content/officialScenes.json.
 *
 *   npm run scenes:export                    (from .data/state-stores/officialScenes.json)
 *   npm run scenes:export -- <officialScenes.json | a backup's state.json>
 *
 * Run it after publishing (or deleting) a scene in Sprite Lab, and commit the
 * file: every server adopts it at boot (src/server/releaseScenes.ts), so the
 * live game fields what was published without a separate import. The
 * whole store is written, sorted by key and indented, so a commit's diff shows
 * exactly which scene changed.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { RELEASE_SCENES_FILE, scenesFrom } from "../../src/server/releaseScenes";

export function exportText(scenes: Record<string, unknown>): string {
  const sorted = Object.fromEntries(Object.keys(scenes).sort().map((k) => [k, scenes[k]]));
  return JSON.stringify(sorted, null, 2) + "\n";
}

function main(argv: string[]): number {
  const source = argv[0] ?? ".data/state-stores/officialScenes.json";
  const scenes = scenesFrom(JSON.parse(readFileSync(source, "utf8")));
  const tmp = `${RELEASE_SCENES_FILE}.export-tmp`;
  writeFileSync(tmp, exportText(scenes), "utf8");
  renameSync(tmp, RELEASE_SCENES_FILE);
  console.log(`${Object.keys(scenes).length} scene(s) from ${source} -> ${RELEASE_SCENES_FILE}`);
  return 0;
}

if (process.argv[1] && /export-scenes\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  process.exit(main(process.argv.slice(2)));
}
