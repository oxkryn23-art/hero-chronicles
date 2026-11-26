/**
 * diff.mjs - which scenes differ between two officialScenes.json files, in one line.
 *
 *   node tools/scenes/diff.mjs <old.json> <new.json>
 *
 * Prints e.g. "changed nelychbo-8-3; added nelychbo-9-1" - tools/scenes/ship.ps1's commit message.
 */
import { readFileSync } from "node:fs";

const [oldFile, newFile] = process.argv.slice(2);
if (!oldFile || !newFile) {
  console.error("usage: diff.mjs <old.json> <new.json>");
  process.exit(2);
}
const read = (f) => {
  const doc = JSON.parse(readFileSync(f, "utf8"));
  return doc.officialScenes ?? doc;
};
const a = read(oldFile);
const b = read(newFile);
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const changed = Object.keys(b).filter((k) => k in a && !same(a[k], b[k]));
const added = Object.keys(b).filter((k) => !(k in a));
const removed = Object.keys(a).filter((k) => !(k in b));
// A scene the OLD file holds newer than the new one: the local store is behind the repo (a scene edited in the
// repo, not published), and exporting it would quietly take that edit back. Exit 3, naming it.
const savedAt = (s) => (typeof s?.savedAt === "number" ? s.savedAt : typeof s?.scene?.savedAt === "number" ? s.scene.savedAt : 0);
const older = changed.filter((k) => savedAt(a[k]) > savedAt(b[k]));
if (older.length) {
  console.log(`older than the repo: ${older.join(", ")}`);
  process.exit(3);
}
const parts = [];
if (changed.length) parts.push(`changed ${changed.join(", ")}`);
if (added.length) parts.push(`added ${added.join(", ")}`);
if (removed.length) parts.push(`removed ${removed.join(", ")}`);
console.log(parts.join("; ") || "reformatted");
