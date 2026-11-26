/**
 * Spell unlocking — the primary Gold sink. Reaching level 5 / 10 is free (XP);
 * actually unlocking the 2nd / 3rd spell costs Gold and requires that level.
 * Validates fully before charging, so a failed unlock never moves Gold.
 */

import type { Account, GameConfig, UnlockSpellResult } from "./types";
import { RunError } from "./types";

export interface UnlockSpellParams {
  account: Account;
  unlockId: string;
  instanceId: string;
  config: GameConfig;
}

export function unlockSpell(params: UnlockSpellParams): UnlockSpellResult {
  const { account, unlockId, instanceId, config } = params;

  const hero = account.heroes.find((h) => h.instanceId === instanceId);
  if (!hero) throw new RunError("UNOWNED_HERO", `account does not own hero ${instanceId}`);

  const template = config.heroes[hero.heroId];
  if (!template) throw new RunError("UNOWNED_HERO", `no template for hero ${hero.heroId}`);

  // The spell being unlocked is the next one: 0-based index == current count.
  const spellIndex = hero.unlockedSpells;
  const maxSpells = Math.min(template.skills.length, config.spellUnlock.tiers.length + 1);
  if (hero.unlockedSpells >= maxSpells) {
    throw new RunError("ALL_SPELLS_UNLOCKED", "no more spells to unlock for this hero");
  }

  const tier = config.spellUnlock.tiers[spellIndex - 1]!; // tiers[0] = 2nd spell
  if (hero.level < tier.requiredLevel) {
    throw new RunError(
      "SPELL_LEVEL_LOCKED",
      `spell ${spellIndex + 1} needs level ${tier.requiredLevel} (hero is ${hero.level})`,
    );
  }
  if (account.gold < tier.goldCost) {
    throw new RunError("NOT_ENOUGH_GOLD", `need ${tier.goldCost} gold, have ${account.gold}`);
  }

  // commit
  account.gold -= tier.goldCost;
  hero.unlockedSpells += 1;

  return {
    unlockId,
    instanceId,
    spellIndex,
    spellId: template.skills[spellIndex]!.id,
    goldSpent: tier.goldCost,
  };
}
