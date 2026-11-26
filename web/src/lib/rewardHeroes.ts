/**
 * What the reward scene says about each hero, from the server's settlement.
 *
 * The settlement names heroes by INSTANCE - its level-ups
 * (`rewards.heroLevelUps`) and the hero XP each one received
 * (`rewards.heroXp`) - and each ally unit carries the instance it is
 * (`instanceId`, set by the server for display only - src/server/manual.ts
 * `tagAllies`). A hero is matched by that instance, never by name (two copies
 * of one hero can share a team), and a unit without an instance - an older
 * server - is never guessed at.
 */

/** Mark the heroes the settlement says levelled up. */
export function withLevelUps<H extends { instanceId?: string }>(
  heroes: readonly H[],
  levelUps: ReadonlyArray<{ instanceId: string }> | undefined,
): Array<H & { leveledUp: boolean }> {
  const up = new Set((levelUps ?? []).map((l) => l.instanceId));
  return heroes.map((h) => ({ ...h, leveledUp: h.instanceId !== undefined && up.has(h.instanceId) }));
}

/**
 * Give each hero the hero XP the settlement says it received (`xp`) - the
 * hero's own, not the PLAYER's XP (`rewards.xp`), which the scene shows apart
 * - and `atCap` when the settlement says it was already at the level cap (the
 * scene shows "MAX"). A hero the settlement does not name gets neither, so the
 * scene shows nothing for it rather than a borrowed number.
 */
export function withHeroXp<H extends { instanceId?: string }>(
  heroes: readonly H[],
  gains: ReadonlyArray<{ instanceId: string; xp: number; atCap?: boolean }> | undefined,
): Array<H & { xp?: number; atCap?: boolean }> {
  const byId = new Map((gains ?? []).map((g) => [g.instanceId, g]));
  return heroes.map((h) => {
    const g = h.instanceId !== undefined ? byId.get(h.instanceId) : undefined;
    return g === undefined ? { ...h } : { ...h, xp: g.xp, atCap: g.atCap === true };
  });
}
