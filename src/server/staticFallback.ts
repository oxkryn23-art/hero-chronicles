/**
 * What an unmatched GET gets: the web app's index.html, or a real 404.
 *
 * The production server serves web/dist with `serveStatic` and ends with a
 * catch-all that used to answer EVERY miss with index.html and 200 — a
 * missing `/sprites/packed/skeleton_back_idle.png` came back as 1003 bytes of
 * `text/html`. A 200 tells every loader the file exists, so nothing falls back
 * on the status; the failure surfaces later as a decode error that names the
 * wrong cause (Phaser: "Failed to process file"), and a monitor counting 404s
 * never sees a missing asset. It also fed the battle's request loop (see
 * BattleSpriteScene.js `failed`).
 *
 * The client has no path routing — screens are query parameters (`?screen=`)
 * on `/` — so the index is only ever right for a path that could be a page:
 * no file extension, not under a directory the build ships, not the API.
 */

export type Fallback = "index" | "file-404" | "api-404";

/**
 * `staticRoots`: the top-level DIRECTORY names of the built web app (`assets`,
 * `sprites`, `heroes`, ...), read from web/dist at boot, so a new public
 * folder is covered without editing a list.
 */
export function fallbackFor(path: string, staticRoots: ReadonlySet<string>): Fallback {
  if (path === "/api" || path.startsWith("/api/")) return "api-404";
  const segments = path.split("/").filter(Boolean);
  const last = segments[segments.length - 1] ?? "";
  if (/\.[A-Za-z0-9]{1,8}$/.test(last)) return "file-404";
  // Something INSIDE a shipped directory. The bare name alone (`/village`) is
  // left to the page: it asks for nothing in that folder.
  if (segments.length > 1 && staticRoots.has(segments[0]!)) return "file-404";
  if (isDotPath(path)) return "file-404";
  return "index";
}

/**
 * A path with a segment that starts with a dot: `/.git/config`, `/.env`,
 * `/heroes/characters/.gitkeep`. Nothing the game serves is named like that,
 * so the server answers 404 before the static files are even looked at -
 * the build did ship `.gitkeep` files, and the page fallback answered
 * `/.git/config` with index.html and a 200, which every scanner reads as an
 * exposed repository (audit 2026-10-13). Checked decoded too: `/%2egit/config`
 * is the same request.
 */
export function isDotPath(path: string): boolean {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    /* a malformed escape: judge the raw path */
  }
  return [path, decoded].some((p) => p.split(/[\\/]/).some((s) => s.startsWith(".")));
}
