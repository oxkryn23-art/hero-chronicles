/**
 * Notes out of a release build (web/releaseDocs.ts).
 *
 * The real proof is a release build: web/dist has no .md and no .gitkeep.
 * These pin what a build cannot show: which files go, that everything else
 * stays, that the plugin acts only in release mode, and that web/public still
 * has such notes - the day it has none, this plugin is dead weight.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HAS_AUDIO } from "./test/pipelineSources";
import { dropNotesIn, dropNotesInRelease, isNote } from "../../releaseDocs";

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** A small build output: notes beside the files a player does fetch. */
function output(): string {
  const d = mkdtempSync(join(tmpdir(), "release-notes-"));
  dirs.push(d);
  mkdirSync(join(d, "audio"), { recursive: true });
  mkdirSync(join(d, "heroes", "portraits"), { recursive: true });
  writeFileSync(join(d, "audio", "BATTLE_SFX.md"), "made in D:/somewhere");
  writeFileSync(join(d, "audio", "hit.ogg"), "ogg");
  writeFileSync(join(d, "heroes", "README.MD"), "notes");
  writeFileSync(join(d, "heroes", "portraits", ".gitkeep"), "");
  writeFileSync(join(d, "heroes", "manifest.json"), "{}");
  writeFileSync(join(d, "index.html"), "<html></html>");
  return d;
}
const files = (d: string): string[] => {
  const out: string[] = [];
  const walk = (x: string, rel: string) => {
    for (const e of readdirSync(x, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(x, e.name), `${rel}${e.name}/`);
      else out.push(`${rel}${e.name}`);
    }
  };
  walk(d, "");
  return out.sort();
};

describe("notes out of a release build", () => {
  it("removes Markdown and .gitkeep files at any depth, and nothing else", () => {
    const d = output();
    const removed = dropNotesIn(d);
    expect(removed.length).toBe(3);
    expect(files(d)).toEqual(["audio/hit.ogg", "heroes/manifest.json", "index.html"]);
  });

  it("acts in release mode only", () => {
    for (const [mode, kept] of [["production", true], ["release", false]] as const) {
      const d = output();
      const plugin = dropNotesInRelease();
      plugin.configResolved({ mode, root: d, build: { outDir: "." } });
      plugin.closeBundle();
      expect(existsSync(join(d, "audio", "BATTLE_SFX.md")), mode).toBe(kept);
      expect(existsSync(join(d, "audio", "hit.ogg")), mode).toBe(true);
    }
  });

  it.skipIf(!HAS_AUDIO)("has something to do: web/public carries such notes", () => {
    const pub = resolve(__dirname, "..", "..", "public");
    const notes: string[] = [];
    const walk = (x: string) => {
      for (const e of readdirSync(x, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(x, e.name));
        else if (isNote(e.name)) notes.push(e.name);
      }
    };
    walk(pub);
    expect(notes).toContain("BATTLE_SFX.md");
  });
});
