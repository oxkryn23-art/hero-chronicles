/**
 * The boss bar (Battle.svelte's bossBar snippet, 2026-10-06): on a boss wave
 * the boss's HP and SPD run across the top of the stage, read from the same
 * shown values as the fighters' small bars - so it moves with the replay, not
 * with the server's answer - with the boss's pills above it by the fighters'
 * own rules, and the boss's own small bar hidden.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import type { BattleState } from "./api";
import Battle from "./Battle.svelte";

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 100, maxHp = 100, effects: string[] = []) =>
  ({ id, name, side, hp, maxHp, atb: 0, alive: true, effects, element: null });
const state = (allies: object[], enemies: object[], log: object[], lastWave: boolean) =>
  ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies, wave: 1, lastWave, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => waitFor(() => expect(c.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
const hpWidth = (c: HTMLElement) => (c.querySelector(".bossbar .bosshp span") as HTMLElement).style.width;

const allies = [unit("ally-0", "Mesna", "ally")];
// the death knight has the most HP, so it is the wave's boss (reorderBossCenter)
const bossWave = [unit("enemy-0", "Zombie", "enemy", 100, 100), unit("enemy-1", "Deathknight", "enemy", 1000, 1000)];
const opening = [
  { type: "battle-start", units: [...allies, ...bossWave].map(({ id, name }) => ({ id, name })) },
  { type: "turn-start", unitId: "ally-0" },
];

describe("the boss bar", () => {
  it("is there on a boss wave only, and the boss's own small bar steps aside", async () => {
    const plain = render(Battle, { props: { battle: state(allies, bossWave, opening, false), chapterBoss: true, onSubmit: () => {}, onExit: () => {} } });
    await settled(plain.container);
    expect(plain.container.querySelector(".bossbar"), "not on an ordinary wave").toBeNull();
    plain.unmount();

    const { container } = render(Battle, { props: { battle: state(allies, bossWave, opening, true), chapterBoss: true, onSubmit: () => {}, onExit: () => {} } });
    await settled(container);
    expect(container.querySelector(".bossbar")!.getAttribute("data-boss-id")).toBe("enemy-1");
    expect(container.querySelector('.fighter[data-unit-id="enemy-1"]')!.classList.contains("bossbarred")).toBe(true);
    expect(container.querySelector('.fighter[data-unit-id="enemy-0"]')!.classList.contains("bossbarred")).toBe(false);
    expect(container.querySelector(".bossbar")!.textContent!.trim(), "no name on it").toBe("");
  }, 40000);

  // Seen in 1-1 (2026-10-06): its only wave is its last, and the enemy with
  // the most HP got the boss bar. Only a chapter's boss fight has one.
  it("is not on the last wave of an ordinary dungeon (1-1's only wave)", async () => {
    const { container } = render(Battle, { props: { battle: state(allies, bossWave, opening, true), onSubmit: () => {}, onExit: () => {} } });
    await settled(container);
    expect(container.querySelector(".bossbar")).toBeNull();
    expect(container.querySelector(".fighter.bossbarred"), "every fighter keeps its own bar").toBeNull();
  }, 40000);

  it("moves with the replay: still full when the answer lands, down when the blow is shown", async () => {
    const { container, rerender } = render(Battle, { props: { battle: state(allies, bossWave, opening, true), chapterBoss: true, onSubmit: () => {}, onExit: () => {} } });
    await settled(container);
    expect(hpWidth(container)).toBe("100%");
    await rerender({
      battle: state(allies, [bossWave[0]!, { ...bossWave[1]!, hp: 700, effects: ["def-down"] }], [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-1"], skillId: "mesna.axe-swing" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-1", hitIndex: 0, amount: 300, crit: false, remainingHp: 700 },
        { type: "effect-applied", sourceId: "ally-0", targetId: "enemy-1", effect: "def-down", duration: 2, value: 0.3 },
        { type: "turn-start", unitId: "ally-0" },
      ], true),
    });
    expect(hpWidth(container), "the server's answer is not the screen").toBe("100%");
    expect(container.querySelector(".bossbar .pill"), "nor are its effects").toBeNull();
    await settled(container);
    expect(hpWidth(container)).toBe("70%");
    const pill = container.querySelector(".bossbar .pills .pill")!;
    expect(pill.classList.contains("deb"), "a debuff pill, above the bar, as a fighter's").toBe(true);
  }, 40000);

  // Seen on Lord's Grave (tools/dungeon_walk, 2026-11-01): the empty frame of a
  // dead lich's bar stood over VICTORY. It goes with the HUD, on `resultReady`.
  it.each([
    ["win", 0, 40],
    ["lose", 700, 0],
  ] as const)("stays while a finished fight still plays, and goes with the result (%s)", async (outcome, bossHp, allyHp) => {
    const result = ".chestreward"; // a dungeon's result, won or lost (.resultlay is a PvP's lost one)
    const { container, rerender } = render(Battle, { props: { battle: state(allies, bossWave, opening, true), chapterBoss: true, onSubmit: () => {}, onExit: () => {} } });
    await settled(container);
    const finished = {
      status: "finished",
      result: {
        outcome, turns: 2,
        log: [
          ...opening,
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-1"], skillId: "mesna.axe-swing" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-1", hitIndex: 0, amount: 1000 - bossHp, crit: false, remainingHp: bossHp },
          { type: "battle-end", outcome },
        ],
        finalState: [
          { id: "ally-0", name: "Mesna", side: "ally", hp: allyHp, maxHp: 100, alive: allyHp > 0 },
          { id: "enemy-0", name: "Zombie", side: "enemy", hp: 0, maxHp: 100, alive: false },
          { id: "enemy-1", name: "Deathknight", side: "enemy", hp: bossHp, maxHp: 1000, alive: bossHp > 0 },
        ],
        survivors: { allies: [], enemies: [] },
      },
      rewards: {
        outcome, rewards: { gold: 5, xp: 1, scrolls: 0, items: {}, gear: [] }, dropLog: [],
        playerLevelUps: [], heroLevelUps: [], heroXp: [], energySpent: 6,
      },
    } as unknown as BattleState;
    await rerender({ battle: finished, chapterBoss: true, onSubmit: () => {}, onExit: () => {} });
    // the server's word is in, the screen is still playing it: the bar stays
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).not.toBeNull());
    expect(container.querySelector(result)).toBeNull();
    expect(container.querySelector(".bossbar")).not.toBeNull();
    // played out: the result, and the bar gone with it - not back on the boss's own place either
    await waitFor(() => expect(container.querySelector(result)).not.toBeNull(), { timeout: 20000 });
    expect(container.querySelector(".bossbar")).toBeNull();
    expect(container.querySelector('.fighter[data-unit-id="enemy-1"]')?.classList.contains("bossbarred") ?? true).toBe(true);
  }, 40000);
});
