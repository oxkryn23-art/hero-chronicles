import { describe, it, expect, beforeEach } from "vitest";
import {
  OFFICIAL_KEY,
  readOfficialScene,
  publishOfficialScene,
  readOfficialScenes,
  depthT,
  depthScaleAt,
  stageIdForNelychbo,
  projectPoint,
  projectFigureFeet,
  projectMap,
  _resetOfficialCache,
  type OfficialScene,
} from "./officialScene";

const scene = (bg: string): OfficialScene => ({
  bg,
  cam: { zoom: 1, panX: 0, panY: 0 },
  ground: { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 },
  shadow: { opacity: 0.5, size: 1 },
  heroes: [{ id: "aqua", slot: 0, x: -4.2, y: -3.6, scaleMult: 1, rotDeg: 0 }],
  enemies: [{ id: "skeleton", slot: 0, x: 1.6, y: -0.4, scaleMult: 1.2, rotDeg: 30 }],
  savedAt: 1234,
});

describe("officialScene store", () => {
  beforeEach(() => { localStorage.clear(); _resetOfficialCache(); });

  it("publish then read round-trips a scene keyed by stage id", () => {
    publishOfficialScene("nelychbo-1", scene("/bg/official/map_02.jpg"));
    const got = readOfficialScene("nelychbo-1");
    expect(got?.bg).toBe("/bg/official/map_02.jpg");
    expect(got?.heroes[0]?.id).toBe("aqua");
    expect(got?.enemies[0]?.rotDeg).toBe(30);
  });

  it("absent stage reads null (battle falls back to its own arena)", () => {
    expect(readOfficialScene("nelychbo-5")).toBeNull();
  });

  it("keeps multiple stages independent", () => {
    publishOfficialScene("nelychbo-1", scene("a.jpg"));
    publishOfficialScene("nelychbo-8", scene("b.jpg"));
    expect(readOfficialScene("nelychbo-1")?.bg).toBe("a.jpg");
    expect(readOfficialScene("nelychbo-8")?.bg).toBe("b.jpg");
    expect(Object.keys(readOfficialScenes())).toHaveLength(2);
  });

  it("re-publishing a stage overwrites it", () => {
    publishOfficialScene("nelychbo-1", scene("old.jpg"));
    publishOfficialScene("nelychbo-1", scene("new.jpg"));
    expect(readOfficialScene("nelychbo-1")?.bg).toBe("new.jpg");
  });

  it("survives corrupt storage without throwing", () => {
    localStorage.setItem(OFFICIAL_KEY, "{not json");
    expect(readOfficialScene("nelychbo-1")).toBeNull();
    expect(readOfficialScenes()).toEqual({});
  });
});

describe("depth band (shared editor/battle math)", () => {
  const g = { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 };
  it("clamps t to [0,1] across the band", () => {
    expect(depthT(g, 10)).toBe(1); // above top → far
    expect(depthT(g, -10)).toBe(0); // below bottom → near
    expect(depthT(g, g.groundBottom)).toBe(0);
    expect(depthT(g, g.groundTop)).toBe(1);
  });
  it("scales near→far across the band", () => {
    expect(depthScaleAt(g, g.groundBottom)).toBeCloseTo(1.15);
    expect(depthScaleAt(g, g.groundTop)).toBeCloseTo(0.55);
  });
});

describe("ortho projection (world → viewport)", () => {
  const cam = { zoom: 1, panX: 0, panY: 0 };
  it("centre of the world (pan 0) projects to viewport centre", () => {
    const p = projectPoint(cam, 1.78, 0, 0);
    expect(p.fx).toBeCloseTo(0.5);
    expect(p.fy).toBeCloseTo(0.5);
  });
  it("+y is UP (smaller fy) and +x is RIGHT (larger fx)", () => {
    expect(projectPoint(cam, 1.78, 0, 4).fy).toBeLessThan(0.5); // high on map
    expect(projectPoint(cam, 1.78, 3, 0).fx).toBeGreaterThan(0.5); // right of map
  });
  it("pan shifts everything together", () => {
    const a = projectPoint({ zoom: 1, panX: 2, panY: 0 }, 1.78, 2, 0);
    expect(a.fx).toBeCloseTo(0.5); // the panned-to point is centre
  });
  it("map box has the image aspect (undistorted with object-fit:fill)", () => {
    const m = projectMap(cam, 1.78, 1.78); // viewport aspect == map aspect
    // at zoom 1 the map fills the height exactly, width == height*mapAspect
    expect(m.heightPct).toBeCloseTo(100);
    expect(m.widthPct).toBeCloseTo(100); // aspect==mapAspect → also fills width
    expect(m.leftPct).toBeCloseTo(0);
    expect(m.topPct).toBeCloseTo(0);
  });
  it("wider viewport than map → map letterboxed horizontally (centred, <100% wide)", () => {
    const m = projectMap(cam, 2.5, 1.78);
    expect(m.widthPct).toBeLessThan(100);
    expect(m.leftPct).toBeGreaterThan(0); // centred, gap on the sides
    expect(m.heightPct).toBeCloseTo(100); // still fills height
  });
  it("projectFigureFeet returns feet %-pos + depth-scaled size", () => {
    const scene = {
      cam,
      ground: { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 },
    } as OfficialScene;
    const mapAspect = 1.78;
    const map = projectMap(cam, 1.78, mapAspect);
    const near = projectFigureFeet(scene, { id: "a", slot: 0, x: 0, y: -4.8, scaleMult: 1, rotDeg: 0 }, mapAspect, map);
    const far = projectFigureFeet(scene, { id: "b", slot: 0, x: 0, y: 1.3, scaleMult: 1, rotDeg: 0 }, mapAspect, map);
    expect(near.scale).toBeCloseTo(1.15); // nearest → biggest
    expect(far.scale).toBeCloseTo(0.55); // farthest → smallest
    expect(near.topPct).toBeGreaterThan(far.topPct); // near lower on screen
    expect(near.leftPct).toBeCloseTo(50); // x=0 → horizontal centre
  });

  // The responsiveness pass (2026-08-25): projectFigureFeet was rewritten to
  // position a figure as a fraction of the SAME map box projectMap computes,
  // instead of independently re-deriving via a separate projectPoint call.
  // These two tests are the proof that this refactor changed NOTHING about
  // the numbers — only the dependency structure.
  it("matches the OLD independently-derived projectPoint formula, for arbitrary cam values", () => {
    const groundArb = { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 };
    const cams = [
      { zoom: 1, panX: 0, panY: 0 },
      { zoom: 1.4, panX: 1.2, panY: -0.6 },
      { zoom: 0.8, panX: -3.1, panY: 2.4 },
    ];
    const aspects = [1.0, 1.78, 2.5, 0.5625];
    const mapAspect = 2.3333; // matches the real nelychbo-1-1 bg (3808x1632)
    const fig = { id: "x", slot: 0, x: -7.5482, y: -2.6718, scaleMult: 1, rotDeg: 0 };
    for (const cam of cams) {
      for (const aspect of aspects) {
        const scene = { cam, ground: groundArb } as OfficialScene;
        // OLD formula: figure positioned independently via its own projectPoint call.
        const oldP = projectPoint(cam, aspect, fig.x, fig.y);
        const oldLeftPct = oldP.fx * 100;
        const oldTopPct = oldP.fy * 100;
        // NEW formula: figure positioned as a fraction of the map box.
        const map = projectMap(cam, aspect, mapAspect);
        const newP = projectFigureFeet(scene, fig, mapAspect, map);
        expect(newP.leftPct).toBeCloseTo(oldLeftPct, 6);
        expect(newP.topPct).toBeCloseTo(oldTopPct, 6);
      }
    }
  });

  it("a figure's fraction across the map is the SAME at every aspect ratio (composition never deforms)", () => {
    const groundArb = { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 };
    const camReal = { zoom: 1, panX: 0, panY: 0 }; // the real nelychbo-1-1 cam
    const mapAspect = 2.3333;
    const fig = { id: "ryass", slot: 0, x: -7.5482, y: -2.6718, scaleMult: 1, rotDeg: 0 };
    const scene = { cam: camReal, ground: groundArb } as OfficialScene;
    const ratios = [16 / 9, 21 / 9, 4 / 3, 1, 9 / 16];
    const fractions = ratios.map((aspect) => {
      const map = projectMap(camReal, aspect, mapAspect);
      const p = projectFigureFeet(scene, fig, mapAspect, map);
      return (p.leftPct - map.leftPct) / map.widthPct; // fraction across the map box
    });
    for (const f of fractions) expect(f).toBeCloseTo(fractions[0]!, 6);
  });
});

describe("stageIdForNelychbo", () => {
  it("maps + clamps stage number to a nelychbo stage id", () => {
    expect(stageIdForNelychbo(1)).toBe("nelychbo-1");
    expect(stageIdForNelychbo(8)).toBe("nelychbo-8");
    expect(stageIdForNelychbo(0)).toBe("nelychbo-1");
    expect(stageIdForNelychbo(99)).toBe("nelychbo-8");
  });
});
