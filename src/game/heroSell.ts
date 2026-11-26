/**
 * Selling heroes for Gold — the other half of the roster's outflow (the first
 * half is sacrifice, i.e. `fusion.ts`, which spends a hero for XP instead).
 *
 * Deliberately mirrors `gear.ts`'s own sellPrice/sellGear pair, including its
 * SEEDED price factor: a given hero's price is derived from a per-instance
 * seed, so it is stable across repeated queries and cannot be re-rolled by
 * asking again. All numbers come from `config.fuse` (one balance block).
 *
 * Every guard here is server-side and independent of the client:
 *   - the hero must be owned
 *   - it must NOT be on the active or defense team (same rule fusion.ts uses —
 *     a fielded hero should never vanish from under the player)
 *   - the account must keep at least `config.fuse.minHeroesKept` heroes
 *   - no duplicate ids in one request (they would double-count the Gold paid)
 */

import { Rng } from "../engine/rng";
import { heroDisplayName } from "./displayNames";
import { RunError, type Account, type GameConfig, type HeroInstance } from "./types";
import { seedFor } from "./seed";

/**
 * Gold a single hero sells for. Deterministic per (account, instance): the
 * random factor is seeded, never `Math.random()`, so the quoted price and the
 * paid price can never disagree.
 */
export function heroSellPrice(account: Account, hero: HeroInstance, config: GameConfig): number {
  const s = config.fuse.sell;
  // A hero instance can outlive its template (retired ids in old saves) — fall
  // back to the cheapest tier rather than throwing, same reasoning as
  // fusion.ts's own rarity lookup.
  const rarity = config.heroes[hero.heroId]?.rarity ?? "common";
  const base = s.rarityBase[rarity] + s.perLevel * hero.level;
  const rng = new Rng(seedFor(config.seedSalt, account.id, "herosell", hero.instanceId));
  const factor = 1 - s.randomRangePct + (rng.int(1000) / 1000) * (2 * s.randomRangePct);
  return Math.max(1, Math.round(base * factor));
}

export interface HeroSellResult {
  /** Total Gold credited. */
  gold: number;
  /** Instance ids removed, in request order. */
  sold: string[];
  /** Per-hero breakdown, so the client can show what each one paid. */
  prices: { instanceId: string; gold: number }[];
}

/**
 * Sell one or more heroes. All-or-nothing: every id is validated BEFORE
 * anything is removed or credited, so a rejected batch leaves the account
 * untouched (no half-applied sale).
 */
export function sellHeroes(account: Account, heroIds: string[], config: GameConfig): HeroSellResult {
  if (heroIds.length === 0) throw new RunError("HERO_SELL_INVALID", "select at least one hero to sell");
  if (new Set(heroIds).size !== heroIds.length) {
    throw new RunError("HERO_SELL_INVALID", "duplicate hero in the request");
  }

  const fielded = new Set([...account.activeTeam, ...account.defenseTeam, ...account.guildDefenseTeam]);
  const picked: HeroInstance[] = [];
  for (const id of heroIds) {
    const hero = account.heroes.find((h) => h.instanceId === id);
    if (!hero) throw new RunError("UNOWNED_HERO", `account does not own hero ${id}`);
    if (fielded.has(id)) {
      throw new RunError("HERO_SELL_IN_TEAM", `${heroDisplayName(config.heroes, hero.heroId)} is on one of your teams — remove it first`);
    }
    picked.push(hero);
  }

  const keep = account.heroes.length - picked.length;
  if (keep < config.fuse.minHeroesKept) {
    throw new RunError(
      "HERO_SELL_LAST",
      `you must keep at least ${config.fuse.minHeroesKept} hero(es) — this would leave ${keep}`,
    );
  }

  const prices = picked.map((h) => ({ instanceId: h.instanceId, gold: heroSellPrice(account, h, config) }));
  const gold = prices.reduce((sum, p) => sum + p.gold, 0);

  const sold = new Set(heroIds);
  account.heroes = account.heroes.filter((h) => !sold.has(h.instanceId));
  account.gold += gold;

  return { gold, sold: [...heroIds], prices };
}
