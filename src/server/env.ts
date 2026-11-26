/**
 * Tiny dependency-free `.env` loader. Lets the operator keep secrets
 * (ADMIN_SECRETS, SEED_SALT, …) in a gitignored `.env` instead of the shell or a
 * tracked file. Real environment variables always win (no override), so
 * launch.json / CI env is unaffected. Loaded once at server boot (`world.ts`).
 *
 * `SKIP_DOTENV=1` turns the load off. The test run sets it (vitest.config.ts):
 * the server tests clear DEV_TOOLS / REQUIRE_SESSION before importing
 * `world.ts`, and a developer's own `.env` put them straight back, so the
 * suite's result depended on whose machine ran it.
 */

import { existsSync, readFileSync } from "node:fs";

/** Parse `KEY=VALUE` lines (ignore blanks + `#` comments; strip surrounding quotes). */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (!key) continue;
    let val = line.slice(eq + 1).trim();
    if (val.length >= 2 && ((val[0] === '"' && val.at(-1) === '"') || (val[0] === "'" && val.at(-1) === "'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

/** Apply parsed pairs to `target` WITHOUT overriding keys that are already set. */
export function applyEnv(parsed: Record<string, string>, target: NodeJS.ProcessEnv = process.env): void {
  for (const [k, v] of Object.entries(parsed)) {
    if (!(k in target)) target[k] = v;
  }
}

/** Load `.env` (if present) into `env`. No-op when the file is absent or `SKIP_DOTENV=1`. */
export function loadEnvFile(path = ".env", env: NodeJS.ProcessEnv = process.env): void {
  if (env.SKIP_DOTENV === "1") return;
  if (!existsSync(path)) return;
  try {
    applyEnv(parseEnv(readFileSync(path, "utf8")), env);
  } catch {
    /* a malformed/unreadable .env shouldn't crash boot */
  }
}
