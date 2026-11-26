/**
 * The leader's side of a request-only guild: the mode switch, and how long
 * someone has been waiting.
 *
 * Pure, so the rules are testable without a canvas — the Phaser scene draws
 * what these return. The server decides everything that matters; this only
 * writes what the leader reads.
 */

import type { GuildJoinPolicy } from "../../../../src/game/types";

export interface PolicyToggle {
  /** What the guild does today. */
  label: string;
  /** What pressing the button would make it do. */
  next: GuildJoinPolicy;
  /** The button's own words. */
  action: string;
}

export function policyToggle(policy: GuildJoinPolicy): PolicyToggle {
  return policy === "request"
    ? { label: "REQUEST ONLY", next: "open", action: "OPEN TO ALL" }
    : { label: "OPEN", next: "request", action: "TAKE REQUESTS" };
}

// `waitedLabel` lives in ./waited — the friend inbox shows the same thing,
// and two copies of a time formatter drift.
export { waitedLabel } from "./waited";

/** The INVITES tab's label, with how many are still open. */
export function invitesTabLabel(open: number): string {
  return open > 0 ? `INVITES (${open})` : "INVITES";
}
