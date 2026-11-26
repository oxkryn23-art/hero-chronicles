/**
 * TEST HELPER - every .ts/.js/.svelte/.css file under a directory, with its text.
 * For the "no source file still does X" guards.
 *
 * The tree is read ONCE per run, by vitest.globalSetup.ts in the main process,
 * into one file; a guard reads that file and filters it by directory. Reading
 * the ~460 files themselves costs ~0.3 ms an open on Windows, ~150 ms idle -
 * and a guard that did it per test hit vitest's 5 s timeout when the web and
 * root suites ran at once. The corpus is not optional: without it the guards
 * would be back to the walk, and nothing would say so.
 */
import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { inject } from "vitest";

export interface SourceFile { path: string; name: string; text: string }

declare module "vitest" {
  export interface ProvidedContext { sourceCorpus: string }
}

let corpus: { root: string; files: SourceFile[] } | null = null;

export function sourceFiles(dir: string): SourceFile[] {
  if (!corpus) {
    const file = inject("sourceCorpus");
    if (!file) throw new Error("no source corpus: vitest.globalSetup.ts did not run");
    corpus = JSON.parse(readFileSync(file, "utf8")) as { root: string; files: SourceFile[] };
  }
  const want = resolve(dir);
  const root = resolve(corpus.root);
  if (want !== root && !want.startsWith(root + sep)) throw new Error(`${dir} is outside the source corpus (${root})`);
  return want === root ? corpus.files : corpus.files.filter((f) => f.path.startsWith(want + sep));
}
