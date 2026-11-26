/**
 * Sprite Lab's "Add maps from folder" button (POST /api/dev/sync-backgrounds):
 * mirror the designer's map folder into web/public/bg/official/ and rebuild
 * index.json from it.
 *
 * The folder is BACKGROUND_SOURCE_DIR, relative to the repo (2026-10-12; it
 * was a path in a personal Pictures folder before). The folder is the
 * truth for the entries it made: a file added there is listed, a file renamed
 * there is listed under its new name and its old entry goes, a file deleted
 * there is no longer listed. An entry it made carries `"folder": true` - that
 * is how the next sync tells one of its own from a map that lives only in the
 * repo, which it keeps whole, exactly as it found it.
 *
 * A new map comes in with `"pool": false`: pickable in Sprite Lab, but not in
 * the battles nobody published a scene for (battleBackdrop.ts) until the
 * designer takes it in by deleting that line. Only the picker is the folder's
 * to change; what every battle is fought on is not.
 *
 * index.json is written with the line endings it already has (CRLF in a
 * Windows checkout), and not at all when nothing changed - Vite watches it,
 * because battleBackdrop.ts imports it.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { EOL } from "node:os";
import path from "node:path";

/** The designer's map folder, relative to the repo root. tools/sync_backgrounds.py names the same one. */
export const BACKGROUND_SOURCE_DIR = path.join("assets", "Combat", "maps", "UpscaleOff");
const URL_PREFIX = "/bg/official/";
const EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
// A map's light is read from its `<map>.light.png` mask by tools/sync_backgrounds.py (it needs an image
// decoder this server has not got). A mask is never listed as a map.
const MASK_SUFFIX = ".light.png";

export type BackdropEntry = {
  label: string;
  url: string;
  light?: unknown;
  pool?: boolean;
  picker?: boolean;
  folder?: boolean;
  [k: string]: unknown;
};

export type SyncResult = {
  /** false: the folder is not there, and nothing was touched. */
  found: boolean;
  source: string;
  backgrounds: BackdropEntry[];
  /** Maps the picker lists now (every entry without `"picker": false`). */
  count: number;
  added: string[];
  removed: string[];
  /** Whether index.json was rewritten. */
  written: boolean;
};

export function labelFrom(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return "Official: " + (base ? base[0]!.toUpperCase() + base.slice(1) : name);
}

/** The newline an existing file uses - CRLF if any line has one; the platform's for a new file. */
export function newlineOf(text: string | null): string {
  if (text == null) return EOL;
  return text.includes("\r\n") ? "\r\n" : text.includes("\n") ? "\n" : EOL;
}

/** Copy only when the copy is missing or differs in size or age - a click with nothing new writes nothing. */
function copyIfChanged(from: string, to: string): void {
  if (existsSync(to)) {
    const a = statSync(from);
    const b = statSync(to);
    if (a.size === b.size && a.mtimeMs <= b.mtimeMs) return;
  }
  copyFileSync(from, to);
}

/**
 * `keepFiles`: urls something still uses (a published scene's `bg`). A map that
 * left the folder drops out of the index either way; its copy in web/public is
 * deleted only when nothing in `keepFiles` names it, so a published scene keeps
 * its picture.
 */
export function syncBackgrounds(opts: { src: string; dest: string; keepFiles?: ReadonlySet<string> }): SyncResult {
  const { src, dest } = opts;
  const indexPath = path.join(dest, "index.json");
  const before = existsSync(indexPath) ? readFileSync(indexPath, "utf8") : null;
  let previous: BackdropEntry[] = [];
  try {
    const parsed: unknown = before == null ? [] : JSON.parse(before);
    if (Array.isArray(parsed)) previous = parsed.filter((e): e is BackdropEntry => !!e && typeof e.url === "string");
  } catch { /* an unreadable index is rebuilt from the folder */ }

  if (!existsSync(src)) {
    // A folder that is not there is a wrong path or a moved folder, not "the designer deleted every map".
    return { found: false, source: src, backgrounds: previous, count: previous.filter((e) => e.picker !== false).length, added: [], removed: [], written: false };
  }

  mkdirSync(dest, { recursive: true });
  const prevByUrl = new Map(previous.map((e) => [e.url, e]));
  const index: BackdropEntry[] = [];
  const added: string[] = [];
  for (const name of readdirSync(src).sort()) {
    if (name.toLowerCase().endsWith(MASK_SUFFIX) || !EXTS.has(path.extname(name).toLowerCase())) continue;
    const from = path.join(src, name);
    if (!statSync(from).isFile()) continue;
    copyIfChanged(from, path.join(dest, name));
    const url = URL_PREFIX + name;
    const old = prevByUrl.get(url);
    if (old) {
      // Kept whole (its light, its pool), and listed in the picker again if it had been taken out of it.
      const { picker: _picker, ...rest } = old;
      index.push({ ...rest, folder: true });
    } else {
      index.push({ label: labelFrom(name), url, pool: false, folder: true });
      added.push(url);
    }
  }

  const synced = new Set(index.map((e) => e.url));
  const removed: string[] = [];
  for (const e of previous) {
    if (synced.has(e.url)) continue;
    const file = path.join(dest, path.basename(e.url));
    if (e.folder === true) {
      // It left the folder: deleted, or renamed (its new name was added above).
      removed.push(e.url);
      if (!opts.keepFiles?.has(e.url) && existsSync(file)) unlinkSync(file);
      continue;
    }
    // The maps that live in the repo and not in the folder stay listed, each entry whole.
    if (existsSync(file)) index.push(e);
  }

  const nl = newlineOf(before);
  const trailing = before != null && /\r?\n$/.test(before) ? nl : "";
  const text = JSON.stringify(index, null, 2).replace(/\n/g, nl) + trailing;
  const written = text !== before;
  if (written) writeFileSync(indexPath, text);
  return { found: true, source: src, backgrounds: index, count: index.filter((e) => e.picker !== false).length, added, removed, written };
}
