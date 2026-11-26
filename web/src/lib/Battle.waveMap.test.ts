/**
 * Every wave is fought on its own published scene's map - also when the
 * server has finished the fight before the screen has played it, which on
 * auto is every multi-wave fight: the client asks for the next turn without
 * waiting for the last one's beats. The finish used to drop the stage to the
 * one remembered from the last awaiting state, so waves 2 and 3 were fought on
 * wave 1's map and slots (the developer, 2026-10-17: "after wave 2 the map did
 * not change, the boss came on the same map"; recorded on every Nelychbo row
 * on auto with tools/dungeon_walk). The sprite scene is stubbed.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { BattleState } from "./api";
import { _resetOfficialCache, seedOfficialCache, type OfficialScene } from "./officialScene";

vi.mock("./combat/BattleSpriteScene.svelte", async () => ({
  default: (await import("./combat/testStubs/HitBoxSceneStub.svelte")).default,
}));

const Battle = (await import("./Battle.svelte")).default;

const scene = (bg: string): OfficialScene => ({
  bg,
  cam: { zoom: 1, panX: 0, panY: 0 },
  ground: { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 },
  shadow: { opacity: 0.5, size: 1 },
  heroes: [{ id: "flena", slot: 0, x: -4.2, y: -3.6, scaleMult: 1, rotDeg: 0 }],
  enemies: [{ id: "skeleton", slot: 0, x: 1.6, y: -0.4, scaleMult: 1, rotDeg: 0 }],
  savedAt: 1,
});

const knight = { id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] };
const opening = [
  { type: "battle-start", units: [{ id: "ally-0", name: "Knight", side: "ally" }, { id: "enemy-0", name: "Skeleton", side: "enemy" }] },
  { type: "turn-start", unitId: "ally-0" },
];
const awaiting = {
  status: "awaiting", turn: 1, actorId: "ally-0", actorSide: "ally",
  availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
  allies: [knight],
  enemies: [{ id: "enemy-0", name: "Skeleton", side: "enemy", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
  wave: 1, lastWave: false, log: opening,
} as unknown as BattleState;
// auto's last answer: the rest of wave 1, the whole of wave 2 and the win, in one response
const finished = {
  status: "finished",
  result: {
    outcome: "win", turns: 3,
    log: [
      { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "knight.slash" },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
      { type: "unit-defeated", unitId: "enemy-0" },
      { type: "wave-start", wave: 2, units: [{ id: "enemy-1", name: "Lich", side: "enemy", maxHp: 100, spd: 100 }] },
      { type: "turn-start", unitId: "ally-0" },
      { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-1"], skillId: "knight.slash" },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-1", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
      { type: "unit-defeated", unitId: "enemy-1" },
      { type: "battle-end", outcome: "win" },
    ],
    finalState: [
      { id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, alive: true },
      { id: "enemy-0", name: "Skeleton", side: "enemy", hp: 0, maxHp: 100, alive: false },
      { id: "enemy-1", name: "Lich", side: "enemy", hp: 0, maxHp: 100, alive: false },
    ],
    survivors: { allies: ["ally-0"], enemies: [] },
  },
} as unknown as BattleState;

beforeEach(() => {
  localStorage.clear();
  _resetOfficialCache();
  seedOfficialCache({ "nelychbo-2-1": scene("/bg/official/wave-one.jpg"), "nelychbo-2-2": scene("/bg/official/wave-two.jpg") });
});

describe("Battle - each wave on its own scene's map", () => {
  it("moves to wave 2's map when the queue reaches wave 2, though the server finished the fight on wave 1", async () => {
    const props = { onSubmit: () => {}, onExit: () => {}, officialRegion: "nelychbo", officialLocation: 2 };
    const { container, rerender } = render(Battle, { props: { ...props, battle: awaiting } });
    const map = () => container.querySelector(".dungeonbg")?.getAttribute("src");
    await waitFor(() => expect(map()).toBe("/bg/official/wave-one.jpg"), { timeout: 20000 });
    await rerender({ ...props, battle: finished });
    await waitFor(() => expect(map(), "wave 2 is on screen on its own map").toBe("/bg/official/wave-two.jpg"), { timeout: 30000 });
  }, 60000);
});
