/**
 * THE BOSS STAGE ON ITS PUBLISHED SCENE (2026-11-11). nelychbo-8-3 puts the lich in slot 0 - the
 * centre, at 2.04x - and a bone golem in slots 1 and 2. The server sends the wave in that order,
 * the lich marked `boss`. Battle.svelte must stand the lich on slot 0's spot at its size and name
 * him the boss; it used to move the wave's tankiest unit to the middle first, so slot 0's spot and
 * size went to a bone golem ("the Iron Golem boss instead of the Lich King", the developer).
 *
 * Origin, not value: the bone golems are given MORE HP than the lich here, so a max-HP guess at the
 * boss picks a golem, and only the server's mark gives the lich; the scene is the published file's.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BattleState } from "./api";
import { seedOfficialCache, _resetOfficialCache, type OfficialScene } from "./officialScene";

vi.mock("./combat/BattleSpriteScene.svelte", async () => ({
  default: (await import("./combat/testStubs/UnitsSceneStub.svelte")).default,
}));

const Battle = (await import("./Battle.svelte")).default;

const ALL = JSON.parse(readFileSync(resolve(__dirname, "../../../content/officialScenes.json"), "utf8")) as Record<string, OfficialScene>;
const KEY = "nelychbo-8-3";
const SCENE = ALL[KEY]!;

const unit = (id: string, name: string, side: "ally" | "enemy", maxHp: number, boss?: true) =>
  ({ id, name, side, hp: maxHp, maxHp, atb: 0, alive: true, effects: [], element: null, ...(boss ? { boss } : {}) });
const ALLIES = ["Flena", "Lena", "Hanca", "Mesna"].map((n, i) => unit(`ally-${i}`, n, "ally", 100));
// the server's order is the scene's slot order (scene-dungeon.ts): lich, bone golem, bone golem
const WAVE = [unit("enemy-8", "Lich", "enemy", 500, true), unit("enemy-9", "Bone Golem", "enemy", 900), unit("enemy-10", "Bone Golem", "enemy", 900)];
const state = {
  status: "awaiting", turn: 30, actorId: "ally-0",
  availableSkills: [{ id: "x.attack", name: "Attack", cooldown: 0, targetType: "enemy-single" }],
  allies: ALLIES, enemies: WAVE, wave: 3, lastWave: true,
  log: [
    { type: "battle-start", units: ALLIES.map((u) => ({ id: u.id, name: u.name, side: "ally" })) },
    { type: "wave-start", wave: 3, units: WAVE.map((u) => ({ id: u.id, name: u.name, side: "enemy", maxHp: u.maxHp, spd: 100 })) },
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
    naturalWidth = 2000; naturalHeight = 1109; onload: (() => void) | null = null;
    set src(_: string) { queueMicrotask(() => this.onload?.()); }
  } as unknown as typeof Image;
  seedOfficialCache({ [KEY]: SCENE });
});
afterAll(() => {
  if (cw) Object.defineProperty(HTMLElement.prototype, "clientWidth", cw);
  if (ch) Object.defineProperty(HTMLElement.prototype, "clientHeight", ch);
  globalThis.Image = RealImage;
  _resetOfficialCache();
  delete (globalThis as { __testSpriteUnits?: unknown }).__testSpriteUnits;
});

type Unit = { id: string; side: "ally" | "enemy"; leftPct: number; scale: number; official?: boolean };

describe("nelychbo-8-3: the lich is the boss, on the scene's slot 0", () => {
  it("stands the lich on slot 0's spot at its size, the bone golems on theirs, the lich alone the boss", async () => {
    const { container } = render(Battle, { props: {
      battle: state, resumed: true, chapterBoss: true, officialRegion: "nelychbo", officialLocation: 8,
      onSubmit: () => {}, onExit: () => {},
    } });
    let units: Unit[] = [];
    await waitFor(() => {
      units = ((globalThis as { __testSpriteUnits?: Unit[] }).__testSpriteUnits ?? []).filter((u) => u.side === "enemy");
      expect(units.length).toBe(3);
      expect(units.every((u) => u.official)).toBe(true);
    });
    const at = (id: string) => units.find((u) => u.id === id)!;
    const [lich, g1, g2] = [at("enemy-8"), at("enemy-9"), at("enemy-10")];
    const slot = (i: number) => SCENE.enemies.find((f) => f.slot === i)!;
    expect(slot(0).id).toBe("lich");
    // slot 0 is the middle one across the picture, and the biggest: the lich stands there, at that size
    expect(lich.leftPct).toBeGreaterThan(Math.min(g1.leftPct, g2.leftPct));
    expect(lich.leftPct).toBeLessThan(Math.max(g1.leftPct, g2.leftPct));
    expect(lich.scale).toBeGreaterThan(g1.scale * 1.5);
    expect(lich.scale).toBeGreaterThan(g2.scale * 1.5);
    // slots 1 and 2 (left, right) are the bone golems, in the server's order
    expect(Math.sign(slot(1).x - slot(2).x)).toBe(Math.sign(g1.leftPct - g2.leftPct));
    // the boss is the lich alone
    const bosses = [...container.querySelectorAll(".fighter.boss")].map((e) => (e as HTMLElement).dataset.unitId);
    expect(bosses).toEqual(["enemy-8"]);
  });
});
