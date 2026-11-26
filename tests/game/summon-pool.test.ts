/**
 * The summon pool is DERIVED from each hero's own `rarity`, not written down a
 * second time.
 *
 * These tests are built on templates invented here rather than on the real
 * registry, on purpose: a test that only asserted `pool.mythical` contains
 * mesna/mohan/feekin would pass just as happily against a hardcoded list that
 * happens to match today's roster — which is exactly the arrangement this
 * change removed. Made-up rarities can only come out right if the grouping
 * really read the template.
 *
 * The last block does check the real config, but only for the two properties
 * that must hold for ANY roster: no tier is empty (summon.ts throws
 * EMPTY_SUMMON_POOL), and no hero appears in a tier that is not their own
 * unless that tier was filled by the declared fallback.
 */

import { describe, it, expect } from "vitest";
import { buildSummonPool, DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { ELEMENTAL_VARIANTS } from "../../src/game/variants";
import type { Account } from "../../src/game/types";
import type { HeroTemplate, Rarity } from "../../src/game/types";

/** Minimal template — only `rarity` is read by the grouping. */
function tpl(id: string, rarity: Rarity): HeroTemplate {
  return {
    id, name: id, rarity, element: "fire", growthPct: 7,
    base: { hp: 1, atk: 1, def: 1, spd: 1, critRate: 0, critDmg: 0, acc: 0, res: 0 },
    skills: [],
  };
}

function registry(...entries: [string, Rarity][]): Record<string, HeroTemplate> {
  return Object.fromEntries(entries.map(([id, r]) => [id, tpl(id, r)]));
}

const ALL = (ids: string[]) => new Set(ids);

describe("buildSummonPool groups by the template's own rarity", () => {
  it("puts each hero in the tier their template declares", () => {
    const heroes = registry(
      ["a", "mythical"], ["b", "common"], ["c", "mythical"], ["d", "rare"],
    );
    const pool = buildSummonPool(heroes, ALL(["a", "b", "c", "d"]), {
      // every tier the made-up roster leaves empty, so the assertions below
      // are about grouping and not about fallback
      epic: "rare", legendary: "rare",
    });

    expect(pool.mythical.sort()).toEqual(["a", "c"]);
    expect(pool.common).toEqual(["b"]);
    expect(pool.rare).toEqual(["d"]);
  });

  it("leaves out a template that is not summonable, whatever its rarity", () => {
    // The real reason this list exists: lich is `legendary` and is a
    // monster. Rarity cannot decide membership.
    const heroes = registry(["hero", "common"], ["monster", "legendary"]);
    const pool = buildSummonPool(heroes, ALL(["hero"]), { rare: "common", epic: "common", legendary: "common", mythical: "common" });

    expect(pool.legendary).not.toContain("monster");
    expect(Object.values(pool).flat()).not.toContain("monster");
  });

  it("does not invent an id that no template declares", () => {
    const pool = buildSummonPool(registry(["only", "epic"]), ALL(["only", "ghost"]), {});
    expect(Object.values(pool).flat()).toEqual(["only"]);
  });
});

describe("an empty tier falls back", () => {
  it("draws from the tier the fallback names", () => {
    const heroes = registry(["e1", "epic"], ["e2", "epic"]);
    const pool = buildSummonPool(heroes, ALL(["e1", "e2"]), { legendary: "epic" });
    expect(pool.legendary.sort()).toEqual(["e1", "e2"]);
  });

  it("follows a chain when the fallback target is itself empty", () => {
    const heroes = registry(["r1", "rare"]);
    const pool = buildSummonPool(heroes, ALL(["r1"]), { mythical: "legendary", legendary: "epic", epic: "rare" });
    expect(pool.mythical).toEqual(["r1"]);
  });

  it("terminates on a fallback cycle instead of hanging", () => {
    const pool = buildSummonPool(registry(["c1", "common"]), ALL(["c1"]), {
      epic: "legendary", legendary: "epic",
    });
    expect(pool.epic).toEqual([]);
    expect(pool.legendary).toEqual([]);
  });

  it("copies the borrowed list rather than sharing it", () => {
    // Sharing the array would make a later push into one tier silently appear
    // in the other — the kind of aliasing that only shows up once something
    // mutates the config.
    const pool = buildSummonPool(registry(["e1", "epic"]), ALL(["e1"]), { legendary: "epic" });
    pool.legendary.push("intruder");
    expect(pool.epic).toEqual(["e1"]);
  });

  it("does not fall back into a tier that has its own candidates", () => {
    const heroes = registry(["c1", "common"], ["e1", "epic"]);
    const pool = buildSummonPool(heroes, ALL(["c1", "e1"]), { common: "epic" });
    expect(pool.common).toEqual(["c1"]);
  });
});

describe("the shipped pool", () => {
  const pool = DEFAULT_CONFIG.summon.pool;
  const heroes = DEFAULT_CONFIG.heroes;
  const TIERS: Rarity[] = ["common", "rare", "epic", "legendary", "mythical"];

  it("has a candidate in every tier", () => {
    // summon.ts throws EMPTY_SUMMON_POOL on a tier with none, and pity forces
    // a legendary on the 30th summon whether or not one exists.
    for (const tier of TIERS) expect(pool[tier].length, tier).toBeGreaterThan(0);
  });

  it("only ever lists a hero under their own rarity, or in a borrowed tier", () => {
    for (const tier of TIERS) {
      const own = pool[tier].filter((id) => heroes[id]!.rarity === tier);
      const borrowed = own.length === 0; // the whole tier came from elsewhere
      for (const id of pool[tier]) {
        if (borrowed) continue;
        expect(heroes[id]!.rarity, `${id} in ${tier}`).toBe(tier);
      }
    }
  });

  it("never offers a monster from a scroll", () => {
    // Monsters are enemies. lich in particular is `legendary`, which is
    // exactly the tier that borrows today.
    const summonable = new Set(Object.values(pool).flat());
    for (const id of ["skeleton", "gargoyle", "witch", "deathknight", "zombie", "gravedigger", "banshee", "bonegolem", "lich"]) {
      expect(summonable, id).not.toContain(id);
    }
  });
});

describe("a base leaving the pool takes nothing away from an account that owns it", () => {
  // The thing that had to be true before the eleven bases could be removed on
  // 2026-09-25. `SUMMONABLE` is read in exactly one place, `buildSummonPool`,
  // and the pool decides only what a SCROLL may roll. An account's heroes are
  // data it already holds, so they cannot be revoked by a change to the pool.
  const BASE = "dagerna";

  it("the base really is out of the pool, so the rest of this is not vacuous", () => {
    const all = new Set(Object.values(DEFAULT_CONFIG.summon.pool).flat());
    expect(all.has(BASE), `${BASE} should no longer be summonable`).toBe(false);
    expect(DEFAULT_CONFIG.heroes[BASE], `${BASE} is still a registered hero`).toBeTruthy();
  });

  it("keeps it in the save, in the collection and in the team", () => {
    const owned = [{
      instanceId: "h-owned", heroId: BASE, level: 7, xp: 0, unlockedSpells: 2,
    }] as Account["heroes"];
    const acc = createAccount("p-owner", 0, DEFAULT_CONFIG, owned);
    // In the save.
    expect(acc.heroes.map((h) => h.heroId)).toContain(BASE);
    // In the team: createAccount seeds both teams from the heroes it is given.
    expect(acc.activeTeam).toContain("h-owned");
    expect(acc.defenseTeam).toContain("h-owned");
    // And still a real character, not an id pointing at nothing - which is what
    // would break if "not summonable" had been implemented by deregistering it.
    const tpl = DEFAULT_CONFIG.heroes[acc.heroes[0]!.heroId];
    expect(tpl, "the owned hero must still resolve to a template").toBeTruthy();
    expect(tpl!.element).toBeTruthy();
    expect(tpl!.skills.length).toBeGreaterThan(0);
  });

  it("would fail if a base were deregistered rather than merely unsummonable", () => {
    // Inverse of the test above, stated as its own premise: every base that has
    // variants must still be in the registry. Taking one OUT of `heroes` is the
    // mistake this pair exists to catch, and it would orphan every save holding
    // it, every team slot and every sheet key.
    const bases = [...new Set(ELEMENTAL_VARIANTS.map((v) => v.base))];
    expect(bases.length).toBeGreaterThan(5);
    for (const b of bases) {
      expect(DEFAULT_CONFIG.heroes[b], `${b} left the registry, not just the pool`).toBeTruthy();
    }
  });
});
