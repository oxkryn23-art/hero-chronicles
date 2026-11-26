/**
 * The lich's raising, replayed through Battle as the server sends it: the
 * raised unit takes no press while the scene keeps it hidden under its black
 * column (its click target reported `hidden`, combat/raisedHidden.test.ts),
 * and is pressed on its silhouette once the column has fallen. The sprite
 * scene is stubbed (combat/testStubs/HitBoxSceneStub.svelte): it reports what
 * the real one reports at those two moments.
 */
import { render, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, afterEach } from "vitest";
import type { BattleState } from "./api";
import type { HitBox } from "./combat/hitShape";

vi.mock("./combat/BattleSpriteScene.svelte", async () => ({
  default: (await import("./combat/testStubs/HitBoxSceneStub.svelte")).default,
}));

const Battle = (await import("./Battle.svelte")).default;

const box = (left: number, hidden = false): HitBox =>
  ({ left, top: 100, width: 80, height: 160, feet: 260, clip: "polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)", ...(hidden ? { hidden: true } : {}) });
type G = { __testHitBoxes?: unknown; __testReportHitBoxes?: (b: Record<string, HitBox>) => void };
const g = globalThis as G;

const units = [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Skeleton" }, { id: "enemy-1", name: "Lich" }];
const opening = [
  { type: "battle-start", units },
  { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
  { type: "unit-defeated", unitId: "enemy-0" },
  { type: "turn-start", unitId: "ally-0" },
];
// the engine's own events for the lich's Raise the Fallen (src/engine/apply.ts reviveUnit)
const raising = [
  { type: "turn-start", unitId: "enemy-1" },
  { type: "skill-used", sourceId: "enemy-1", targetIds: ["enemy-1"], skillId: "lich.raise-the-fallen" },
  { type: "unit-revived", turn: 4, sourceId: "enemy-1", unitId: "enemy-0", hp: 30, maxHp: 100 },
  { type: "turn-start", unitId: "ally-0" },
];
const state = (skeletonAlive: boolean, log: unknown[]) => ({
  status: "awaiting", turn: 4, actorId: "ally-0",
  availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
  allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
  enemies: [
    { id: "enemy-0", name: "Skeleton", side: "enemy", hp: skeletonAlive ? 30 : 0, maxHp: 100, atb: 0, alive: skeletonAlive, effects: [] },
    { id: "enemy-1", name: "Lich", side: "enemy", hp: 900, maxHp: 1000, atb: 0, alive: true, effects: [] },
  ],
  wave: 1, lastWave: true, log,
}) as unknown as BattleState;

afterEach(() => { delete g.__testHitBoxes; delete g.__testReportHitBoxes; });

describe("Battle - the lich's raising", () => {
  it("the raised one takes no press while hidden under its column, and is pressed once it shows", async () => {
    g.__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(300) };
    const calls: Array<[string, string]> = [];
    const onSubmit = (s: string, t: string) => calls.push([s, t]);
    const { container, rerender } = render(Battle, { props: { battle: state(false, opening), onSubmit, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    expect(container.querySelector('.hit[data-hit-id="enemy-0"]'), "a corpse first").toBeNull();

    // the server's answer: the lich raised him
    await rerender({ battle: state(true, [...opening, ...raising]), onSubmit, onExit: () => {} });
    const fighter = () => container.querySelector('.fighter[data-unit-id="enemy-0"]')!;
    await waitFor(() => expect(fighter().classList.contains("dead"), "the raising has played").toBe(false), { timeout: 20000 });
    // the scene stands him under his column: hidden
    g.__testReportHitBoxes!({ "enemy-0": box(100, true), "enemy-1": box(300) });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    expect(container.querySelector('.hit[data-hit-id="enemy-0"]'), "no click target while hidden").toBeNull();
    expect(fighter().classList.contains("pressthrough"), "and his box takes no press").toBe(true);
    expect(container.querySelector('.hit[data-hit-id="enemy-1"]'), "the lich still can be pressed").not.toBeNull();

    // the column has fallen: he shows
    g.__testReportHitBoxes!({ "enemy-0": box(100), "enemy-1": box(300) });
    await waitFor(() => expect(container.querySelector('.hit[data-hit-id="enemy-0"]')).not.toBeNull());
    await fireEvent.click(container.querySelector('.hit[data-hit-id="enemy-0"]')!);
    expect(calls).toEqual([["knight.slash", "enemy-0"]]);
  }, 60000);
});
