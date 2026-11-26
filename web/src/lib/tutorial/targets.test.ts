/**
 * The tutorial's target registry: which control the pointer goes to.
 *
 * The rule under test is "the deepest target that is actually ON TOP" — a
 * mounted control that something else covers is not a target, because pointing
 * at it would point at whatever covers it and lock the player out of it.
 */

import { afterEach, describe, expect, it } from "vitest";
import { clearTargets, insetRect, pickTarget, probeTarget, projectWorldRect, registerTarget, tutTarget } from "./targets";

afterEach(() => clearTargets());

const rect = (left: number, top: number, width = 40, height = 20) => ({ left, top, width, height });
/** A fake element standing for whatever `elementFromPoint` would return. */
const el = (name: string) => ({ name }) as unknown as Element;

describe("probeTarget", () => {
  it("finds a target whose centre is the target itself", () => {
    const me = el("x10");
    registerTarget("summon-x10", () => ({ rect: rect(10, 10), hits: (e) => e === me, ready: true }));
    expect(probeTarget("summon-x10", () => me)).toEqual(rect(10, 10));
  });

  // The x10 button stays mounted under the summon ritual; the ritual's canvas
  // is what sits at its centre then.
  it("ignores a target something else covers", () => {
    const me = el("x10");
    const ritual = el("ritual-canvas");
    registerTarget("summon-x10", () => ({ rect: rect(10, 10), hits: (e) => e === me, ready: true }));
    expect(probeTarget("summon-x10", () => ritual)).toBeNull();
  });

  it("ignores a target that is not ready yet", () => {
    const me = el("start");
    registerTarget("prep-start", () => ({ rect: rect(10, 10), hits: (e) => e === me, ready: false }));
    expect(probeTarget("prep-start", () => me)).toBeNull();
  });

  it("ignores a target that is off screen or has no size", () => {
    const me = el("a");
    registerTarget("a", () => ({ rect: rect(-500, 10), hits: () => true, ready: true }));
    registerTarget("b", () => ({ rect: rect(10, 10, 0, 0), hits: () => true, ready: true }));
    expect(probeTarget("a", () => me)).toBeNull();
    expect(probeTarget("b", () => me)).toBeNull();
  });

  it("stops finding a target once it unregisters", () => {
    const off = registerTarget("a", () => ({ rect: rect(10, 10), hits: () => true, ready: true }));
    off();
    expect(probeTarget("a", () => el("a"))).toBeNull();
  });
});

describe("pickTarget", () => {
  it("prefers the DEEPEST visible target of the path", () => {
    registerTarget("nav-dungeons", () => ({ rect: rect(10, 10), hits: () => true, ready: true }));
    registerTarget("stage-1", () => ({ rect: rect(100, 100), hits: () => true, ready: true }));
    expect(pickTarget(["nav-dungeons", "stage-1"], () => el("any"))?.id).toBe("stage-1");
  });

  // A player who closes the Summon screen before pressing x10 is pointed back
  // at the platform, not left with nothing.
  it("falls back to a shallower target when the deeper one is gone", () => {
    registerTarget("village-summon", () => ({ rect: rect(10, 10), hits: () => true, ready: true }));
    expect(pickTarget(["village-summon", "summon-x10"], () => el("any"))?.id).toBe("village-summon");
  });

  it("returns null when nothing on the path is on screen", () => {
    expect(pickTarget(["a", "b"], () => null)).toBeNull();
  });
});

describe("tutTarget (DOM action)", () => {
  it("registers the node, follows `ready`, and unregisters on destroy", () => {
    const node = document.createElement("button");
    node.getBoundingClientRect = () => ({ ...rect(10, 10), right: 50, bottom: 30, x: 10, y: 10, toJSON() {} }) as DOMRect;
    const action = tutTarget(node, { id: "prep-start", ready: false });
    expect(probeTarget("prep-start", () => node)).toBeNull();

    action.update({ id: "prep-start", ready: true });
    expect(probeTarget("prep-start", () => node)).not.toBeNull();

    action.destroy();
    expect(probeTarget("prep-start", () => node)).toBeNull();
  });

  it("moves the registration when the id changes, and drops it for null", () => {
    const node = document.createElement("button");
    node.getBoundingClientRect = () => ({ ...rect(10, 10), right: 50, bottom: 30, x: 10, y: 10, toJSON() {} }) as DOMRect;
    const action = tutTarget(node, "prep-roster");
    action.update(null);
    expect(probeTarget("prep-roster", () => node)).toBeNull();
    action.update("prep-roster");
    expect(probeTarget("prep-roster", () => node)).not.toBeNull();
    action.destroy();
  });

  // The Heroes bar's first tile is "Select a Hero." for the earlier steps and,
  // when its hero can unlock a spell, the skill step's hero tile too.
  it("registers one control under every id of a list, each with its own readiness", () => {
    const node = document.createElement("button");
    node.getBoundingClientRect = () => ({ ...rect(10, 10), right: 50, bottom: 30, x: 10, y: 10, toJSON() {} }) as DOMRect;
    const action = tutTarget(node, ["heroes-hero", { id: "heroes-hero-skill", ready: false }, null]);
    expect(probeTarget("heroes-hero", () => node)).not.toBeNull();
    expect(probeTarget("heroes-hero-skill", () => node)).toBeNull();

    action.update(["heroes-hero", { id: "heroes-hero-skill", ready: true }, null]);
    expect(probeTarget("heroes-hero-skill", () => node)).not.toBeNull();

    action.update([null, { id: "heroes-hero-skill", ready: true }]);
    expect(probeTarget("heroes-hero", () => node)).toBeNull();
    expect(probeTarget("heroes-hero-skill", () => node)).not.toBeNull();

    action.destroy();
    expect(probeTarget("heroes-hero-skill", () => node)).toBeNull();
  });
});

describe("insetRect (a control drawn wider than it looks)", () => {
  // The Heroes tabs are 210px frames with only the left 150px visible; the rest
  // is under the panel beside them. Pointing at the frame put the ring's right
  // edge under that panel, so the trim is in fractions of the frame's own width.
  const TRIM = (210 - 150) / 210;

  it("trims the named side only, as a fraction of the box's own size", () => {
    expect(insetRect({ left: 100, top: 50, width: 210, height: 60 }, { right: TRIM }))
      .toEqual({ left: 100, top: 50, width: 150, height: 60 });
    expect(insetRect({ left: 100, top: 50, width: 210, height: 60 }, { left: TRIM }))
      .toEqual({ left: 160, top: 50, width: 150, height: 60 });
  });

  it("leaves a rect alone with no inset, and never collapses one", () => {
    const r = { left: 0, top: 0, width: 210, height: 60 };
    expect(insetRect(r)).toEqual(r);
    expect(insetRect(r, { left: 0.9, right: 0.9 }).width).toBe(1);
  });

  // What the pointer draws around narrows; what counts as the target does not.
  it("narrows the drawn rect while the whole node still hits", () => {
    const node = document.createElement("button");
    node.getBoundingClientRect = () =>
      ({ left: 100, top: 50, width: 210, height: 60, right: 310, bottom: 110, x: 100, y: 50, toJSON() {} }) as DOMRect;
    const inner = document.createElement("span");
    node.appendChild(inner);
    const action = tutTarget(node, { id: "heroes-favorite", inset: { right: TRIM } });
    try {
      expect(probeTarget("heroes-favorite", () => node)).toEqual({ left: 100, top: 50, width: 150, height: 60 });
      // A child at the trimmed-off side is still this target's own element.
      expect(probeTarget("heroes-favorite", () => inner)).not.toBeNull();
    } finally {
      action.destroy();
    }
  });
});

describe("projectWorldRect", () => {
  it("maps a world rect through a zoomed, scrolled camera and a scaled canvas", () => {
    // Camera zoom 2 showing the world from (100, 50); the 800x600 game is
    // drawn into a 400x300 CSS box at (20, 30) — half size.
    const out = projectWorldRect(
      rect(150, 70, 10, 10),
      { x: 0, y: 0, zoom: 2, worldView: { x: 100, y: 50 } },
      rect(20, 30, 400, 300),
      { width: 800, height: 600 },
    );
    // (150-100)*2 = 100 game px -> 50 CSS px, + 20 = 70. (70-50)*2 = 40 -> 20, + 30 = 50.
    expect(out).toEqual({ left: 70, top: 50, width: 10, height: 10 });
  });

  // ENVELOP oversizes the canvas past the window; its box starts off screen.
  it("follows a canvas box that starts off screen", () => {
    const out = projectWorldRect(
      rect(0, 0, 100, 100),
      { x: 0, y: 0, zoom: 1, worldView: { x: 0, y: 0 } },
      rect(-200, -100, 1600, 1200),
      { width: 800, height: 600 },
    );
    expect(out).toEqual({ left: -200, top: -100, width: 200, height: 200 });
  });
});
