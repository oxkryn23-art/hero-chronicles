/** shieldCanvas keeps a press on a DOM control from reaching Phaser's
 * window-level listeners (which would fire the canvas object beneath too),
 * while the control's own click and every release still get through. */

import { describe, it, expect, afterEach } from "vitest";
import { shieldCanvas } from "./shieldCanvas";

describe("shieldCanvas", () => {
  const cleanup: Array<() => void> = [];
  afterEach(() => cleanup.splice(0).forEach((f) => f()));

  function setup() {
    const button = document.createElement("button");
    document.body.appendChild(button);
    const action = shieldCanvas(button);
    const seen: string[] = [];
    // Phaser's own listeners are bubble-phase listeners on window.
    for (const t of ["mousedown", "touchstart", "mouseup", "click"]) {
      const l = () => seen.push(t);
      window.addEventListener(t, l);
      cleanup.push(() => window.removeEventListener(t, l));
    }
    let clicks = 0;
    button.addEventListener("click", () => clicks++);
    cleanup.push(() => { action.destroy(); button.remove(); });
    return { button, seen, clicks: () => clicks };
  }

  it("stops mousedown and touchstart before they reach window", () => {
    const { button, seen } = setup();
    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    button.dispatchEvent(new Event("touchstart", { bubbles: true }));
    expect(seen).toEqual([]);
  });

  it("lets the button's own click and the release through", () => {
    const { button, seen, clicks } = setup();
    button.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    button.click();
    expect(clicks()).toBe(1);
    expect(seen).toEqual(["mouseup", "click"]);
  });
});
