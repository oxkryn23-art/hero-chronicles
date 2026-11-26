/**
 * The window PLAY on the landing opens (the developer, 2026-11-03: the player must always have a way back) - the name
 * entry (NameEntry.svelte) - and what closing it means. Kept out of App.svelte so the rule can be tested without the
 * app.
 */

interface HistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string): void;
  back(): void;
}
interface WindowLike {
  readonly history: HistoryLike;
  addEventListener(type: "popstate", fn: () => void): void;
  removeEventListener(type: "popstate", fn: () => void): void;
}

const MARK = "hosPlayWindow";

/**
 * The browser's Back (a phone's back gesture) closes the window instead of leaving the page. While any of the play
 * windows is open there is ONE history entry of ours on top, the URL unchanged; going from one window straight to
 * the other keeps it. Closing a window any other way takes the
 * entry back off, so Back after a close leaves the site as it would have before the PLAY.
 *
 * `set(open)` is called with whether a window is open now; `onBack` closes the one that is.
 */
export function backCloses(win: WindowLike, onBack: () => void) {
  let ours = false;
  const pop = () => {
    if (!ours) return; // our own back() of a window closed some other way, or someone else's entry
    ours = false;
    onBack();
  };
  win.addEventListener("popstate", pop);
  return {
    set(open: boolean): void {
      if (open && !ours) {
        win.history.pushState({ ...((win.history.state as object | null) ?? {}), [MARK]: true }, "");
        ours = true;
      } else if (!open && ours) {
        ours = false;
        if ((win.history.state as Record<string, unknown> | null)?.[MARK]) win.history.back();
      }
    },
    destroy(): void {
      win.removeEventListener("popstate", pop);
    },
  };
}
