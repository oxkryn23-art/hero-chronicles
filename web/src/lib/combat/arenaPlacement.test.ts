/**
 * EVERY SCENE'S FIGURES ON THEIR PICTURE, in the map's rectangle and on the whole screen (2026-11-10).
 *
 * The developer: on the Arena's maps the figures stood oddly once the fight moved into the box
 * (BATTLE_IN_VIEWPORT) - fillZone squeezed the field to the box's shape while the picture kept its
 * own, and the outer figures came 1.6 % (1920) to 2.2 % (1366) of the picture's width nearer its
 * middle (tools/battle_viewport/pvp_scenes.cjs). An Arena map's figures now
 * stand on heightZone. The same day the dungeons' scenes followed: their figures had come up to
 * 2.2 % nearer the picture's middle the same way (tools/battle_viewport/pve_scenes.cjs),
 * and every figure on a published scene stands on heightZone now.
 *
 * The reference is not this code's own arithmetic: arenaPlacement.fixture.json and
 * dungeonPlacement.fixture.json hold the x of every figure as the WHOLE SCREEN DREW IT before the
 * move (eea0376f at 1920x1080, read off BattleSpriteScene's slots, tools/battle_viewport/
 * arena_fixture.ts). A figure whose spot was republished since is held to the whole screen's
 * computed place alone, and a scene whose every figure was republished (nelychbo-7-1..7-3, 8-2 on
 * 2026-11-12) is held to it alone: what is checked on every scene is that each figure's feet and HP
 * bar stay inside the box at every window, its place there the whole screen's, and on a phone (off
 * the box) inside the screen.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { arenaFormation, type FigureKind, type OfficialFigure, type OfficialScene } from "../officialScene";
import { figureOnPicture, type OnPicture } from "./onPicture";
import { battlePortBox, battleZones } from "./battlePort";
import { fillZone } from "./fieldZone";
import { arenaMapPool } from "../../../../src/game/arenaMap";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { fightBoss } from "../../../../src/game/regionStages";

/** The chapter's boss (the lich): the one figure of row 8 the fight sizes as the boss. */
const CHAPTER_BOSS = fightBoss(DEFAULT_CONFIG.dungeons["nelychbo-boss"]!, DEFAULT_CONFIG.progression.chapters)!.heroId;

type Fixture = {
  scenes: Record<string, { mapAspect: number; figures: { side: "ally" | "enemy"; slot: number; spot: [number, number]; x: number; boss?: true }[] }>;
};

const doc = JSON.parse(readFileSync(resolve(__dirname, "../../../../content/officialScenes.json"), "utf8"));
const ALL: Record<string, OfficialScene> = doc.officialScenes ?? doc;
const sceneOf = (v: unknown): OfficialScene => ((v as { scene?: OfficialScene }).scene ?? v) as OfficialScene;
const FIXTURE = JSON.parse(readFileSync(resolve(__dirname, "arenaPlacement.fixture.json"), "utf8")) as Fixture;
const DUNGEON = JSON.parse(readFileSync(resolve(__dirname, "dungeonPlacement.fixture.json"), "utf8")) as Fixture;
/** Every picture's shape, as the whole screen drew it (each region scene's map is one of the Arena's). */
const ASPECT = new Map<string, number>(Object.entries(FIXTURE.scenes).map(([k, v]) => [sceneOf(ALL[k]).bg, v.mapAspect]));
/** The windows the PC box is checked in, and the box each gives. */
const WINDOWS: [number, number][] = [[1920, 1080], [1366, 768], [1280, 680], [2560, 1440]];
const WHOLE = { w: 1920, h: 1080, port: false };
/** Phone windows (landscape stage): the fight is off the box there, on the whole screen. */
const PHONES: [number, number][] = [[844, 390], [932, 430], [667, 375]];
/**
 * The figures keepInsideBox moves in, at the windows above: none. (Until 2026-11-12 nelychbo-8-2's
 * far-left hero at 1366x768, whose bar crossed the box's side by 0.6 px; the developer moved it in.)
 */
const MOVED: string[] = [];
const figuresOf = (s: OfficialScene, enemyKind: FigureKind): [OfficialFigure, FigureKind, "ally" | "enemy"][] => [
  ...s.heroes.map((f): [OfficialFigure, FigureKind, "ally"] => [f, "hero", "ally"]),
  ...s.enemies.map((f): [OfficialFigure, FigureKind, "enemy"] => [f, enemyKind, "enemy"]),
];

/**
 * One figure in the box against the whole screen: its spot and size the whole screen's, its bar inside
 * the box; one moved in by keepInsideBox (its bar would cross the box's side) moves across alone, and
 * by less than 1 % of the picture. 1 when it was also held to the whole screen's drawing.
 */
function hold(at: string, here: OnPicture, whole: OnPicture, drawn: { spot: [number, number]; x: number } | undefined, f: OfficialFigure, boxW: number): number {
  expect(Math.abs(here.x - whole.x), `${at} x`).toBeLessThan(here.moved ? 0.01 : 0.002);
  expect(Math.abs(here.y - whole.y), `${at} y`).toBeLessThan(0.002);
  expect(Math.abs(here.h / whole.h - 1), `${at} size`).toBeLessThan(0.004);
  expect(here.bar.l, `${at} bar inside the box`).toBeGreaterThanOrEqual(0);
  expect(here.bar.r, `${at} bar inside the box`).toBeLessThanOrEqual(boxW);
  expect(here.inBox.x, `${at} feet inside the box`).toBeGreaterThanOrEqual(0);
  expect(here.inBox.x, `${at} feet inside the box`).toBeLessThanOrEqual(1);
  expect(here.inBox.y, `${at} feet inside the box`).toBeGreaterThanOrEqual(0);
  expect(here.inBox.y, `${at} feet inside the box`).toBeLessThanOrEqual(1);
  if (here.moved || !drawn || drawn.spot[0] !== f.x || drawn.spot[1] !== f.y) return 0;
  expect(Math.abs(here.x - drawn.x), `${at} against the whole screen's drawing`).toBeLessThan(0.005);
  return 1;
}

describe("an Arena map in the box: every figure where the whole screen had it on the picture", () => {
  const pool = arenaMapPool({ all: () => ALL });
  it("the fixture holds every map the server draws a match from", () => {
    expect(pool.length).toBeGreaterThan(10);
    expect(Object.keys(FIXTURE.scenes).sort()).toEqual([...pool].sort());
  });
  for (const key of pool) {
    const scene = arenaFormation(sceneOf(ALL[key]));
    const aspect = FIXTURE.scenes[key]!.mapAspect;
    it.each(WINDOWS)(`${key} at %ix%i`, (ww, wh) => {
      const b = battlePortBox(ww, wh);
      const box = { w: b.width, h: b.height, port: true };
      for (const [f, kind, side] of figuresOf(scene, "hero")) {
        const whole = figureOnPicture(scene, f, kind, aspect, WHOLE);
        const here = figureOnPicture(scene, f, kind, aspect, box);
        const at = `${key} ${side} ${f.slot}`;
        hold(at, here, whole, FIXTURE.scenes[key]!.figures.find((g) => g.side === side && g.slot === f.slot), f, b.width);
      }
    });
  }
});

describe("a dungeon's scene in the box: every figure where the whole screen had it on the picture", () => {
  const keys = Object.keys(ALL).filter((k) => /^nelychbo-\d+-\d+$/.test(k));
  it("the fixture holds every dungeon scene, and every one's picture has a known shape", () => {
    expect(keys.length).toBeGreaterThanOrEqual(22);
    expect(Object.keys(DUNGEON.scenes).sort()).toEqual([...keys].sort());
    for (const k of keys) expect(ASPECT.get(sceneOf(ALL[k]).bg), k).toBeGreaterThan(1);
  });
  for (const key of keys) {
    const scene = sceneOf(ALL[key]);
    it.each(WINDOWS)(`${key} at %ix%i`, (ww, wh) => {
      const b = battlePortBox(ww, wh), aspect = DUNGEON.scenes[key]!.mapAspect;
      const drawnOf = (side: "ally" | "enemy", slot: number) => DUNGEON.scenes[key]!.figures.find((g) => g.side === side && g.slot === slot);
      for (const [f, kind0, side] of figuresOf(scene, "monster")) {
        const drawn = drawnOf(side, f.slot);
        // Battle.svelte: the boss is a "boss" on the chapter boss's row alone (nelychbo-boss, row 8) - since
        // 2026-11-11 the unit the server marks, the scene's figure of the chapter's boss (combat/enemyFormation.ts;
        // the fixture's `boss` is where the old max-HP layout drew it, the slot beside)
        const kind = side === "enemy" && key.startsWith("nelychbo-8-") && f.id === CHAPTER_BOSS ? "boss" : kind0;
        const whole = figureOnPicture(scene, f, kind, aspect, WHOLE);
        const here = figureOnPicture(scene, f, kind, aspect, { w: b.width, h: b.height, port: true });
        const at = `${key} ${side} ${f.slot}`;
        hold(at, here, whole, drawn, f, b.width);
      }
    });
  }
});

describe("moved in from the box's side: a figure whose bar would cross it", () => {
  it("nobody, on the Arena's maps and the dungeons'", () => {
    const moved: string[] = [];
    const pool = arenaMapPool({ all: () => ALL });
    const keys = Object.keys(ALL).filter((k) => /^nelychbo-\d+-\d+$/.test(k));
    for (const [ww, wh] of WINDOWS) {
      const b = battlePortBox(ww, wh), box = { w: b.width, h: b.height, port: true };
      for (const key of pool) {
        const scene = arenaFormation(sceneOf(ALL[key]));
        for (const [f, kind, side] of figuresOf(scene, "hero"))
          if (figureOnPicture(scene, f, kind, FIXTURE.scenes[key]!.mapAspect, box).moved) moved.push(`arena ${key} ${side} ${f.slot} ${ww}`);
      }
      for (const key of keys) {
        const scene = sceneOf(ALL[key]);
        for (const [f, kind, side] of figuresOf(scene, "monster"))
          if (figureOnPicture(scene, f, kind, DUNGEON.scenes[key]!.mapAspect, box).moved) moved.push(`dungeon ${key} ${side} ${f.slot} ${ww}`);
      }
    }
    expect(moved).toEqual(MOVED);
  });
});

describe("on a phone (off the box): every scene's figures and HP bars inside the screen", () => {
  const pool = arenaMapPool({ all: () => ALL });
  const keys = Object.keys(ALL).filter((k) => /^nelychbo-\d+-\d+$/.test(k));
  it.each(PHONES)("at %ix%i", (w, h) => {
    const stage = { w, h, port: false };
    const inside = (at: string, p: OnPicture) => {
      expect(p.bar.l, `${at} bar inside the screen`).toBeGreaterThanOrEqual(0);
      expect(p.bar.r, `${at} bar inside the screen`).toBeLessThanOrEqual(w);
      expect(p.inBox.x, `${at} feet inside the screen`).toBeGreaterThanOrEqual(0);
      expect(p.inBox.x, `${at} feet inside the screen`).toBeLessThanOrEqual(1);
      expect(p.inBox.y, `${at} feet inside the screen`).toBeGreaterThanOrEqual(0);
      expect(p.inBox.y, `${at} feet inside the screen`).toBeLessThanOrEqual(1);
    };
    let n = 0;
    for (const key of pool) {
      const scene = arenaFormation(sceneOf(ALL[key]));
      for (const [f, kind, side] of figuresOf(scene, "hero")) { inside(`arena ${key} ${side} ${f.slot}`, figureOnPicture(scene, f, kind, FIXTURE.scenes[key]!.mapAspect, stage)); n++; }
    }
    for (const key of keys) {
      const scene = sceneOf(ALL[key]);
      for (const [f, kind0, side] of figuresOf(scene, "monster")) {
        const kind = side === "enemy" && key.startsWith("nelychbo-8-") && f.id === CHAPTER_BOSS ? "boss" : kind0;
        inside(`dungeon ${key} ${side} ${f.slot}`, figureOnPicture(scene, f, kind, DUNGEON.scenes[key]!.mapAspect, stage)); n++;
      }
    }
    expect(n).toBeGreaterThan(100);
  });
});

describe("a fight with no published scene in the box: on fillZone, as since 2026-11-01", () => {
  it.each(WINDOWS)("at %ix%i", (ww, wh) => {
    const b = battlePortBox(ww, wh);
    expect(battleZones(b.width, b.height, true, false)).toEqual({ figures: fillZone(b.width, b.height), picture: fillZone(b.width, b.height) });
    expect(battleZones(b.width, b.height, true, true).picture).toEqual(fillZone(b.width, b.height));
  });
});

describe("off the box a scene's fight is the whole screen's", () => {
  it.each([[1920, 1080], [1366, 768], [844, 390], [2560, 1440]])("at %ix%i a scene's zones are those of a fight with none", (w, h) => {
    expect(battleZones(w, h, false, true)).toEqual(battleZones(w, h, false, false));
  });
});

describe("the battle lays its figures out with these zones", () => {
  const battle = readFileSync(resolve(__dirname, "../Battle.svelte"), "utf8");
  it("figures on the zones' figure field, the picture from its picture field, the HUD told where the field is", () => {
    expect(battle).toContain("const zones = $derived(battleZones(stageW, stageH, inPort, officialActive));");
    expect(battle).toContain("const zone = $derived(zones.figures);");
    // battlePort.ts scenePictureBox = pictureBox(fieldBoxToStage(mapGeom, pictureZone, w, h), port ? w / h : 0), Sprite Lab's too
    expect(battle).toContain("scenePictureBox(mapGeom, pictureZone, stageW, stageH, inPort)");
    expect(battle).toContain("field={inPort && zone !== pictureZone ? zone : null}");
  });
});
