/**
 * A fighter is pressed on its silhouette, and a dead one not at all (2026-10-11,
 * the developer: the death knight could not be clicked behind a dead witch).
 * The sprite scene is stubbed: it reports hit boxes as the real one does once
 * its sheets are on the GPU (combat/hitShape.ts).
 */
import { render, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, afterEach } from "vitest";
import type { BattleState } from "./api";

vi.mock("./combat/BattleSpriteScene.svelte", async () => ({
  default: (await import("./combat/testStubs/HitBoxSceneStub.svelte")).default,
}));

const Battle = (await import("./Battle.svelte")).default;

const box = (left: number) => ({ left, top: 100, width: 80, height: 160, feet: 260, clip: "polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)" });

function state(witchAlive: boolean): Extract<BattleState, { status: "awaiting" }> {
  return {
    status: "awaiting", turn: 3, actorId: "ally-0",
    availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: [
      { id: "enemy-0", name: "Witch", side: "enemy", hp: witchAlive ? 50 : 0, maxHp: 100, atb: 0, alive: witchAlive, effects: [] },
      { id: "enemy-1", name: "Death Knight", side: "enemy", hp: 90, maxHp: 100, atb: 0, alive: true, effects: [] },
    ],
    wave: 1, lastWave: false,
    log: [
      { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Witch" }, { id: "enemy-1", name: "Death Knight" }] } as never,
      { type: "turn-start", unitId: "ally-0" } as never,
    ],
  } as unknown as Extract<BattleState, { status: "awaiting" }>;
}

afterEach(() => { delete (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes; });

describe("Battle - hit areas", () => {
  it("a living fighter with a silhouette is pressed there, and its box lets presses through", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(140) };
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, { props: { battle: state(true), onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    expect(container.querySelector('.fighter[data-unit-id="enemy-1"]')!.classList.contains("pressthrough")).toBe(true);
    await fireEvent.click(container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    expect(calls).toEqual([["knight.slash", "enemy-1"]]);
  });

  it("a dead fighter has no hit area at all, and the living one behind it is pressed", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(140) };
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, { props: { battle: state(false), onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    expect(container.querySelector('.fighter[data-unit-id="enemy-0"]')!.classList.contains("dead")).toBe(true);
    expect(container.querySelector('.hit[data-hit-id="enemy-0"]'), "no target on a corpse").toBeNull();
    expect(container.querySelector('.fighter[data-unit-id="enemy-0"]')!.classList.contains("pressthrough"), "its box takes no press").toBe(true);
    await fireEvent.click(container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    expect(calls).toEqual([["knight.slash", "enemy-1"]]);
  });

  it("a dead fighter with no silhouette yet takes no press either", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = {};
    const { container } = render(Battle, { props: { battle: state(false), onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    expect(container.querySelector('.fighter[data-unit-id="enemy-0"]')!.classList.contains("pressthrough")).toBe(true);
    // the living keep the box they had until their silhouette arrives
    expect(container.querySelector('.fighter[data-unit-id="enemy-1"]')!.classList.contains("pressthrough")).toBe(false);
  });

  it("a fighter raised again gets its hit area back", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(140) };
    const { container, rerender } = render(Battle, { props: { battle: state(false), onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    expect(container.querySelector('.hit[data-hit-id="enemy-0"]')).toBeNull();
    await rerender({ battle: state(true), onSubmit: () => {}, onExit: () => {} });
    await waitFor(() => expect(container.querySelector('.hit[data-hit-id="enemy-0"]')).not.toBeNull());
  });

  // Deaths that come from the replay, not from a settled state: a DoT tick, and an AoE that kills two at once.
  // The hit area goes with the death beat; nothing else may lose its own.
  const opening = [
    { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Witch" }, { id: "enemy-1", name: "Death Knight" }, { id: "enemy-2", name: "Goblin" }] },
    { type: "turn-start", unitId: "ally-0" },
  ];
  const three = (alive: [boolean, boolean, boolean], log: unknown[]) => ({
    status: "awaiting", turn: 3, actorId: "ally-0",
    availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: (["Witch", "Death Knight", "Goblin"] as const).map((name, i) => ({
      id: `enemy-${i}`, name, side: "enemy", hp: alive[i] ? 50 : 0, maxHp: 100, atb: 0, alive: alive[i], effects: [],
    })),
    wave: 1, lastWave: false, log,
  }) as unknown as BattleState;
  const hits = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".hit")].map((h) => h.dataset.hitId).sort();

  it("a DoT death takes the hit area away with its tick", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(140), "enemy-2": box(200) };
    const { container, rerender } = render(Battle, { props: { battle: three([true, true, true], opening), onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    expect(hits(container)).toEqual(["enemy-0", "enemy-1", "enemy-2"]);
    await rerender({ battle: three([false, true, true], [
      ...opening,
      { type: "turn-start", unitId: "enemy-0" },
      { type: "effect-tick", targetId: "enemy-0", effect: "dot-poison", amount: 50, remainingHp: 0 },
      { type: "unit-defeated", unitId: "enemy-0" },
      { type: "turn-start", unitId: "ally-0" },
    ]), onSubmit: () => {}, onExit: () => {} });
    await waitFor(() => expect(hits(container)).toEqual(["enemy-1", "enemy-2"]), { timeout: 20000 });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    expect(hits(container)).toEqual(["enemy-1", "enemy-2"]);
  }, 40000);

  it("an AoE that kills two takes both hit areas, and leaves the survivor its own", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(140), "enemy-2": box(200) };
    const { container, rerender } = render(Battle, { props: { battle: three([true, true, true], opening), onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await rerender({ battle: three([false, true, false], [
      ...opening,
      { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0", "enemy-1", "enemy-2"], skillId: "knight.slash" },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 50, crit: false, remainingHp: 0 },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-1", hitIndex: 0, amount: 20, crit: false, remainingHp: 30 },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-2", hitIndex: 0, amount: 50, crit: false, remainingHp: 0 },
      { type: "unit-defeated", unitId: "enemy-0" },
      { type: "unit-defeated", unitId: "enemy-2" },
      { type: "turn-start", unitId: "ally-0" },
    ]), onSubmit: () => {}, onExit: () => {} });
    await waitFor(() => expect(hits(container)).toEqual(["enemy-1"]), { timeout: 20000 });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    expect(hits(container)).toEqual(["enemy-1"]);
  }, 40000);
});
