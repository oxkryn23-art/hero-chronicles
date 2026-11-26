/**
 * Every step of the real script holds its fight the way battleHold.ts says:
 * the opening and "Now defeat your enemies!" stop every turn, the steps that
 * wait for the player's own move stop only the enemies', and nothing outside
 * the fight - or silent in it - holds anything.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { tutorialBattleHold } from "./battleHold";

const steps = DEFAULT_CONFIG.tutorial.steps;
const holdOf = (id: string) => {
  const step = steps.find((s) => s.id === id);
  if (!step) throw new Error(`no step ${id}`);
  return tutorialBattleHold(step);
};

describe("tutorialBattleHold over the real script", () => {
  it("the opening holds every turn: the bars, then the speed", () => {
    expect(holdOf("battle-bars")).toBe("all");
    expect(holdOf("battle-speed")).toBe("all");
  });

  it("the Skill and the target let the player's turn play and hold the enemies'", () => {
    expect(holdOf("battle-skill")).toBe("enemies");
    expect(holdOf("battle-target")).toBe("enemies");
  });

  it("“Now defeat your enemies!” holds every turn until it is read", () => {
    expect(holdOf("battle-fight")).toBe("all");
  });

  it("the silent chest step and every step outside the fight hold nothing", () => {
    expect(holdOf("claim-loot")).toBeNull();
    const outside = steps.filter((s) => !s.battle).map((s) => [s.id, tutorialBattleHold(s)]);
    expect(outside.filter(([, h]) => h !== null)).toEqual([]);
    expect(tutorialBattleHold(null)).toBeNull();
  });
});
