/**
 * Does a server serve every battle scene it should - after a restore
 * (docs/RESTORE.md), on the server it booted from a backup.
 *
 *   tsx scripts/scenes/scenes-served.ts <GET /api/official-scenes, saved> <state-*.json.gz | state.json>
 *   -> scenes=22 (snapshot 22, release 22)
 *
 * It should serve every scene the snapshot holds, and every scene the release
 * carries (content/officialScenes.json, adopted at boot - releaseScenes.ts):
 * a restore that comes back without its scenes fields the config's waves on
 * the default maps, and nothing else would say so. Exit 1 names the missing.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readReleaseScenes, scenesFrom } from "../../src/server/releaseScenes";

/** The keys `served` lacks, of the snapshot's and the release's. */
export function missingScenes(served: Record<string, unknown>, ...wanted: Record<string, unknown>[]): string[] {
  const missing = new Set<string>();
  for (const map of wanted) for (const key of Object.keys(map)) if (!(key in served)) missing.add(key);
  return [...missing].sort();
}

/** The snapshot's scene map; an old backup without the store has none. */
function snapshotScenes(file: string): Record<string, unknown> {
  const raw = readFileSync(file);
  const doc = JSON.parse((file.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8")) as Record<string, unknown>;
  return doc.officialScenes ? scenesFrom({ officialScenes: doc.officialScenes }) : {};
}

if (process.argv[1] && /scenes-served\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  const [servedFile, snapshot] = process.argv.slice(2);
  if (!servedFile || !snapshot) {
    console.error("usage: tsx scripts/scenes/scenes-served.ts <served.json> <state-*.json.gz | state.json>");
    process.exit(2);
  }
  try {
    const served = scenesFrom(JSON.parse(readFileSync(servedFile, "utf8")));
    const fromSnapshot = snapshotScenes(snapshot);
    const release = readReleaseScenes();
    const missing = missingScenes(served, fromSnapshot, release);
    if (missing.length > 0) {
      console.error(`scenes-served: the server lacks ${missing.length} scene(s): ${missing.join(", ")}`);
      process.exit(1);
    }
    console.log(`scenes=${Object.keys(served).length} (snapshot ${Object.keys(fromSnapshot).length}, release ${Object.keys(release).length})`);
  } catch (err) {
    console.error(`scenes-served: ${(err as Error).message}`);
    process.exit(1);
  }
}
