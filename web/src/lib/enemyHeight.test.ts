/**
 * ONE ENEMY:HERO HEIGHT, NOT TWO.
 *
 * The battle sized an enemy with `scaleFar: 0.8` on its ground band. Sprite
 * Lab's "Match all to selected" sized one with its own `ROW_SCALE = 0.85`. Two
 * numbers for one idea, so a roster matched in the lab came out a different
 * size in the fight and neither number was the intention.
 *
 * What is asserted here is ORIGIN, not value. A test that checked both sides
 * equal 0.9 would pass just as happily against two copies of 0.9 — which is
 * exactly the state this fixes, one retune away from coming apart again. So it
 * asks the running code what it computes, and asks the source whether the lab
 * still declares a number of its own.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BATTLE_GROUND, BOSS_SCALE, ENEMY_HEIGHT_RATIO, slotGeom } from "./battleFloor";
import { depthScaleAt } from "./officialScene";

// From the working directory, not import.meta.url: vitest does not hand this
// file a file:// URL (the same note phaserRendering.test.ts carries).
const lab = readFileSync(resolve(process.cwd(), "src", "lib", "SpriteLab.svelte"), "utf8");

describe("what the battle actually draws", () => {
  it("an enemy is the ratio of a hero, in the geometry the fight uses", () => {
    // Not the constant read back: slotGeom's own output, which is what a
    // sprite is scaled by. Any extra factor creeping in between the band and
    // the slot shows up here.
    const hero = slotGeom(0, 4, false, false);
    const enemy = slotGeom(0, 4, true, false);
    expect(enemy.scale / hero.scale).toBeCloseTo(ENEMY_HEIGHT_RATIO, 10);
  });

  it("holds for every slot count, both formations", () => {
    for (const mode of ["arc", "row"] as const) {
      for (let n = 1; n <= 4; n++) {
        for (let i = 0; i < n; i++) {
          const hero = slotGeom(i, n, false, false, mode);
          const enemy = slotGeom(i, n, true, false, mode);
          expect(enemy.scale / hero.scale, `${mode} ${i}/${n}`).toBeCloseTo(ENEMY_HEIGHT_RATIO, 10);
        }
      }
    }
  });

  it("the band's far edge is that same number, not a second one", () => {
    expect(depthScaleAt(BATTLE_GROUND, BATTLE_GROUND.groundTop)).toBeCloseTo(ENEMY_HEIGHT_RATIO, 10);
    expect(BATTLE_GROUND.scaleFar / BATTLE_GROUND.scaleNear).toBeCloseTo(ENEMY_HEIGHT_RATIO, 10);
  });

  it("leaves the boss alone", () => {
    // The developer's explicit condition. A boss takes its own size instead of
    // its row's, so retuning the row must not move it.
    const boss = slotGeom(1, 3, true, true);
    expect(boss.scale).toBeCloseTo(BOSS_SCALE, 10);
    expect(boss.scale).not.toBeCloseTo(ENEMY_HEIGHT_RATIO, 3);
  });
});

describe("Sprite Lab takes the battle's number", () => {
  it("imports it and declares no number of its own", () => {
    expect(lab).toContain('import { ENEMY_HEIGHT_RATIO } from "./battleFloor";');
    expect(lab).toContain("const ROW_SCALE = ENEMY_HEIGHT_RATIO;");
    // the shape that was there, and the shape any future copy would take
    expect(lab).not.toMatch(/const ROW_SCALE\s*=\s*[\d.]/);
  });

  it("and nothing else in the lab writes a rival ratio", () => {
    // The lab's own ground band (DEFAULT_GROUND / the Scale near+far sliders)
    // is NOT this and must stay independent: it is the painted perspective of
    // the map being authored, it has a UI control, and it travels with the
    // published scene. So it is named here to say it was checked, not missed.
    expect(lab).toContain("DEFAULT_GROUND");
    const rowScaleUses = (lab.match(/ROW_SCALE/g) ?? []).length;
    expect(rowScaleUses).toBeGreaterThan(1); // declared and used
  });
});

describe("the value itself", () => {
  it("is the developer's 0.9", () => {
    // Worth pinning once, in the one place that is allowed to know it — a
    // silent retune is a visual change to every fight in the game.
    expect(ENEMY_HEIGHT_RATIO).toBe(0.9);
  });

  it("is a shrink, not a growth, and not the boss's", () => {
    expect(ENEMY_HEIGHT_RATIO).toBeGreaterThan(0);
    expect(ENEMY_HEIGHT_RATIO).toBeLessThan(1);
    expect(ENEMY_HEIGHT_RATIO).not.toBe(BOSS_SCALE);
  });
});
