/**
 * Nobody moves while the tutorial talks (2026-10-13, the developer: the enemies
 * attacked while the tutorial's text was still running). App hands Battle the
 * open step's hold (tutorial/battleHold.ts); Battle keeps every turn - or every
 * enemy turn - from starting until it is lifted.
 */
import { render, waitFor } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import Battle from "./Battle.svelte";
import type { BattleState } from "./api";

/** The player hit first (enemy to 70), then the enemy hit back (player to 60). */
function fight(): Extract<BattleState, { status: "awaiting" }> {
  return {
    status: "awaiting", turn: 3, actorId: "ally-0",
    availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 60, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: [{ id: "enemy-0", name: "Goblin", side: "enemy", hp: 70, maxHp: 100, atb: 0, alive: true, effects: [] }],
    wave: 1, lastWave: true,
    log: [
      { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Goblin" }] } as never,
      { type: "turn-start", turn: 1, unitId: "ally-0" } as never,
      { type: "skill-used", turn: 1, sourceId: "ally-0", skillId: "knight.slash", targetIds: ["enemy-0"] } as never,
      { type: "damage", turn: 1, sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: false, remainingHp: 70 } as never,
      { type: "turn-start", turn: 2, unitId: "enemy-0" } as never,
      { type: "skill-used", turn: 2, sourceId: "enemy-0", skillId: "goblin.stab", targetIds: ["ally-0"] } as never,
      { type: "damage", turn: 2, sourceId: "enemy-0", targetId: "ally-0", hitIndex: 0, amount: 40, crit: false, remainingHp: 60 } as never,
      { type: "turn-start", turn: 3, unitId: "ally-0" } as never,
    ],
  } as unknown as Extract<BattleState, { status: "awaiting" }>;
}

const hpOf = (c: HTMLElement, id: string) => (c.querySelector(`.fighter[data-unit-id="${id}"] .hpbar span`) as HTMLElement).style.width;
const props = (tutorialHold: "all" | "enemies" | null) => ({ battle: fight(), onSubmit: () => {}, onExit: () => {}, tutorialHold });

describe("Battle - nobody moves while the tutorial talks", () => {
  it('"all": no turn starts, not even the player\'s, until the bubble is gone', async () => {
    const { container, rerender } = render(Battle, { props: props("all") });
    await new Promise((r) => setTimeout(r, 1500));
    expect(hpOf(container, "enemy-0"), "the player's blow waits").toBe("100%");
    expect(hpOf(container, "ally-0"), "the enemy's blow waits").toBe("100%");
    await rerender(props(null));
    await waitFor(() => expect(hpOf(container, "ally-0")).toBe("60%"), { timeout: 15000 });
    expect(hpOf(container, "enemy-0")).toBe("70%");
  }, 20000);

  it('"enemies": the player\'s turn plays, the enemy\'s waits for the bubble', async () => {
    const { container, rerender } = render(Battle, { props: props("enemies") });
    await waitFor(() => expect(hpOf(container, "enemy-0"), "the player's own turn played").toBe("70%"), { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 1500));
    expect(hpOf(container, "ally-0"), "no enemy turn while the bubble is open").toBe("100%");
    await rerender(props(null));
    await waitFor(() => expect(hpOf(container, "ally-0")).toBe("60%"), { timeout: 10000 });
  }, 25000);

  it("App hands Battle the open step's hold", () => {
    const app = readFileSync(resolve(__dirname, "../App.svelte"), "utf8");
    expect(app).toContain("tutorialHold={account?.tutorial.active && !pvpMode && !tutorialSkipsHere ? tutorialBattleHold(account.tutorial.current) : null}");
  });
});
