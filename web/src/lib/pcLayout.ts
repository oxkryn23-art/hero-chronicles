/**
 * The PC layout (the developer, 2026-10-16: "the game is too mobile and not
 * interactive enough" - a desktop gets its own layout, the phone keeps its
 * own). Everything the PC layout adds - keyboard shortcuts and their key
 * labels, hover and press states, transitions, the docked village HUD - is
 * scoped under `html.pc`, so with the class off the page is exactly what it
 * was.
 *
 * WHO gets it is decided in ONE place, `wantsPcLayout`: a mouse (a fine
 * pointer that can hover) and a window at least PC_MIN_W x PC_MIN_H. Never on
 * the landscape stage - a phone or tablet plays the desktop's old screen
 * scaled down (landscapeStage.ts), and that screen does not change. A desktop
 * window made smaller than the minimum drops back to the old layout, and
 * comes back when it is made larger again: the class follows the window.
 */
import { writable, type Readable } from "svelte/store";
import { stageActive } from "./landscapeStage";

/** The smallest window the PC layout is laid out for; below it, the old layout. */
export const PC_MIN_W = 1280;
export const PC_MIN_H = 680;

/** The one media query. Exported for the test, which holds both of its halves. */
export const PC_QUERY = `(hover: hover) and (pointer: fine) and (min-width: ${PC_MIN_W}px) and (min-height: ${PC_MIN_H}px)`;

/** THE condition: a mouse and room for the PC layout, and never the phone's stage. */
export function wantsPcLayout(
  win: Pick<Window, "matchMedia"> = window,
  stage: boolean = stageActive(),
): boolean {
  if (stage) return false;
  return typeof win.matchMedia === "function" && win.matchMedia(PC_QUERY).matches;
}

const store = writable(false);
let active = false;

/** Is the PC layout on right now? */
export const pcLayoutActive = (): boolean => active;
/** The same, for a component that must re-render when the window crosses the minimum. */
export const pcLayout: Readable<boolean> = { subscribe: store.subscribe };

function set(on: boolean, root: HTMLElement): void {
  active = on;
  root.classList.toggle("pc", on);
  store.set(on);
}

/**
 * Put `html.pc` on when this device wants it and keep it in step with the
 * window. Called once from main.ts, AFTER installLandscapeStage (whose answer
 * it reads) and before the app mounts. Returns a function that stops
 * following the window (for tests).
 */
export function installPcLayout(doc: Document = document, win: Window = window): () => void {
  const root = doc.documentElement;
  set(wantsPcLayout(win), root);
  if (stageActive() || typeof win.matchMedia !== "function") return () => {};
  const mq = win.matchMedia(PC_QUERY);
  const onChange = () => set(wantsPcLayout(win), root);
  mq.addEventListener?.("change", onChange);
  return () => mq.removeEventListener?.("change", onChange);
}

/**
 * Where a window sits on the PC layout: the window, less the room the PC HUD
 * keeps for itself (the top bar and the side menu). A window shown "as a
 * window" (ui/Stage.svelte `area`) is scaled into this box, so the HUD stays
 * in view and in reach around it.
 */
export const PC_WINDOW_INSETS = { left: 236, top: 92, right: 24, bottom: 24 } as const;

/**
 * The part of the screen the PC HUD itself takes (PcHud.svelte): the top bar's
 * height and the side menu's width. A window's layer starts past it
 * (ui/Stage.svelte), so the HUD stays pressable and undimmed beside a window.
 */
export const PC_HUD = { top: 76, left: 220 } as const;

/**
 * The main area of the PC layout: the window less the top bar and the side menu.
 * The world map is framed in it (MapLayer.svelte), and a region's screen and the
 * team select (world/isleFrame.ts regionBox), the Arena's pick and the event's
 * preview (`pcPickArea`) and a fight (combat/battlePort.ts) stand in it: one
 * rectangle, from here.
 */
export const PC_MAP_INSETS = { left: PC_HUD.left, top: PC_HUD.top, right: 0, bottom: 0 } as const;
export function pcMapRect(w: number, h: number): { left: number; top: number; width: number; height: number } {
  return { left: PC_MAP_INSETS.left, top: PC_MAP_INSETS.top, width: Math.max(1, w - PC_MAP_INSETS.left - PC_MAP_INSETS.right), height: Math.max(1, h - PC_MAP_INSETS.top - PC_MAP_INSETS.bottom) };
}

/**
 * Adventure keeps only the HUD's top bar - the balances and the energy - and
 * no side menu (the developer, 2026-10-19): its own way back to the village
 * stands under the bar instead. Its windows (the Arena's, the ranked pick
 * started there) are scaled into the screen less the bar alone.
 */
export const PC_ADVENTURE_INSETS = { left: 24, top: 92, right: 24, bottom: 24 } as const;

/**
 * Where the Arena's pick and the event's preview are drawn (ui/Stage.svelte `area`): with the
 * map in the village, in the map's rectangle, as the team select and the fight are. Off it
 * they stay beside the HUD, and with no HUD on the whole screen.
 */
export function pcPickArea(s: { mapInVillage: boolean; hud: boolean; adventure: boolean }): { left: number; top: number; right: number; bottom: number } | null {
  if (!s.hud) return null;
  if (s.mapInVillage) return PC_MAP_INSETS;
  return s.adventure ? PC_ADVENTURE_INSETS : PC_WINDOW_INSETS;
}

/** Does the PC HUD draw its side menu with `screen` open? Everywhere it stands but Adventure. */
export const pcHudMenu = (screen: string | null): boolean => screen !== "dungeons";

/** The screens (App's tabs) drawn as windows beside the PC HUD. */
export const PC_WINDOWED: ReadonlySet<string> = new Set(["shop", "character", "quests", "guild", "friends", "ranking", "event", "upgrade", "sacrifice", "profile", "settings", "summon"]);

/**
 * Does the PC HUD (PcHud.svelte) stay on screen with `screen` open - null is
 * the village itself? It stays beside a screen drawn as a window and gives way
 * to every other. Heroes is a window only as the PC Heroes window
 * (`heroesWindow`; the tutorial walks the old pair). Adventure is a screen of
 * its own that keeps the HUD over every view of it - the world map, the
 * region menu, the team select, the Arena's windows (the developer,
 * 2026-10-18: "not the mobile version"; the Arena's alone since 2026-10-17) -
 * once its map is up: not over its loading covers, as not over the village's.
 * Over Adventure it is the top bar alone (pcHudMenu, 2026-10-19); over its map
 * in the village, beside a region's screen and beside a team select, the side menu
 * too (PcHud `mapView`, `regionView`, world/sharedMap.ts).
 */
export function pcHudBeside(screen: string | null, s: { heroesWindow: boolean; adventureLoading: boolean }): boolean {
  if (screen === null) return true;
  if (screen === "dungeons") return !s.adventureLoading;
  return PC_WINDOWED.has(screen) && (screen !== "character" || s.heroesWindow);
}
