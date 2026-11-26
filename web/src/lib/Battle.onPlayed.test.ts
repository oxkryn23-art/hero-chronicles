/**
 * Battle reports what its screen has played (`onPlayed`), and only once it has
 * played it: App's auto asks the server for its next step on this report
 * (combat/autoPace.ts, the developer 2026-10-28: "auto must wait for the
 * animation to finish"). A report at the response's arrival - before the
 * beats - would let auto run ahead of the screen exactly as before.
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

describe("Battle - onPlayed", () => {
  it("reports the whole log only after its beats have played, never on the response's arrival", async () => {
    const reports: number[] = [];
    const props = { battle: opening(), onSubmit: () => {}, onExit: () => {}, onPlayed: (n: number) => reports.push(n) };
    // held, as under the loading screen: the blow has not played, so nothing may say it has
    const { container, rerender } = render(Battle, { props: { ...props, startHeld: true } });
    await new Promise((r) => setTimeout(r, 1000));
    expect(reports.filter((n) => n >= 5), "no report of the log before it plays").toEqual([]);
    await rerender({ ...props, startHeld: false });
    await waitFor(() => expect(reports).toContain(5), { timeout: 8000 });
    // and by then the screen does show the blow
    expect(allyHp(container)).toBe("60%");
  });
});
