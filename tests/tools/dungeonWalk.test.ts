/**
 * tools/dungeon_walk/walk.cjs - plays every location wave by wave and judges
 * each wave from what the page drew and what the server logged
 * (`checkFight`). These hold the judgement on the two defects it was written
 * for (2026-10-17): a wave fought on the map of the wave before, and a unit
 * of another wave drawn in it - and that a clean fight comes out clean.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
type Rec = { t: number; wave: number; bg: string; en: (string | number)[][] };
const walk = require("../../tools/dungeon_walk/walk.cjs") as {
  wanted: (only: string[] | null, island: string, row: number, difficulty?: string) => boolean;
  checkFight: (exp: unknown, rec: Rec[], log: unknown[], end: unknown) => { waves: { problems: string[] }[]; problems: string[] };
};

const exp = {
  island: "nightfallen", row: 8, chapterBoss: true,
  waves: [
    { source: "scene", enemies: ["witch"], names: ["Witch"], bg: "/bg/official/one.jpg" },
    { source: "scene", enemies: ["lich", "bonegolem"], names: ["Lich", "Bone Golem"], bg: "/bg/official/two%20(1).jpg" },
  ],
};
const log = [
  { type: "battle-start", units: [{ id: "ally-0", name: "Knight", side: "ally" }, { id: "enemy-0", name: "Witch", side: "enemy" }] },
  { type: "unit-defeated", unitId: "enemy-0" },
  { type: "wave-start", wave: 2, units: [{ id: "enemy-1", name: "Lich", side: "enemy" }, { id: "enemy-2", name: "Bone Golem", side: "enemy" }] },
];
// [id, dead, boss, bossbarred, official, x, y]
const row = (t: number, wave: number, bg: string, en: (string | number)[][]): Rec => ({ t, wave, bg, en });
const clean = [
  row(1, 1, "/bg/official/one.jpg", [["enemy-0", 0, 0, 0, 1, 900, 500]]),
  row(2, 2, "/bg/official/two (1).jpg", [["enemy-1", 0, 1, 1, 1, 900, 520], ["enemy-2", 0, 0, 0, 1, 1200, 500]]),
];
const won = { outcome: "win", rewards: { any: true }, timedOut: false };
const all = (v: { waves: { problems: string[] }[]; problems: string[] }) => [...v.problems, ...v.waves.flatMap((w) => w.problems)];

describe("dungeon walk: judging a fight", () => {
  it("a fight as authored is clean", () => {
    expect(all(walk.checkFight(exp, clean, log, won))).toEqual([]);
  });

  it("a wave on the map of the wave before is caught", () => {
    const stale = [clean[0]!, { ...clean[1]!, bg: "/bg/official/one.jpg" }];
    const p = all(walk.checkFight(exp, stale, log, won));
    expect(p.some((x) => /^map one\.jpg instead of two \(1\)\.jpg$/.test(x))).toBe(true);
    expect(p).toContain("the map did not change from the wave before");
  });

  it("a unit of another wave drawn in this one is caught, and its raising named", () => {
    const raised = [...log, { type: "unit-revived", unitId: "enemy-0" }];
    const drawn = [clean[0]!, { ...clean[1]!, en: [...clean[1]!.en, ["enemy-0", 0, 0, 0, 1, 600, 500]] }];
    const p = all(walk.checkFight(exp, drawn, raised, won));
    expect(p.some((x) => x.startsWith("drawn from another wave: Witch (enemy-0, wave 1, raised into 2)"))).toBe(true);
    expect(p).toContain("raised Witch (wave 1) into wave 2");
  });

  it("a unit raised into its own wave is no problem, nor is a hero raised; each wave's own raising is told apart", () => {
    const own = [...log, { type: "unit-defeated", unitId: "enemy-2" }, { type: "unit-revived", unitId: "enemy-2" }];
    expect(all(walk.checkFight(exp, clean, own, won))).toEqual([]);
    expect(all(walk.checkFight(exp, clean, [...log, { type: "unit-revived", unitId: "ally-0" }], won))).toEqual([]);
    // the same unit raised in its own wave first and then carried across: only the crossing is reported
    const both = [log[0]!, { type: "unit-defeated", unitId: "enemy-0" }, { type: "unit-revived", unitId: "enemy-0" }, log[2]!, { type: "unit-revived", unitId: "enemy-0" }];
    expect(walk.checkFight(exp, clean, both, won).problems).toEqual(["raised Witch (wave 1) into wave 2"]);
  });

  it("the boss bar over the result is caught, and on the fight itself it is not", () => {
    const shown = [clean[0]!, { ...clean[1]!, bar: 1, res: 0 } as Rec];
    expect(all(walk.checkFight(exp, shown, log, won))).toEqual([]);
    const over = [...shown, { ...clean[1]!, t: 3, bar: 1, res: 1 } as Rec];
    expect(all(walk.checkFight(exp, over, log, won))).toContain("the boss bar over the result");
    const gone = [...shown, { ...clean[1]!, t: 3, bar: 0, res: 1 } as Rec];
    expect(all(walk.checkFight(exp, gone, log, won))).toEqual([]);
  });

  it("a roster other than the authored one, a boss layout too early, a stall and a loss are each caught", () => {
    const wrong = [{ ...log[0]! , units: [{ id: "ally-0", name: "Knight", side: "ally" }, { id: "enemy-0", name: "Zombie", side: "enemy" }] }, ...log.slice(1)];
    const early = [{ ...clean[0]!, en: [["enemy-0", 0, 1, 0, 1, 900, 500]] }, clean[1]!];
    const p = all(walk.checkFight(exp, early, wrong, { outcome: "lose", timedOut: true, timeoutS: 9 }));
    expect(p).toContain("roster Zombie != scene Witch");
    expect(p).toContain("boss layout before the last wave");
    expect(p).toContain("did not finish playing in 9 s");
    expect(p).toContain("outcome lose");
  });

  it("--only picks islands and rows", () => {
    expect(walk.wanted(null, "windhaven", 3)).toBe(true);
    expect(walk.wanted(["nightfallen:8"], "nightfallen", 8)).toBe(true);
    expect(walk.wanted(["nightfallen:8"], "nightfallen", 7)).toBe(false);
    expect(walk.wanted(["windhaven"], "windhaven", 2)).toBe(true);
    expect(walk.wanted(["windhaven"], "windhaven", 2, "hard")).toBe(true);
    expect(walk.wanted(["hard:hellvorge"], "hellvorge", 4, "hard")).toBe(true);
    expect(walk.wanted(["hard:hellvorge"], "hellvorge", 4, "normal")).toBe(false);
    expect(walk.wanted(["normal:hellvorge:2"], "hellvorge", 2, "normal")).toBe(true);
    expect(walk.wanted(["normal:hellvorge:2"], "hellvorge", 3, "normal")).toBe(false);
  });
});
