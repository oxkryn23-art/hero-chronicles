import { describe, it, expect } from "vitest";
import { playerXpPercent } from "./playerXp";
import { playerLevelForXp } from "../../../src/game/progression";
import { DEFAULT_CONFIG } from "../../../src/game/config";

describe("playerXpPercent — progress into the CURRENT level, not the lifetime total", () => {
  const per = DEFAULT_CONFIG.player.xpPerLevel;
  // the level the server itself derives from a total, so the pair is a real one
  const { maxLevel } = DEFAULT_CONFIG.player;
  const at = (total: number) => playerXpPercent(total, playerLevelForXp(total, DEFAULT_CONFIG), per, maxLevel);

  it("half-way through level 1 is 50%", () => {
    expect(at(per / 2)).toBe(50);
  });

  it("past level 1 the bar starts over instead of sitting at 100%", () => {
    expect(at(per)).toBe(0); // just reached level 2
    expect(at(per + per / 4)).toBe(25);
    expect(at(5 * per + (3 * per) / 4)).toBe(75);
  });

  it("at the level cap the bar reads full — including exactly on the last threshold", () => {
    expect(at((maxLevel - 1) * per)).toBe(100);
    expect(at((maxLevel + 3) * per)).toBe(100);
  });
});
