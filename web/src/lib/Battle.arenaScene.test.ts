/**
 * THE ARENA ON A PUBLISHED SCENE (2026-10-17): the player's heroes on the
 * scene's hero spots, the opponent's heroes on its enemy spots - each row one
 * size, the far row smaller than the near row by the painting's own depth
 * band, through the same projection a dungeon fight uses.
 *
 * Origin, not value: the scene's monster scales are odd (0.9, 1.38, 2.04) and
 * its monster size differs from its hero size, so an opponent sized as the
 * monster the spot was tuned for - or as a monster at all - cannot pass; the
 * hero scales vary per spot, so only their MEAN gives the far row's size. The
 * scene has three enemy spots: the fourth hero must stand on the spot the
 * arena previews added, one spacing past the row on the side with more room.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import type { BattleState } from "./api";
import { depthScaleAt, projectMap, seedOfficialCache, _resetOfficialCache, type OfficialScene } from "./officialScene";
import { FIELD_ASPECT } from "./combat/fieldZone";

vi.mock("./combat/BattleSpriteScene.svelte", async () => ({
  default: (await import("./combat/testStubs/UnitsSceneStub.svelte")).default,
}));

const Battle = (await import("./Battle.svelte")).default;

const MAP_W = 2000, MAP_H = 1109;
const KEY = "nelychbo-9-3";
const GROUND = { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 };
const HERO_Y = -2.4, FOE_Y = -0.2;
const HERO_MULTS = [0.8, 1.0, 1.1, 1.3]; // mean 1.05
const scene: OfficialScene = {
  bg: "/maps/test-arena.jpg",
  cam: { zoom: 1.1, panX: 0, panY: -0.4 },
  ground: GROUND,
  shadow: { opacity: 0.5, size: 1 },
  heroes: HERO_MULTS.map((m, i) => ({ id: "h", slot: i, x: -3 + i * 2, y: HERO_Y, scaleMult: m, rotDeg: 0 })),
  // three spots, authored for monsters
  enemies: [
    { id: "m", slot: 0, x: -3, y: FOE_Y, scaleMult: 0.9, rotDeg: 0 },
    { id: "m", slot: 1, x: -1, y: FOE_Y, scaleMult: 1.38, rotDeg: 0 },
    { id: "m", slot: 2, x: 1, y: FOE_Y, scaleMult: 2.04, rotDeg: 0 },
  ],
  sizes: { hero: 1.1, monster: 0.7 },
  savedAt: 0,
};

const ALLIES = ["Longbo", "Hanca", "Lena", "Mesna"];
const FOES = ["Mohan", "Ryass", "Memfis", "Grayet"];
const unit = (name: string, side: "ally" | "enemy", i: number) => ({
  id: `${side}-${i}`, name, side, hp: 100, maxHp: 100, atb: 0, alive: true, effects: [],
});
const state = {
  status: "awaiting", turn: 1, actorId: "ally-0",
  availableSkills: [{ id: "x.attack", name: "Attack", cooldown: 0, targetType: "enemy-single" }],
  allies: ALLIES.map((n, i) => unit(n, "ally", i)),
  enemies: FOES.map((n, i) => unit(n, "enemy", i)),
  wave: 1, lastWave: true,
  log: [
    { type: "battle-start", units: [...ALLIES.map((n, i) => ({ id: `ally-${i}`, name: n })), ...FOES.map((n, i) => ({ id: `enemy-${i}`, name: n }))] },
    { type: "turn-start", unitId: "ally-0" },
  ],
} as unknown as Extract<BattleState, { status: "awaiting" }>;

const RealImage = globalThis.Image;
const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const ch = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1920 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 1080 });
  globalThis.Image = class {
    naturalWidth = MAP_W; naturalHeight = MAP_H; onload: (() => void) | null = null;
    set src(_: string) { queueMicrotask(() => this.onload?.()); }
  } as unknown as typeof Image;
  seedOfficialCache({ [KEY]: scene });
});
afterAll(() => {
  if (cw) Object.defineProperty(HTMLElement.prototype, "clientWidth", cw);
  if (ch) Object.defineProperty(HTMLElement.prototype, "clientHeight", ch);
  globalThis.Image = RealImage;
  _resetOfficialCache();
  delete (globalThis as { __testSpriteUnits?: unknown }).__testSpriteUnits;
});

type Unit = { id: string; side: "ally" | "enemy"; leftPct: number; topPct: number; scale: number; official?: boolean };

/** The units Battle hands its sprite scene once all eight stand where `placed` says they should. */
async function arenaUnits(arenaSceneKey: string | null, placed = true): Promise<Unit[]> {
  delete (globalThis as { __testSpriteUnits?: unknown }).__testSpriteUnits;
  render(Battle, { props: { battle: state, arenaSceneKey, onSubmit: () => {}, onExit: () => {} } });
  let units: Unit[] = [];
  await waitFor(() => {
    units = (globalThis as { __testSpriteUnits?: Unit[] }).__testSpriteUnits ?? [];
    expect(units.length).toBe(8);
    if (placed) expect(units.every((u) => u.official)).toBe(true);
  });
  return units;
}

/** Where a world point stands on the field, in %, by the scene's own camera (projectMap's box). */
function fieldPct(x: number, y: number) {
  const map = projectMap(scene.cam, FIELD_ASPECT, MAP_W / MAP_H);
  return {
    left: map.leftPct + ((x + 5 * (MAP_W / MAP_H)) / (10 * (MAP_W / MAP_H))) * map.widthPct,
    top: map.topPct + ((5 - y) / 10) * map.heightPct,
  };
}

describe("an Arena match on a published scene", () => {
  it("sizes each row by the scene's depth: the near row as the scene's heroes, the far row at their mean", async () => {
    const units = await arenaUnits(KEY);
    const allies = units.filter((u) => u.side === "ally");
    const foes = units.filter((u) => u.side === "enemy");
    const mean = HERO_MULTS.reduce((a, b) => a + b, 0) / HERO_MULTS.length;
    // the near row: each hero spot's own scale, as in a dungeon
    expect(allies.map((u) => u.scale).sort()).toEqual(
      HERO_MULTS.map((m) => m * depthScaleAt(GROUND, HERO_Y) * 1.1).sort().map((v) => expect.closeTo(v, 9)),
    );
    // the far row: one size, the heroes' mean at the far row's depth, sized as a hero
    for (const u of foes) expect(u.scale).toBeCloseTo(mean * depthScaleAt(GROUND, FOE_Y) * 1.1, 9);
    const nearMean = allies.reduce((a, u) => a + u.scale, 0) / allies.length;
    const farMean = foes.reduce((a, u) => a + u.scale, 0) / foes.length;
    expect(farMean / nearMean).toBeCloseTo(depthScaleAt(GROUND, FOE_Y) / depthScaleAt(GROUND, HERO_Y), 9);
    expect(farMean).toBeLessThan(nearMean);
  });

  it("puts the fourth opponent on the spot one spacing past a three-spot row, on its roomier side", async () => {
    const units = await arenaUnits(KEY);
    const foes = units.filter((u) => u.side === "enemy");
    // the row stands at x -3, -1, 1: more room right of it, so the 4th spot is x 3, on the row's line
    const want = [-3, -1, 1, 3].map((x) => fieldPct(x, FOE_Y));
    expect(foes.map((u) => u.leftPct).sort((a, b) => a - b)).toEqual(want.map((p) => expect.closeTo(p.left, 9)));
    for (const u of foes) expect(u.topPct).toBeCloseTo(want[0]!.top, 9);
  });

  it("stands on the default formation with no map", async () => {
    const units = await arenaUnits(null, false);
    expect(units.some((u) => u.official)).toBe(false);
  });
});
