/**
 * What KIND of account this is, and the questions that used to be answered by
 * looking at the shape of its id.
 *
 * THE BUG THIS REPLACES. Several sites branched on `id.startsWith("guest:")`,
 * which records how an account was CREATED, not what it is now. The kind is
 * now a FACT the account carries (`kind`, recorded where an account is made):
 *
 *   "is this a bot?"                 -> `kind === "bot"`, recorded at seeding
 *   "is this server plumbing?"       -> `kind === "infra"` (`demo`, `dev`)
 *   "does it belong on the ladder?"  -> see `onLadder`
 *
 * Nothing here may go back to reading the id — the single exception is
 * `legacyKindFromId`, which exists only because old snapshots recorded the
 * kind nowhere else.
 */
import type { Account, AccountKind } from "./types";

/**
 * Public player ladder.
 *
 * Players and bots: bots are seeded content with real Elo. Infrastructure
 * accounts (`demo`, `dev`) stay out.
 */
export function onLadder(account: Pick<Account, "kind">): boolean {
  return kindOf(account) !== "infra";
}

/**
 * Counts towards the landing page's "registered players".
 *
 * Every human-created account.
 */
export function isRegisteredPlayer(account: Pick<Account, "kind">): boolean {
  return kindOf(account) === "player";
}

/** Default for anything written before the field existed, and for new accounts. */
export function kindOf(account: Pick<Account, "kind">): AccountKind {
  return account.kind ?? "player";
}

/**
 * Classify a legacy account from its id — the LAST use of the id's shape in
 * this codebase, and only for the one-time backfill of snapshots written
 * before `kind` existed. Nothing else may call it.
 *
 * It is safe here in a way it never was at the call sites it replaces: it runs
 * once, on data whose ids were assigned by the server itself, and it decides
 * what an account IS rather than what it is currently allowed to do.
 */
export function legacyKindFromId(id: string): AccountKind {
  if (id.startsWith("bot:")) return "bot";
  if (id === "demo" || id === "dev") return "infra";
  return "player";
}
