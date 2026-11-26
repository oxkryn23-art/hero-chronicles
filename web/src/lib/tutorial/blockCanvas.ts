/**
 * For a DOM surface whose whole purpose is that nothing beneath it can be
 * pressed: the tutorial's dimmed blockers and its dialogue/info layers.
 *
 * `shieldCanvas` stops only the PRESS and lets the release through, so that a
 * drag begun on the canvas ends normally. That is not enough here. Phaser also
 * takes a mouseup on the window as a release at that point of its canvas
 * (MouseManager.onMouseUpWindow), and the village's summon zone and the world
 * map's plaques act on RELEASE — so a click on the dim over a building would
 * still reach the building. The release is therefore stopped too, except when
 * the press began on a canvas: that is a drag coming back from the canvas, and
 * swallowing its end would leave Phaser holding the button down (the village
 * would keep panning under the mouse).
 *
 * Touch needs nothing: Phaser listens for touches on its canvas only, and a
 * touch on this element never targets the canvas.
 */

let pressOnCanvas = false;
let listeners = 0;
const notePress = (e: Event) => {
  pressOnCanvas = e.target instanceof HTMLCanvasElement;
};

export function blockCanvas(node: HTMLElement) {
  if (listeners++ === 0) window.addEventListener("mousedown", notePress, true);
  const stopPress = (e: Event) => e.stopPropagation();
  const stopRelease = (e: Event) => {
    if (!pressOnCanvas) e.stopPropagation();
  };
  node.addEventListener("mousedown", stopPress);
  node.addEventListener("touchstart", stopPress, { passive: true });
  node.addEventListener("mouseup", stopRelease);
  return {
    destroy() {
      node.removeEventListener("mousedown", stopPress);
      node.removeEventListener("touchstart", stopPress);
      node.removeEventListener("mouseup", stopRelease);
      if (--listeners === 0) window.removeEventListener("mousedown", notePress, true);
    },
  };
}
