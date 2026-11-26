/**
 * Sprite Lab's "Add maps from folder" (src/server/syncBackgrounds.ts), on a
 * throwaway folder pair: the designer drops, renames and deletes files in the
 * source folder and clicks; the index must follow, without doubling anything,
 * without losing the maps that live only in the repo, and without changing the
 * index's line endings.
 */
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BACKGROUND_SOURCE_DIR, syncBackgrounds, type BackdropEntry } from "../../src/server/syncBackgrounds";

let root: string;
let src: string;
let dest: string;
const indexOf = () => JSON.parse(readFileSync(join(dest, "index.json"), "utf8")) as BackdropEntry[];
const urls = () => indexOf().map((e) => e.url);
const sync = (keepFiles?: Set<string>) => syncBackgrounds({ src, dest, ...(keepFiles ? { keepFiles } : {}) });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sync-bg-"));
  src = join(root, "src");
  dest = join(root, "dest");
  mkdirSync(src);
  mkdirSync(dest);
  // A map that lives only in the repo, taken out of the picker, with a light and out of the pool.
  writeFileSync(join(dest, "repo_map.jpg"), "r");
  writeFileSync(
    join(dest, "index.json"),
    JSON.stringify([{ label: "Repo map", url: "/bg/official/repo_map.jpg", light: { x: 0.2, y: 0.1 }, pool: false, picker: false }], null, 2).replace(/\n/g, "\r\n"),
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("sync-backgrounds", () => {
  it("reads the folder in the repo, not a path on one machine", () => {
    expect(BACKGROUND_SOURCE_DIR.replace(/\\/g, "/")).toBe("assets/Combat/maps/UpscaleOff");
    // tools/sync_backgrounds.py (the one that reads the light masks) must fill the index from the same folder
    const py = readFileSync(join(process.cwd(), "tools", "sync_backgrounds.py"), "utf8");
    expect(py).toContain('SRC = os.path.join(ROOT, "assets", "Combat", "maps", "UpscaleOff")');
  });

  it("lists a new file at once, picker-only, and keeps the repo's map whole", () => {
    writeFileSync(join(src, "New map (1).jpg"), "a");
    writeFileSync(join(src, "New map (1).light.png"), "mask"); // a mask is never a map
    writeFileSync(join(src, "notes.txt"), "x");
    const r = sync();
    expect(r.added).toEqual(["/bg/official/New map (1).jpg"]);
    expect(existsSync(join(dest, "New map (1).jpg"))).toBe(true);
    const idx = indexOf();
    expect(idx.map((e) => e.url)).toEqual(["/bg/official/New map (1).jpg", "/bg/official/repo_map.jpg"]);
    expect(idx[0]).toMatchObject({ folder: true, pool: false });
    expect(idx[0]!.picker).toBeUndefined();
    expect(idx[1]).toEqual({ label: "Repo map", url: "/bg/official/repo_map.jpg", light: { x: 0.2, y: 0.1 }, pool: false, picker: false });
    expect(r.count).toBe(1);
  });

  it("never doubles a map on a second click, and writes nothing when nothing changed", () => {
    writeFileSync(join(src, "a.jpg"), "a");
    sync();
    const r = sync();
    expect(r.written).toBe(false);
    expect(r.added).toEqual([]);
    expect(urls()).toEqual(["/bg/official/a.jpg", "/bg/official/repo_map.jpg"]);
  });

  it("follows a rename: the new name is listed, the old one and its copy go", () => {
    writeFileSync(join(src, "a.jpg"), "a");
    sync();
    renameSync(join(src, "a.jpg"), join(src, "b.jpg"));
    const r = sync();
    expect(r.added).toEqual(["/bg/official/b.jpg"]);
    expect(r.removed).toEqual(["/bg/official/a.jpg"]);
    expect(urls()).toEqual(["/bg/official/b.jpg", "/bg/official/repo_map.jpg"]);
    expect(existsSync(join(dest, "a.jpg"))).toBe(false);
  });

  it("follows a delete, but keeps the file of a map a published scene still uses", () => {
    writeFileSync(join(src, "a.jpg"), "a");
    writeFileSync(join(src, "used.jpg"), "u");
    sync();
    unlinkSync(join(src, "a.jpg"));
    unlinkSync(join(src, "used.jpg"));
    const r = sync(new Set(["/bg/official/used.jpg"]));
    expect(r.removed.sort()).toEqual(["/bg/official/a.jpg", "/bg/official/used.jpg"]);
    expect(urls()).toEqual(["/bg/official/repo_map.jpg"]);
    expect(existsSync(join(dest, "a.jpg"))).toBe(false);
    expect(existsSync(join(dest, "used.jpg"))).toBe(true);
  });

  it("never deletes a map that lives only in the repo", () => {
    writeFileSync(join(src, "a.jpg"), "a");
    sync();
    expect(existsSync(join(dest, "repo_map.jpg"))).toBe(true);
    expect(urls()).toContain("/bg/official/repo_map.jpg");
  });

  it("takes a repo map back into the picker when it is dropped in the folder, keeping its light", () => {
    writeFileSync(join(src, "repo_map.jpg"), "r2");
    sync();
    const e = indexOf().find((x) => x.url === "/bg/official/repo_map.jpg")!;
    expect(e.picker).toBeUndefined();
    expect(e).toMatchObject({ folder: true, light: { x: 0.2, y: 0.1 }, pool: false });
  });

  it("keeps the index's CRLF line endings, and LF ones", () => {
    writeFileSync(join(src, "a.jpg"), "a");
    sync();
    const crlf = readFileSync(join(dest, "index.json"), "utf8");
    expect(crlf.includes("\r\n")).toBe(true);
    expect(/[^\r]\n/.test(crlf)).toBe(false);

    writeFileSync(join(dest, "index.json"), crlf.replace(/\r\n/g, "\n"));
    writeFileSync(join(src, "b.jpg"), "b");
    sync();
    expect(readFileSync(join(dest, "index.json"), "utf8").includes("\r")).toBe(false);
  });

  it("touches nothing when the folder is not there", () => {
    rmSync(src, { recursive: true });
    const before = readFileSync(join(dest, "index.json"), "utf8");
    const r = sync();
    expect(r.found).toBe(false);
    expect(readFileSync(join(dest, "index.json"), "utf8")).toBe(before);
  });
});
