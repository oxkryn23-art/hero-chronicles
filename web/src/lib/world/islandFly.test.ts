/**
 * The world map's island press and flight (Start.js, the developer, 2026-10-19):
 * the whole island is the button, not only its plaque, and a region whose own
 * screen opens on the map is flown to - the camera closes in, eased - before
 * `region:enter` hands it on; back on the map the camera flies out again.
 *
 * Start.js extends Phaser.Scene at module scope, so it is imported behind a
 * bare global Phaser (as mapAssets.test.ts does) and its methods are called on
 * a stand-in scene.
 */
import { beforeAll, describe, expect, it, afterAll } from "vitest";
import { isleBoxFrame } from "./isleFrame";
import { MAP_MAX_ZOOM } from "./mapAssets";

class Rect { constructor(public x: number, public y: number, public width: number, public height: number) {} }
let Start: { prototype: Record<string, (...a: unknown[]) => unknown> };
beforeAll(async () => {
  (globalThis as unknown as { Phaser: unknown }).Phaser = { Scene: class {}, Geom: { Rectangle: Rect } };
  // @ts-expect-error -- Start.js is plain JS with no declarations (as mapAssets.test.ts imports it)
  ({ Start } = (await import("./Start.js")) as never);
});

/** A camera whose pan and zoom land at once, recording where they were sent. */
function camera() {
  const cam = {
    zoom: 1, moves: [] as Array<{ x: number; y: number; zoom: number; ms: number }>,
    pan(x: number, y: number, ms: number, _e: string, _f: boolean, cb: (c: unknown, p: number) => void) { cam.moves.push({ x, y, zoom: NaN, ms }); cb(cam, 1); },
    zoomTo(z: number, ms: number, _e: string, _f: boolean, cb: (c: unknown, p: number) => void) { cam.moves[cam.moves.length - 1]!.zoom = z; cam.zoom = z; cb(cam, 1); },
    panEffect: { reset() {} }, zoomEffect: { reset() {} },
    setZoom(z: number) { cam.zoom = z; }, centerOn() {},
  };
  return cam;
}

function scene(over: Record<string, unknown> = {}) {
  const emitted: Array<[string, string]> = [];
  const cam = camera();
  const sc: Record<string, unknown> = {
    scale: { width: 1600, height: 900 },
    cameras: { main: cam },
    input: { enabled: true },
    baseZoom: 1,
    locked: new Set<string>(),
    flyInto: new Set<string>(),
    // the nelychbo overlay: an island 400 x 225 at the map's bottom middle
    overlays: { nelychbo: { x: 600, y: 600, displayWidth: 400, displayHeight: 225 } },
    events: { emit: (e: string, id: string) => emitted.push([e, id]) },
    hovered: {},
    ...over,
  };
  for (const m of ["enterRegion", "closeUpView", "holdCloseUp", "flyTo", "flyHome", "home", "flyTarget", "camGo", "camMove", "camGlide", "raceTimeout", "buildIslandHits", "clearHover"]) sc[m] = Start.prototype[m]!.bind(sc);
  return { sc, cam, emitted };
}

describe("a flight onto a screen drawn over the map (closeUps)", () => {
  const W = 1920, H = 1080;
  /** A game whose steps are run by hand, its clock in `now`. */
  function freeScene() {
    const steps = new Set<() => void>();
    const game = {
      loop: { now: 0 },
      events: { on: (_: string, f: () => void) => steps.add(f), off: (_: string, f: () => void) => steps.delete(f), once: () => {} },
    };
    const cam = {
      zoom: 1, scrollX: 0, scrollY: 0, width: W, height: H,
      setZoom(z: number) { cam.zoom = z; }, centerOn(x: number, y: number) { cam.scrollX = x - W / 2; cam.scrollY = y - H / 2; },
      panEffect: { reset() {} }, zoomEffect: { reset() {} },
    };
    const emitted: string[] = [];
    const sc: Record<string, unknown> = {
      game, scale: { width: W, height: H }, cameras: { main: cam }, input: { enabled: true }, baseZoom: 1,
      map: { x: W / 2, y: H / 2, displayWidth: 1936, displayHeight: 1080 },
      locked: new Set<string>(), flyInto: new Set(["nelychbo"]), closeUps: { nelychbo: 0.4694 }, hovered: {},
      overlays: {}, restView: { x: 960, y: 540, zoom: 1 },
      events: { emit: (e: string) => emitted.push(e) },
    };
    for (const m of ["enterRegion", "closeUpView", "holdCloseUp", "flyTo", "flyHome", "home", "flyTarget", "camGo", "camMove", "camGlide", "raceTimeout", "clearHover"]) sc[m] = Start.prototype[m]!.bind(sc);
    return { sc, cam, game, steps, emitted };
  }
  /** Calm frames until the clock has started, then `t` ms of the move. */
  async function play(f: ReturnType<typeof freeScene>, ms: number) {
    const real = performance.now;
    let clock = real.call(performance);
    performance.now = () => clock;
    try {
      for (let i = 0; i < 12; i++) { clock += 16; for (const s of [...f.steps]) s(); }
      const from = f.game.loop.now;
      for (let t = 0; t <= ms + 16; t += 16) { f.game.loop.now = from + t; clock += 16; for (const s of [...f.steps]) s(); }
    } finally { performance.now = real; }
  }
  beforeAll(() => { (Start as unknown as { freeCamera: boolean }).freeCamera = true; });
  afterAll(() => { (Start as unknown as { freeCamera: boolean }).freeCamera = false; });

  it("opens the host's screen at the press, and lands exactly on that screen's box", async () => {
    const f = freeScene();
    const flying = (f.sc.enterRegion as (id: string) => Promise<void>)("nelychbo");
    expect(f.emitted, "built before the camera moves").toEqual(["region:enter"]);
    expect(f.sc.landing, "the host has the move to wait for").toBeTruthy();
    expect(f.cam.zoom, "nothing has moved yet").toBe(1);
    await play(f, 750);
    await flying;
    expect(f.sc.landing).toBeNull();
    const box = isleBoxFrame(W, H, 0.4694);
    // the map's box on screen under the camera is the pins' box, to the pixel
    const left = (0 + (1920 - 1936) / 2 - f.cam.scrollX - W / 2) * f.cam.zoom + W / 2;
    const foot = (1080 - f.cam.scrollY - H / 2) * f.cam.zoom + H / 2;
    expect(1936 * f.cam.zoom).toBeCloseTo(box.mw, 3);
    expect(left).toBeCloseTo(box.left, 3);
    expect(foot).toBeCloseTo(H, 3);
  });

  it("holds the screen's scale and place together: one curve, no second move at the end", async () => {
    const f = freeScene();
    const flying = (f.sc.enterRegion as (id: string) => Promise<void>)("nelychbo");
    const target = (f.sc.closeUpView as (id: string) => { zoom: number })("nelychbo");
    const zooms: number[] = [];
    const real = performance.now;
    let clock = real.call(performance);
    performance.now = () => clock;
    for (let i = 0; i < 12; i++) { clock += 16; for (const s of [...f.steps]) s(); }
    const from = f.game.loop.now;
    for (let t = 0; t <= 766; t += 16) { f.game.loop.now = from + t; clock += 16; for (const s of [...f.steps]) s(); zooms.push(f.cam.zoom); }
    performance.now = real;
    await flying;
    for (let i = 1; i < zooms.length; i++) expect(zooms[i]!).toBeGreaterThanOrEqual(zooms[i - 1]! - 1e-9);
    const last = zooms.filter((z) => z < target.zoom).length - 1;
    const steps = zooms.slice(1).map((z, i) => z / zooms[i]!);
    expect(Math.max(...steps), "no frame jumps in scale").toBeLessThan(1.07);
    expect(last, "the zoom arrives on the move's own last frames").toBeGreaterThan(zooms.length - 6);
  });

  it("does not start its clock over frames still taken by the host's screen", async () => {
    const f = freeScene();
    void (f.sc.enterRegion as (id: string) => Promise<void>)("nelychbo");
    const real = performance.now;
    let clock = real.call(performance);
    performance.now = () => clock;
    try {
      for (const gap of [16, 16, 60, 16, 16, 90, 16]) { clock += gap; f.game.loop.now += gap; for (const s of [...f.steps]) s(); }
      expect(f.cam.zoom, "still at rest").toBe(1);
      // ...and not for good: the cap
      for (let i = 0; i < 20; i++) { clock += 60; f.game.loop.now += 60; for (const s of [...f.steps]) s(); }
      expect(f.cam.zoom, "moving by the cap").toBeGreaterThan(1);
    } finally { performance.now = real; }
  });

  it("a way back pressed during the flight waits for it, then flies home", async () => {
    const f = freeScene();
    const flying = (f.sc.enterRegion as (id: string) => Promise<void>)("nelychbo");
    const home = (f.sc.flyHome as () => Promise<void>)();
    await play(f, 750);
    await flying;
    await new Promise((ok) => setTimeout(ok, 0));
    expect(f.sc._busy, "the flight home has started").toBe(true);
    await play(f, 650);
    await home;
    expect(f.cam.zoom).toBe(1);
  });

  it("holdCloseUp stands there at once; not under a flight", () => {
    const f = freeScene();
    (f.sc.holdCloseUp as (id: string) => void)("nelychbo");
    const v = (f.sc.closeUpView as (id: string) => { zoom: number })("nelychbo");
    expect(f.cam.zoom).toBe(v.zoom);
    const g = freeScene();
    g.sc._busy = true;
    (g.sc.holdCloseUp as (id: string) => void)("nelychbo");
    expect(g.cam.zoom).toBe(1);
  });

  it("a region the host did not name flies as ever", async () => {
    const f = freeScene();
    expect((f.sc.closeUpView as (id: string) => unknown)("arena")).toBeNull();
  });
});

describe("a press on an open region", () => {
  it("flies onto a region with a screen of its own first, then hands it on", async () => {
    const { sc, cam, emitted } = scene({ flyInto: new Set(["nelychbo"]) });
    await (sc.enterRegion as (id: string) => Promise<void>)("nelychbo");
    expect(cam.moves).toHaveLength(1);
    const m = cam.moves[0]!;
    // to the island's middle, eased over 0.6-0.9 s
    expect([m.x, m.y]).toEqual([800, 712.5]);
    expect(m.ms).toBeGreaterThanOrEqual(600);
    expect(m.ms).toBeLessThanOrEqual(900);
    expect(m.zoom).toBeGreaterThan(1);
    expect(m.zoom).toBeLessThanOrEqual(MAP_MAX_ZOOM);
    expect(emitted).toEqual([["region:enter", "nelychbo"]]);
    expect((sc.input as { enabled: boolean }).enabled, "input back on after the flight").toBe(true);
  });

  it("hands a region without one (a Soon island) on at once, the camera still", async () => {
    const { sc, cam, emitted } = scene({ flyInto: new Set(["nelychbo"]) });
    await (sc.enterRegion as (id: string) => Promise<void>)("arena");
    expect(cam.moves).toEqual([]);
    expect(emitted).toEqual([["region:enter", "arena"]]);
  });

  it("takes no second press while a flight or a reveal runs", async () => {
    const { sc, emitted } = scene({ flyInto: new Set(["nelychbo"]), _busy: true });
    await (sc.enterRegion as (id: string) => Promise<void>)("nelychbo");
    expect(emitted).toEqual([]);
  });

  it("flies back out to the whole map, and only when it is in close", async () => {
    const { sc, cam } = scene({ flyInto: new Set(["nelychbo"]) });
    await (sc.flyHome as () => Promise<void>)();
    expect(cam.moves, "already at rest: nothing to do").toEqual([]);
    await (sc.enterRegion as (id: string) => Promise<void>)("nelychbo");
    await (sc.flyHome as () => Promise<void>)();
    expect(cam.moves[1]).toMatchObject({ x: 800, y: 450, zoom: 1 });
    expect(cam.zoom).toBe(1);
  });
});

describe("the whole island is the button", () => {
  /** Two regions on a tiny grid: nelychbo owns the left half's land, the right half is sea. */
  function islands(locked: string[] = []) {
    const zones: Array<{ cfg: { hitArea: Rect; hitAreaCallback: (a: Rect, x: number, y: number) => boolean }; on: Record<string, () => void> }> = [];
    const { sc } = scene({
      locked: new Set(locked),
      add: {
        zone: () => {
          const z = { cfg: null as never, on: {} as Record<string, () => void> };
          zones.push(z as never);
          const api = {
            setOrigin: () => api, setDepth: () => api,
            setInteractive: (cfg: never) => { z.cfg = cfg; return api; },
            on: (ev: string, fn: () => void) => { z.on[ev] = fn; return api; },
          };
          return api;
        },
      },
    });
    const W = 2048; // Start.js's measuring width (WORK_W)
    const workH = 4;
    const landOwner = new Uint8Array(W * workH);
    // nelychbo is REGIONS[0]: owner 1. Its bounds: x 0..9, y 0..3; land on x 0..4 only
    for (let y = 0; y < workH; y++) for (let x = 0; x < 5; x++) landOwner[y * W + x] = 1;
    const cache = { workH, landOwner, regionCanvases: { nelychbo: { bx0: 0, by0: 0, sw: 10, sh: 4 } } };
    (sc.buildIslandHits as (...a: unknown[]) => void)(cache, 0, 0, W, workH);
    return { sc, zones };
  }

  it("answers a press on the island's land, not on the sea in its bounds", () => {
    const { zones } = islands();
    expect(zones).toHaveLength(1);
    const { hitArea, hitAreaCallback } = zones[0]!.cfg;
    expect(hitAreaCallback(hitArea, 2, 1), "land").toBe(true);
    expect(hitAreaCallback(hitArea, 8, 1), "sea inside the bounds").toBe(false);
    expect(hitAreaCallback(hitArea, -1, 1), "outside").toBe(false);
  });

  it("takes no press on a locked island (only its plaque says locked)", () => {
    const { zones } = islands(["nelychbo"]);
    const { hitArea, hitAreaCallback } = zones[0]!.cfg;
    expect(hitAreaCallback(hitArea, 2, 1)).toBe(false);
  });

  it("enters the region on release, as the plaque does", async () => {
    const { sc, zones } = islands();
    const entered: string[] = [];
    sc.enterRegion = async (id: string) => { entered.push(id); };
    zones[0]!.on.pointerup!();
    expect(entered).toEqual(["nelychbo"]);
  });
});
