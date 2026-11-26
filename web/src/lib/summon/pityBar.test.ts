/**
 * The Summon screen's pity bar: its words at every point of the counter, and
 * its place above the platform (summon/pityBar.ts).
 */
import { describe, expect, it } from "vitest";
import { PITY_GAP, PITY_NEAR, pityBarTop, pityView, platformTopInBox } from "./pityBar";

describe("pityView", () => {
  it("says how many pulls are left, the guaranteed one included", () => {
    expect(pityView(11, 30)).toEqual({ text: "Legendary guaranteed in 19 pulls", remaining: 19, pct: 37, near: false });
    expect(pityView(0, 30)).toEqual({ text: "Legendary guaranteed in 30 pulls", remaining: 30, pct: 0, near: false });
  });

  it("names the next pull when it is the forced one (29/30), and at a full counter (30/30)", () => {
    // src/game/summon.ts forces the legendary when pityBefore + 1 >= threshold
    expect(pityView(29, 30)).toMatchObject({ text: "Legendary guaranteed next pull", remaining: 1, pct: 97, near: true });
    expect(pityView(30, 30)).toMatchObject({ text: "Legendary guaranteed next pull", remaining: 0, pct: 100, near: true });
  });

  it("draws the eye from PITY_NEAR pulls left, not one sooner", () => {
    expect(pityView(30 - PITY_NEAR, 30).near).toBe(true);
    expect(pityView(30 - PITY_NEAR - 1, 30).near).toBe(false);
  });

  it("keeps a counter past its threshold (or below 0) inside the bar", () => {
    expect(pityView(34, 30)).toMatchObject({ remaining: 0, pct: 100 });
    expect(pityView(-2, 30)).toMatchObject({ remaining: 30, pct: 0 });
  });
});

describe("platformTopInBox", () => {
  it("scales the platform's design top by how ENVELOP drew the canvas, from the canvas's own offset", () => {
    // a 1280x720 stage covering a 1020x564 window (1280x680 desktop): 0.797x, 5 px above the box
    const top = platformTopInBox({ offsetTop: -5, offsetHeight: 574 }, 720, { y: 382.5, displayHeight: 375, originY: 0.5 });
    expect(top).toBeCloseTo(-5 + 195 * (574 / 720), 6);
  });

  it("reads an image's origin, not a centred one by default", () => {
    expect(platformTopInBox({ offsetTop: 0, offsetHeight: 720 }, 720, { y: 100, displayHeight: 300, originY: 0 })).toBe(100);
  });

  it("has nothing to say before the canvas has a size", () => {
    expect(platformTopInBox({ offsetTop: 0, offsetHeight: 0 }, 720, { y: 400, displayHeight: 360, originY: 0.5 })).toBeNull();
  });
});

describe("pityBarTop", () => {
  it("stands the bar's bottom PITY_GAP above the platform", () => {
    expect(pityBarTop(300, 74, 58)).toBe(300 - PITY_GAP - 58);
  });

  it("never lifts it into the header, however little room the platform leaves", () => {
    expect(pityBarTop(120, 74, 58)).toBe(74 + PITY_GAP);
  });

  it("puts it under the header while no platform is drawn", () => {
    expect(pityBarTop(null, 58, 58)).toBe(58 + PITY_GAP);
  });
});
