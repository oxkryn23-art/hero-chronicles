/**
 * Energy regen is the master throttle and must be 100% server-time driven:
 * banks only whole points, carries the remainder, never overshoots the cap, and
 * a backwards clock can never grant or remove energy.
 */

import { describe, it, expect } from "vitest";
import { energyCap, regenerate, spendEnergy } from "../../src/game/energy";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import type { Account } from "../../src/game/types";

const MIN = 60 * 1000;
const cfg = DEFAULT_CONFIG; // regenMs = 20 min, cap = 40 + 1 per 2 levels

function acct(energy: number, updatedAt: number): Account {
  return {
    id: "a", name: "a", gold: 0, energy, energyUpdatedAt: updatedAt, runCounter: 0,
    heroes: [], inventory: { scrolls: 0, premiumScrolls: 0, items: {} }, gear: [], gearCounter: 0, playerXp: 0, playerLevel: 1,
    pity: 0, summonCounter: 0, lastFreeRollAt: 0,
    dailyResetDay: -1, dailyQuests: {},
    weeklyResetIndex: -1, weeklyQuests: {}, monthlyResetIndex: -1, monthlyQuests: {},
    autoplayUnlocked: false, activeTeam: [],
    dungeonWins: {}, unlockedRegions: [], redeemedCodes: [], defenseTeam: [], guildDefenseTeam: [], arenaPoints: 0,
    friends: [], friendRequestsIn: [], friendRequestsOut: [],
    pvpRating: 1000, pvpWins: 0, pvpLosses: 0, tutorialStep: 0, tutorialDone: false, towerFloor: 0,
    // (no hero instances needed for energy tests)
  };
}

describe("energy regen", () => {
  const R = cfg.energy.regenMs;

  it("grants 1 energy per regen interval", () => {
    const a = acct(0, 0);
    regenerate(a, R, cfg);
    expect(a.energy).toBe(1);
    expect(a.energyUpdatedAt).toBe(R);
  });

  it("floors partial progress and carries the remainder", () => {
    const a = acct(0, 0);
    regenerate(a, 2.5 * R, cfg); // 2 full energy + half an interval left over
    expect(a.energy).toBe(2);
    expect(a.energyUpdatedAt).toBe(2 * R); // anchor advanced by 2 intervals, the half carried

    regenerate(a, 3 * R, cfg); // +half = a whole interval since the anchor -> +1
    expect(a.energy).toBe(3);
    expect(a.energyUpdatedAt).toBe(3 * R);
  });

  it("does nothing before a full interval elapses (anchor preserved)", () => {
    const a = acct(0, 0);
    regenerate(a, R - MIN, cfg);
    expect(a.energy).toBe(0);
    expect(a.energyUpdatedAt).toBe(0); // keep anchor so the time still counts
  });

  it("never exceeds the cap", () => {
    const a = acct(energyCap(acct(0, 0), cfg) - 1, 0);
    regenerate(a, 10_000 * R, cfg);
    expect(a.energy).toBe(energyCap(a, cfg));
    expect(a.energyUpdatedAt).toBe(10_000 * R);
  });

  it("fills to the LEVEL's cap, slots included", () => {
    const a = acct(0, 0);
    a.playerLevel = 7; // 3 slots earned (2, 4, 6)
    regenerate(a, 10_000 * R, cfg);
    expect(a.energy).toBe(43);
  });

  it("ignores a backwards clock (no energy change)", () => {
    const a = acct(5, 100 * MIN);
    regenerate(a, 50 * MIN, cfg); // clock moved back
    expect(a.energy).toBe(5);
    expect(a.energyUpdatedAt).toBe(100 * MIN);
  });
});

describe("energyCap (the designer, 2026-10-11: 40, +1 per 2 summoner levels)", () => {
  const at = (playerLevel: number) => energyCap({ playerLevel }, cfg);

  it("is 40 at level 1 and gains a slot on every second level", () => {
    expect(at(1)).toBe(40);
    expect(at(2)).toBe(41);
    expect(at(3)).toBe(41);
    expect(at(4)).toBe(42);
    expect(at(50)).toBe(65);
  });

  it("a slot is permanent: an account above the base cap keeps it while it regenerates", () => {
    const a = acct(41, 0);
    a.playerLevel = 2;
    regenerate(a, 5 * cfg.energy.regenMs, cfg);
    expect(a.energy).toBe(41); // full at 41, not clamped to 40
  });
});

describe("spendEnergy", () => {
  it("deducts when affordable", () => {
    const a = acct(10, 0);
    spendEnergy(a, 6);
    expect(a.energy).toBe(4);
  });

  it("throws NOT_ENOUGH_ENERGY otherwise", () => {
    const a = acct(3, 0);
    expect(() => spendEnergy(a, 6)).toThrowError(RunError);
    expect(a.energy).toBe(3); // unchanged
  });
});
