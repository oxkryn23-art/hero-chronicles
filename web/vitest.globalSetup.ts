/**
 * Reads web/src once per run for the "no source file still does X" guards
 * (src/lib/test/sourceFiles.ts) and hands them the file it wrote.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { TestProject } from "vitest/node";

/** Every .ts/.js/.svelte/.css file under `dir`, with its text. withFileTypes gives
 *  the directory/file split from the listing itself - no stat per entry. */
function walkSourceFiles(dir: string): { path: string; name: string; text: string }[] {
  const out: { path: string; name: string; text: string }[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const path = join(d, e.name);
      if (e.isDirectory()) walk(path);
      else if (/\.(ts|js|svelte|css)$/.test(e.name)) out.push({ path, name: e.name, text: readFileSync(path, "utf8") });
    }
  };
  walk(dir);
  return out;
}

export default function setup(project: TestProject) {
  const root = resolve(__dirname, "src");
  const dir = mkdtempSync(join(tmpdir(), "hc-web-sources-"));
  const file = join(dir, "corpus.json");
  writeFileSync(file, JSON.stringify({ root, files: walkSourceFiles(root) }));
  project.provide("sourceCorpus", file);
  return () => rmSync(dir, { recursive: true, force: true });
}
