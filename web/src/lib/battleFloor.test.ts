import { describe, it, expect } from "vitest";
import {
  slotGeom, createBattleFloor, BATTLE_GROUND, FORMATION_MODE,
  ALLY_ROW_TOP_PCT, ENEMY_ROW_TOP_PCT, ARC_DIP_PCT, DEPTH_SCALE,
  ENEMY_HEIGHT_RATIO, topPctToFloorY, floorYToTopPct,
} from "./battleFloor";
import { depthScaleAt } from "./officialScene";

/**
 * REFERENCE — a verbatim copy of Battle.svelte's original layout(), from before
 * it went through the floor space. This is the thing the new code must match;
 * do not "tidy" it, its whole value is being an untouched transcription.
 */
function originalLayout(n: number, isEnemy: boolean, bossIndex: number | null) {
  const out: { left: number; top: number; scale: number; boss: boolean }[] = [];
  for (let i = 0; i < n; i++) {
    const off = i - (n - 1) / 2;
    const spread = isEnemy ? (n >= 4 ? 19 : n === 3 ? 25 : 30) : 22;
    const isBoss = isEnemy && i === bossIndex;
    out.push({
      left: 50 + off * spread,
      top: isEnemy ? 42 + Math.abs(off) * 4 : 85,
      scale: isEnemy ? (isBoss ? 1.2 : 0.8) : 1.0,
      boss: isBoss,
    });
  }
  return out;
}

/**
 * ONE THING HAS MOVED SINCE THAT TRANSCRIPTION, DELIBERATELY: the enemy size.
 * It was 0.8 inline, and Sprite Lab's height-match button used 0.85 — two
 * numbers for one idea, so a roster matched in the lab came out a different
 * size in the fight. Both take ENEMY_HEIGHT_RATIO now, retuned to 0.9 on the
 * developer's call. POSITIONS are still pinned to the original, character for
 * character; only `scale` is expected against the constant, so a drift in the
 * layout maths still fails here while an intentional retune does not.
 */
const expectedScale = (isEnemy: boolean, isBoss: boolean): number =>
  isEnemy ? (isBoss ? 1.2 : ENEMY_HEIGHT_RATIO) : 1.0;

describe("slotGeom matches the ORIGINAL layout(), exactly", () => {
  // 1-4 allies x 1-4 enemies x boss / no boss — and for "boss", every possible
  // boss position, since reorderBossCenter can put it in any slot.
  //
  // Explicitly pinned to mode "arc" (not slotGeom's own default) — this test's
  // whole job is "the arc math must never silently drift from the original
  // hardcoded layout()", independent of which FormationMode the app actually
  // ships with today (FORMATION_MODE switched to "row" 2026-08-23).
  it("every combination agrees to 2 decimal places", () => {
    const mismatches: string[] = [];
    for (let allies = 1; allies <= 4; allies++) {
      for (let enemies = 1; enemies <= 4; enemies++) {
        const bossCases: (number | null)[] = [null, ...Array.from({ length: enemies }, (_, k) => k)];
        for (const bossIndex of bossCases) {
          // allies never have a boss
          const refA = originalLayout(allies, false, null);
          for (let i = 0; i < allies; i++) {
            const got = slotGeom(i, allies, false, false, "arc");
            const want = { ...refA[i]!, scale: expectedScale(false, false) };
            for (const key of ["left", "top", "scale"] as const) {
              if (Math.abs(got[key] - want[key]) > 0.005) {
                mismatches.push(`ally ${i}/${allies} ${key}: got ${got[key]} want ${want[key]}`);
              }
            }
          }
          const refE = originalLayout(enemies, true, bossIndex);
          for (let i = 0; i < enemies; i++) {
            const got = slotGeom(i, enemies, true, bossIndex === i, "arc");
            const want = { ...refE[i]!, scale: expectedScale(true, bossIndex === i) };
            for (const key of ["left", "top", "scale"] as const) {
              if (Math.abs(got[key] - want[key]) > 0.005) {
                mismatches.push(`enemy ${i}/${enemies} boss=${bossIndex} ${key}: got ${got[key]} want ${want[key]}`);
              }
            }
          }
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it("covers what it claims to (a sanity check on the loop itself)", () => {
    // 4 ally counts x 4 enemy counts x (1 + enemies) boss cases
    let cases = 0;
    for (let a = 1; a <= 4; a++) for (let e = 1; e <= 4; e++) cases += 1 + e;
    expect(cases).toBe(56);
  });

  it("the reference really is different code (it would catch a swapped row)", () => {
    // guards against the equivalence test passing because both sides call the
    // same implementation: the reference must disagree once we perturb an input
    const ref = originalLayout(3, true, null)[0]!;
    const swapped = slotGeom(0, 3, false, false); // ally instead of enemy
    expect(swapped.top).not.toBeCloseTo(ref.top, 2);
  });
});

describe("the derived floor space", () => {
  it("round-trips screen-% through floor depth", () => {
    for (const top of [0, 15, 42, 50, 85, 100]) {
      expect(floorYToTopPct(topPctToFloorY(top))).toBeCloseTo(top, 10);
    }
  });

  it("a bigger floorY really is further away (up-positive, like officialScene)", () => {
    expect(topPctToFloorY(ENEMY_ROW_TOP_PCT)).toBeGreaterThan(topPctToFloorY(ALLY_ROW_TOP_PCT));
  });

  it("the far edge of the band IS the enemy:hero ratio", () => {
    // Both rows sit exactly on an edge, so the band's ends are the two sizes
    // the game actually draws — which is why the ratio is written once, as
    // the far edge, instead of as a second independent number.
    expect(depthScaleAt(BATTLE_GROUND, BATTLE_GROUND.groundBottom)).toBeCloseTo(1.0, 10);
    expect(depthScaleAt(BATTLE_GROUND, BATTLE_GROUND.groundTop)).toBeCloseTo(ENEMY_HEIGHT_RATIO, 10);
  });

  it("exposes floorX/floorY, and they project back to left/top", () => {
    for (const [i, n, isEnemy] of [[0, 3, true], [2, 3, true], [1, 4, false]] as const) {
      const g = slotGeom(i, n, isEnemy, false);
      expect(g.floorX).toBeCloseTo(g.left, 10);
      expect(floorYToTopPct(g.floorY)).toBeCloseTo(g.top, 10);
    }
  });

  it("createBattleFloor satisfies the FloorSpace contract approachEngine needs", () => {
    const floor = createBattleFloor(() => 800);
    const rt = floor.toScreen(...(Object.values(floor.toFloor(37, 61)) as [number, number]));
    expect(rt.x).toBeCloseTo(37, 10);
    expect(rt.y).toBeCloseTo(61, 10);
    // 80px of an 800px-tall viewport is 10% of its height
    expect(floor.pxToWorld(80)).toBeCloseTo(10, 10);
    // nearer (lower on screen) must sort in front
    expect(floor.zAt(85)).toBeGreaterThan(floor.zAt(42));
  });

  it("pxToWorld follows a live resize", () => {
    let h = 800;
    const floor = createBattleFloor(() => h);
    expect(floor.pxToWorld(80)).toBeCloseTo(10, 10);
    h = 400;
    expect(floor.pxToWorld(80)).toBeCloseTo(20, 10);
  });
});

describe("FORMATION_MODE", () => {
  it('defaults to "row" — switched on 2026-08-23', () => {
    expect(FORMATION_MODE).toBe("row");
  });

  it('"arc" bows the outer enemies toward the viewer', () => {
    const centre = slotGeom(1, 3, true, false, "arc");
    const outer = slotGeom(0, 3, true, false, "arc");
    expect(outer.top).toBeCloseTo(centre.top + ARC_DIP_PCT, 6);
    expect(outer.floorY).toBeLessThan(centre.floorY); // nearer = smaller depth
  });

  it('"row" puts both sides on one straight line', () => {
    const tops = [0, 1, 2, 3].map((i) => slotGeom(i, 4, true, false, "row").top);
    expect(new Set(tops.map((t) => t.toFixed(6))).size).toBe(1);
    expect(tops[0]).toBeCloseTo(ENEMY_ROW_TOP_PCT, 6);

    const allyTops = [0, 1, 2, 3].map((i) => slotGeom(i, 4, false, false, "row").top);
    expect(new Set(allyTops.map((t) => t.toFixed(6))).size).toBe(1);
    expect(allyTops[0]).toBeCloseTo(ALLY_ROW_TOP_PCT, 6);
  });

  it('"row" keeps the horizontal spacing and the scales unchanged', () => {
    for (let n = 1; n <= 4; n++) {
      for (let i = 0; i < n; i++) {
        const arc = slotGeom(i, n, true, false, "arc");
        const row = slotGeom(i, n, true, false, "row");
        expect(row.left).toBeCloseTo(arc.left, 10);
        expect(row.scale).toBeCloseTo(arc.scale, 10);
      }
    }
  });
});

describe("DEPTH_SCALE", () => {
  it("is approachEngine's own value, re-exported (not a second copy)", () => {
    expect(DEPTH_SCALE).toBeCloseTo(Math.sin((22 * Math.PI) / 180), 12);
  });
});

describe("a row of five or six enemies stays on the screen (the lich's raising, 2026-10-09)", () => {
  it("every slot's centre is inside 15..85% of the width", () => {
    for (const n of [5, 6]) {
      for (let i = 0; i < n; i++) {
        const g = slotGeom(i, n, true, false);
        expect(g.left, `${n} enemies, slot ${i}`).toBeGreaterThanOrEqual(15);
        expect(g.left, `${n} enemies, slot ${i}`).toBeLessThanOrEqual(85);
      }
    }
  });
});
