/**
 * A Svelte action for a DOM control that sits over a Phaser canvas: a press on
 * it must not ALSO reach that canvas.
 *
 * Phaser listens for mousedown/touchstart on the WINDOW as well as on its
 * canvas, and treats a press whose target is not the canvas as a press at that
 * point of the canvas (MouseManager.onMouseDownWindow). So a DOM button above
 * an interactive Phaser object fires twice for one click: its own handler, and
 * the Phaser object's pointerdown beneath it. Stopped here, on the way up, the
 * press never reaches the window listener.
 *
 * Only the presses: a release still reaches Phaser, so a drag that began on
 * the canvas ends normally.
 *
 * Found twice: the item panel (a click on SELL also landed on the tile under
 * it), and the combat HUD's skill hotzones (one click selected a skill and
 * the Phaser slot's own handler deselected it again at once).
 */
export function shieldCanvas(node: HTMLElement) {
  const stop = (e: Event) => e.stopPropagation();
  node.addEventListener("mousedown", stop);
  node.addEventListener("touchstart", stop, { passive: true });
  return {
    destroy() {
      node.removeEventListener("mousedown", stop);
      node.removeEventListener("touchstart", stop);
    },
  };
}
