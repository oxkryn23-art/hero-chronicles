/**
 * Which release this server is running, as `GET /api/health` reports it.
 *
 * A release build may be laid out in its own directory with a `RELEASE.json`
 * there (`{ id, commit, ref, builtAt }`).
 * The server runs with that directory as its working directory, so reading
 * the file names exactly the code that is running - which is what lets the
 * deploy script tell "the NEW server answers" from "the old one is still up"
 * after a restart, and what an operator reads to know what is live.
 *
 * Anywhere else (a dev checkout, a test) there is no such file: "dev".
 * Read once at boot; a release directory is never rewritten in place.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const RELEASE_FILE = "RELEASE.json";

export function readReleaseId(dir: string = process.cwd()): string {
  const path = join(dir, RELEASE_FILE);
  if (!existsSync(path)) return "dev";
  try {
    const id = (JSON.parse(readFileSync(path, "utf8")) as { id?: unknown }).id;
    return typeof id === "string" && id ? id : "unknown";
  } catch {
    // A damaged file must not stop a boot; the deploy check then fails loudly
    // because "unknown" is not the id it expects.
    return "unknown";
  }
}
