/**
 * The camera of the map in the village: its rules alone, then the mouse on a
 * stand-in scene and a real canvas element. It was also played live at four
 * window sizes; what can be held here is what each input may do.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- plain JS with no declarations, as Start.js
import { attachMapControls, mapCamera, PULL_PX, REST_ZOOM } from "./mapControls.js";

const W = 1920, H = 1080;
// Start.js's layout at 1920x1080: the 1.79 map covering the canvas
const MAP = { x: -8, y: 0, w: 1936, h: 1080 };
const insets = () => ({ left: 220, top: 76, right: 0, bottom: 0 });
const rules = () => mapCamera({ W, H, map: MAP, insets, maxZoom: 2 });
/** Where the map's box lands on screen under a view. */
const screenBox = (v: { x: number; y: number; zoom: number }) => ({
  l: W / 2 + (MAP.x - v.x) * v.zoom, t: H / 2 + (MAP.y - v.y) * v.zoom,
  r: W / 2 + (MAP.x + MAP.w - v.x) * v.zoom, b: H / 2 + (MAP.y + MAP.h - v.y) * v.zoom,
});

describe("the rest view", () => {
  it("stands on the map's bottom edge, closer than the cover fit: the north goes, the south stays", () => {
    const r = rules();
    const v = r.rest();
    const b = screenBox(v);
    expect(v.zoom).toBeCloseTo(r.minZoom() * REST_ZOOM);
    expect(REST_ZOOM, "closer than covering, or there is no north to lose").toBeGreaterThan(1);
    expect(b.b, "the map's foot on the window's").toBeCloseTo(H);
    expect(b.t, "its north cut off above the free area").toBeLessThan(76 - 100);
    expect(b.l).toBeLessThanOrEqual(220);
    expect(b.r).toBeGreaterThanOrEqual(W);
    expect((b.l + b.r) / 2, "centred on the free area, not the window").toBeCloseTo((220 + W) / 2);
  });
  it("is the free area's own: wider insets, a closer view", () => {
    const wide = mapCamera({ W, H, map: MAP, insets: () => ({ left: 600, top: 76, right: 0, bottom: 0 }), maxZoom: 2 });
    expect(wide.minZoom()).toBeCloseTo(Math.max((W - 600) / MAP.w, (H - 76) / MAP.h));
  });
});

describe("the limits", () => {
  it("zoom stays between the rest view and the wheel's limit", () => {
    const r = rules();
    expect(r.clamp({ zoom: 99, x: 900, y: 500 }).zoom).toBe(2);
    expect(r.clamp({ zoom: 0.01, x: 900, y: 500 }).zoom).toBeCloseTo(r.minZoom());
  });
  it("without a pull the map's edge never comes inside the free area", () => {
    const r = rules();
    for (const [x, y] of [[-5000, -5000], [5000, 5000]]) {
      const b = screenBox(r.clamp({ zoom: 1.2, x, y }));
      expect(b.l).toBeLessThanOrEqual(220 + 1e-6);
      expect(b.r).toBeGreaterThanOrEqual(W - 1e-6);
      expect(b.t).toBeLessThanOrEqual(76 + 1e-6);
      expect(b.b).toBeGreaterThanOrEqual(H - 1e-6);
    }
  });
  it("a pull goes a few px past the picture, the same on screen at every zoom", () => {
    const r = rules();
    expect(PULL_PX).toBeLessThanOrEqual(8);
    for (const zoom of [r.minZoom(), 1.2, 1.6, 2]) {
      const se = screenBox(r.clamp({ zoom, x: 9000, y: 9000 }, true));
      expect(se.b, `foot at zoom ${zoom}`).toBeCloseTo(H - PULL_PX);
      expect(se.r, `east at zoom ${zoom}`).toBeCloseTo(W - PULL_PX);
      const nw = screenBox(r.clamp({ zoom, x: -9000, y: -9000 }, true));
      expect(nw.t, `north at zoom ${zoom}`).toBeCloseTo(76 + PULL_PX);
      expect(nw.l, `west at zoom ${zoom}`).toBeCloseTo(220 + PULL_PX);
    }
  });
  it("zooming about a point keeps the point under the pointer", () => {
    const r = rules();
    const v = r.rest();
    const p = { x: 1400, y: 500 };
    const n = r.about(p, v, 1.5);
    const world = (u: typeof v) => ({ x: u.x + (p.x - W / 2) / u.zoom, y: u.y + (p.y - H / 2) / u.zoom });
    expect(world(n).x).toBeCloseTo(world(v).x);
    expect(world(n).y).toBeCloseTo(world(v).y);
  });
});

/** A scene with just what the controls touch; `tick` runs its update. */
function setup() {
  document.body.innerHTML = "";
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H, right: W, bottom: H, x: 0, y: 0, toJSON() {} });
  canvas.setPointerCapture = () => {};
  const updates = new Set<(t: number, dt: number) => void>();
  const onMouseMove = vi.fn();
  const scene: any = {
    scale: { width: W, height: H },
    map: { x: W / 2, y: H / 2, displayWidth: MAP.w, displayHeight: MAP.h },
    cameras: { main: { setZoom: vi.fn(), centerOn: vi.fn(), panEffect: { reset: vi.fn() }, zoomEffect: { reset: vi.fn() } } },
    events: {
      emit: vi.fn(),
      on: (e: string, f: (t: number, dt: number) => void) => { if (e === "update") updates.add(f); },
      off: (e: string, f: (t: number, dt: number) => void) => { if (e === "update") updates.delete(f); },
    },
    input: { manager: { mousePointer: {}, onMouseMove } },
    clearHover: vi.fn(),
  };
  const c = attachMapControls(scene, canvas, { insets, maxZoom: 2 });
  const tick = (ms: number) => { for (let t = 0; t < ms; t += 16) for (const f of updates) f(0, 16); };
  const ev = (type: string, x: number, y: number, target: EventTarget = canvas) =>
    target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
  return { scene, canvas, c, tick, ev, updates, onMouseMove };
}

describe("the mouse", () => {
  afterEach(() => vi.useRealTimers());

  it("the camera has its rest view before the first frame, and the scene knows it", () => {
    const { scene, c } = setup();
    expect(scene.restView).toEqual(c.view);
    expect(scene.cameras.main.setZoom).toHaveBeenCalledWith(c.view.zoom);
  });

  it("a press that moves is a drag: the map follows and the plaque under it is told so", () => {
    const { scene, c, ev } = setup();
    const before = c.view.x;
    ev("pointerdown", 900, 500);
    expect(scene.pressWasDrag()).toBe(false);
    ev("pointermove", 903, 500);
    expect(c.view.x, "under the threshold").toBe(before);
    ev("pointermove", 800, 500);
    expect(c.view.x).toBeGreaterThan(before);
    expect(scene.pressWasDrag()).toBe(true);
    expect(scene.clearHover).toHaveBeenCalled();
    ev("pointerup", 800, 500);
  });

  it("a press that stays put is no drag: the plaque acts", () => {
    const { scene, ev } = setup();
    ev("pointerdown", 900, 500);
    ev("pointerup", 900, 500);
    expect(scene.pressWasDrag()).toBe(false);
  });

  it("the wheel zooms in steps to the limit and out to the cover fit, past the rest view", () => {
    const { c, canvas, tick } = setup();
    const rest = rules().minZoom();
    const wheel = (deltaY: number) => canvas.dispatchEvent(new WheelEvent("wheel", { clientX: 900, clientY: 500, deltaY, cancelable: true }));
    for (let i = 0; i < 12; i++) wheel(-100);
    tick(2000);
    expect(c.view.zoom).toBe(2);
    for (let i = 0; i < 30; i++) wheel(100);
    tick(2000);
    expect(c.view.zoom).toBeCloseTo(rest);
  });

  it("a double click flies in over its frames, and again flies back to rest", () => {
    const { c, ev, tick } = setup();
    const rest = c.view.zoom;
    const dbl = () => { ev("pointerdown", 900, 500); ev("pointerup", 900, 500); ev("pointerdown", 900, 500); ev("pointerup", 900, 500); };
    dbl();
    expect(c.view.zoom, "a flight, not a jump").toBe(rest);
    tick(100);
    const mid = c.view.zoom;
    expect(mid).toBeGreaterThan(rest);
    tick(1000);
    expect(c.view.zoom).toBeGreaterThan(mid);
    const near = c.view.zoom;
    vi.spyOn(performance, "now").mockReturnValue(performance.now() + 1000);
    dbl();
    tick(1000);
    expect(c.view.zoom).toBeLessThan(near);
    expect(c.view.zoom).toBeCloseTo(rest);
  });

  it("the pointer at the free area's edge pans only after its dwell, and never past the map's edge", () => {
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(1000);
    const { c, canvas, tick } = setup();
    const move = (x: number, y: number) => canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, pointerType: "mouse", bubbles: true }));
    // closer than rest: there is somewhere to pan to
    const wheel = () => canvas.dispatchEvent(new WheelEvent("wheel", { clientX: 900, clientY: 500, deltaY: -100, cancelable: true }));
    wheel(); wheel(); wheel();
    tick(1000);
    move(W - 5, 500);
    const x0 = c.view.x;
    now.mockReturnValue(1100);
    tick(32);
    expect(c.view.x, "inside the dwell").toBe(x0);
    now.mockReturnValue(1400);
    tick(32);
    expect(c.view.x).toBeGreaterThan(x0);
    tick(20000);
    const b = screenBox(c.view);
    expect(b.r).toBeCloseTo(W);
    move(900, 500);
    const x1 = c.view.x;
    now.mockReturnValue(3000);
    tick(100);
    expect(c.view.x, "left the band: stops").toBe(x1);
  });

  it("the pointer over a panel never edge-pans the map under it", () => {
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(1000);
    const { c, canvas, tick } = setup();
    const panel = document.createElement("div");
    document.body.append(panel);
    for (let i = 0; i < 3; i++) canvas.dispatchEvent(new WheelEvent("wheel", { clientX: 900, clientY: 500, deltaY: -100, cancelable: true }));
    tick(1000);
    const x0 = c.view.x;
    panel.dispatchEvent(new PointerEvent("pointermove", { clientX: W - 5, clientY: 500, pointerType: "mouse", bubbles: true }));
    now.mockReturnValue(2000);
    tick(100);
    expect(c.view.x).toBe(x0);
  });

  it("leaving the canvas tells Phaser, which has no window listeners here: an island goes dark, and lights up again", () => {
    const { canvas, onMouseMove } = setup();
    canvas.dispatchEvent(new PointerEvent("pointerleave"));
    expect(onMouseMove).toHaveBeenCalledTimes(1);
    expect(onMouseMove.mock.calls[0]![0].pageX).toBeLessThan(0);
  });

  it("no input during a flight, a reveal or while inert", () => {
    const { scene, c, canvas, ev } = setup();
    const v = { ...c.view };
    scene._busy = true;
    ev("pointerdown", 900, 500);
    ev("pointermove", 500, 500);
    expect(c.view).toEqual(v);
    scene._busy = false;
    canvas.style.pointerEvents = "none";
    ev("pointerdown", 900, 500);
    ev("pointermove", 500, 500);
    expect(c.view).toEqual(v);
  });

  it("reset goes to rest at once and stops the camera's own effects; off leaves nothing listening", () => {
    const { scene, c, ev, tick, updates } = setup();
    const rest = { ...c.view };
    ev("pointerdown", 900, 500);
    ev("pointermove", 500, 500);
    ev("pointerup", 500, 500);
    c.reset();
    expect(c.view).toEqual(rest);
    expect(scene.cameras.main.panEffect.reset).toHaveBeenCalled();
    c.off();
    expect(updates.size).toBe(0);
    ev("pointerdown", 900, 500);
    ev("pointermove", 500, 500);
    tick(100);
    expect(c.view).toEqual(rest);
  });
});
