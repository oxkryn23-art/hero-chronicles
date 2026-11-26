/**
 * The price on the FOUND A GUILD panel — a player used to
 * learn it only by pressing CREATE and being refused.
 */
import { describe, it, expect } from "vitest";
import { foundCostLabel, formatGold } from "./guildCost";
import { DEFAULT_CONFIG } from "../../../../src/game/config";

const COST = DEFAULT_CONFIG.guild.createCostGold;

describe("the founding price the button shows", () => {
  it("names the server's own price, grouped so it reads at a glance", () => {
    // Prove ORIGIN: the label is built from whatever the server charges, so a
    // hard-coded "2,000" in the scene would not survive a config change.
    expect(foundCostLabel(COST, COST).text).toBe(`Costs ${formatGold(COST)} gold`);
    expect(formatGold(2000)).toBe("2,000");
    expect(formatGold(500)).toBe("500");
  });

  it("calls it affordable on exactly the gold the server accepts, not a penny less", () => {
    // `create` refuses at `account.gold < createCostGold`, so the boundary
    // belongs to the player.
    expect(foundCostLabel(COST, COST).affordable).toBe(true);
    expect(foundCostLabel(COST, COST - 1).affordable).toBe(false);
    expect(foundCostLabel(COST, 0).affordable).toBe(false);
  });
});
