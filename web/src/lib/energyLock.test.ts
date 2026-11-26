/**
 * Starting the last fight again without the energy for it is LOCKED with the
 * reason (2026-10-19, lib/ui/lockHint.ts): the victory screen's PLAY AGAIN (the
 * PC village's Battle again had the same lock until it left the village on
 * 2026-10-29). It used to press into the server's NOT_ENOUGH_ENERGY and the red
 * error toast.
 */
import { render, fireEvent, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { energyLock, dungeonEnergyCost } from "./energyLock";
import Battle from "./Battle.svelte";
import type { BattleState } from "./api";

const SRC = resolve(process.cwd(), process.cwd().endsWith("web") ? "src" : "web/src");

describe("energyLock", () => {
  const dungeons = [{ id: "nelychbo-2", energyCost: 7, hardEnergyCost: 13 }];
  it("costs the dungeon's own price, hard its hard price", () => {
    expect(dungeonEnergyCost(dungeons, "nelychbo-2", "normal")).toBe(7);
    expect(dungeonEnergyCost(dungeons, "nelychbo-2", "hard")).toBe(13);
    expect(dungeonEnergyCost(dungeons, "tower-floor", "normal")).toBeNull();
    expect(dungeonEnergyCost(dungeons, null, "normal")).toBeNull();
  });
  it("locks below the cost, not at it, and never without one", () => {
    expect(energyLock(13, 12)).toBe("Needs 13 energy (you have 12)");
    expect(energyLock(13, 13)).toBeNull();
    expect(energyLock(null, 0)).toBeNull();
  });
});

describe("PLAY AGAIN on the victory screen", () => {
  const won: BattleState = {
    status: "finished",
    result: {
      outcome: "win", turns: 3, log: [{ type: "battle-end", outcome: "win" } as never],
      finalState: [
        { id: "ally-0", name: "Knight", side: "ally", hp: 80, maxHp: 100, alive: true },
        { id: "enemy-0", name: "Goblin", side: "enemy", hp: 0, maxHp: 100, alive: false },
      ],
      survivors: { allies: ["ally-0"], enemies: [] },
    },
  } as BattleState;

  it("is locked with its reason and starts nothing", async () => {
    let again = 0;
    render(Battle, {
      props: { battle: won, battleName: "X", onSubmit: () => {}, onExit: () => {}, onPlayAgain: () => again++, playAgainLock: "Needs 9 energy (you have 4)" },
    });
    await fireEvent.click(await screen.findByRole("button", { name: "Open chest" }));
    const play = screen.getByRole("button", { name: "Play Again" });
    expect(play.dataset.lockReason).toBe("Needs 9 energy (you have 4)");
    await fireEvent.click(play);
    expect(again).toBe(0);
  });

  it("App hands it the energy lock of the last fight", () => {
    const app = readFileSync(resolve(SRC, "App.svelte"), "utf8");
    expect(app).toMatch(/playAgainLock=\{pvpMode \? null : againLock\}/);
    expect(app).toMatch(/const againLock = \$derived\(account \? energyLock\(dungeonEnergyCost\(dungeons, battleDungeonId, battleDifficulty\), account\.energy\) : null\)/);
  });
});
