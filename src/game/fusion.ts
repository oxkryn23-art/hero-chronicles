/**
 * Hero fusion: feed duplicate (or unwanted) heroes into a target hero. Each
 * consumed "fodder" grants the target hero XP (`config.fuse`), which levels it
 * up via the normal free hero-level math. The fodder is then removed.
 *
 * Safety (a player must never lose their main hero by accident): you cannot
 * fuse the target into itself, and you cannot consume a
 * hero that's on your **active or defense team** — your fielded heroes are
 * protected. Any gear a fodder had stays owned (just unequipped by removal).
 */

import { heroLevelCapFor } from "./chapters";
import { heroDisplayName } from "./displayNames";
import { grantHeroXp } from "./progression";
import { RunError, type Account, type GameConfig, type HeroInstance, type HeroLevelUp } from "./types";

/**
 * XP one consumed fodder is worth: a flat amount + a per-level bonus, the whole
 * thing scaled by the fodder's OWN rarity (config.fuse.xpRarityMult) so feeding
 * a legendary is not worth the same as feeding a common.
 *
 * The rarity comes from the hero's TEMPLATE, which a hero instance can outlive:
 * an old save may still own a retired hero (the 2026-08-28 roster unification
 * removed 8 templates), and the engine fixtures/tests deliberately construct
 * instances for ids that have no template at all. A missing template must NOT
 * throw here — sacrificing an unknown hero is exactly the case where the player
 * most wants it gone — so it falls back to the neutral 1.0 multiplier.
 */
export function fodderXp(fodder: HeroInstance, config: GameConfig): number {
  const { xpPerFodder, xpPerFodderLevel, xpRarityMult } = config.fuse;
  const rarity = config.heroes[fodder.heroId]?.rarity;
  const mult = (rarity && xpRarityMult[rarity]) ?? 1;
  return Math.round((xpPerFodder + xpPerFodderLevel * fodder.level) * mult);
}

export interface FuseResult {
  targetId: string;
  levelBefore: number;
  levelAfter: number;
  xpGained: number;
  /** Instance ids consumed. */
  consumed: string[];
  levelUps: HeroLevelUp[];
}

export function fuseHeroes(
  account: Account,
  targetId: string,
  fodderIds: string[],
  config: GameConfig,
): FuseResult {
  const target = account.heroes.find((h) => h.instanceId === targetId);
  if (!target) throw new RunError("UNOWNED_HERO", `account does not own hero ${targetId}`);
  if (fodderIds.length === 0) throw new RunError("FUSE_INVALID", "select at least one hero to fuse");
  if (new Set(fodderIds).size !== fodderIds.length) {
    throw new RunError("FUSE_INVALID", "duplicate fodder in the request");
  }
  if (fodderIds.includes(targetId)) {
    throw new RunError("FUSE_INVALID", "a hero cannot be fused into itself");
  }
  if (target.level >= heroLevelCapFor(account, config)) {
    throw new RunError("FUSE_INVALID", "the target hero is already at max level");
  }

  // Protect fielded heroes from accidental consumption.
  const fielded = new Set([...account.activeTeam, ...account.defenseTeam, ...account.guildDefenseTeam]);
  const fodder = [];
  for (const id of fodderIds) {
    const h = account.heroes.find((x) => x.instanceId === id);
    if (!h) throw new RunError("UNOWNED_HERO", `account does not own hero ${id}`);
    if (fielded.has(id)) {
      throw new RunError("FUSE_HERO_IN_TEAM", `${heroDisplayName(config.heroes, h.heroId)} is on one of your teams — remove it first`);
    }
    fodder.push(h);
  }

  // The same floor sellHeroes() enforces, for the same reason: a
  // hero-consuming mechanic must not leave an account unable to field a full
  // battle line. Fusion had NO floor at all before 2026-09-08, so a player who
  // could not sell past the limit could still fuse past it through this door.
  const keep = account.heroes.length - fodder.length;
  if (keep < config.fuse.minHeroesKept) {
    throw new RunError(
      "FUSE_LAST",
      `you must keep at least ${config.fuse.minHeroesKept} hero(es) — this would leave ${keep}`,
    );
  }

  const xp = fodder.reduce((sum, f) => sum + fodderXp(f, config), 0);

  const levelBefore = target.level;
  const levelUps = grantHeroXp(account, [targetId], xp, config); // mutates target in place
  // Consume the fodder (their owned gear stays in account.gear, just unequipped).
  const consumed = new Set(fodderIds);
  account.heroes = account.heroes.filter((h) => !consumed.has(h.instanceId));

  return {
    targetId,
    levelBefore,
    levelAfter: target.level,
    xpGained: xp,
    consumed: fodderIds,
    levelUps,
  };
}
