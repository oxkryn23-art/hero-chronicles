/**
 * Sprite Lab in the fight's box (labPort.ts, 2026-11-11). The reference is figureOnPicture
 * (combat/onPicture.ts) - the battle's own layout functions, which arenaPlacement.test.ts holds to
 * what the renderer DREW - never this module's own arithmetic: a figure at world x, y in the lab,
 * on the map plane the lab places, must stand on the same share of the picture as in the fight.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LAB_PREVIEWS, barWarnings, labFit, labFrame, labMapPlane, labPreview, previewStage, safeBand } from "./labPort";
import { pcMapRect } from "./pcLayout";
import { figureOnPicture } from "./combat/onPicture";
import type { OfficialScene } from "./officialScene";

const doc = JSON.parse(readFileSync(resolve(__dirname, "../../../content/officialScenes.json"), "utf8"));
const ALL: Record<string, OfficialScene> = doc.officialScenes ?? doc;
const DUNGEON = JSON.parse(readFileSync(resolve(__dirname, "combat/dungeonPlacement.fixture.json"), "utf8")) as { scenes: Record<string, { mapAspect: number }> };
const KEYS = Object.keys(ALL).filter((k) => /^nelychbo-\d+-\d+$/.test(k));

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

describe("the previews and the frame", () => {
  it("1920x1080 is the box the fight stands in: 1700x1004", () => {
    expect(previewStage(labPreview("1920x1080"))).toEqual({ w: 1700, h: 1004, port: true });
    for (const p of LAB_PREVIEWS.filter((x) => x.port)) {
      const r = pcMapRect(p.w, p.h);
      expect(previewStage(p)).toEqual({ w: r.width, h: r.height, port: true });
    }
  });
  it("the phone is the whole 16:9 landscape stage, with no box", () => {
    expect(previewStage(labPreview("phone"))).toEqual({ w: 1920, h: 1080, port: false });
  });
  it("an unknown or missing id is the 1920 preview", () => {
    expect(labPreview("nope").id).toBe("1920x1080");
    expect(labPreview(null).id).toBe("1920x1080");
  });
  it("in a window of the previewed size the frame IS the game's box, to the pixel", () => {
    for (const p of LAB_PREVIEWS.filter((x) => x.port)) expect(labFrame(p, p.w, p.h)).toEqual(pcMapRect(p.w, p.h));
  });
  it("in another window: the same box scaled, its shape kept", () => {
    for (const p of LAB_PREVIEWS) {
      const st = previewStage(p), f = labFrame(p, 2560, 1300);
      expect(f.width / f.height).toBeCloseTo(st.w / st.h, 9);
      expect(f.left).toBeGreaterThanOrEqual(0);
      expect(f.left + f.width).toBeLessThanOrEqual(2560 + 1e-9);
      expect(f.top + f.height).toBeLessThanOrEqual(1300 + 1e-9);
    }
  });
  it("in the room the panels leave: the stage's shape, whole, filling one side, centred", () => {
    for (const area of [{ left: 288, top: 26, width: 1363, height: 1054 }, { left: 220, top: 26, width: 936, height: 742 }, { left: 26, top: 40, width: 400, height: 900 }]) {
      for (const p of LAB_PREVIEWS) {
        const st = previewStage(p), f = labFit(p, area);
        expect(f.width / f.height).toBeCloseTo(st.w / st.h, 9);
        expect(f.left).toBeGreaterThanOrEqual(area.left - 1e-9);
        expect(f.top).toBeGreaterThanOrEqual(area.top - 1e-9);
        expect(f.left + f.width).toBeLessThanOrEqual(area.left + area.width + 1e-9);
        expect(f.top + f.height).toBeLessThanOrEqual(area.top + area.height + 1e-9);
        expect(Math.max(f.width / area.width, f.height / area.height)).toBeCloseTo(1, 9);
        expect(f.left - area.left).toBeCloseTo(area.left + area.width - (f.left + f.width), 9);
        expect(f.top - area.top).toBeCloseTo(area.top + area.height - (f.top + f.height), 9);
      }
    }
  });
});

describe("every published scene: a figure on the lab's picture where the fight has it", () => {
  it("covers every Nelychbo scene", () => expect(KEYS.length).toBeGreaterThanOrEqual(22));
  for (const key of KEYS) {
    it.each(LAB_PREVIEWS.map((p) => [p.id]))(`${key} at %s`, (id) => {
      const scene = ALL[key]!, aspect = DUNGEON.scenes[key]!.mapAspect;
      const stage = previewStage(labPreview(id));
      const plane = labMapPlane(scene.cam, aspect, stage);
      const pw = 10 * aspect * plane.sx, ph = 10 * plane.sy;
      // the picture keeps its shape, and the lab's view is the stage: 10 / zoom world units tall, stage.w / stage.h wide
      expect(pw / ph).toBeCloseTo(aspect, 9);
      const viewW = (10 * stage.w) / stage.h / scene.cam.zoom, viewH = 10 / scene.cam.zoom;
      // the picture covers the view, as the fight's does
      expect(plane.x - pw / 2).toBeLessThanOrEqual(scene.cam.panX - viewW / 2 + 1e-9);
      expect(plane.x + pw / 2).toBeGreaterThanOrEqual(scene.cam.panX + viewW / 2 - 1e-9);
      expect(plane.y + ph / 2).toBeGreaterThanOrEqual(scene.cam.panY + viewH / 2 - 1e-9);
      expect(plane.y - ph / 2).toBeLessThanOrEqual(scene.cam.panY - viewH / 2 + 1e-9);
      let checked = 0;
      for (const [figs, kind] of [[scene.heroes, "hero"], [scene.enemies, "monster"]] as const) {
        for (const f of figs) {
          const fight = figureOnPicture(scene, f, kind, aspect, stage);
          // the lab draws the feet where they are stored (it moves nothing): the place before keepInsideBox
          if (fight.moved) continue;
          expect((f.x - (plane.x - pw / 2)) / pw, `${key} ${kind} ${f.slot} x`).toBeCloseTo(fight.x, 9);
          expect(((plane.y + ph / 2) - f.y) / ph, `${key} ${kind} ${f.slot} y`).toBeCloseTo(fight.y, 9);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
    });
  }
});

describe("the HP-bar margin: a warning, read off the fight's own keepInsideBox", () => {
  it("names exactly the figures the fight moves in, at every preview, on every scene", () => {
    const got: string[] = [], want: string[] = [];
    for (const key of KEYS) {
      const scene = ALL[key]!, aspect = DUNGEON.scenes[key]!.mapAspect;
      for (const p of LAB_PREVIEWS) {
        const stage = previewStage(p);
        for (const w of barWarnings(scene, aspect, stage)) got.push(`${key} ${w.side} ${w.slot} ${p.id}`);
        for (const [figs, side, kind] of [[scene.heroes, "hero", "hero"], [scene.enemies, "enemy", "monster"]] as const)
          for (const f of figs) if (figureOnPicture(scene, f, kind, aspect, stage).moved) want.push(`${key} ${side} ${f.slot} ${p.id}`);
      }
    }
    expect(got.sort()).toEqual(want.sort());
    // arenaPlacement.test.ts's list: nobody (until 2026-11-12 nelychbo-8-2's far-left hero at 1366x768,
    // whose bar crossed the side by 0.6 px; the developer moved it in)
    expect(got).toEqual([]);
  });
  it("says how far, in px of the previewed window, and which way", () => {
    // nelychbo-8-2 with its far-left hero pushed off the box's left side, 1 and 2 world units
    const aspect = DUNGEON.scenes["nelychbo-8-2"]!.mapAspect, stage = previewStage(labPreview("1366x768"));
    const base = ALL["nelychbo-8-2"]!, far = base.heroes.reduce((a, b) => (b.x < a.x ? b : a));
    const pushed = (d: number): OfficialScene => ({ ...base, heroes: base.heroes.map((f) => (f === far ? { ...f, x: f.x - 3 - d } : f)) });
    const [w1] = barWarnings(pushed(0), aspect, stage), [w2] = barWarnings(pushed(1), aspect, stage);
    expect(w1!.slot).toBe(far.slot);
    expect(w1!.movedPx).toBeGreaterThan(0); // moved right, off the left edge
    expect(w2!.movedPx).toBeGreaterThan(w1!.movedPx); // the further out, the further in
    // where it lands: keepInsideBox keeps its bar a 12 field-px margin from the side, at the box's scale - the fight's own place
    const fig = pushed(0).heroes.find((f) => f.slot === far.slot)!;
    const fight = figureOnPicture(pushed(0), fig, "hero", aspect, stage);
    expect(fight.moved).toBe(true);
    expect(fight.bar.l).toBeCloseTo(12 * (stage.h / 1080), 0);
  });
  it("the band: a figure inside it stands moved, one outside does not; none on the phone", () => {
    expect(safeBand(previewStage(labPreview("phone")))).toBeNull();
    for (const p of LAB_PREVIEWS.filter((x) => x.port)) {
      const b = safeBand(previewStage(p))!;
      expect(b.lo).toBeGreaterThan(0);
      expect(b.hi).toBeLessThan(100);
      expect(b.lo).toBeCloseTo(100 - b.hi, 9); // symmetric about the box's middle
    }
  });
  it("nothing on the phone, where no box moves anybody", () => {
    for (const key of KEYS) expect(barWarnings(ALL[key]!, DUNGEON.scenes[key]!.mapAspect, previewStage(labPreview("phone")))).toEqual([]);
  });
});

describe("the lab's view only reads a scene", () => {
  it("every scene, frozen, through every preview: nothing thrown, nothing changed", () => {
    const before = JSON.stringify(ALL);
    for (const key of KEYS) {
      const scene = deepFreeze(structuredClone(ALL[key]!));
      for (const p of LAB_PREVIEWS) {
        labMapPlane(scene.cam, DUNGEON.scenes[key]!.mapAspect, previewStage(p));
        barWarnings(scene, DUNGEON.scenes[key]!.mapAspect, previewStage(p));
      }
    }
    expect(JSON.stringify(ALL)).toBe(before);
  });
});
