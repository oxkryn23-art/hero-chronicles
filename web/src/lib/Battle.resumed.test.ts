/**
 * A fight come back to after a reload (App's resumeFight, 2026-11-10) opens on
 * the server's state as it stands: the log already fought is NOT played again
 * - its blows, its turns - and the screen shows the HP, the turn and the wave
 * the server has at once. The same Battle without `resumed` plays that log as
 * beats first (the control below), which is what a resumed fight several
 * minutes in would have done for minutes.
 */
import { render } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect } from "vitest";
import Battle from "./Battle.svelte";
import type { BattleState } from "./api";

function midFight(): Extract<BattleState, { status: "awaiting" }> {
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
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };

describe("Battle - a resumed fight", () => {
  it("opens on the server's state: the log is played already, the HP is the server's", async () => {
    const reports: number[] = [];
    const { container } = render(Battle, { props: { battle: midFight(), resumed: true, onSubmit: () => {}, onExit: () => {}, onPlayed: (n: number) => reports.push(n) } });
    await settle();
    expect(reports, "the whole log counts as played at once").toContain(5);
    expect(allyHp(container)).toBe("60%");
  });

  it("control: the same fight not resumed plays its log first", async () => {
    const reports: number[] = [];
    const { container } = render(Battle, { props: { battle: midFight(), onSubmit: () => {}, onExit: () => {}, onPlayed: (n: number) => reports.push(n) } });
    await settle();
    expect(reports.filter((n) => n >= 5), "its beats have not played yet").toEqual([]);
    expect(allyHp(container), "the blow is still to come on screen").toBe("100%");
  });
});
