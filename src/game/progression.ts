/**
 * Progression: free, XP-driven leveling for both the player account and heroes.
 *
 * - Player level: XP from any win, grants a reward per level, gates unlocks.
 *   Pacing/onboarding axis, not power.
 * - Hero level: XP only for heroes that PARTICIPATED in a win. Free (the Gold
 *   sink is unlocking spells, not leveling). `xp` is progress toward the next
 *   level and is consumed on level-up.
 */

import { heroLevelCapFor } from "./chapters";
import type { Account, GameConfig, HeroInstance, HeroLevelUp, HeroXpGain, PlayerLevelUp } from "./types";

/** Player level implied by a total XP amount (capped). */
export function playerLevelForXp(totalXp: number, config: GameConfig): number {
  const { xpPerLevel, maxLevel } = config.player;
  return Math.min(maxLevel, 1 + Math.floor(totalXp / xpPerLevel));
}

/**
 * Bring `account.playerLevel` up to match its XP, granting the per-level reward
 * for each level gained. Mutates the account. Returns the level-ups (empty if
 * none). Idempotent for a fixed XP value.
 */
export function reconcilePlayerLevel(account: Account, config: GameConfig): PlayerLevelUp[] {
  const target = playerLevelForXp(account.playerXp, config);
  const ups: PlayerLevelUp[] = [];

  while (account.playerLevel < target) {
    account.playerLevel += 1;
    const { gold, scrolls } = config.player.levelReward;
    account.gold += gold;
    account.inventory.scrolls += scrolls;
    ups.push({ level: account.playerLevel, rewards: { gold, scrolls } });
  }

  return ups;
}

/**
 * Consume `xp` into levels for one hero (mutates). Returns true if it leveled.
 * `maxLevel` is the ACCOUNT's cap (chapters.heroLevelCapFor), not the config's
 * global ceiling — how far a hero may grow is how far the story has got.
 */
function levelUpHero(hero: HeroInstance, maxLevel: number, config: GameConfig): boolean {
  const { xpPerLevel } = config.heroLevel;
  let leveled = false;
  while (hero.level < maxLevel && hero.xp >= xpPerLevel) {
    hero.xp -= xpPerLevel;
    hero.level += 1;
    leveled = true;
  }
  if (hero.level >= maxLevel) hero.xp = 0; // no XP banking past the cap
  return leveled;
}

/** Where a hero would stand after `amount` XP, without touching it. */
export interface HeroXpProjection {
  levelBefore: number;
  xpBefore: number;
  levelAfter: number;
  /** Progress into `levelAfter`; 0 at the cap, where no XP is banked. */
  xpAfter: number;
  /** XP one level costs - the bar's full width. */
  xpPerLevel: number;
  /** The ACCOUNT's cap (heroLevelCapFor), the level the bar cannot pass. */
  maxLevel: number;
}

/**
 * What `amount` XP would do to one hero: the same `levelUpHero` the real grant
 * runs, on a copy, so the Sacrifice Hall's bar is the server's own answer and
 * cannot drift from what the sacrifice then pays.
 */
export function projectHeroXp(
  account: Account,
  hero: HeroInstance,
  amount: number,
  config: GameConfig,
): HeroXpProjection {
  const maxLevel = heroLevelCapFor(account, config);
  const copy = { ...hero };
  if (copy.level < maxLevel) {
    copy.xp += amount;
    levelUpHero(copy, maxLevel, config);
  }
  return {
    levelBefore: hero.level,
    xpBefore: hero.xp,
    levelAfter: copy.level,
    xpAfter: copy.xp,
    xpPerLevel: config.heroLevel.xpPerLevel,
    maxLevel,
  };
}

/**
 * Grant participation XP to the heroes that fought (by instance id) and level
 * them up. Mutates the account. Returns the heroes that gained a level.
 */
export function grantHeroXp(
  account: Account,
  participantIds: string[],
  amount: number,
  config: GameConfig,
): HeroLevelUp[] {
  return grantHeroXpDetailed(account, participantIds, amount, config).levelUps;
}

/**
 * `grantHeroXp`, also saying what each hero received - for the reward scene,
 * which shows it per hero. One function, so "who gets XP" (owned, below the
 * cap) is decided in one place and the number shown is the number granted:
 * a hero at the cap is listed with 0, an instance the account does not own is
 * not listed.
 */
export function grantHeroXpDetailed(
  account: Account,
  participantIds: string[],
  amount: number,
  config: GameConfig,
): { levelUps: HeroLevelUp[]; gained: HeroXpGain[] } {
  const levelUps: HeroLevelUp[] = [];
  const gained: HeroXpGain[] = [];
  const maxLevel = heroLevelCapFor(account, config);
  for (const id of participantIds) {
    const hero = account.heroes.find((h) => h.instanceId === id);
    if (!hero) continue;
    if (hero.level >= maxLevel) {
      gained.push({ instanceId: hero.instanceId, xp: 0, atCap: true });
      continue;
    }
    hero.xp += amount;
    gained.push({ instanceId: hero.instanceId, xp: amount, atCap: false });
    if (levelUpHero(hero, maxLevel, config)) levelUps.push({ instanceId: hero.instanceId, level: hero.level });
  }
  return { levelUps, gained };
}
