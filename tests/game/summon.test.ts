/**
 * Summon (gacha): seeded + deterministic, rates roughly honored, pity guarantees
 * a legendary on the 30th and resets on ANY legendary, free roll is 12h
 * server-gated, paid summons consume scrolls.
 */

import { describe, it, expect } from "vitest";
import { summon } from "../../src/game/summon";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import type { Account, GameConfig, Rarity } from "../../src/game/types";

const NOW = 1_000_000;
const HOUR = 60 * 60 * 1000;

function withRates(rates: Partial<Record<Rarity, number>>, pityThreshold = 30): GameConfig {
  return {
    ...DEFAULT_CONFIG,
    summon: {
      ...DEFAULT_CONFIG.summon,
      rates: { common: 0, rare: 0, epic: 0, legendary: 0, ...rates } as Record<Rarity, number>,
      pityThreshold,
    },
  };
}

function accountWithScrolls(n: number, config: GameConfig = DEFAULT_CONFIG): Account {
  const a = createAccount("p1", NOW, config, []);
  a.inventory.scrolls = n;
  return a;
}

describe("summon determinism + rates", () => {
  it("is deterministic for the same account state", () => {
    const a = summon({ account: accountWithScrolls(1), summonId: "s1", free: false, now: NOW, config: DEFAULT_CONFIG });
    const b = summon({ account: accountWithScrolls(1), summonId: "s1", free: false, now: NOW, config: DEFAULT_CONFIG });
    expect(a.rarity).toBe(b.rarity);
    expect(a.heroId).toBe(b.heroId);
    expect(a.seed).toBe(b.seed);
  });

  it("roughly honors the configured rates", () => {
    const account = accountWithScrolls(4000);
    const counts: Record<Rarity, number> = { common: 0, rare: 0, epic: 0, legendary: 0, mythical: 0 };
    for (let i = 0; i < 4000; i++) {
      const r = summon({ account, summonId: `s${i}`, free: false, now: NOW, config: DEFAULT_CONFIG });
      counts[r.rarity]++;
    }
    // common 52.8 > rare 25 > epic 15 > legendary 6.7 (+ pity floor) > mythical 0.5.
    expect(counts.common).toBeGreaterThan(counts.rare);
    expect(counts.rare).toBeGreaterThan(counts.epic);
    expect(counts.epic).toBeGreaterThan(counts.legendary);
    expect(counts.legendary).toBeGreaterThan(0);
    expect(counts.legendary).toBeGreaterThan(counts.mythical);
  });

  it("adds the summoned hero to the account", () => {
    const account = accountWithScrolls(1);
    const r = summon({ account, summonId: "s1", free: false, now: NOW, config: DEFAULT_CONFIG });
    const owned = account.heroes.find((h) => h.instanceId === r.instanceId);
    expect(owned).toMatchObject({ heroId: r.heroId, level: 1 });
    expect(account.inventory.scrolls).toBe(0);
  });
});

describe("pity", () => {
  it("guarantees a legendary on the 30th summon since a reset", () => {
    // No natural legendaries -> only pity can produce one.
    const config = withRates({ common: 100 }, 30);
    const account = accountWithScrolls(30, config);

    for (let i = 0; i < 29; i++) {
      const r = summon({ account, summonId: `s${i}`, free: false, now: NOW, config });
      expect(r.rarity).toBe("common");
    }
    expect(account.pity).toBe(29);

    const thirtieth = summon({ account, summonId: "s29", free: false, now: NOW, config });
    expect(thirtieth.rarity).toBe("legendary");
    expect(thirtieth.pityForced).toBe(true);
    expect(account.pity).toBe(0); // reset
  });

  it("resets the counter on a naturally rolled legendary", () => {
    const config = withRates({ legendary: 100 }, 30);
    const account = accountWithScrolls(2, config);

    account.pity = 10; // pretend mid-streak
    const r = summon({ account, summonId: "s0", free: false, now: NOW, config });
    expect(r.rarity).toBe("legendary");
    expect(r.pityForced).toBe(false); // rolled, not forced
    expect(account.pity).toBe(0);
  });
});

describe("free roll cooldown (server-side)", () => {
  it("allows one free roll per 12h", () => {
    const account = createAccount("p1", NOW, DEFAULT_CONFIG, []);

    const first = summon({ account, summonId: "f1", free: true, now: NOW, config: DEFAULT_CONFIG });
    expect(first.free).toBe(true);
    expect(account.lastFreeRollAt).toBe(NOW);

    expect(() =>
      summon({ account, summonId: "f2", free: true, now: NOW + 11 * HOUR, config: DEFAULT_CONFIG }),
    ).toThrowError(RunError);

    const later = summon({ account, summonId: "f3", free: true, now: NOW + 12 * HOUR, config: DEFAULT_CONFIG });
    expect(later.free).toBe(true);
    expect(account.lastFreeRollAt).toBe(NOW + 12 * HOUR);
  });

  it("does not consume a scroll on a free roll", () => {
    const account = accountWithScrolls(3);
    summon({ account, summonId: "f1", free: true, now: NOW, config: DEFAULT_CONFIG });
    expect(account.inventory.scrolls).toBe(3);
  });
});

describe("paid summon scroll cost", () => {
  it("throws NO_SCROLLS with an empty inventory", () => {
    const account = accountWithScrolls(0);
    expect(() =>
      summon({ account, summonId: "s1", free: false, now: NOW, config: DEFAULT_CONFIG }),
    ).toThrowError(RunError);
  });
});
