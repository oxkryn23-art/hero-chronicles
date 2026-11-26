/**
 * Who gets the map in the village, one flag and the PC layout; and the parts of
 * its load a test can hold: the worker's module and Start.js's prepared path.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MAP_TEXTURE } from "./mapAssets";
// @ts-expect-error -- plain JS with no declarations
import { REGIONS } from "./worldRegions.js";

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("../featureFlags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../featureFlags")>()),
  get ADVENTURE_IN_VILLAGE() { return flag.on; },
}));
import { mapInVillage } from "./sharedMap";
import { ADVENTURE_IN_VILLAGE } from "../featureFlags";

const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

describe("mapInVillage", () => {
  afterEach(() => { flag.on = true; });
  it("is the PC layout's alone: the phone keeps its screen", () => {
    expect(mapInVillage(true)).toBe(true);
    expect(mapInVillage(false)).toBe(false);
  });
  it("one line takes it back", () => {
    flag.on = false;
    expect(ADVENTURE_IN_VILLAGE).toBe(false);
    expect(mapInVillage(true)).toBe(false);
  });
  it("the flag is on in the source: the default the developer asked for", () => {
    expect(read("../featureFlags.ts")).toMatch(/export const ADVENTURE_IN_VILLAGE = true;/);
  });
});

describe("the village under the move", () => {
  it("draws while it is copied, stays frozen while the move back lands on it, and only the holds change that", () => {
    const src = read("../VillageScene.svelte");
    expect(src).toContain(`$villageHold === "sleep" ? "sleep" : !inert || $villageHold === "awake" ? "full" : covered || narrow ? "sleep" : "throttle"`);
  });
});

describe("the worker's module", () => {
  it("draws on the caller's canvases: no document in the pixel work, none of Phaser", () => {
    const src = read("./mapStatic.js");
    const body = src.slice(src.indexOf("function renderWaveCanvas"));
    expect(body).not.toMatch(/document\.|scene\.|Phaser/);
    expect(src).toMatch(/const domCanvas/); // the page's default, the only document in the file
  });
  it("owns land by the order Start.js reads it back in: a region's index is its owner's number", () => {
    const start = read("./Start.js");
    const table = start.slice(start.indexOf("const REGIONS = ["), start.indexOf("const IDS ="));
    const ids = [...table.matchAll(/id: '(\w+)'/g)].map((m) => m[1]);
    expect(ids).toEqual(REGIONS.map((r: { id: string }) => r.id));
  });
  it("hands every canvas back as a bitmap, so the page draws and decodes nothing", () => {
    const w = read("./mapStatic.worker.js");
    for (const k of ["canvas: bitmap(rc.canvas)", "veil: bitmap(rc.veil)", "waveACanvas: bitmap(", "waveBCanvas: bitmap(", "seaMaskCanvas: bitmap("]) expect(w).toContain(k);
  });
});

describe("Start.js with a prepared map", () => {
  let Start: any;
  beforeAll(async () => {
    (globalThis as any).Phaser = { Scene: class {}, Scenes: { SHUTDOWN: 8 } };
    // @ts-expect-error -- plain JS with no declarations
    ({ Start } = await import("./Start.js"));
  });
  afterEach(() => { Start.prepared = null; Start.freeCamera = false; });

  const loader = () => ({ image: vi.fn(), on: vi.fn() });

  it("asks the loader for nothing: the files came through the worker", () => {
    const load = loader();
    Start.prepared = { map: {}, staticData: {} };
    Start.prototype.preload.call({ load });
    expect(load.image).not.toHaveBeenCalled();
  });
  it("without one, the loader as ever", () => {
    const load = loader();
    Start.prototype.preload.call({ load });
    expect(load.image.mock.calls.map((c) => c[0])).toContain(MAP_TEXTURE.key);
  });
  it("no island is drawn on the map, and its files are gone: neither layout downloads one", () => {
    for (const free of [false, true]) {
      Start.freeCamera = free;
      const load = loader();
      Start.prototype.preload.call({ load });
      expect(load.image.mock.calls.map((c) => c[0]).filter((k) => /village/.test(String(k)))).toEqual([]);
    }
    expect(existsSync(resolve(process.cwd(), "public/world/village_island.webp"))).toBe(false);
    expect(existsSync(resolve(process.cwd(), "public/world/village_island_shadow.webp"))).toBe(false);
  });
  it("the flight keeps its place on the map: the village's 16:9 frame in the world, with nothing drawn", () => {
    const scene: any = {};
    Start.prototype.buildVillagePlace.call(scene, 10, 20, 1000, 500);
    expect(scene.villageFrame.w).toBeCloseTo(158);
    expect(scene.villageFrame.h).toBeCloseTo((158 * 9) / 16);
    // its middle at the place, not its corner: 0.652, 0.615 of the map's box
    expect(scene.villageFrame.x + scene.villageFrame.w / 2).toBeCloseTo(10 + 652);
    expect(scene.villageFrame.y + scene.villageFrame.h / 2).toBeCloseTo(20 + 307.5);
  });
  it("hands a bitmap straight to the texture manager: no canvas in between, no second copy", () => {
    class Bitmap {}
    vi.stubGlobal("ImageBitmap", Bitmap);
    const bm = new Bitmap();
    const textures = { exists: () => false, remove: vi.fn(), addImage: vi.fn(() => "tex"), createCanvas: vi.fn() };
    expect(Start.prototype.blitTexture.call({ textures }, "k", bm)).toBe("tex");
    expect(textures.addImage).toHaveBeenCalledWith("k", bm);
    expect(textures.createCanvas).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it("runs its steps through the idle runner; with no prepared map, in one go inside create()", () => {
    const steps = [vi.fn(), vi.fn()];
    const scene: any = { buildSteps: () => steps, sys: { game: {}, settings: { status: 4 } } };
    Start.prototype.create.call(scene);
    expect(steps[0]).toHaveBeenCalled();
    expect(steps[1]).toHaveBeenCalled();
    expect(scene.built).toBeUndefined();
    const later = [vi.fn()];
    const scene2: any = { buildSteps: () => later, sys: { game: {}, settings: { status: 4 } } };
    Start.prepared = { map: {}, staticData: {} };
    Start.prototype.create.call(scene2);
    expect(later[0], "not inside create()").not.toHaveBeenCalled();
    expect(scene2.built).toBeInstanceOf(Promise);
  });
  it("flights and the reveal come home to the player's view when the camera has one", () => {
    const home = Start.prototype.home;
    const scale = { width: 1600, height: 900 };
    expect(home.call({ scale, baseZoom: 1 })).toEqual({ x: 800, y: 450, zoom: 1 });
    const restView = { x: 1, y: 2, zoom: 0.9 };
    expect(home.call({ scale, baseZoom: 1, restView })).toBe(restView);
  });
});
