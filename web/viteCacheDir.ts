/**
 * Where the web dev server keeps its pre-bundled dependencies (phaser.js and
 * the rest of `/node_modules/.vite/deps/...`): one folder per checkout, or the
 * one a caller names in VITE_CACHE_DIR.
 *
 * Vite's default is `web/node_modules/.vite`, and every worktree links its
 * `web/node_modules` to the main checkout's - so every dev server on this
 * machine (the developer's :5173, every worktree's, every walk's stack) shared
 * ONE deps folder. The hash Vite keys that folder by includes the server's
 * root, so a server started from another checkout found "stale" deps and
 * rebuilt them, and on Windows a rebuild first renames `deps` away and then
 * renames the new one in. Every page another server was serving lost
 * `deps/phaser.js?v=...` meanwhile: three walk browsers stopped on
 * `summon-ok` at once, and the folder was found with no `deps` at all and
 * seven abandoned `deps_temp_*` beside it (2026-10-11).
 *
 * `web/.vite` lives in the checkout itself, not behind the junction, so each
 * checkout has its own. tools/tutorial_walk's stack passes a folder inside its
 * own temp dir, so a walk never touches the developer's deps in the same
 * checkout either.
 *
 * Lives outside `src/` because vite.config.ts imports it (devOnlyModules.ts).
 */
import { fileURLToPath } from "node:url";
import path from "node:path";

/** This checkout's `web/` folder. */
const WEB = path.dirname(fileURLToPath(import.meta.url));

export function viteCacheDir(env: Record<string, string | undefined>): string {
  return env.VITE_CACHE_DIR || path.join(WEB, ".vite");
}
