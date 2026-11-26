/**
 * Settings' DEV row: switch this browser onto the unlimited `dev` account and
 * back again, without DevTools and without losing the account you were on.
 *
 * WHY THE BACKUP. A guest has no way back in except the token in this
 * browser's localStorage (no password). `POST /api/dev/login`
 * hands out a new session, and writing it over `hc_session` would orphan the
 * guest for good. So the token being replaced is parked under its own key
 * first, and "Back to previous account" puts it back.
 *
 * Switching to dev while already ON dev keeps the parked token: overwriting it
 * with dev's own would lose the real account the same way.
 *
 * GATING. The buttons render only when the server reports `devTools`, i.e. it
 * runs with DEV_TOOLS — without it the route itself 404s
 * (tests/server/env-gates.test.ts) and Settings shows no DEV row
 * (devAccountSwitch.test.ts).
 */

export const DEV_ACCOUNT_ID = "dev";
/** Where the replaced session waits. Not `hc_session`: that is the live one. */
export const PREVIOUS_SESSION_KEY = "hc_session_before_dev";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface SwitchDeps {
  storage: Store;
  /** The live session token, if any. */
  current: string | null;
  /** The account that token belongs to. */
  currentAccountId: string | null;
  login: () => Promise<{ token: string }>;
  setSession: (token: string) => void;
}

/** Park the current session (unless it already is dev's), then sign in as dev. */
export async function switchToDev(deps: SwitchDeps): Promise<void> {
  const { token } = await deps.login();
  if (deps.current && deps.currentAccountId !== DEV_ACCOUNT_ID) {
    deps.storage.setItem(PREVIOUS_SESSION_KEY, deps.current);
  }
  deps.setSession(token);
}

/** The parked session, or null when there is nothing to go back to. */
export function previousSession(storage: Store): string | null {
  try { return storage.getItem(PREVIOUS_SESSION_KEY); } catch { return null; }
}

/** Restore the parked session. False when there was none. */
export function backToPrevious(storage: Store, setSession: (token: string) => void): boolean {
  const token = previousSession(storage);
  if (!token) return false;
  setSession(token);
  storage.removeItem(PREVIOUS_SESSION_KEY);
  return true;
}
