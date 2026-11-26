/**
 * How full the player's EXP bar is, in whole percent.
 *
 * `playerXp` from the server is the LIFETIME total — the level is derived from
 * it (`1 + floor(total / xpPerLevel)`, src/game/progression.ts) and it never
 * resets. The bar used to divide that total by ONE level's requirement, so from
 * level 2 on the ratio was above 1 and the bar sat at 100% for good.
 *
 * The progress into the current level is what is left after the levels already
 * reached. At the level cap the bar reads full — "nothing left to earn" —
 * whatever the total: a player who lands exactly on the last threshold would
 * otherwise show 0%.
 */
export function playerXpPercent(totalXp: number, level: number, xpPerLevel: number, maxLevel: number): number {
  if (level >= maxLevel) return 100;
  const per = Math.max(1, xpPerLevel);
  const into = totalXp - Math.max(0, level - 1) * per;
  return Math.max(0, Math.min(100, Math.floor((into / per) * 100)));
}
