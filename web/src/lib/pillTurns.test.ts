/**
 * Every effect pill shows the turns it has left (2026-10-07): a small number
 * in its corner, set when the effect lands and one less as its holder's turn
 * starts - with the replay, as the pills themselves.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import type { BattleState } from "./api";
import Battle from "./Battle.svelte";

const unit = (id: string, name: string, side: "ally" | "enemy", effects: string[] = []) =>
  ({ id, name, side, hp: 100, maxHp: 100, atb: 0, alive: true, effects, element: null });
const state = (allies: object[], enemies: object[], log: object[]) =>
  ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies, wave: 1, lastWave: false, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => waitFor(() => expect(c.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
const turnsOn = (c: HTMLElement, id: string) =>
  [...c.querySelectorAll(`.fighter[data-unit-id="${id}"] .pill`)].map((p) => `${p.getAttribute("title")}:${p.querySelector(".pillturns")?.textContent ?? "-"}`);

describe("an effect pill's turns left", () => {
  it("shows the duration as the effect lands, and a turn less once its holder's turn has started", async () => {
    const allies = [unit("ally-0", "Mesna", "ally")];
    const enemies = [unit("enemy-0", "Skeleton", "enemy")];
    const opening = [
      { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
      { type: "turn-start", unitId: "ally-0" },
    ];
    const { container, rerender } = render(Battle, { props: { battle: state(allies, enemies, opening), onSubmit: () => {}, onExit: () => {} } });
    await settled(container);
    const cast = [
      ...opening,
      { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.axe-swing" },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 10, crit: false, remainingHp: 90 },
      { type: "effect-applied", sourceId: "ally-0", targetId: "enemy-0", effect: "def-down", duration: 2, value: 0.3 },
    ];
    await rerender({ battle: state(allies, [{ ...enemies[0]!, hp: 90, effects: ["def-down"] }], [...cast, { type: "turn-start", unitId: "ally-0" }]) });
    await settled(container);
    expect(turnsOn(container, "enemy-0")).toEqual(["def-down:2"]);
    // the skeleton's turn starts: its debuff has one turn left
    await rerender({
      battle: state(allies, [{ ...enemies[0]!, hp: 90, effects: ["def-down"] }], [
        ...cast, { type: "turn-start", unitId: "ally-0" }, { type: "turn-start", unitId: "enemy-0" },
        { type: "turn-skipped", unitId: "enemy-0", reason: "test" }, { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await settled(container);
    expect(turnsOn(container, "enemy-0")).toEqual(["def-down:1"]);
  }, 40000);
});
