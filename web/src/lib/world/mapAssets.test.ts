import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  MAP_BACKDROP_FILE,
  MAP_FORMATS,
  MAP_NATIVE,
  MAP_TEXTURE,
  MAP_V,
  MAP_WIDTHS,
  mapFile,
  mapPath,
  mapTextureFile,
  pickMapWidth,
  REQUIRED_TEXTURE_KEYS,
  SILENT_RETRIES,
  bootOutcome,
  missingTextures,
} from "./mapAssets";

describe("bootOutcome", () => {
  it("passes a boot that has every required texture, however late it is", () => {
    expect(bootOutcome([], 1)).toBe("ok");
    expect(bootOutcome([], 9)).toBe("ok");
  });

  it("retries the first failure silently", () => {
    expect(bootOutcome(["world-map"], 1)).toBe("retry");
  });

  it("tells the player once the retry budget is spent", () => {
    expect(bootOutcome(["world-map"], SILENT_RETRIES + 1)).toBe("failed");
    expect(bootOutcome(["world-map"], 5)).toBe("failed");
  });
});

describe("missingTextures", () => {
  it("names the required keys the texture manager does not have", () => {
    expect(missingTextures(() => true)).toEqual([]);
    expect(missingTextures(() => false)).toEqual([...REQUIRED_TEXTURE_KEYS]);
  });

  it("ignores keys that are not required", () => {
    // regions_paint degrades the darkening; it never makes the map invisible,
    // so its absence must not trigger the retry/failure path.
    expect(missingTextures((k) => k !== "regions_paint")).toEqual([]);
  });
});

describe("what Start.js actually loads", () => {
  /**
   * ORIGIN, not contents: the expected value comes from mapAssets.ts and the
   * actual one from Start.js's OWN preload() body, so a hardcoded key or path
   * creeping back into the scene fails this test instead of silently splitting
   * "what is loaded" from "what is checked".
   *
   * Start.js does `class Start extends Phaser.Scene` at module scope (see its
   * header), so it cannot be imported without a global Phaser. Only `Scene` is
   * touched at module scope — everything else is inside methods — so a bare
   * constructor is enough to get at preload().
   */
  async function recordPreloadedFiles(): Promise<Array<[string, string]>> {
    (globalThis as unknown as { Phaser: unknown }).Phaser = { Scene: class {} };
    const { Start } = await import("./Start.js");
    const loaded: Array<[string, string]> = [];
    Start.prototype.preload.call({
      load: {
        image: (key: string, file: string) => loaded.push([key, file]),
        on: () => {},
      },
    });
    return loaded;
  }

  it("loads the map under exactly the key and file mapAssets picks", async () => {
    expect(await recordPreloadedFiles()).toContainEqual([MAP_TEXTURE.key, mapTextureFile()]);
  });

  it("loads every texture the boot check then requires", async () => {
    const keys = (await recordPreloadedFiles()).map(([key]) => key);
    for (const required of REQUIRED_TEXTURE_KEYS) expect(keys).toContain(required);
  });
});

const PUBLIC = resolve(__dirname, "..", "..", "..", "public");

describe("the map art's files", () => {
  it("are all on disk: every width in every format, and the backdrop", () => {
    for (const w of MAP_WIDTHS) for (const f of MAP_FORMATS) {
      expect(existsSync(resolve(PUBLIC, "." + mapPath(w, f))), mapPath(w, f)).toBe(true);
    }
    expect(existsSync(resolve(PUBLIC, "." + MAP_BACKDROP_FILE.split("?")[0]))).toBe(true);
  });

  it("keep the master's aspect ratio, so the plaques' fractions still land on the plaques", () => {
    // a JPEG's size is in its SOF0/SOF2 marker: FF C0|C2, len(2), precision(1), height(2), width(2)
    for (const w of MAP_WIDTHS) {
      const b = readFileSync(resolve(PUBLIC, "." + mapPath(w, "jpg")));
      let i = 2;
      while (!(b[i] === 0xff && (b[i + 1] === 0xc0 || b[i + 1] === 0xc2))) i += 2 + b.readUInt16BE(i + 2);
      const h = b.readUInt16BE(i + 5), width = b.readUInt16BE(i + 7);
      expect(width).toBe(w);
      expect(Math.abs(h - (w * MAP_NATIVE.h) / MAP_NATIVE.w)).toBeLessThanOrEqual(0.5);
    }
  });

  it("every URL carries the version, so a re-exported map is never served from the cache", () => {
    for (const w of MAP_WIDTHS) for (const f of MAP_FORMATS) expect(mapFile(w, f)).toBe(mapPath(w, f) + MAP_V);
    expect(MAP_BACKDROP_FILE.endsWith(MAP_V)).toBe(true);
    expect(MAP_V).toMatch(/^\?v=\d+$/);
  });

  it("the old 8.8 MB /world/world-map.jpg is no longer served or referenced", () => {
    expect(existsSync(resolve(PUBLIC, "world", "world-map.jpg"))).toBe(false);
    const scene = readFileSync(resolve(__dirname, "..", "WorldMapScene.svelte"), "utf8");
    expect(scene).not.toContain("/world/world-map.jpg");
  });
});

describe("which copy a screen gets", () => {
  it("is the smallest that covers the screen at the closest zoom", () => {
    expect(pickMapWidth(390)).toBe(2048);   // a phone
    expect(pickMapWidth(1180)).toBe(2048);  // 1180 * 1.7 = 2006
    expect(pickMapWidth(1366)).toBe(4096);  // 1366 * 1.7 = 2322
    expect(pickMapWidth(1920)).toBe(4096);
    expect(pickMapWidth(7680)).toBe(4096);  // nothing larger is served
  });

  it("is in the best format the browser decodes, chosen once", async () => {
    vi.resetModules();
    const m = await import("./mapAssets");
    expect(m.mapTextureFile()).toBe("/world/map/world-map-4096.jpg" + MAP_V); // before any choice
    const decodes = vi.fn(async (f: string) => f === "webp");
    expect(await m.chooseMapFile(800, decodes)).toBe("/world/map/world-map-2048.webp" + MAP_V);
    expect(m.mapTextureFile()).toBe("/world/map/world-map-2048.webp" + MAP_V);
    // a resize reboot reloads the same file, whatever it is asked now
    expect(await m.chooseMapFile(1920, async () => true)).toBe("/world/map/world-map-2048.webp" + MAP_V);
    expect(decodes).toHaveBeenCalledTimes(2);
  });

  it("falls back to JPG when nothing better decodes", async () => {
    vi.resetModules();
    const m = await import("./mapAssets");
    expect(await m.chooseMapFile(1920, async () => false)).toBe("/world/map/world-map-4096.jpg" + MAP_V);
  });
});
