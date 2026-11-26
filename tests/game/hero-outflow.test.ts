/**
 * The roster outflow: SACRIFICE (fusion.ts — a hero is spent for XP) and
 * SELL (heroSell.ts — a hero is spent for Gold).
 *
 * Everything here exercises the SERVER's own functions, because that is where
 * the rules live: the client may only ever display what these return.
 */

import { describe, it, expect } from "vitest";
import { fuseHeroes } from "../../src/game/fusion";
import { sellHeroes, heroSellPrice } from "../../src/game/heroSell";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { RunError, type Account } from "../../src/game/types";

const NOW = 1_000_000;

const expectCode = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (err) {
    expect((err as RunError).code).toBe(code);
    return;
  }
  throw new Error("expected " + code);
};

/**
 * An account with a full battle line plus spare heroes that are on NO team.
 *
 * The line is handed in explicitly: since 2026-09-08 a fresh account owns no
 * heroes at all (it starts with ten scrolls), and every case in this file is
 * about consuming heroes, which needs some to consume. `referenceTeam()` is
 * also exactly `minHeroesKept` heroes, so the spares are the only ones a sell
 * or a fusion here can legally take.
 */
function setup(spares: { instanceId: string; heroId: string; level: number }[] = []) {
  const account = createAccount("a", NOW, DEFAULT_CONFIG, referenceTeam());
  for (const s of spares) {
    account.heroes.push({ ...s, xp: 0, unlockedSpells: 1 });
  }
  return { account, target: account.heroes[0]!.instanceId };
}

const rarityOf = (heroId: string) => DEFAULT_CONFIG.heroes[heroId]!.rarity;

describe("sacrifice — XP", () => {
  it("scales a fodder's XP by ITS OWN rarity", () => {
    // skeleton is common (x1.0), lich is legendary (x2.2) — same level,
    // so any difference in granted XP is the multiplier and nothing else.
    expect(rarityOf("skeleton")).toBe("common");
    expect(rarityOf("lich")).toBe("legendary");

    const { xpPerFodder, xpPerFodderLevel, xpRarityMult } = DEFAULT_CONFIG.fuse;
    const flat = xpPerFodder + xpPerFodderLevel * 5;

    const a = setup([{ instanceId: "cheap", heroId: "skeleton", level: 5 }]);
    const b = setup([{ instanceId: "rich", heroId: "lich", level: 5 }]);

    const cheap = fuseHeroes(a.account, a.target, ["cheap"], DEFAULT_CONFIG).xpGained;
    const rich = fuseHeroes(b.account, b.target, ["rich"], DEFAULT_CONFIG).xpGained;

    expect(cheap).toBe(Math.round(flat * xpRarityMult.common));
    expect(rich).toBe(Math.round(flat * xpRarityMult.legendary));
    expect(rich).toBeGreaterThan(cheap);
  });

  it("falls back to x1.0 for a hero whose template no longer exists", () => {
    // An old save can still own a retired hero (the roster unification removed
    // 8 templates). Sacrificing it must work, not throw.
    expect(DEFAULT_CONFIG.heroes["goblin"]).toBeUndefined();
    const { account, target } = setup([{ instanceId: "ghostid", heroId: "goblin", level: 2 }]);
    const { xpPerFodder, xpPerFodderLevel } = DEFAULT_CONFIG.fuse;

    const res = fuseHeroes(account, target, ["ghostid"], DEFAULT_CONFIG);
    expect(res.xpGained).toBe(xpPerFodder + xpPerFodderLevel * 2);
  });

  it("sums a multi-select batch and walks through EVERY level it crosses", () => {
    // Five level-10 legendaries at once: a deliberately huge lump sum, to prove
    // the target climbs level by level instead of snapping to one level and
    // dropping the remainder.
    const spares = [1, 2, 3, 4, 5].map((n) => ({
      instanceId: "f" + n,
      heroId: "lich",
      level: 10,
    }));
    const { account, target } = setup(spares);
    const hero = account.heroes.find((h) => h.instanceId === target)!;
    const levelBefore = hero.level;

    const { xpPerFodder, xpPerFodderLevel, xpRarityMult } = DEFAULT_CONFIG.fuse;
    const perFodder = Math.round((xpPerFodder + xpPerFodderLevel * 10) * xpRarityMult.legendary);
    const { xpPerLevel, maxLevel } = DEFAULT_CONFIG.heroLevel;

    const res = fuseHeroes(account, target, spares.map((s) => s.instanceId), DEFAULT_CONFIG);

    // The whole batch is counted, not just the first fodder.
    expect(res.xpGained).toBe(perFodder * 5);

    // It crossed MORE than one level...
    expect(res.levelAfter - levelBefore).toBeGreaterThan(1);
    // ...and landed exactly where the XP says, with the remainder still banked
    // (nothing silently discarded).
    const expectedLevels = Math.floor(res.xpGained / xpPerLevel);
    expect(res.levelAfter).toBe(Math.min(maxLevel, levelBefore + expectedLevels));
    expect(hero.xp).toBe(res.xpGained - expectedLevels * xpPerLevel);
  });

  it("never banks XP past the level cap", () => {
    const { account, target } = setup([{ instanceId: "big", heroId: "lich", level: 20 }]);
    const hero = account.heroes.find((h) => h.instanceId === target)!;
    hero.level = DEFAULT_CONFIG.heroLevel.maxLevel - 1;

    fuseHeroes(account, target, ["big"], DEFAULT_CONFIG);
    expect(hero.level).toBe(DEFAULT_CONFIG.heroLevel.maxLevel);
    expect(hero.xp).toBe(0);
  });
});

describe("sell — price", () => {
  it("is deterministic per hero: the same instance always quotes the same gold", () => {
    const { account } = setup([{ instanceId: "s1", heroId: "witch", level: 4 }]);
    const hero = account.heroes.find((h) => h.instanceId === "s1")!;
    const first = heroSellPrice(account, hero, DEFAULT_CONFIG);
    for (let i = 0; i < 20; i++) {
      expect(heroSellPrice(account, hero, DEFAULT_CONFIG)).toBe(first);
    }
  });

  it("pays more for a rarer hero and more for a higher level", () => {
    const { account } = setup([
      { instanceId: "lowRare", heroId: "skeleton", level: 1 },
      { instanceId: "highRare", heroId: "skeleton", level: 15 },
      { instanceId: "legend", heroId: "lich", level: 1 },
    ]);
    const price = (id: string) =>
      heroSellPrice(account, account.heroes.find((h) => h.instanceId === id)!, DEFAULT_CONFIG);

    expect(price("highRare")).toBeGreaterThan(price("lowRare"));
    expect(price("legend")).toBeGreaterThan(price("lowRare"));
  });

  it("stays inside the configured random band", () => {
    const { account } = setup([{ instanceId: "s1", heroId: "witch", level: 4 }]);
    const hero = account.heroes.find((h) => h.instanceId === "s1")!;
    const s = DEFAULT_CONFIG.fuse.sell;
    const base = s.rarityBase[rarityOf("witch")] + s.perLevel * 4;
    const got = heroSellPrice(account, hero, DEFAULT_CONFIG);
    expect(got).toBeGreaterThanOrEqual(Math.round(base * (1 - s.randomRangePct)));
    expect(got).toBeLessThanOrEqual(Math.round(base * (1 + s.randomRangePct)));
  });
});

describe("sell — the sale itself", () => {
  it("removes the heroes and credits exactly the quoted total", () => {
    const { account } = setup([
      { instanceId: "s1", heroId: "witch", level: 4 },
      { instanceId: "s2", heroId: "skeleton", level: 2 },
    ]);
    const goldBefore = account.gold;
    const quoted =
      heroSellPrice(account, account.heroes.find((h) => h.instanceId === "s1")!, DEFAULT_CONFIG) +
      heroSellPrice(account, account.heroes.find((h) => h.instanceId === "s2")!, DEFAULT_CONFIG);

    const res = sellHeroes(account, ["s1", "s2"], DEFAULT_CONFIG);

    expect(res.gold).toBe(quoted);
    expect(account.gold).toBe(goldBefore + quoted);
    expect(account.heroes.find((h) => h.instanceId === "s1")).toBeUndefined();
    expect(account.heroes.find((h) => h.instanceId === "s2")).toBeUndefined();
  });

  it("refuses a hero on the active or defense team", () => {
    const { account } = setup();
    const fielded = account.activeTeam[0]!;
    expectCode(() => sellHeroes(account, [fielded], DEFAULT_CONFIG), "HERO_SELL_IN_TEAM");
    expect(account.heroes.find((h) => h.instanceId === fielded)).toBeDefined();
  });

  // The guild-war team is a team too: a hero only on it is still fielded.
  it("refuses a hero that is only on the guild defense team", () => {
    const { account } = setup();
    const fielded = account.activeTeam[0]!;
    account.activeTeam = account.activeTeam.filter((id) => id !== fielded);
    account.defenseTeam = [];
    account.guildDefenseTeam = [fielded];
    expectCode(() => sellHeroes(account, [fielded], DEFAULT_CONFIG), "HERO_SELL_IN_TEAM");
    expect(account.heroes.find((h) => h.instanceId === fielded)).toBeDefined();
  });

  it("refuses to leave the account below minHeroesKept", () => {
    // A fresh account owns NOTHING now (it starts with scrolls, not heroes),
    // so the roster has to be handed in. Two ABOVE the floor, so there is a
    // legal sale to make after the illegal one is refused.
    const keep = DEFAULT_CONFIG.fuse.minHeroesKept;
    const account: Account = createAccount(
      "a", NOW, DEFAULT_CONFIG,
      Array.from({ length: keep + 2 }, (_, i) => ({
        instanceId: `s${i}`, heroId: "longbo", level: 3, xp: 0, unlockedSpells: 1,
      })),
    );
    // Free every hero from both teams so ONLY the min-kept rule can stop this.
    account.activeTeam = [];
    account.defenseTeam = [];
    account.guildDefenseTeam = [];
    const all = account.heroes.map((h) => h.instanceId);

    expectCode(() => sellHeroes(account, all, DEFAULT_CONFIG), "HERO_SELL_LAST");
    expect(account.heroes.length).toBe(all.length); // nothing removed

    // Selling all BUT the minimum is allowed.
    const res = sellHeroes(account, all.slice(0, all.length - keep), DEFAULT_CONFIG);
    expect(res.sold.length).toBe(all.length - keep);
    expect(account.heroes.length).toBe(keep);
  });

  /**
   * THE OTHER DOOR. `sellHeroes` has refused to cross the floor since it was
   * written; `fuseHeroes` consumed heroes with no floor of any kind, so a
   * player stopped by the sell guard could walk straight through fusion and
   * end up unable to field a full team. Both are hero-consuming mechanics and
   * both read the same `config.fuse.minHeroesKept`.
   */
  it("fusion refuses to cross the same floor selling refuses to cross", () => {
    const keep = DEFAULT_CONFIG.fuse.minHeroesKept;
    const heroes = Array.from({ length: keep + 1 }, (_, i) => ({
      instanceId: `f${i}`, heroId: "longbo", level: 3, xp: 0, unlockedSpells: 1,
    }));
    const account: Account = createAccount("fuser", NOW, DEFAULT_CONFIG, heroes);
    account.activeTeam = [];
    account.defenseTeam = [];
    account.guildDefenseTeam = [];

    // keep+1 heroes: feeding two of them into the first leaves keep-1.
    const fodder = heroes.slice(1, 3).map((h) => h.instanceId);
    expectCode(() => fuseHeroes(account, "f0", fodder, DEFAULT_CONFIG), "FUSE_LAST");
    expect(account.heroes.length, "nothing consumed by a rejected fusion").toBe(keep + 1);

    // Feeding exactly one is fine — it lands ON the floor, not through it.
    const res = fuseHeroes(account, "f0", [heroes[1]!.instanceId], DEFAULT_CONFIG);
    expect(res.consumed).toEqual([heroes[1]!.instanceId]);
    expect(account.heroes.length).toBe(keep);
  });

  it("rejects duplicates, unknown ids and an empty request — without paying out", () => {
    const { account } = setup([{ instanceId: "s1", heroId: "witch", level: 4 }]);
    const goldBefore = account.gold;
    const heroesBefore = account.heroes.length;

    expectCode(() => sellHeroes(account, ["s1", "s1"], DEFAULT_CONFIG), "HERO_SELL_INVALID");
    expectCode(() => sellHeroes(account, [], DEFAULT_CONFIG), "HERO_SELL_INVALID");
    expectCode(() => sellHeroes(account, ["nope"], DEFAULT_CONFIG), "UNOWNED_HERO");

    expect(account.gold).toBe(goldBefore);
    expect(account.heroes.length).toBe(heroesBefore);
  });

  it("is all-or-nothing: one bad id in a batch cancels the whole sale", () => {
    const { account } = setup([{ instanceId: "s1", heroId: "witch", level: 4 }]);
    const goldBefore = account.gold;
    expectCode(() => sellHeroes(account, ["s1", "nope"], DEFAULT_CONFIG), "UNOWNED_HERO");
    expect(account.heroes.find((h) => h.instanceId === "s1")).toBeDefined();
    expect(account.gold).toBe(goldBefore);
  });
});
