/**
 * "Battle again" (the PC village) and "Play Again" (the victory screen) start
 * the last fight again. The server refuses a start the player has not the
 * energy for (run.ts, NOT_ENOUGH_ENERGY); these buttons lock with that reason
 * instead (lib/ui/lockHint.ts). The cost is the server's own rule: a hard
 * fight costs the dungeon's `hardEnergyCost`, a normal one its `energyCost`.
 *
 * The energy is the account's last poll (a few seconds old at most); the
 * server's regen may already have filled the gap, so for those seconds the
 * lock can be early - never late: the server checks either way.
 */
export interface DungeonCost {
  id: string;
  energyCost: number;
  hardEnergyCost: number;
}

/** The energy a start of `id` costs, or null when the list does not know it (the Tower). */
export function dungeonEnergyCost(dungeons: readonly DungeonCost[], id: string | null, difficulty: string | null): number | null {
  const d = id ? dungeons.find((x) => x.id === id) : undefined;
  if (!d) return null;
  return difficulty === "hard" ? d.hardEnergyCost : d.energyCost;
}

export function energyLock(cost: number | null, energy: number): string | null {
  if (cost === null || energy >= cost) return null;
  return `Needs ${cost} energy (you have ${energy})`;
}
