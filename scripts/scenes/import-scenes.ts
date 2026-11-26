/**
 * Puts Sprite Lab battle scenes into a server's data, while it is STOPPED.
 *
 *   node --import tsx scripts/scenes/import-scenes.ts <officialScenes.json> <DATA_DIR>
 *
 * The scenes ("Make live" in Sprite Lab) are authored on the designer's own
 * machine and live in its data (`.data/state-stores/officialScenes.json`); a
 * live server cannot author them, because publishing is a DEV_TOOLS route.
 * Since 2026-10-18 they travel IN the release (content/officialScenes.json,
 * adopted at every boot - src/server/releaseScenes.ts), so this is for a scene
 * between releases: run it between stopping the old server and starting the
 * new one (a running server would write its own copy back over this one on
 * the next flush). The next boot keeps an imported scene unless the release holds that
 * key with a newer `savedAt`.
 *
 * Merge, not replace: every scene in the file wins over the server's scene
 * with the same key; a scene the server has and the file does not is kept.
 * Accepts the store file itself or a combined backup (`{ officialScenes }`).
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scenesFrom } from "../../src/server/releaseScenes";

export { scenesFrom };

export function mergeScenes(
  live: Record<string, unknown>,
  incoming: Record<string, unknown>,
): { merged: Record<string, unknown>; added: string[]; replaced: string[] } {
  const added: string[] = [];
  const replaced: string[] = [];
  const merged = { ...live };
  for (const [key, scene] of Object.entries(incoming)) {
    if (key in live) replaced.push(key);
    else added.push(key);
    merged[key] = scene;
  }
  return { merged, added, replaced };
}

function main(argv: string[]): number {
  const [file, dataDir] = argv;
  if (!file || !dataDir) {
    console.error("usage: import-scenes.ts <officialScenes.json> <DATA_DIR>");
    return 2;
  }
  const storeDir = join(dataDir, "state-stores");
  if (!existsSync(storeDir)) {
    // Writing the first store file would make the server's first boot skip
    // seeding a fresh world (persistence.ts: any store present = not fresh).
    console.error(`${storeDir} does not exist yet - start the server once first.`);
    return 1;
  }
  const target = join(storeDir, "officialScenes.json");
  const incoming = scenesFrom(JSON.parse(readFileSync(file, "utf8")));
  const live = existsSync(target) ? scenesFrom(JSON.parse(readFileSync(target, "utf8"))) : {};
  const { merged, added, replaced } = mergeScenes(live, incoming);
  // Same write-then-rename the server itself uses, so a crash mid-write
  // leaves the old file whole.
  const tmp = `${target}.import-tmp`;
  writeFileSync(tmp, JSON.stringify(merged), "utf8");
  renameSync(tmp, target);
  console.log(
    `scenes: ${Object.keys(merged).length} in total - added ${added.length ? added.join(", ") : "none"}; ` +
      `replaced ${replaced.length ? replaced.join(", ") : "none"}`,
  );
  return 0;
}

if (process.argv[1] && /import-scenes\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  process.exit(main(process.argv.slice(2)));
}
