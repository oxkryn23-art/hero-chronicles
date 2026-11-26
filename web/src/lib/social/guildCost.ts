/**
 * What the FOUND A GUILD button says it costs.
 *
 * The price only existed in the server's refusal ("founding a guild costs 2000
 * gold"), so a player learned it by failing. Pure on
 * purpose: the Phaser scene draws the result, the rule is testable without one.
 */

export interface FoundCostLabel {
  /** What to draw next to the button. */
  text: string;
  /** Whether the player can pay it right now — the label turns red if not. */
  affordable: boolean;
}

/** A price a player reads at a glance: 2000 -> "2,000". */
export function formatGold(amount: number): string {
  return Math.max(0, Math.round(amount)).toLocaleString("en-US");
}

export function foundCostLabel(createCostGold: number, playerGold: number): FoundCostLabel {
  return {
    text: `Costs ${formatGold(createCostGold)} gold`,
    // Only a number the server would actually accept counts as affordable, so
    // the label never promises what founding would then refuse.
    affordable: playerGold >= createCostGold,
  };
}

/** CREATE without the Gold to found it: locked with the price (lockHint.ts). */
export function foundLock(createCostGold: number, playerGold: number): string | null {
  return playerGold >= createCostGold
    ? null
    : `Founding a guild costs ${formatGold(createCostGold)} gold (you have ${formatGold(playerGold)})`;
}
