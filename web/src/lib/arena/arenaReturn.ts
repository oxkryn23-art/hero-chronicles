/**
 * A window opened from one of the Arena's gates (the Shop's ARENA SHOP tab,
 * Ranking, the Event window) closes back to the Arena, not to the village
 * (the developer, 2026-10-29). App asks this on every close (`closeScreen`):
 * only a close of the very screen the gate opened goes back, and once; any
 * other navigation (the HUD's menu, a hotkey, the Event's own way into the
 * Arena) forgets it, so the village's own windows still close to the village.
 */
export interface ArenaReturn {
  /** A gate has just opened `screen`. */
  opened(screen: string): void;
  /** Some other way somewhere: nothing to go back to. */
  forget(): void;
  /** `screen` is closing: back to the Arena? Answers once. */
  closing(screen: string | null): boolean;
}

export function arenaReturn(): ArenaReturn {
  let from: string | null = null;
  return {
    opened(screen) { from = screen; },
    forget() { from = null; },
    closing(screen) {
      const back = from !== null && from === screen;
      from = null;
      return back;
    },
  };
}
