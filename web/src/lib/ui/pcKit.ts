/**
 * The PC windows' one look (style B without its diamonds, button colour I). A window drawn by
 * PcWindow.svelte provides this context, and only then do the kit's parts inside
 * it change: a Box draws its frame as CSS lines instead of the baked 9-slice, a
 * Label keeps to the text floor, a button's word is antique gold. Everything
 * outside a PcWindow - the phone, the fight, the team select - never
 * sees the context and draws exactly what it drew before.
 */
import { getContext, setContext } from "svelte";
import { DESIGN_W, DESIGN_H } from "../equipment/shared.js";
import { PC_WINDOW_INSETS } from "../pcLayout";

const KIT = Symbol("ui.pcKit");
const BUTTON = Symbol("ui.pcKit.button");

export function providePcKit(): void {
  setContext(KIT, true);
}
export const inPcKit = (): boolean => getContext<boolean | undefined>(KIT) === true;

/** A Box drawn as a button tells the Label in it, whose plain word turns gold. */
export function providePcKitButton(): void {
  setContext(BUTTON, true);
}
export const inPcKitButton = (): boolean => getContext<boolean | undefined>(BUTTON) === true;

/**
 * The smallest text in a kit window, in design px: 16 reads 15.9 px at 1920 and
 * 10.6 px at 1366, where a window is scaled to 0.66 (a design 13 read 8.6 px).
 */
export const PC_TEXT_FLOOR = 16;

/** The whole design space: every large window is this box, so none of them jumps. */
export const PC_FULL_WINDOW = { x: 0, y: 0, w: DESIGN_W, h: DESIGN_H } as const;
/** The title row, the same in every window. */
export const PC_HEADER_H = 72;
/** Where a window's content starts and how far it keeps from the frame. */
export const PC_BODY = { top: PC_HEADER_H + 20, side: 26, bottom: 24 } as const;

/** The frames the kit draws itself, and the class it draws each with. */
const KIT_FRAMES: Readonly<Record<string, string>> = {
  frame_rect: "ui-kit-panel",
  frame_button: "ui-kit-btn",
  frame_slot: "ui-kit-slot",
};
export const kitFrameClass = (frame: string | null | undefined): string | null => (frame && KIT_FRAMES[frame]) || null;

/**
 * The line a tint asks for, or null for the kit's own. A highlight recolours the
 * line the frame already has (the UI kit's rule), so a tint stays a
 * tint here; the kit's plain gold is the line itself.
 */
export function kitLine(tint: number | null | undefined, gold: number): string | null {
  if (tint == null || tint === gold) return null;
  return `#${tint.toString(16).padStart(6, "0")}`;
}

/**
 * A full window's box on the screen, in px: the same fit Stage makes for a
 * window drawn in PC_WINDOW_INSETS. Summon is the one window not drawn in a
 * Stage, because its ritual plays in it; it takes this box so it does not move
 * against the others.
 */
export function pcWindowBox(boxW: number, boxH: number, insets: { left: number; top: number; right: number; bottom: number } = PC_WINDOW_INSETS) {
  const vw = Math.max(1, boxW - insets.left - insets.right);
  const vh = Math.max(1, boxH - insets.top - insets.bottom);
  const scale = Math.min(vw / DESIGN_W, vh / DESIGN_H);
  const w = DESIGN_W * scale;
  const h = DESIGN_H * scale;
  return { left: insets.left + (vw - w) / 2, top: insets.top + (vh - h) / 2, w, h, scale };
}
