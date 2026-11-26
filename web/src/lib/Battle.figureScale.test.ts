/**
 * A FIGURE OF A PUBLISHED SCENE STANDS AS TALL AGAINST ITS MAP AS SPRITE LAB
 * DRAWS IT (2026-10-16).
 *
 * The developer set the figures' scale in Sprite Lab, published, and saw them
 * "terribly small" in the game: the battle drew a body BODY_HEIGHT_FRAC x 204
 * px times the scale, Sprite Lab FIG_WORLD_H of the map's 10 world units times
 * the same scale - the fight showed every figure at 0.556 of its authored size
 * (tools/figure_scale/measure.cjs, contentOffset.ts sceneBodyFrac).
 *
 * Origin, not value: the Sprite Lab side is Sprite Lab's own sizing
 * (planeMetrics, depthScaleAt - what loadAnimatedSprite stands a figure with)
 * on its own map of 10 world units; the battle side is the units Battle.svelte
 * really hands its sprite scene, run through the scene's own positionFor. The
 * scene's camera is zoomed (1.25) and its scales are odd, so a constant that
 * happened to fit zoom 1, or a size that ignored the scene, cannot pass.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import type { BattleState } from "./api";
import type { OfficialScene } from "./officialScene";
import { depthScaleAt, projectMap } from "./officialScene";
import { FIELD_ASPECT, FIELD_H, FIELD_W } from "./combat/fieldZone";
import { positionFor } from "./combat/spriteLayout";
import { charFracOf, defaultViewFor, isDirectional, planeMetrics, specOf } from "./heroAnims";

vi.mock("./combat/BattleSpriteScene.svelte", async () => ({
  default: (await import("./combat/testStubs/UnitsSceneStub.svelte")).default,
}));

const Battle = (await import("./Battle.svelte")).default;

const MAP_W = 2000, MAP_H = 1109; // the maps' own size (assets/Combat/maps)
const scene: OfficialScene = {
  bg: "/maps/test-map.jpg",
  cam: { zoom: 1.25, panX: 0, panY: -0.6 },
  ground: { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 },
  shadow: { opacity: 0.5, size: 1 },
  heroes: [{ id: "flena", slot: 0, x: -2.1, y: -3.7, scaleMult: 1.37, rotDeg: 0 }],
  enemies: [{ id: "skeleton", slot: 0, x: 1.4, y: -0.3, scaleMult: 0.91, rotDeg: 0 }],
  savedAt: 0,
};

const state = {
  status: "awaiting", turn: 1, actorId: "ally-0",
  availableSkills: [{ id: "flena.shot", name: "Shot", cooldown: 0, targetType: "enemy-single" }],
  allies: [{ id: "ally-0", name: "Flena", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
  enemies: [{ id: "enemy-0", name: "Skeleton", side: "enemy", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
  wave: 1, lastWave: false,
  log: [
    { type: "battle-start", units: [{ id: "ally-0", name: "Flena" }, { id: "enemy-0", name: "Skeleton" }] },
    { type: "turn-start", unitId: "ally-0" },
  ],
} as unknown as Extract<BattleState, { status: "awaiting" }>;

// jsdom lays nothing out and loads no picture: the stage is a 1920x1080 window, the map its real size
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
});
afterAll(() => {
  if (cw) Object.defineProperty(HTMLElement.prototype, "clientWidth", cw);
  if (ch) Object.defineProperty(HTMLElement.prototype, "clientHeight", ch);
  globalThis.Image = RealImage;
  delete (globalThis as { __testSpriteUnits?: unknown }).__testSpriteUnits;
});

type Unit = { id: string; char: string; side: "ally" | "enemy"; leftPct: number; topPct: number; scale: number; bottomPad: number; xOffsetFrac: number; heightFrac: number; official?: boolean };

/** Sprite Lab: a figure's standing body over its map's height - FIG_WORLD_H x scale over the map's 10 units. */
function labBodyOverMap(fig: OfficialScene["heroes"][number], side: "hero" | "enemy"): number {
  const view = isDirectional(fig.id) ? (side === "hero" ? "ne" : "se") : side === "hero" ? "back" : "front";
  const m = planeMetrics(fig.id, view, specOf(fig.id, "idle")!);
  const f = fig.scaleMult * depthScaleAt(scene.ground, fig.y);
  return (m.planeH * (charFracOf(fig.id, view) || 1) * f) / 10;
}

/** The battle: the body the sprite scene draws for `u` on the 1920x1080 field, over the map box it stands on. */
function battleBodyOverMap(u: Unit): number {
  const view = defaultViewFor(u.char, u.side);
  const spec = specOf(u.char, "idle")!;
  const cf = charFracOf(u.char, view) || 1;
  const drawn = positionFor(u, spec.frameHeight, cf, FIELD_W, FIELD_H).scale * spec.frameHeight * cf;
  const map = projectMap(scene.cam, FIELD_ASPECT, MAP_W / MAP_H);
  return drawn / ((map.heightPct / 100) * FIELD_H);
}

describe("a published scene's figures in the battle", () => {
  it("stand as tall against the map as Sprite Lab draws them", async () => {
    render(Battle, { props: { battle: state, sceneOverride: scene, onSubmit: () => {}, onExit: () => {} } });
    let units: Unit[] = [];
    await waitFor(() => {
      units = (globalThis as { __testSpriteUnits?: Unit[] }).__testSpriteUnits ?? [];
      expect(units.length).toBe(2);
      expect(units.every((u) => u.official)).toBe(true);
    });
    const hero = units.find((u) => u.side === "ally")!;
    const enemy = units.find((u) => u.side === "enemy")!;
    expect(battleBodyOverMap(hero), "hero").toBeCloseTo(labBodyOverMap(scene.heroes[0]!, "hero"), 6);
    expect(battleBodyOverMap(enemy), "enemy").toBeCloseTo(labBodyOverMap(scene.enemies[0]!, "enemy"), 6);
  });
});
