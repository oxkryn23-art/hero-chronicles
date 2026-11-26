/**
 * The map as a layer of the village (MapLayer.svelte): when its boot starts, what
 * a press does, and how it goes back to sleep. The scene and the flight are stand-ins
 * here; WorldMapScene.test.ts holds the boot, villageFly.test.ts the move's geometry,
 * tools/adventure_map/flight.cjs the real thing.
 */
import { render } from "@testing-library/svelte";
import { get } from "svelte/store";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fly = vi.hoisted(() => ({
  copies: [] as unknown[],
  runs: [] as Array<{ toMap: boolean; ms: number; land: () => void }>,
  seeks: [] as number[],
  views: [] as unknown[],
  log: [] as string[],
}));
vi.mock("./WorldMapScene.svelte", async () => {
  const { default: Stub } = await import("./test/MapSceneStub.svelte");
  return { default: Stub };
});
vi.mock("./world/idleSteps", () => ({ nextIdle: () => Promise.resolve() }));
vi.mock("./world/villageFly.js", () => ({
  copyVillageFrame: (scene: { villageSnapCopied?: boolean }) => { fly.copies.push(scene); fly.log.push("copy"); scene.villageSnapCopied = true; },
  villageFly: (_s: unknown, _c: unknown, _v: unknown, view: unknown) => {
    fly.views.push(view);
    return {
      seek: (p: number) => { fly.seeks.push(p); },
      clear: () => { fly.log.push("clear"); },
      run: (toMap: boolean, ms: number) => new Promise<void>((land) => { fly.log.push(`run ${toMap ? "map" : "village"}`); fly.runs.push({ toMap, ms, land }); }),
    };
  },
}));

import MapLayer from "./MapLayer.svelte";
import { mapApi, mapFlying, mapHost, mapReady, MAP_FLY_MS, NO_MAP_HOST, villageGame, villageHold } from "./world/sharedMap";

const account = { unlockedRegions: ["nelychbo"] };
const stub = () => (globalThis as any).__mapSceneStub as Record<string, any> | undefined;

/** A game whose events the test fires. */
function events() {
  const on = new Map<string, Set<() => void>>();
  const add = (e: string, f: () => void) => { if (!on.has(e)) on.set(e, new Set()); on.get(e)!.add(f); };
  return {
    on: add,
    off: (e: string, f: () => void) => { on.get(e)?.delete(f); },
    once: (e: string, f: () => void) => { const g = () => { on.get(e)?.delete(g); f(); }; add(e, g); },
    fire: (e: string) => { for (const f of [...(on.get(e) ?? [])]) f(); },
  };
}
/** The scene's api, as WorldMapScene binds it. */
function sceneApi(over: Record<string, unknown> = {}) {
  const ev = events();
  // a class, as the real scene is: Svelte's $state would proxy a plain object, the real scene it does not
  const scene: any = Object.assign(new (class Scene {})(), {
    villageFrame: { x: 0, y: 0, w: 10, h: 10 }, _busy: false, input: { enabled: true },
    cameras: { main: { midPoint: { x: 5, y: 6 }, zoom: 1.5, panEffect: { reset: vi.fn() }, zoomEffect: { reset: vi.fn() }, setZoom: vi.fn(), centerOn: vi.fn() } },
    home: () => ({ x: 1, y: 2, zoom: 0.9 }),
    villageSnap: { setVisible: vi.fn() },
    ...over,
  });
  return { scene, game: { events: ev }, controls: { reset: vi.fn() }, ev };
}
function villageStub() {
  const ev = events();
  return { events: ev, canvas: {}, scene: { getScenes: () => [{ cameras: { main: {} } }] } };
}
const settle = async () => { for (let i = 0; i < 8; i++) { await tick(); await Promise.resolve(); } };

let stage: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as any).__mapSceneStub = undefined;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  mapHost.set(NO_MAP_HOST);
  mapApi.set(null);
  villageGame.set(null);
  villageHold.set("none");
  mapFlying.set(false);
  fly.copies.length = fly.runs.length = fly.seeks.length = fly.views.length = fly.log.length = 0;
  stage = document.createElement("div");
  stage.className = "villagestage";
  document.body.append(stage);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

/** Mounted in the village with the map up and asleep, past its warm-up. */
async function upInVillage(over: Record<string, unknown> = {}) {
  const vg = villageStub();
  villageGame.set(vg);
  const r = render(MapLayer, { props: { account, villageUp: true, shown: false, live: false } });
  await vi.advanceTimersByTimeAsync(1300);
  const a = sceneApi(over);
  stub()!.setApi(a);
  mapApi.set(a);
  await settle();
  for (let i = 0; i < 10; i++) a.ev.fire("postrender");
  vg.events.fire("postrender");
  await vi.advanceTimersByTimeAsync(600);
  await settle();
  fly.log.length = fly.copies.length = fly.views.length = fly.seeks.length = 0;
  return { ...r, a, vg };
}
/** The press from App: it sets these before the screen changes. */
const pressToMap = async (r: { rerender: (p: object) => Promise<void> }) => {
  villageHold.set("awake"); mapFlying.set(true);
  await r.rerender({ shown: true, live: true });
  await settle();
};
const pressBack = async (r: { rerender: (p: object) => Promise<void> }) => {
  villageHold.set("sleep"); mapFlying.set(true);
  await r.rerender({ shown: false, live: false });
  await settle();
};

describe("the boot", () => {
  it("waits for the village, then for its first frames, then for idle", async () => {
    const { container, rerender } = render(MapLayer, { props: { account, villageUp: false, shown: false, live: false } });
    await vi.advanceTimersByTimeAsync(5000);
    expect(container.querySelector(".maplayer"), "the village is not up").toBeNull();
    await rerender({ villageUp: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(container.querySelector(".maplayer"), "the village's first frames come first").toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    expect(container.querySelector(".maplayer")).toBeTruthy();
    expect(stub()!.fill).toBe(true);
    expect(stub()!.awake, "booted asleep").toBe(false);
    expect(stub()!.rush, "nobody waits for it").toBe(false);
    expect(container.querySelector(".maplayer.on"), "hidden").toBeNull();
  });

  it("a press before that boots at once, and in a hurry", async () => {
    const { container } = render(MapLayer, { props: { account, villageUp: false, shown: true, live: true } });
    await settle();
    expect(container.querySelector(".maplayer.on")).toBeTruthy();
    expect(stub()!.rush).toBe(true);
    expect(stub()!.awake).toBe(true);
  });

  it("leaves the camera's rest view clear of the HUD's bar and menu", async () => {
    render(MapLayer, { props: { account, villageUp: false, shown: true, live: true } });
    await settle();
    expect(stub()!.insets).toEqual({ left: 220, top: 76, right: 0, bottom: 0 });
  });

  it("warms the flight up under the island's canvas, draws a while, and sleeps", async () => {
    const vg = villageStub();
    villageGame.set(vg);
    render(MapLayer, { props: { account, villageUp: true, shown: false, live: false } });
    await vi.advanceTimersByTimeAsync(1300);
    const a = sceneApi();
    stub()!.setApi(a);
    await settle();
    expect(stub()!.awake, "drawing").toBe(true);
    vg.events.fire("postrender");
    expect(fly.copies, "the frame's copy").toHaveLength(1);
    expect(fly.seeks).toEqual([0.1]);
    for (let i = 0; i < 10; i++) a.ev.fire("postrender");
    await vi.advanceTimersByTimeAsync(600);
    await settle();
    expect(stub()!.awake).toBe(false);
    expect(a.scene.cameras.main.setZoom, "back at rest").toHaveBeenCalledWith(0.9);
    expect(stage.style.visibility, "the village never moved aside").toBe("");
  });
});

describe("the press", () => {
  it("copies the village's next frame, then plays one 520 ms move; the village steps aside under it, not before", async () => {
    const r = await upInVillage();
    await pressToMap(r);
    expect(stub()!.awake, "woken by the press").toBe(true);
    expect(get(villageHold), "drawing until it is copied").toBe("awake");
    expect(fly.runs).toHaveLength(0);
    r.vg.events.fire("postrender");
    await settle();
    expect(fly.log).toEqual(["copy", "run map"]);
    expect(fly.runs[0]!.ms).toBe(MAP_FLY_MS);
    expect(MAP_FLY_MS).toBe(520);
    expect(get(villageHold), "frozen on it now").toBe("none");
    expect(r.a.scene._busy, "no press on the map under the move").toBe(true);
    expect(r.a.scene.input.enabled).toBe(false);
    expect(stage.style.visibility, "the map has not drawn that picture yet").toBe("");
    r.a.ev.fire("postrender");
    r.a.ev.fire("postrender");
    expect(stage.style.visibility).toBe("hidden");
    expect(fly.views[0], "landing on the camera's rest view").toEqual({ x: 1, y: 2, zoom: 0.9 });
    fly.runs[0]!.land();
    await settle();
    expect(fly.log).toContain("clear");
    expect(r.a.scene._busy).toBe(false);
    expect(r.a.scene.input.enabled).toBe(true);
    expect(get(mapFlying)).toBe(false);
  });

  it("back: the same move in reverse from wherever the camera is, on the frame already copied, and only then does the village return", async () => {
    const r = await upInVillage();
    await pressToMap(r);
    r.vg.events.fire("postrender");
    await settle();
    fly.runs[0]!.land();
    await settle();
    fly.log.length = fly.views.length = 0;
    await pressBack(r);
    expect(fly.log, "no second copy").toEqual(["run village"]);
    expect(fly.views[0]).toEqual({ x: 5, y: 6, zoom: 1.5 });
    expect(stage.style.visibility, "still the map's").toBe("hidden");
    expect(stub()!.awake, "awake until it has landed").toBe(true);
    expect(get(villageHold), "frozen until then").toBe("sleep");
    expect(r.a.controls.reset).not.toHaveBeenCalled();
    fly.runs[1]!.land();
    await settle();
    expect(stage.style.visibility).toBe("");
    expect(stub()!.awake).toBe(false);
    expect(r.a.controls.reset).toHaveBeenCalled();
    expect(get(villageHold)).toBe("none");
    expect(get(mapFlying)).toBe(false);
    expect(r.container.querySelector(".maplayer.on")).toBeNull();
  });

  it("back with no frame to land on (a battle's return, a lost context): one from the village first, then frozen again", async () => {
    const r = await upInVillage();
    await pressToMap(r);
    r.vg.events.fire("postrender");
    await settle();
    fly.runs[0]!.land();
    await settle();
    r.a.scene.villageSnapCopied = false;
    fly.log.length = 0;
    await pressBack(r);
    expect(get(villageHold)).toBe("awake");
    expect(fly.log, "not before it").toEqual([]);
    r.vg.events.fire("postrender");
    await settle();
    expect(fly.log).toEqual(["copy", "run village"]);
    expect(get(villageHold)).toBe("sleep");
  });

  it("a village that never draws does not hold the switch: past the limit, no flight", async () => {
    const r = await upInVillage();
    await pressToMap(r);
    await vi.advanceTimersByTimeAsync(300);
    await settle();
    expect(fly.runs).toHaveLength(0);
    expect(stage.style.visibility).toBe("hidden");
    expect(get(mapFlying)).toBe(false);
    expect(r.a.scene.input.enabled).toBe(true);
  });

  it("a press back during a move waits for it to land, then flies back: never two moves at once", async () => {
    const r = await upInVillage();
    await pressToMap(r);
    r.vg.events.fire("postrender");
    await settle();
    await pressBack(r);
    expect(fly.runs, "one at a time").toHaveLength(1);
    fly.runs[0]!.land();
    await settle();
    expect(fly.runs).toHaveLength(2);
    expect(fly.runs[1]!.toMap).toBe(false);
    fly.runs[1]!.land();
    await settle();
    expect(stage.style.visibility).toBe("");
    expect(get(mapFlying)).toBe(false);
  });

  it("reduced motion: the same steps, no time", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const r = await upInVillage();
    await pressToMap(r);
    r.vg.events.fire("postrender");
    await settle();
    expect(fly.runs[0]!.ms).toBe(0);
  });

  it("pressed before the map is up: Adventure's cover stands over it, nothing flies", async () => {
    const vg = villageStub();
    villageGame.set(vg);
    render(MapLayer, { props: { account, villageUp: true, shown: true, live: true } });
    await settle();
    const a = sceneApi();
    stub()!.setApi(a);
    mapApi.set(a);
    await settle();
    expect(fly.runs).toHaveLength(0);
    expect(stage.style.visibility).toBe("hidden");
    expect(get(mapFlying)).toBe(false);
  });

  it("no island on the map (its files did not arrive): the plain switch", async () => {
    const r = await upInVillage({ villageFrame: undefined });
    await pressToMap(r);
    expect(fly.runs).toHaveLength(0);
    expect(stage.style.visibility).toBe("hidden");
    expect(get(mapFlying)).toBe(false);
  });

  it("a machine that drew too few frames in the warm-up does not fly: 1-3 frames of a flight are a jump after a long wait", async () => {
    const vg = villageStub();
    villageGame.set(vg);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = render(MapLayer, { props: { account, villageUp: true, shown: false, live: false } });
    await vi.advanceTimersByTimeAsync(1300);
    const a = sceneApi();
    stub()!.setApi(a);
    mapApi.set(a);
    await settle();
    for (let i = 0; i < 3; i++) a.ev.fire("postrender");
    await vi.advanceTimersByTimeAsync(600);
    await settle();
    await pressToMap(r);
    expect(fly.runs).toHaveLength(0);
    expect(stage.style.visibility).toBe("hidden");
    expect(warn).toHaveBeenCalled();
  });
});

describe("what it passes on", () => {
  it("a window over the map: inert, at the village's under-window rate", async () => {
    const { rerender } = render(MapLayer, { props: { account, villageUp: true, shown: true, live: true } });
    await settle();
    mapHost.set({ ...NO_MAP_HOST, inert: false });
    await settle();
    expect(stub()!.inert).toBe(false);
    expect(stub()!.underWindow).toBe(false);
    await rerender({ live: false });
    await settle();
    expect(stub()!.inert).toBe(true);
    expect(stub()!.underWindow).toBe(true);
  });

  it("no press on the map while the camera moves", async () => {
    render(MapLayer, { props: { account, villageUp: true, shown: true, live: true } });
    await settle();
    mapHost.set({ ...NO_MAP_HOST, inert: false });
    mapFlying.set(true);
    await settle();
    expect(stub()!.inert).toBe(true);
  });

  it("presses go to whichever Adventure is open, and to nobody once none is; its close-ups reach the map", async () => {
    const onEnter = vi.fn();
    render(MapLayer, { props: { account, villageUp: true, shown: true, live: true } });
    await settle();
    mapHost.set({ ...NO_MAP_HOST, onEnter, closeUps: { nelychbo: 0.5 } });
    await settle();
    stub()!.onEnter("nelychbo");
    expect(onEnter).toHaveBeenCalledWith("nelychbo");
    expect(stub()!.closeUps).toEqual({ nelychbo: 0.5 });
    mapHost.set(NO_MAP_HOST);
    await settle();
    expect(() => { stub()!.onEnter("nelychbo"); }).not.toThrow();
    expect(onEnter).toHaveBeenCalledTimes(1);
  });

  it("ready and lost reach the store Adventure's cover reads; a battle clears everything for the next boot", async () => {
    const { unmount } = render(MapLayer, { props: { account, villageUp: true, shown: true, live: true } });
    await settle();
    stub()!.onReady();
    expect(get(mapReady)).toBe(true);
    stub()!.onLost();
    expect(get(mapReady)).toBe(false);
    stub()!.onReady();
    mapFlying.set(true);
    villageHold.set("sleep");
    unmount();
    expect(get(mapReady)).toBe(false);
    expect(get(mapApi)).toBeNull();
    expect(get(mapFlying)).toBe(false);
    expect(get(villageHold)).toBe("none");
  });
});
