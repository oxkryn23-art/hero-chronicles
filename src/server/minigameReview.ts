/**
 * Where an Arena minigame result on a pattern no person makes goes
 * (src/game/minigame.ts minigameReviewPattern - repeated times under the
 * human floor, or times too even for a hand): one line in the admin audit log
 * per such result - `minigame-review`, actor `system`, the account as its
 * target and the flag (kind, time, floor, pattern, how many so far) as its
 * detail - listed with `npm run audit:list -- --action minigame-review`; and
 * the account marked in the anti-abuse review (abuse.ts `minigame-inhuman`),
 * so GET /api/admin/abuse and `npm run admin -- abuse` list it with every
 * other reason. The account itself carries `minigameReview`. A person looks;
 * nothing is banned here.
 */
import type { AbuseService } from "../game/abuse";
import type { MinigameReviewSink } from "../game/minigame";
import type { AdminAuditLog } from "./audit";

export const MINIGAME_REVIEW_ACTION = "minigame-review";

export function auditMinigameReview(
  audit: Pick<AdminAuditLog, "result" | "nextRid">,
  abuse: Pick<AbuseService, "minigameInhuman">,
  warn: (msg: string) => void = console.warn,
): MinigameReviewSink {
  return (flag) => {
    const why = flag.pattern.type === "steady"
      ? `${flag.pattern.samples} times around ${flag.pattern.meanMs} ms, spread ${flag.pattern.cv}`
      : `${flag.pattern.under} of the last ${flag.pattern.of} under the human floor of ${flag.floorMs} ms`;
    warn(`[minigame] ${flag.accountId}: ${flag.kind} in ${flag.ms} ms, ${why} - flagged for review (${flag.count})`);
    audit.result(audit.nextRid(), "system", MINIGAME_REVIEW_ACTION, true, flag.accountId, flag);
    abuse.minigameInhuman(flag);
  };
}
