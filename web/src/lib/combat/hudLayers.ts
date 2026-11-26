/**
 * How the battle's own HUD stacks over the stage (CombatHudScene.svelte): its
 * drawing layer, and above it the small real buttons over its slots. A screen
 * laid over a battle whose own buttons must win a click over the HUD's - Try
 * Spells' fighter boxes (2026-10-07: the HUD's 3x button sat over ally slot
 * 1 and took the click meant for the fighter) - stacks above HUD_Z.hotzone.
 *
 * `tip` is a word ABOUT those buttons ("Autoplay not unlocked"): above them,
 * or the drawing of the very buttons it talks about covers it. It lived in the
 * stage at z 5 until 2026-10-10, under the HUD's 500, and showed as "Au..u"
 * between the speed buttons.
 */
export const HUD_Z = { layer: 500, hotzone: 501, tip: 502 } as const;

/** Space between the tip's bottom edge and the top of the row it sits over, px. */
export const ROW_TIP_GAP = 8;

/**
 * Where a tip about the speed row and AUTO goes: its BOTTOM-left corner, in
 * screen px, just above the highest of those buttons and aligned with the
 * leftmost - so it is over them, never on them. null when the HUD has no such
 * row (Try Spells, or before the HUD has measured itself).
 */
export function rowTipAnchor(
  boxes: ReadonlyArray<{ id: string; left: number; top: number }>,
): { left: number; bottom: number } | null {
  const row = boxes.filter((b) => /^speed\d$/.test(b.id) || b.id === "auto");
  if (row.length === 0) return null;
  return {
    left: Math.min(...row.map((b) => b.left)),
    bottom: Math.min(...row.map((b) => b.top)) - ROW_TIP_GAP,
  };
}
