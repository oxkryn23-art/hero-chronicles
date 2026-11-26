/**
 * Small pieces of a release: the release id /api/health reports
 * (src/server/release.ts), the scene import a release can carry
 * (scripts/scenes/import-scenes.ts), and the scenes the release itself carries
 * (content/officialScenes.json, src/server/releaseScenes.ts).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readReleaseId, RELEASE_FILE } from "../../src/server/release";
import { mergeScenes, scenesFrom } from "../../scripts/scenes/import-scenes";
import { exportText } from "../../scripts/scenes/export-scenes";
import { missingScenes } from "../../scripts/scenes/scenes-served";
import { adoptReleaseScenes, readReleaseScenes, RELEASE_SCENES_FILE } from "../../src/server/releaseScenes";
import { OfficialSceneStore } from "../../src/game/official-scene";
import { REGION_PARTS } from "../../src/game/sceneRoster";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "release-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("readReleaseId", () => {
  it("is the id a release build wrote", () => {
    const d = tmp();
    writeFileSync(join(d, RELEASE_FILE), JSON.stringify({ id: "20261010-120000-abcdef1234", commit: "x" }));
    expect(readReleaseId(d)).toBe("20261010-120000-abcdef1234");
  });

  it("is dev without the file, and unknown for a damaged one - never a crash", () => {
    const d = tmp();
    expect(readReleaseId(d)).toBe("dev");
    writeFileSync(join(d, RELEASE_FILE), "{not json");
    expect(readReleaseId(d)).toBe("unknown");
  });
});

describe("scene import", () => {
  it("the file wins per key, the server's other scenes stay", () => {
    const { merged, added, replaced } = mergeScenes({ a: { v: 1 }, b: { v: 1 } }, { b: { v: 2 }, c: { v: 2 } });
    expect(merged).toEqual({ a: { v: 1 }, b: { v: 2 }, c: { v: 2 } });
    expect(added).toEqual(["c"]);
    expect(replaced).toEqual(["b"]);
  });

  it("reads the store file and a combined backup alike", () => {
    const scene = { bg: "/bg/x.jpg" };
    expect(scenesFrom({ "nelychbo-1-1": scene })).toEqual({ "nelychbo-1-1": scene });
    expect(scenesFrom({ accounts: [], officialScenes: { "nelychbo-1-1": scene } })).toEqual({ "nelychbo-1-1": scene });
  });

  it("refuses something that is not a scene map", () => {
    expect(() => scenesFrom([])).toThrow();
    expect(() => scenesFrom({ k: 3 })).toThrow(/scene k/);
  });

  it("refuses to write before the server has ever booted (it would skip seeding)", async () => {
    const d = tmp();
    const scenes = join(d, "scenes.json");
    writeFileSync(scenes, JSON.stringify({ k: {} }));
    const { spawnSync } = await import("node:child_process");
    const run = (dataDir: string) =>
      spawnSync(process.execPath, ["--import", "tsx", "scripts/scenes/import-scenes.ts", scenes, dataDir], {
        cwd: join(__dirname, "..", ".."),
        encoding: "utf8",
      });
    const fresh = run(join(d, "data"));
    expect(fresh.status).toBe(1);
    expect(fresh.stderr).toMatch(/start the server once first/);

    mkdirSync(join(d, "data", "state-stores"), { recursive: true });
    const ok = run(join(d, "data"));
    expect(ok.status, ok.stderr).toBe(0);
    const { readFileSync } = await import("node:fs");
    expect(JSON.parse(readFileSync(join(d, "data", "state-stores", "officialScenes.json"), "utf8"))).toEqual({ k: {} });
  }, 30_000);
});

describe("the scenes the release carries", () => {
  it("a scene the store lacks is added, an older one replaced, a same-age or newer one kept", () => {
    const store = new OfficialSceneStore();
    store.set("older", { savedAt: 100, v: "stored" });
    store.set("newer", { savedAt: 300, v: "stored" });
    store.set("same", { savedAt: 200, v: "stored" });
    store.set("other", { savedAt: 1, v: "stored" });
    const out = adoptReleaseScenes(store, {
      older: { savedAt: 200, v: "release" },
      newer: { savedAt: 200, v: "release" },
      same: { savedAt: 200, v: "release" },
      missing: { savedAt: 5, v: "release" },
    });
    expect(out).toEqual({ added: ["missing"], replaced: ["older"], kept: ["newer", "same"] });
    expect(store.all()).toEqual({
      older: { savedAt: 200, v: "release" },
      newer: { savedAt: 300, v: "stored" },
      same: { savedAt: 200, v: "stored" },
      other: { savedAt: 1, v: "stored" },
      missing: { savedAt: 5, v: "release" },
    });
  });

  it("a scene with no savedAt never pushes out a stored one, and is still added where none is stored", () => {
    const store = new OfficialSceneStore();
    store.set("k", { v: "stored" });
    expect(adoptReleaseScenes(store, { k: { v: "release" }, n: { v: "release" } })).toEqual({ added: ["n"], replaced: [], kept: ["k"] });
    expect(store.get("k")).toEqual({ v: "stored" });
  });

  it("a missing or damaged file stops the boot, by name", () => {
    const d = tmp();
    expect(() => readReleaseScenes(join(d, "none.json"))).toThrow(/battle scenes.*none\.json/);
    writeFileSync(join(d, "bad.json"), "[1]");
    expect(() => readReleaseScenes(join(d, "bad.json"))).toThrow(/not a JSON object/);
  });

  it("the committed file is in the export's own format (sorted, indented), so a diff names the scene that changed", () => {
    const text = readFileSync(RELEASE_SCENES_FILE, "utf8").replace(/\r\n/g, "\n");
    expect(text).toBe(exportText(JSON.parse(text)));
    expect(exportText({ b: { v: 1 }, a: { v: 2 } })).toBe('{\n  "a": {\n    "v": 2\n  },\n  "b": {\n    "v": 1\n  }\n}\n');
  });

  it("holds every Nelychbo location 2-8 whole, and location 1's wave", () => {
    const keys = Object.keys(readReleaseScenes());
    expect(REGION_PARTS.nelychbo).toBe(3);
    expect(keys).toContain("nelychbo-1-1");
    for (let location = 2; location <= 8; location++) {
      for (let part = 1; part <= 3; part++) expect(keys, `nelychbo-${location}-${part}`).toContain(`nelychbo-${location}-${part}`);
    }
  });

  it("every map a release scene names is a file the web build ships (web/public)", () => {
    const web = join(__dirname, "..", "..", "web", "public");
    for (const [key, scene] of Object.entries(readReleaseScenes())) {
      const bg = (scene as { bg?: string }).bg;
      expect(typeof bg, key).toBe("string");
      expect(existsSync(join(web, decodeURIComponent(bg!))), `${key}: ${bg}`).toBe(true);
    }
  });
});

describe("the restore drill's scene check", () => {
  it("names every scene of the snapshot or the release the restored server does not serve", () => {
    expect(missingScenes({ a: {}, b: {} }, { a: {} }, { b: {} })).toEqual([]);
    expect(missingScenes({ a: {} }, { a: {}, c: {} }, { b: {}, c: {} })).toEqual(["b", "c"]);
  });
});
