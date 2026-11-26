/**
 * The camera's move between the village and the map: one curve, about one point
 * (the developer's pick, 2026-10-30). What a test can hold is the geometry; whether it
 * draws the village at all only a look can say (tools/adventure_map/flight.cjs --shots):
 * a version with perfect numbers once drew black.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain JS with no declarations, as Start.js
import { cameraAt, easeInOut, viewOverVillage } from "./villageFly.js";

const a = { x: 1400, y: 680, zoom: 9 };
const b = { x: 840, y: 500, zoom: 0.93 };
const W = 1920, H = 1080;
/** Where the camera `v` draws the world point `p`. */
const onScreen = (v: { x: number; y: number; zoom: number }, p: { x: number; y: number }) => ({
  x: W / 2 + (p.x - v.x) * v.zoom, y: H / 2 + (p.y - v.y) * v.zoom,
});

describe("the curve", () => {
  it("is ease-in-out: rests at both ends, symmetric", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5);
    expect(easeInOut(0.1)).toBeLessThan(0.1);
    expect(easeInOut(0.1) + easeInOut(0.9)).toBeCloseTo(1);
  });
});

describe("the move", () => {
  it("starts exactly over the village and ends exactly on the map's view", () => {
    for (const [e, v] of [[0, a], [1, b]] as const) {
      const c = cameraAt(a, b, e);
      expect(c.zoom).toBeCloseTo(v.zoom);
      expect(c.x).toBeCloseTo(v.x);
      expect(c.y).toBeCloseTo(v.y);
    }
  });
  it("is a pure zoom: one world point keeps its place on screen throughout, no arc, no second motion", () => {
    const span = a.zoom - b.zoom;
    const F = { x: (a.zoom * a.x - b.zoom * b.x) / span, y: (a.zoom * a.y - b.zoom * b.y) / span };
    const at0 = onScreen(a, F);
    for (const e of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const p = onScreen(cameraAt(a, b, e), F);
      expect(p.x).toBeCloseTo(at0.x);
      expect(p.y).toBeCloseTo(at0.y);
    }
  });
  it("zooms by log-zoom: every equal step of the curve scales by the same factor", () => {
    const r1 = cameraAt(a, b, 0.25).zoom / cameraAt(a, b, 0).zoom;
    const r2 = cameraAt(a, b, 0.75).zoom / cameraAt(a, b, 0.5).zoom;
    expect(r1).toBeCloseTo(r2);
  });
});

describe("over the village", () => {
  const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
  const scene = (frame = { x: 1000, y: 600, w: 256, h: 144 }) => ({
    scale: { width: W, height: H },
    game: { canvas: { getBoundingClientRect: () => rect(0, 0, W, H) } },
    villageFrame: frame,
  });
  const canvas = { width: 2560, height: 1440, getBoundingClientRect: () => rect(0, 0, W, H) };

  it("the frozen frame covers exactly the rectangle the village's canvas stands in", () => {
    const v = viewOverVillage(scene(), canvas, { zoom: 1, scrollX: 0, scrollY: 0 });
    const tl = onScreen(v, { x: v.frame.x, y: v.frame.y });
    const br = onScreen(v, { x: v.frame.x + v.frame.w, y: v.frame.y + v.frame.h });
    expect(tl.x).toBeCloseTo(0);
    expect(tl.y).toBeCloseTo(0);
    expect(br.x).toBeCloseTo(W);
    expect(br.y).toBeCloseTo(H);
  });
  it("the move lands where the world says the village's picture lies: its frame on the map", () => {
    const F = { x: 1000, y: 600, w: 256, h: 144 };
    const v = viewOverVillage(scene(F), canvas, { zoom: 1, scrollX: 0, scrollY: 0 });
    expect(v.frame).toMatchObject({ x: F.x, y: F.y, w: F.w, h: F.h });
  });
  it("a village zoomed in before the press starts the move closer in, at that very view", () => {
    const plain = viewOverVillage(scene(), canvas, { zoom: 1, scrollX: 0, scrollY: 0 });
    const close = viewOverVillage(scene(), canvas, { zoom: 1.5, scrollX: 0, scrollY: 0 });
    expect(close.zoom).toBeCloseTo(plain.zoom * 1.5);
  });
});

describe("the shader", () => {
  it("has its texture data: without it the texture is incomplete and draws black", () => {
    const src = readFileSync(resolve(process.cwd(), "src/lib/world/villageFly.js"), "utf8");
    expect(src).toContain(`{ min: "linear", mag: "linear", wrapS: "clamp", wrapT: "clamp" }`);
  });
});
