/**
 * Why a ranked win paid nothing.
 *
 * The server refuses to pay for a match that ended too early or for a win over
 * an opponent this account has already farmed today (win-trading). It says which in `settlement.unrewarded` — the client
 * showed none of it, so the panel read "Elo 200 → 200" with no explanation
 *.
 *
 * Pure, and the numbers are the SERVER's own (`/api/pvp/config`), never
 * repeated here: a rule the player is told must be the rule they are held to.
 */

export type UnrewardedReason = "short-match" | "too-fast" | "pair-cap" | "linked" | "training";

export interface RankedRewardRules {
  /** Unit-turns a match must reach before a win pays anything. */
  minTurnsForReward: number;
  /** The fight's least length on the server's clock before a win pays (ms). */
  minFightMs: number;
  /** Rewarded wins between the same two accounts per day, both ways together. */
  maxRewardedWinsPerPairPerDay: number;
}

/** A match against the Training Bot - nobody else was in the queue. */
export const TRAINING_NOTE = "Training match: nobody else was in the queue, so the Training Bot stood in. No Elo or Arena Points; PvP quests still count.";

/**
 * The line to show under the result rows, or null when the win was paid (or
 * the server sent a reason this client does not know — then say nothing rather
 * than guess). "linked" comes on either outcome: nothing
 * moved on either side, the loser's Elo included.
 */
export function unrewardedNote(
  reason: UnrewardedReason | undefined,
  rules: RankedRewardRules | null,
): string | null {
  // The queue bot's match (pvp-live.ts QueueBotConfig): said on every outcome.
  if (reason === "training") return TRAINING_NOTE;
  if (reason === "linked") return "Unranked: you and your opponent play from the same address or device, so nothing moves for either of you.";
  if (!reason || !rules) return null;
  if (reason === "short-match") {
    return `No reward: the match ended before ${rules.minTurnsForReward} turns.`;
  }
  if (reason === "too-fast") {
    return `No reward: the fight lasted under ${Math.round(rules.minFightMs / 1000)} seconds.`;
  }
  if (reason === "pair-cap") {
    const n = rules.maxRewardedWinsPerPairPerDay;
    return `No reward: you and this opponent have already had ${n} paid ${n === 1 ? "win" : "wins"} between you today.`;
  }
  return null;
}
