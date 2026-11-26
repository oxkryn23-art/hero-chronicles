/**
 * A HOVER CUE SOUNDS ONCE PER BUTTON ENTERED, NOT ONCE PER INTERNAL BOUNDARY.
 *
 * WHAT HAPPENED. The delegated listeners in index.ts remembered the last
 * button hovered so that `pointerover` bubbling up from a child would not
 * replay the cue — and then disarmed that memory on any `pointerout` whose
 * target resolved to the same button. `pointerout` does not only fire on the
 * way out: crossing from a button's `<img>` to its `<span>` dispatches one
 * with BOTH of them inside that button. So an internal crossing disarmed the
 * guard and the very next `pointerover` played again.
 *
 * Measured in Chrome on the World screen's Adventure button before the fix:
 * entering it played the cue once, and four crossings between its icon and its
 * label played four more - one per crossing - with the pointer never leaving
 * the button. The event trace was
 *
 *     pointerout  target=IMG.ic   related=SPAN.lbl
 *     pointerover target=SPAN.lbl related=IMG.ic     <- played here
 *
 * which is the whole bug in two lines: the pointer went from one child to
 * another and the listener could not tell that from leaving.
 *
 * The structure under test is the real one: a button with an icon and a label
 * inside it, which is what every `.navbig` and `.navmini` in World.svelte is.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { installPointerCues } from "./index";
import type { CueId } from "./cues";

/** A button shaped like the ones in the HUD: an image and a label inside it. */
function hudButton(id: string): { btn: HTMLButtonElement; icon: HTMLElement; label: HTMLElement } {
  const btn = document.createElement("button");
  btn.id = id;
  const icon = document.createElement("img");
  const label = document.createElement("span");
  btn.append(icon, label);
  document.body.append(btn);
  return { btn, icon, label };
}

/**
 * The pair of events a real pointer crossing produces, in the order Chrome
 * sends them. Not one helper per event: sending `pointerover` without the
 * `pointerout` that precedes it is not a crossing, and a test built out of
 * half of one would pass whatever the listener did with the other half.
 */
function moveFrom(from: Node | null, to: Node, at: { x: number; y: number } = { x: 0, y: 0 }): void {
  const xy = { clientX: at.x, clientY: at.y };
  if (from) {
    from.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: to as Element, ...xy }));
  }
  to.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, relatedTarget: from as Element, ...xy }));
}

/** A pointer move with no boundary crossed - what re-arms a button once far enough away. */
function moveTo(x: number, y: number): void {
  document.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: y }));
}

/** jsdom lays nothing out, so every box is 0x0; give a button the box it would have. */
function placeAt(btn: Element, left: number, top: number, w: number, h: number): void {
  btn.getBoundingClientRect = () => ({
    left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON: () => ({}),
  }) as DOMRect;
}

describe("the delegated hover cue", () => {
  let played: CueId[];

  beforeEach(() => {
    document.body.innerHTML = "";
    // The array is captured AT INSTALL, not read through the outer binding:
    // every test installs another pair of listeners on the same `document`
    // and the old ones are never removed, so a sink that looked the variable
    // up would have every earlier test pushing into the current one's list.
    const mine: CueId[] = [];
    played = mine;
    installPointerCues(document, (cue) => mine.push(cue));
  });

  it("sounds once when the pointer enters a button", () => {
    const { icon } = hudButton("a");
    moveFrom(null, icon);
    expect(played).toEqual(["ui.hover"]);
  });

  it("stays silent while the pointer crosses between the button's own children", () => {
    // THE BUG. Four crossings inside one button, which is what "moving the
    // mouse slightly on a button" is.
    const { icon, label } = hudButton("a");
    moveFrom(null, icon);
    moveFrom(icon, label);
    moveFrom(label, icon);
    moveFrom(icon, label);
    moveFrom(label, icon);
    expect(played, "one cue per internal boundary is the spam this fixes").toEqual(["ui.hover"]);
  });

  it("sounds again after the pointer has really left and come back", () => {
    const { btn, icon } = hudButton("a");
    placeAt(btn, 0, 0, 100, 100);
    const outside = document.createElement("div");
    document.body.append(outside);
    moveFrom(null, icon, { x: 50, y: 50 });
    moveFrom(icon, outside, { x: 50, y: 101 });
    moveTo(50, 130);
    moveFrom(outside, icon, { x: 50, y: 99 });
    expect(played).toEqual(["ui.hover", "ui.hover"]);
  });

  /**
   * THE SECOND SPAM (2026-09-30): a button that lifts 2px on :hover, and a
   * pointer resting on its bottom edge. Each tiny move is a real pointerout
   * (the lifted button is no longer under the pointer) and a real pointerover
   * (it dropped back). Chrome sends exactly this pair, and before the fix
   * every pair played the cue.
   */
  it("stays silent while a lifting button bobs under a pointer at its edge", () => {
    const { btn, icon } = hudButton("a");
    placeAt(btn, 0, 0, 100, 100);
    const rail = document.createElement("div");
    document.body.append(rail);
    moveFrom(null, icon, { x: 50, y: 99 });
    for (let i = 0; i < 5; i++) {
      moveTo(50 + i, 99);
      moveFrom(icon, rail, { x: 50 + i, y: 99 });
      moveFrom(rail, icon, { x: 50 + i, y: 99 });
    }
    expect(played, "one cue per bob is the spam this fixes").toEqual(["ui.hover"]);
  });

  it("does not re-arm while the pointer stays within the margin of the box it left", () => {
    const { btn, icon } = hudButton("a");
    placeAt(btn, 0, 0, 100, 100);
    const outside = document.createElement("div");
    document.body.append(outside);
    moveFrom(null, icon, { x: 50, y: 50 });
    moveFrom(icon, outside, { x: 50, y: 101 });
    moveTo(50, 103);   // 3px out: still inside the 4px margin
    moveFrom(outside, icon, { x: 50, y: 99 });
    expect(played).toEqual(["ui.hover"]);
  });

  it("re-arms at once when the pointer leaves the page", () => {
    const { btn, icon } = hudButton("a");
    placeAt(btn, 0, 0, 100, 100);
    moveFrom(null, icon, { x: 50, y: 50 });
    icon.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: null, clientX: 50, clientY: 0 }));
    moveFrom(null, icon, { x: 50, y: 1 });
    expect(played).toEqual(["ui.hover", "ui.hover"]);
  });

  it("plays at once on another button, even while the first is still waiting to re-arm", () => {
    const a = hudButton("a");
    const b = hudButton("b");
    placeAt(a.btn, 0, 0, 100, 100);
    placeAt(b.btn, 0, 101, 100, 100);   // 1px below: well inside a's margin
    moveFrom(null, a.icon, { x: 50, y: 99 });
    moveFrom(a.icon, b.icon, { x: 50, y: 102 });
    moveFrom(b.icon, a.icon, { x: 50, y: 99 });
    expect(played).toEqual(["ui.hover", "ui.hover", "ui.hover"]);
  });

  it("sounds once per button when the pointer crosses from one to the next", () => {
    const a = hudButton("a");
    const b = hudButton("b");
    moveFrom(null, a.icon);
    moveFrom(a.label, b.icon);   // straight from one button's label into the next
    expect(played).toEqual(["ui.hover", "ui.hover"]);
  });

  it("is silent on touch, where a tap would otherwise play hover and click", () => {
    const { icon } = hudButton("a");
    const e = new MouseEvent("pointerover", { bubbles: true });
    Object.defineProperty(e, "pointerType", { value: "touch" });
    icon.dispatchEvent(e);
    expect(played).toEqual([]);
  });

  it("is silent on a disabled button", () => {
    const { btn, icon } = hudButton("a");
    btn.disabled = true;
    moveFrom(null, icon);
    expect(played).toEqual([]);
  });

  /**
   * INVERSE VERIFICATION, in the test rather than beside it: the same
   * crossings through a listener that disarms on ANY pointerout whose target
   * is in the button - the code as it was - must produce the spam. Without
   * this, the assertion above passes for a listener that never re-arms at all.
   */
  it("would spam, and would also go deaf, under the two obvious wrong rules", () => {
    const { icon, label } = hudButton("a");
    const outside = document.createElement("div");
    document.body.append(outside);

    const run = (rearm: (el: Element, to: Node | null) => boolean): CueId[] => {
      const out: CueId[] = [];
      let last: Element | null = null;
      const onOver = (e: Event) => {
        const el = (e.target as Element).closest("button");
        if (!el || el === last) return;
        last = el;
        out.push("ui.hover");
      };
      const onOut = (e: Event) => {
        const el = (e.target as Element).closest("button");
        if (el && el === last && rearm(el, (e as MouseEvent).relatedTarget as Node | null)) last = null;
      };
      document.addEventListener("pointerover", onOver, { capture: true });
      document.addEventListener("pointerout", onOut, { capture: true });
      moveFrom(null, icon);
      moveFrom(icon, label);
      moveFrom(label, icon);
      moveFrom(icon, outside);
      moveFrom(outside, icon);
      document.removeEventListener("pointerover", onOver, { capture: true });
      document.removeEventListener("pointerout", onOut, { capture: true });
      return out;
    };

    // The old rule: any pointerout on this button re-arms. Two internal
    // crossings plus the real return = four cues where there should be two.
    expect(run(() => true), "the old rule should spam").toHaveLength(4);
    // The other way to get it wrong: never re-arm. Coming back is then silent.
    expect(run(() => false), "never re-arming should go deaf").toHaveLength(1);
    // And the shipped rule sits between them.
    expect(run((el, to) => !(to && el.contains(to)))).toHaveLength(2);
  });
});
