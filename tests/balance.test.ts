/**
 * Economy/balance guardrails. These encode the *intent* of the tuning model (see
 * docs/GAME-DESIGN.md, Economy) as invariants computed from DEFAULT_CONFIG — so a future config
 * edit that re-breaks the economy (e.g. re-adds an Arena Gold faucet, or makes
 * hero leveling instant) fails CI instead of silently shipping.
 */

import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG as C } from "../src/game/config";

const energyPerDay = (24 * 60) / (C.energy.regenMs / 60000); // 144 at 1/10min
const best = C.dungeons["windhaven-1"]!; // the highest dungeon = the grind target
const runsPerDay = energyPerDay / best.energyCost;

describe("Arena must not mint Gold (no faucet)", () => {
  it("the Arena shop has no item that grants Gold", () => {
    for (const item of C.pvp.arenaShop) {
      expect(item.gold ?? 0).toBe(0); // utility only (energy / scrolls), never Gold
    }
  });
});

describe("Gold economy", () => {
  it("one-time Gold sinks give at least ~2 days of runway vs PvE income", () => {
    const goldPerDay = runsPerDay * ((best.loot.goldMin + best.loot.goldMax) / 2);
    const spellPerHero = C.spellUnlock.tiers.reduce((s, t) => s + t.goldCost, 0);
    const oneTimeSinks = spellPerHero * 4 + C.autoplay.unlockCost + C.guild.createCostGold;
    expect(oneTimeSinks / goldPerDay).toBeGreaterThanOrEqual(2);
  });

  it("spell-unlock tiers cost strictly more each tier", () => {
    for (let i = 1; i < C.spellUnlock.tiers.length; i++) {
      expect(C.spellUnlock.tiers[i]!.goldCost).toBeGreaterThan(C.spellUnlock.tiers[i - 1]!.goldCost);
    }
  });
});

describe("Progression pacing", () => {
  it("maxing a hero team takes a few days, not hours", () => {
    const heroXpToMax = (C.heroLevel.maxLevel - 1) * C.heroLevel.xpPerLevel;
    const days = heroXpToMax / best.heroXp / runsPerDay;
    expect(days).toBeGreaterThanOrEqual(2);
    expect(days).toBeLessThanOrEqual(6);
  });

  it("maxing player level is a multi-day climb", () => {
    const playerXpToMax = (C.player.maxLevel - 1) * C.player.xpPerLevel;
    const days = playerXpToMax / best.rewardXp / runsPerDay;
    expect(days).toBeGreaterThanOrEqual(4);
    expect(days).toBeLessThanOrEqual(14);
  });
});

describe("Gear value bands", () => {
  it("rarity scales the main-stat value (legendary clearly beats common)", () => {
    const { rarityMult } = C.gear;
    expect(rarityMult.legendary).toBeGreaterThan(rarityMult.epic);
    expect(rarityMult.epic).toBeGreaterThan(rarityMult.rare);
    expect(rarityMult.rare).toBeGreaterThan(rarityMult.common);
    expect(rarityMult.legendary).toBeGreaterThanOrEqual(rarityMult.common * 2);
  });

  it("a legendary weapon (substat + baseDamage) is a meaningful but not absurd ATK boost vs a level-1 hero", () => {
    // A weapon's flat-ATK substat high + its innate baseDamage, both at rarityMult.legendary
    // and requiredLevel 1 (no level scaling yet) — the same band `rollGearPiece` draws from.
    const atkSubstatHigh = C.gear.statBase.atk.flat * C.gear.rarityMult.legendary;
    const baseDamageHigh = C.gear.weaponBaseDamage.legendary; // already rarity-scaled, not a multiplier
    const high = atkSubstatHigh + baseDamageHigh;
    // Roster unification, Phase 2 (2026-08-28): "knight" was removed (see
    // config.ts's own HEROES comment) — dagerna's own base ATK is close
    // enough (86 vs knight's real 80 — the old inline "// 800" comment here
    // was already stale/off-by-10x before this substitution, unrelated to
    // it) that the same (0.2, 1.0) bounds still hold.
    const heroAtk = C.heroes.dagerna!.base.atk;
    const pct = high / heroAtk;
    expect(pct).toBeGreaterThan(0.2); // worth chasing
    expect(pct).toBeLessThan(1.0); // not a one-piece doubling
  });
});

describe("Gear upgrade — the recurring Gold sink (the Upgrade building)", () => {
  const u = C.gear.upgrade;
  it("every enhance step costs Gold, and a higher step costs more and succeeds less often", () => {
    const steps = u.enhance.steps;
    expect(steps).toHaveLength(u.enhance.maxLevel);
    for (let i = 0; i < steps.length; i++) {
      expect(steps[i]!.gold, `+${i + 1}`).toBeGreaterThan(0);
      expect(steps[i]!.chancePct, `+${i + 1}`).toBeGreaterThan(0);
      expect(steps[i]!.chancePct, `+${i + 1}`).toBeLessThanOrEqual(100);
      if (i > 0) {
        expect(steps[i]!.gold, `+${i + 1}`).toBeGreaterThan(steps[i - 1]!.gold);
        expect(steps[i]!.chancePct, `+${i + 1}`).toBeLessThanOrEqual(steps[i - 1]!.chancePct);
      }
    }
  });
  it("a rarer piece pays more Gold for the same step", () => {
    const m = u.enhance.goldRarityMult;
    expect(m.common).toBe(1);
    expect(m.rare).toBeGreaterThan(m.common);
    expect(m.epic).toBeGreaterThan(m.rare);
    expect(m.legendary).toBeGreaterThan(m.epic);
    expect(m.mythical).toBeGreaterThan(m.legendary);
  });
  it("a rarity roll costs Gold and materials and never pays any back: the piece keeps its price", () => {
    for (const [rarity, row] of Object.entries(u.rarity)) {
      expect(row!.gold, rarity).toBeGreaterThan(0);
      expect(row!.iron, rarity).toBeGreaterThan(0);
      expect(row!.chancePct, rarity).toBeLessThan(100); // the piece is the stake
    }
    // tests/game/upgrade.test.ts: the price is frozen through a successful roll
  });
  it("the materials drop from dungeons again (tests/game/loot.test.ts holds where)", () => {
    const dropped = new Set(Object.values(C.dungeons).flatMap((d) => d.loot.items.map((i) => i.itemId)));
    expect(dropped.has(u.materials.iron)).toBe(true);
    expect(dropped.has(u.materials.rekin)).toBe(true);
  });
});

describe("Summon rates", () => {
  it("the rates sum to 100", () => {
    const sum = Object.values(C.summon.rates).reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
  });
  it("gear drop rates sum to 100", () => {
    const sum = Object.values(C.gear.dropRates).reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
  });
});
