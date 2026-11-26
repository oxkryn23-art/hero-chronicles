/**
 * Whether a quest panel that can fold (QuestTracker.svelte, Adventure's on
 * PC) is folded, kept in this browser. A per-viewer convenience: storage may
 * be blocked or throw (a private window, cleared site data), and the panel
 * then simply opens unfolded - the default.
 */

/** Adventure's quest panel on the PC layout. */
export const ADVENTURE_QUESTS_KEY = "hc_adv_quests_folded";

export function readFolded(key: string, store: Pick<Storage, "getItem"> | null = safeStorage()): boolean {
  try {
    return store?.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function writeFolded(key: string, folded: boolean, store: Pick<Storage, "setItem" | "removeItem"> | null = safeStorage()): void {
  try {
    if (folded) store?.setItem(key, "1");
    else store?.removeItem(key);
  } catch {
    /* not kept: the panel opens unfolded next time */
  }
}

/** `localStorage`, or null where even reading the property throws. */
function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
