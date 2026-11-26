/**
 * PNG text metadata out of a release build.
 *
 * Some of the art in web/public carries tEXt chunks its tools wrote - 56 of
 * them a `File` entry with the absolute Windows path they were saved from
 * (found 2026-10-13, before the first public deploy). A browser ignores
 * them, but anyone who downloads the picture can read them, and the path
 * names the developer's machine and user.
 *
 * The files in web/public stay as they are: the avatar bake fingerprints its
 * input art by its bytes (tools/bake_variants/fingerprint.ts), so rewriting
 * them would mark every baked picture stale. Instead a release build
 * (`vite build --mode release`) strips every tEXt, zTXt and iTXt chunk from
 * the copies in its output directory. Every other chunk - the pixels, the
 * colour profile, the gamma - is copied byte for byte. A plain `vite build`
 * (the developer's local :8787) is unchanged.
 *
 * Lives outside `src/` because vite.config.ts imports it (devOnlyModules.ts
 * says why).
 */
import { closeSync, openSync, readFileSync, readSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { RELEASE_MODE } from "./devOnlyModules";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const TEXT_CHUNKS = new Set(["tEXt", "zTXt", "iTXt"]);

/** The chunk types of a PNG, in order, read from the chunk headers only. */
export function pngChunkTypes(file: string): string[] {
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(8);
    if (readSync(fd, head, 0, 8, 0) !== 8 || !head.equals(SIGNATURE)) return [];
    const types: string[] = [];
    let at = 8;
    while (readSync(fd, head, 0, 8, at) === 8) {
      const type = head.toString("latin1", 4, 8);
      types.push(type);
      if (type === "IEND") break;
      at += 12 + head.readUInt32BE(0);
    }
    return types;
  } finally {
    closeSync(fd);
  }
}

/** The PNG without its text chunks; every other chunk byte for byte. */
export function withoutPngText(png: Buffer): Buffer {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG");
  const kept: Buffer[] = [SIGNATURE];
  let at = 8;
  while (at + 12 <= png.length) {
    const len = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const end = at + 12 + len;
    if (end > png.length) throw new Error(`truncated ${type} chunk`);
    if (!TEXT_CHUNKS.has(type)) kept.push(png.subarray(at, end));
    at = end;
    if (type === "IEND") break;
  }
  return Buffer.concat(kept);
}

/** Strips the text chunks from every PNG under `dir`; returns the files changed. */
export function stripPngTextIn(dir: string): string[] {
  const changed: string[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const abs = join(d, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (/\.png$/i.test(entry.name) && pngChunkTypes(abs).some((t) => TEXT_CHUNKS.has(t))) {
        writeFileSync(abs, withoutPngText(readFileSync(abs)));
        changed.push(abs);
      }
    }
  };
  walk(dir);
  return changed;
}

/** A Vite plugin: a release build's output PNGs lose their text chunks. */
export function stripPngTextInRelease() {
  let mode = "";
  let outDir = "";
  return {
    name: "strip-png-text-in-release",
    apply: "build" as const,
    configResolved(config: { mode: string; root: string; build: { outDir: string } }) {
      mode = config.mode;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (mode !== RELEASE_MODE) return;
      const changed = stripPngTextIn(outDir);
      console.log(`strip-png-text-in-release: ${changed.length} PNG files lost their text chunks`);
    },
  };
}
