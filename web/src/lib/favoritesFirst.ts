/**
 * A roster with the player's favourite heroes first and everyone else behind
 * them, each group in the account's own order.
 *
 * A plain partition, not a sort: "the rest keep the order they had" is then
 * true by construction instead of resting on a comparator's stability.
 *
 * The one ordering rule for every roster that shows favourites — BattlePrep's
 * list and the Heroes/Equipment bar — so the two cannot drift apart.
 */
export function favoritesFirst<T extends { favorite?: boolean }>(heroes: readonly T[]): T[] {
  return [...heroes.filter((h) => h.favorite), ...heroes.filter((h) => !h.favorite)];
}
