/**
 * Nothing plays under the loading screen (2026-10-11, the developer: "the game
 * may start only once everything has loaded - today something already happens
 * during loading"). <Battle> is mounted under App's loading screen so its scene
 * can load; while `startHeld`, the first response's turns wait.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import Battle from "./Battle.svelte";
import type { BattleState } from "./api";

function opening(): Extract<BattleState, { status: "awaiting" }> {
  return {
    status: "awaiting", turn: 2, actorId: "ally-0",
    availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 60, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: [{ id: "enemy-0", name: "Goblin", side: "enemy", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
    wave: 1, lastWave: true,
    // the enemy moved first: its blow is in the first response, before the player's turn
    log: [
      { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Goblin" }] } as never,
      { type: "turn-start", turn: 1, unitId: "enemy-0" } as never,
      { type: "skill-used", turn: 1, sourceId: "enemy-0", skillId: "goblin.stab", targetIds: ["ally-0"] } as never,
      { type: "damage", turn: 1, sourceId: "enemy-0", targetId: "ally-0", hitIndex: 0, amount: 40, crit: false, remainingHp: 60 } as never,
      { type: "turn-start", turn: 2, unitId: "ally-0" } as never,
    ],
  } as unknown as Extract<BattleState, { status: "awaiting" }>;
}

const allyHp = (c: HTMLElement) => (c.querySelector('.fighter[data-unit-id="ally-0"] .hpbar span') as HTMLElement).style.width;

describe("Battle - nothing plays under the loading screen", () => {
  it("holds the opening blow while startHeld, and plays it once the screen is shown", async () => {
    const { container, rerender } = render(Battle, { props: { battle: opening(), onSubmit: () => {}, onExit: () => {}, startHeld: true } });
    await new Promise((r) => setTimeout(r, 1500));
    expect(allyHp(container), "the bar has not taken the blow").toBe("100%");
    expect(container.querySelector(".floater"), "no number").toBeNull();
    await rerender({ battle: opening(), onSubmit: () => {}, onExit: () => {}, startHeld: false });
    await waitFor(() => expect(allyHp(container)).toBe("60%"), { timeout: 8000 });
  });
});
