/**
 * THE BATTLE'S BACKDROP COVERS THE VIEW (2026-10-12). The ortho camera fits
 * the map's height to the view, so on a view wider than the map - 2.1:1, 21:9,
 * a phone on its side - there were bars left and right, in the battle and in
 * Sprite Lab. coverMapBox grows the PICTURE's box only; the figures stay on
 * projectMap's box, and where the map covers already the two are one box.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COVER_GROUND_BIAS, coverMapBox, coverMapPlane, projectFigureFeet, projectMap, type OfficialScene } from "./officialScene";
import { COVER_Y, coverBox } from "./combat/groundShadow";

const CAM = { zoom: 1, panX: 0, panY: 0 };
const MAPS = { "map_idea_09 (2000x1109)": 2000 / 1109, "map_03 (3808x1632)": 3808 / 1632 };
const VIEWS = { "16:9": 16 / 9, "16:10": 16 / 10, "2.1:1": 2.1, "21:9": 2560 / 1080, "phone on its side": 844 / 390, "4:3": 4 / 3 };
const EPS = 1e-9;

describe("coverMapBox", () => {
  for (const [mapName, mapAspect] of Object.entries(MAPS)) {
    for (const [viewName, aspect] of Object.entries(VIEWS)) {
      it(`${mapName} covers a ${viewName} view, its own aspect kept`, () => {
        const c = coverMapBox(projectMap(CAM, aspect, mapAspect));
        expect(c.leftPct).toBeLessThanOrEqual(EPS);
        expect(c.topPct).toBeLessThanOrEqual(EPS);
        expect(c.leftPct + c.widthPct).toBeGreaterThanOrEqual(100 - EPS);
        expect(c.topPct + c.heightPct).toBeGreaterThanOrEqual(100 - EPS);
        // the box's own aspect in pixels: (width% x aspect) / height% - the picture's, undistorted
        expect((c.widthPct * aspect) / c.heightPct).toBeCloseTo(mapAspect, 9);
      });
    }
  }

  it("leaves a box that covers already exactly as it is - 16:9 does not change", () => {
    const box = projectMap(CAM, 16 / 9, MAPS["map_idea_09 (2000x1109)"]);
    expect(coverMapBox(box)).toBe(box);
    // a zoomed-in camera covers too, and keeps its own crop
    const zoomed = projectMap({ zoom: 1.4, panX: 0.3, panY: -0.2 }, 16 / 9, MAPS["map_idea_09 (2000x1109)"]);
    expect(coverMapBox(zoomed)).toBe(zoomed);
  });

  it("crops more sky than ground: the middle, moved a little down", () => {
    const c = coverMapBox(projectMap(CAM, 2560 / 1080, MAPS["map_idea_09 (2000x1109)"]));
    const cropTop = -c.topPct;
    const cropBottom = c.topPct + c.heightPct - 100;
    expect(cropBottom).toBeGreaterThan(0);
    expect(cropTop).toBeGreaterThan(cropBottom);
    // and by the bias: the bottom keeps (1 - bias) of its half
    expect(cropBottom / (cropTop + cropBottom)).toBeCloseTo(0.5 * (1 - COVER_GROUND_BIAS), 9);
  });

  it("never moves a figure: they stand on projectMap's box, not the picture's", () => {
    const scene = {
      bg: "", cam: CAM, ground: { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 }, shadow: { opacity: 0.35, size: 1 },
      heroes: [], enemies: [], savedAt: 0,
    } as OfficialScene;
    const fig = { id: "flena", slot: 0, x: -5.75, y: -2.92, scaleMult: 1, rotDeg: 0 };
    const aspect = 2560 / 1080;
    const map = projectMap(CAM, aspect, MAPS["map_idea_09 (2000x1109)"]);
    const before = projectFigureFeet(scene, fig, MAPS["map_idea_09 (2000x1109)"], map);
    coverMapBox(map); // pure: the box it is handed is not touched
    expect(projectFigureFeet(scene, fig, MAPS["map_idea_09 (2000x1109)"], map)).toEqual(before);
  });
});

describe("coverMapPlane (Sprite Lab's Three.js map)", () => {
  it("does nothing where the map covers already", () => {
    expect(coverMapPlane(CAM, 16 / 9, MAPS["map_idea_09 (2000x1109)"])).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it("grows the plane to the view's width on 21:9, centred across and lifted to keep the ground", () => {
    const mapAspect = MAPS["map_idea_09 (2000x1109)"];
    const aspect = 2560 / 1080;
    const p = coverMapPlane(CAM, aspect, mapAspect);
    expect(p.scale).toBeCloseTo(aspect / mapAspect, 9);
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeGreaterThan(0); // moved up: more of the picture's bottom in view
    // the same crop as the battle's <img>: the plane's top edge where coverMapBox puts the box's top
    const c = coverMapBox(projectMap(CAM, aspect, mapAspect));
    const topWorld = p.y + (10 * p.scale) / 2;
    expect(5 - (c.topPct / 100) * 10).toBeCloseTo(topWorld, 9);
  });
});

describe("the no-scene backdrop crops the same way", () => {
  it("app.css's object-position is COVER_GROUND_BIAS's, and coverBox places the light by it", () => {
    const css = readFileSync("src/app.css", "utf8");
    const rule = css.match(/\.ortho-map\s*\{[^}]*object-position:\s*50%\s+([\d.]+)%/);
    expect(rule, ".ortho-map object-position").not.toBeNull();
    expect(Number(rule![1]) / 100).toBeCloseTo(COVER_Y, 9);
    const box = coverBox(2560 / 1080, 16 / 9);
    expect(box.top).toBeCloseTo((1 - box.height) * COVER_Y, 9);
  });
});
