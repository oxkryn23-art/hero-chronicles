/**
 * One HUD layer per fight (2026-11-11). A ranked match found while a dungeon's
 * fight or result was on screen replaces the fight on this same <Battle>; the
 * HUD read its settings (QUIT DUNGEON or FORFEIT) once at its start and kept
 * any window it had open. `fightKey` changing builds the layer again, so the
 * new fight starts with a HUD of its own and no window up.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import Battle from "./Battle.svelte";
import type { BattleState } from "./api";

function awaiting(): Extract<BattleState, { status: "awaiting" }> {
  return {
    status: "awaiting", turn: 1, actorId: "ally-0",
    availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: [{ id: "enemy-0", name: "Goblin", side: "enemy", hp: 60, maxHp: 100, atb: 0, alive: true, effects: [] }],
    wave: 1, lastWave: true,
    log: [
      { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Goblin" }] } as never,
      { type: "turn-start", unitId: "ally-0" } as never,
    ],
  } as unknown as Extract<BattleState, { status: "awaiting" }>;
}

describe("the fight's HUD layer", () => {
  it("is built again when another fight takes this screen, and kept while the fight stays", async () => {
    const props = { battle: awaiting(), fightKey: "pve:b-1", onSubmit: () => {}, onExit: () => {} };
    const { container, rerender } = render(Battle, { props });
    await waitFor(() => expect(container.querySelector(".combathudlayer")).not.toBeNull());
    const first = container.querySelector(".combathudlayer");

    // the same fight, a new state (every turn brings one): the same layer
    await rerender({ ...props, battle: awaiting() });
    expect(container.querySelector(".combathudlayer")).toBe(first);

    // a ranked match in its place: a new layer, the old one gone from the page
    await rerender({ ...props, battle: awaiting(), fightKey: "ranked:m-1", onForfeit: () => {} });
    await waitFor(() => expect(container.querySelector(".combathudlayer")).not.toBeNull());
    expect(container.querySelector(".combathudlayer")).not.toBe(first);
    expect(first!.isConnected).toBe(false);
    expect(container.querySelectorAll(".combathudlayer")).toHaveLength(1);
  });
});
