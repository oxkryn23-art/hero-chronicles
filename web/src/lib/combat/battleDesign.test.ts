/**
 * The fight's HUD in the box of battlePort.ts, in the PC windows' look: the top row's two
 * ends drawn by PcBattleHud (they are the canvas's on the whole screen), the map on the same
 * box against the figures as on the whole screen, and an effect's icon that reads at 1366.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render } from "@testing-library/svelte";
import PcBattleHud from "./PcBattleHud.svelte";
import { battlePortBox, pictureBox, portHudScale, scenePictureBox, turnRowFit } from "./battlePort";
import { fieldBoxToStage, fieldZone, fillZone } from "./fieldZone";
import { coverMapBox, projectMap, type OfficialScene } from "../officialScene";
import { fightClockText } from "./pcBattle";

const lib = (f: string) => readFileSync(resolve(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const css = lib("combat/battlePort.css");
const hudSrc = lib("combat/PcBattleHud.svelte");
const SIZES: Array<[number, number]> = [[1920, 1080], [1366, 768], [1280, 680], [2560, 1440]];

// jsdom lays nothing out: a box with a size is what makes battleView() say "port"
function withPort(w = 1146, h = 692) {
  const box = document.createElement("div");
  box.className = "battleport";
  Object.defineProperty(box, "clientWidth", { value: w });
  Object.defineProperty(box, "clientHeight", { value: h });
  document.body.append(box);
  return box;
}
const hud = (over: Record<string, unknown> = {}) => render(PcBattleHud, {
  order: [{ id: "a", name: "Knight", side: "ally" as const, portrait: null }, { id: "e", name: "Witch", side: "enemy" as const, portrait: null }],
  skills: [], autoUnlocked: true, autoActive: false, speed: 1, log: [], onSkill: () => {}, onAuto: () => {}, onSpeed: () => {}, ...over,
});

afterEach(() => { cleanup(); document.querySelectorAll(".battleport").forEach((e) => e.remove()); });

describe("the top row in the box", () => {
  it("the cog, the location and the clock are the HUD's, and the cog opens what it opened", async () => {
    withPort();
    const onGear = vi.fn();
    const { container } = hud({ onGear, mapLabel: "8-3", elapsedSec: 75 });
    const gear = container.querySelector<HTMLElement>(".gear")!;
    expect(gear.getAttribute("aria-label")).toBe("gear");
    await fireEvent.click(gear);
    expect(onGear).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".where .loc")!.textContent).toBe("8-3");
    expect(container.querySelector(".where .mclock")!.textContent).toBe("01 : 15");
  });
  it("the Arena has no location: the clock stands alone", () => {
    withPort();
    const { container } = hud({ mapLabel: null, pvp: true });
    expect(container.querySelector(".where .loc")).toBeNull();
    expect(container.querySelector(".where .mclock")).not.toBeNull();
  });
  it("off the box nothing changes: no cog here, no kit frame", () => {
    const { container } = hud({ mapLabel: "1-1" });
    expect(container.querySelector(".gear, .where")).toBeNull();
    expect(container.querySelector(".pc-win-frame")).toBeNull();
  });
  it("in the box every panel wears the windows' frame", () => {
    withPort();
    const { container } = hud();
    expect(container.querySelector(".tl")!.classList).toContain("pc-win-frame");
    expect(container.querySelector(".keys")!.classList).toContain("pc-win-frame");
  });
  it("the two ends stand the same way in from their edges, on the row's middle line", () => {
    const px = (rule: string, prop: string) => Number(new RegExp(`${prop}: calc\\((\\d+)px \\* var\\(--k\\)\\)`).exec(rule)?.[1]);
    const gear = /\n {2}\.gear \{[^}]*\}/.exec(hudSrc)![0], where = /\n {2}\.where \{[^}]*\}/.exec(hudSrc)![0];
    expect(px(gear, "left")).toBe(px(where, "right"));
    const tlTop = 12, tlH = Number(/\.pcb\.port \.tl \{ box-sizing: border-box; height: (\d+)px/.exec(hudSrc)![1]);
    const mid = tlTop + tlH / 2;
    expect(px(gear, "top") + 56 / 2).toBe(mid);
    expect(px(where, "top") + 44 / 2).toBe(mid);
  });
  it("the turn order stays clear of both ends in the smallest box, and in the middle where it is free", () => {
    for (const [w, h] of SIZES) {
      const box = battlePortBox(w, h), fieldW = box.width, k = portHudScale(w, h, box.width, box.height);
      const r = turnRowFit({ w: fieldW, k, pvp: false, turns: 11, extra: 0 });
      const width = (48 + 22 + 16 + r.turns * 54) * k;
      expect(r.centre - width / 2).toBeGreaterThanOrEqual((18 + 56) * k);
      expect(r.centre + width / 2).toBeLessThanOrEqual(fieldW - (18 + 96 + 8 + 130) * k);
      expect(r.centre).toBeCloseTo(fieldW / 2);
    }
    const k = 0.6;
    const tight = turnRowFit({ w: 768, k, pvp: false, turns: 11, extra: 0 });
    expect(tight.centre + ((48 + 22 + 16 + tight.turns * 54) * k) / 2).toBeLessThanOrEqual(768 - (18 + 96 + 8 + 130) * k);
  });
  it("Esc still reaches the cog, wherever it is drawn", () => {
    expect(lib("Battle.svelte")).toContain(`'.hotzone[aria-label="gear"], .pcb .gear'`);
  });
  it("Battle hands the canvas's pieces to the HUD in the box only", () => {
    const b = lib("Battle.svelte");
    expect(b).toContain("showTimeMap={!(pcHud && inPort)}");
    expect(b).toContain("showGear={!(pcHud && inPort)}");
    expect(b).toContain("onGear={() => hudScene?.pressGear()}");
  });
  it("the clock reads as the canvas's did", () => {
    expect(fightClockText(0)).toBe("00 : 00");
    expect(fightClockText(615.9)).toBe("10 : 15");
    expect(fightClockText(-3)).toBe("00 : 00");
  });
});

describe("the canvas layer in the box", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mod: any;
  beforeAll(async () => {
    (globalThis as unknown as { Phaser: unknown }).Phaser ??= { Scene: class {} };
    mod = await import("./CombatHudScene.js");
  });
  it("offers no cog where it does not draw one, and still on the whole screen", () => {
    expect(mod.hudHotzones(1000, 600, false, false, false, false, false, false).map((z: { id: string }) => z.id)).not.toContain("gear");
    expect(mod.hudHotzones(1000, 600).map((z: { id: string }) => z.id)).toContain("gear");
  });
  it("the dev buttons are one column there, none on another, and the whole screen's rows stay", () => {
    const whole = mod.hudLayout(1000, 600, false);
    expect(whole.kill.x).toBe(mod.KILL_BTN.x);
    mod.setHudDevLift(120);
    try {
      const L = mod.hudLayout(1000, 600, false);
      const xs = [L.kill.x, L.sethp1.x, L.forcecrit.x, L.lose.x];
      expect(new Set(xs).size).toBe(1);
      const ys = [L.kill.y, L.sethp1.y, L.forcecrit.y, L.lose.y];
      for (let i = 1; i < ys.length; i++) expect(ys[i - 1] - ys[i]).toBeGreaterThanOrEqual(L.kill.h);
    } finally { mod.setHudDevLift(0); }
  });
});

describe("the map against the figures", () => {
  const scenes = JSON.parse(readFileSync(resolve(__dirname, "../../../../content/officialScenes.json"), "utf8")) as Record<string, OfficialScene>;
  const map = projectMap(scenes["nelychbo-1-1"]!.cam, 16 / 9, 2000 / 1109);
  const mapAspect = (map.widthPct / map.heightPct) * (16 / 9);
  it.each(SIZES)("at %ix%i the picture covers the rectangle, in its own shape, as tall against the figures as on the whole screen", (w, h) => {
    const box = battlePortBox(w, h), zone = fillZone(box.width, box.height), aspect = box.width / box.height;
    const onStage = fieldBoxToStage(map, zone, box.width, box.height);
    expect(onStage.heightPct).toBeCloseTo(map.heightPct, 6);
    const p = pictureBox(onStage, aspect);
    expect(p.leftPct).toBeLessThanOrEqual(1e-6);
    expect(p.topPct).toBeLessThanOrEqual(1e-6);
    expect(p.leftPct + p.widthPct).toBeGreaterThanOrEqual(100 - 1e-6);
    expect(p.topPct + p.heightPct).toBeGreaterThanOrEqual(100 - 1e-6);
    expect(((p.widthPct / 100) * box.width) / ((p.heightPct / 100) * box.height)).toBeCloseTo(mapAspect, 6);
    const whole = coverMapBox(map);
    if (aspect < 16 / 9) { expect(p.heightPct).toBeCloseTo(whole.heightPct, 6); expect(p.topPct).toBeCloseTo(whole.topPct, 6); }
  });
  it("a box wider than 16:9 is covered too", () => {
    const p = pictureBox(map, 2.4);
    expect(p.leftPct).toBeLessThanOrEqual(1e-6);
    expect(p.leftPct + p.widthPct).toBeGreaterThanOrEqual(100 - 1e-6);
    expect(p.topPct).toBeLessThanOrEqual(1e-6);
    expect(p.topPct + p.heightPct).toBeGreaterThanOrEqual(100 - 1e-6);
  });
  it("on the whole screen it covers the view, as ever", () => {
    const zone = fieldZone(2560, 1080);
    const onStage = fieldBoxToStage(map, zone, 2560, 1080);
    expect(pictureBox(onStage, 0)).toEqual(coverMapBox(onStage));
    expect(pictureBox(onStage, 0).widthPct).toBeGreaterThan(onStage.widthPct);
  });
  it("scenePictureBox is that: the map placed on the stage, then pictureBox with the box's shape in the box (Sprite Lab draws from it too)", () => {
    for (const [w, h, port] of [[1700, 1004, true], [1146, 692, true], [1920, 1080, false], [2560, 1080, false]] as const) {
      const zone = port ? fillZone(w, h) : fieldZone(w, h);
      expect(scenePictureBox(map, zone, w, h, port)).toEqual(pictureBox(fieldBoxToStage(map, zone, w, h), port ? w / h : 0));
    }
  });
  it("Battle draws the picture from it, with no blurred copy and no fading edge", () => {
    const b = lib("Battle.svelte");
    expect(b).toContain("scenePictureBox(mapGeom, pictureZone, stageW, stageH, inPort)");
    expect(b).not.toContain("dungeonbg-ext");
    expect(css).not.toMatch(/dungeonbg-ext|mask-image|\.battleport::after/);
  });
});

describe("the boss bar and the skills in the box", () => {
  it("the boss bar is the same share of the box as of the whole screen", () => {
    expect(css).toContain("html.pc .battleport .bossbar { top: calc(124px * var(--ry, 1)); width: 52%; }");
    const battle = lib("Battle.svelte");
    expect(battle).toContain("width: min(760px, 52%);");
    expect(battle).toContain('style:--bossbar-offset={pcHud ? "86px" : undefined}');
  });
  it("the skills' place is found on the whole screen's numbers and brought back as a share, and the box's own search takes over if it would cover something", () => {
    expect(hudSrc).toContain("view: { w: W, h: H }, k: wholeK });");
    expect(hudSrc).toContain("found.centres.map((p) => ({ x: p.x / sx, y: p.y / sy }))");
    expect(hudSrc).toContain("return hits ? placeSkills({ n: skills.length, actor, obstacles, view: { w: fieldW, h: fieldH }, k }) : back;");
  });
});

describe("an effect's icon in the box", () => {
  // the rules' own numbers: the floor over everything that scales a pill, the number's px over the same
  const floor = Number(/--pill-floor: (\d+)px/.exec(css)![1]);
  const fieldRule = /\.field \.fighter \{ --pill-h: max\(21px, calc\(var\(--pill-floor\) \/ var\(--field-k, 1\) \/ var\(--sc, 1\)\)\); --pill-px: calc\(1px \/ var\(--field-k, 1\) \/ var\(--sc, 1\)\); \}/;
  it("keeps its floor on screen at every size and every figure's scale, and is never below the whole screen's", () => {
    expect(css).toMatch(fieldRule);
    expect(floor).toBeGreaterThanOrEqual(18);
    for (const [w, h] of SIZES) {
      const box = battlePortBox(w, h), k = fillZone(box.width, box.height).scale;
      for (const sc of [0.6, 0.8, 1, 1.2]) {
        const drawn = Math.max(21, floor / k / sc) * k * sc;
        expect(drawn).toBeGreaterThanOrEqual(floor - 1e-6);
        expect(drawn).toBeGreaterThanOrEqual(21 * k * sc);
      }
    }
  });
  it("its turns are 11 px on screen and smaller than the icon, in its corner", () => {
    const m = /\.pillturns \{[^}]*\}/.exec(css)![0];
    expect(m).toContain("font-size: calc(11 * var(--pill-px))");
    expect(css).not.toMatch(/pillturns \{ font-size: calc\(20 \* var\(--screen-px/);
    expect(11).toBeLessThan(floor);
  });
  it("a row stays PILLS_PER_ROW long past the bar's width, so the arrow's reserved row still holds", () => {
    const perRow = Number(/const PILLS_PER_ROW = (\d+);/.exec(lib("Battle.svelte"))![1]);
    expect(css).toContain(`width: calc(var(--pills-lead) + ${perRow} * (var(--pill-h) + var(--pill-row-gap)))`);
  });
});
