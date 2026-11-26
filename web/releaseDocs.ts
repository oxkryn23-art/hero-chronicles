/**
 * Notes out of a release build.
 *
 * web/public holds a few files written for whoever works on the art, not for
 * players: audio/BATTLE_SFX.md and audio/MANIFEST.md (where each sound came
 * from), heroes/README.md, and the .gitkeep files that keep empty folders in
 * git. Vite copies web/public into the build as it is, so a release served all
 * of them - BATTLE_SFX.md names a folder on the developer's machine (found
 * 2026-10-18, scanning the alpha.4 release build for local paths).
 *
 * They stay in web/public, where the tools that write them expect them. A
 * release build (`vite build --mode release`) deletes them from its output
 * directory; nothing in the game fetches them. A plain `vite build` (the
 * developer's local :8787) is unchanged.
 *
 * Lives outside `src/` because vite.config.ts imports it (devOnlyModules.ts
 * says why).
 */
import { readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { RELEASE_MODE } from "./devOnlyModules";

/** A file a player never needs: notes in Markdown, git's folder placeholders. */
export const isNote = (name: string): boolean => /\.md$/i.test(name) || name === ".gitkeep";

/** Deletes every note under `dir`; returns the files removed. */
export function dropNotesIn(dir: string): string[] {
  const removed: string[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const abs = join(d, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (isNote(entry.name)) {
        rmSync(abs);
        removed.push(abs);
      }
    }
  };
  walk(dir);
  return removed;
}

/** A Vite plugin: a release build's output loses the notes web/public carries. */
export function dropNotesInRelease() {
  let mode = "";
  let outDir = "";
  return {
    name: "drop-notes-in-release",
    apply: "build" as const,
    configResolved(config: { mode: string; root: string; build: { outDir: string } }) {
      mode = config.mode;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (mode !== RELEASE_MODE) return;
      const removed = dropNotesIn(outDir);
      console.log(`drop-notes-in-release: ${removed.length} notes removed`);
    },
  };
}
