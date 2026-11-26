import { describe, it, expect } from "vitest";
import { energyRefillInfo, energyRegenHint, formatDuration } from "./energyInfo";
import { DEFAULT_CONFIG } from "../../../src/game/config";

describe("energyRefillInfo", () => {
  it("counts the time to full from the missing energy and the step", () => {
    // 20 missing at 10 min a point: 200 min.
    expect(energyRefillInfo(100, 120, 10 * 60_000)).toEqual({ rate: "+1 every 10 min", max: "Max 120", full: "Full in about 3 h 20 min" });
  });

  it("says full at the cap, and says why nothing refills above it", () => {
    expect(energyRefillInfo(120, 120, 600_000).full).toBe("Full");
    expect(energyRefillInfo(5000, 120, 600_000).full).toBe("Above the max - it refills again below 120");
  });

  it("formats whole hours and short waits", () => {
    expect(formatDuration(3 * 3_600_000)).toBe("3 h");
    expect(formatDuration(90_000)).toBe("2 min");
  });
});

describe("energyRegenHint", () => {
  it("is the HUD bolt's line, from the step it is given", () => {
    expect(energyRegenHint(20 * 60_000)).toBe("+1 every 20 minutes");
    expect(energyRegenHint(60_000)).toBe("+1 every 1 minute");
    expect(energyRegenHint(2 * 3_600_000)).toBe("+1 every 2 hours");
  });

  it("reads the game's own step today", () => {
    expect(energyRegenHint(DEFAULT_CONFIG.energy.regenMs)).toBe("+1 every 20 minutes");
  });
});
