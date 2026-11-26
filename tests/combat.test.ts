/**
 * End-to-end battle outcomes: win / lose / draw, damage application, defeat
 * bookkeeping. Driven through the public resolveBattle entry point.
 */

import { describe, it, expect } from "vitest";
import { resolveBattle } from "../src/index";
import type { BattleEvent } from "../src/types/events";
import type { HeroConfig } from "../src/types/entities";

function unit(name: string, over: Partial<HeroConfig["stats"]>, mult: number): HeroConfig {
  return {
    name,
    stats: {
      hp: 5000, atk: 800, def: 300, spd: 100,
      critRate: 0, critDmg: 0, acc: 0, res: 0, ...over,
    },
    skills: [
      { id: `${name}.hit`, name: "Hit", cooldown: 0, targetType: "enemy-single", damageMultiplier: mult },
    ],
  };
}

describe("battle outcomes", () => {
  it("declares a win when all enemies fall", () => {
    const result = resolveBattle({
      allies: [unit("Hero", { atk: 3000, spd: 200 }, 300)],
      enemies: [unit("Weakling", { hp: 1000, spd: 50 }, 10)],
      seed: "win",
    });
    expect(result.outcome).toBe("win");
    expect(result.survivors.enemies).toHaveLength(0);
    expect(result.survivors.allies).toContain("ally-0");
    expect(result.log.some((e) => e.type === "unit-defeated" && e.unitId === "enemy-0")).toBe(true);
  });

  it("declares a loss when all allies fall", () => {
    const result = resolveBattle({
      allies: [unit("Squishy", { hp: 1000, spd: 50 }, 10)],
      enemies: [unit("Boss", { atk: 3000, spd: 200 }, 300)],
      seed: "lose",
    });
    expect(result.outcome).toBe("lose");
    expect(result.survivors.allies).toHaveLength(0);
  });

  it("declares a draw when the turn cap is hit", () => {
    // Negligible damage (mult 1, high DEF) -> nobody dies inside maxTurns.
    const result = resolveBattle({
      allies: [unit("A", { hp: 100000, atk: 100, def: 5000 }, 1)],
      enemies: [unit("B", { hp: 100000, atk: 100, def: 5000 }, 1)],
      seed: "draw",
      maxTurns: 12,
    });
    expect(result.outcome).toBe("draw");
    expect(result.turns).toBe(12);
    expect(result.survivors.allies).toHaveLength(1);
    expect(result.survivors.enemies).toHaveLength(1);
  });

  it("logs a well-formed event stream (start ... end)", () => {
    const result = resolveBattle({
      allies: [unit("Hero", { atk: 3000, spd: 200 }, 300)],
      enemies: [unit("Weakling", { hp: 1000, spd: 50 }, 10)],
      seed: "shape",
    });
    const first = result.log[0]!;
    const last = result.log[result.log.length - 1]!;
    expect(first.type).toBe("battle-start");
    expect(last).toMatchObject({ type: "battle-end", outcome: "win" });

    // Every damage event leaves HP within [0, maxHp].
    for (const e of result.log as BattleEvent[]) {
      if (e.type === "damage") {
        expect(e.remainingHp).toBeGreaterThanOrEqual(0);
        expect(e.amount).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
