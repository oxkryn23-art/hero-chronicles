/**
 * The PC layout's keyboard shortcuts (pcLayout.ts). One pure function decides
 * what a key press means, so App only carries it out and the test can hold
 * every refusal without mounting the game.
 *
 *   H   Heroes          S   Shop          M   Adventure (the world map)
 *   Esc close the open screen, back to the village
 *   B   battle again (the last fight of this session, from the village)
 *   Tab the chat's next channel        Enter type in the chat (village only)
 *
 * A shortcut only ever does what a press on the button it names does - it
 * calls the same `onNav` / `closeScreen` - so it reaches nothing the mouse
 * could not.
 */
import { writable } from "svelte/store";

/** The key the player is holding, as a key label draws it ("H", "Esc"), so
 *  that label can press down with it (ui/Kbd.svelte). App keeps it. */
export const heldKey = writable<string | null>(null);

/** How a label names the key of this event: letters upper-case, Escape as Esc. */
export function keyName(key: string): string {
  if (key === "Escape") return "Esc";
  if (key === " ") return "Space";
  return key.length === 1 ? key.toUpperCase() : key;
}

/** A screen a shortcut opens: App's own Tab ids. */
export type HotkeyScreen = "character" | "shop" | "dungeons";

export type HotkeyAction =
  | { kind: "nav"; tab: HotkeyScreen }
  | { kind: "close" }
  | { kind: "chat-next" }
  | { kind: "chat-focus" }
  | null;

/** Which key opens which screen. The labels drawn on the buttons read from here too. */
export const NAV_KEYS: Readonly<Record<HotkeyScreen, string>> = { character: "H", shop: "S", dungeons: "M" };

/** What the game is doing when the key arrives. */
export interface HotkeyContext {
  /** The PC layout is on (html.pc). Off: no shortcut does anything. */
  pc: boolean;
  /** App's phase: shortcuts belong to the village and the screens over it. */
  phase: string;
  /** The open screen, or null in the village. */
  screen: string | null;
  /** A tutorial step is running. Its pointer leads the player one press at a
   *  time, and a key that opens another screen would walk past it. */
  tutorial: boolean;
  /** A dialog sits over the screen (a confirm, a picker). Esc is not the
   *  screen's then, and it must not close the window under the dialog. */
  dialog: boolean;
  /** The village chat is open: Tab and Enter belong to it. */
  chatOpen?: boolean;
}

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "metaKey" | "repeat" | "defaultPrevented"> & {
  target: EventTarget | null;
};

/** The key went to something the player is typing into. */
export function typingInto(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  return !!el.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']");
}

export function hotkeyAction(e: KeyLike, ctx: HotkeyContext): HotkeyAction {
  if (!ctx.pc || ctx.phase !== "home" || ctx.tutorial) return null;
  // Someone before us took the key (ItemInfoHost closes its panel on Esc).
  if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return null;
  if (typingInto(e.target)) return null;
  if (e.key === "Escape") return ctx.screen && !ctx.dialog ? { kind: "close" } : null;
  if (ctx.dialog) return null;
  if (!ctx.screen) {
    if (e.key === "Tab" && ctx.chatOpen) return { kind: "chat-next" };
    if (e.key === "Enter" && ctx.chatOpen) return { kind: "chat-focus" };
  }
  const k = e.key.length === 1 ? e.key.toUpperCase() : "";
  for (const tab of Object.keys(NAV_KEYS) as HotkeyScreen[]) {
    // Pressing the key of the screen that is already open does nothing.
    if (NAV_KEYS[tab] === k) return ctx.screen === tab ? null : { kind: "nav", tab };
  }
  return null;
}
