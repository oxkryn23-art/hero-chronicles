import { RunError, type Account, type GameConfig } from "./types";

/**
 * The Arena - casual and ranked - opens when the onboarding tutorial is
 * finished (the designer, 2026-10-11: its last step is the walk back to the
 * adventure map; it used to be player level 10). The world map unlocks the
 * island on the same fact (regions.ts).
 *
 * ONE answer for both sides: the server refuses with it (`requireArenaOpen`),
 * and the client asks the same function before it opens any way in - the
 * Arena's island, the Event's JOIN PVP EVENT, a casual start, the ranked
 * queue - so neither side can drift from the other.
 */
export function isArenaOpen(account: { tutorialDone?: boolean } | null | undefined): boolean {
  return account?.tutorialDone === true;
}

/** What the player is told while the Arena is shut (server error and client alike). */
export const ARENA_LOCKED_MESSAGE = "the Arena opens when the tutorial is finished";

/** Called before anything is spent or queued. */
export function requireArenaOpen(account: Account, _config: GameConfig): void {
  if (!isArenaOpen(account)) {
    throw new RunError("PVP_LOCKED", ARENA_LOCKED_MESSAGE);
  }
}
