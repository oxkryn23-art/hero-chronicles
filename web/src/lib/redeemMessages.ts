/**
 * What the player reads after redeeming a code in the Event window (developer's
 * wording, 2026-09-16). The server already tells the cases apart by error
 * code (src/game/redeem.ts); this only turns the code into the text.
 *
 * A failure goes to ErrorToast like every other error in the app; the success
 * line stays in the window.
 */
import { ApiError, type RedeemCodeReward } from "./api";
import { playerErrorText } from "./playerError";

export const REDEEM_SUCCESS = "Code has been redeemed";

/** "Code has been redeemed — 1,000 gold, 2 scrolls": the player sees what they got. */
export function redeemSuccessMessage(reward: RedeemCodeReward): string {
  const parts: string[] = [];
  if (reward.gold) parts.push(`${reward.gold.toLocaleString("en-US")} gold`);
  if (reward.scrolls) parts.push(`${reward.scrolls} scroll${reward.scrolls === 1 ? "" : "s"}`);
  if (reward.premiumScrolls) parts.push(`${reward.premiumScrolls} premium scroll${reward.premiumScrolls === 1 ? "" : "s"}`);
  if (reward.energy) parts.push(`${reward.energy} energy`);
  if (reward.items) for (const [id, n] of Object.entries(reward.items)) parts.push(`${n}x ${id}`);
  return parts.length ? `${REDEEM_SUCCESS} — ${parts.join(", ")}` : REDEEM_SUCCESS;
}

export function redeemErrorMessage(err: unknown): string {
  switch (err instanceof ApiError ? err.code : null) {
    case "REDEEM_NOT_FOUND":
      return "Code doesn't exist";
    // Already used by this account, or every allowed use (maxUses) is taken:
    // either way the code has been used.
    case "REDEEM_ALREADY_USED":
    case "REDEEM_EXHAUSTED":
      return "Code has been used";
    case "REDEEM_EXPIRED":
      return "Code expired";
    default:
      // An empty code, a network failure, a server error: its own message.
      return playerErrorText(err, "Couldn't redeem the code.");
  }
}
