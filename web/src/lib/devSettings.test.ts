/**
 * The rule this file exists for: a stored dev setting must not freeze the
 * source's value at the day it was saved.
 *
 * Every test here has a whole-object version that would pass it and still have
 * the bug, so they are written against the thing that actually failed — a knob
 * NOBODY touched, after the source changed underneath it.
 */

import { describe, it, expect } from "vitest";
import { overridesOf, toStore, fromStore } from "./devSettings";

const DEFAULTS = { count: 270, reach: 1, width: 1.55, height: 0.15, speed: 1 };
type S = typeof DEFAULTS;

describe("a changed default reaches someone who has used the tool", () => {
  it("an untouched knob follows the source when the source moves", () => {
    // THE BUG, in one test. Somebody tunes `speed` and nothing else. Later the
    // source's `count` changes. They must see the new count.
    const stored = JSON.stringify(toStore({ ...DEFAULTS, speed: 2.4 }, DEFAULTS));
    const laterDefaults: S = { ...DEFAULTS, count: 500 };
    const loaded = fromStore(laterDefaults, stored);
    expect(loaded.count, "the new default never arrived").toBe(500);
    expect(loaded.speed, "their own choice was lost").toBe(2.4);
  });

  it("stores only what differs, so there is nothing else to override with", () => {
    // The mechanism. A blob carrying every key overrides every default no
    // matter how carefully it is merged.
    expect(toStore({ ...DEFAULTS, speed: 2.4 }, DEFAULTS)).toEqual({ speed: 2.4 });
    expect(Object.keys(toStore(DEFAULTS, DEFAULTS))).toEqual([]);
  });

  it("a knob put back to the source's value stops being stored at all", () => {
    const tuned = { ...DEFAULTS, width: 2 };
    expect(toStore(tuned, DEFAULTS)).toEqual({ width: 2 });
    expect(toStore({ ...tuned, width: DEFAULTS.width }, DEFAULTS)).toEqual({});
  });
});

describe("overridesOf — what the tool has to show", () => {
  it("names the knobs that are not what the source says", () => {
    expect(overridesOf(DEFAULTS, DEFAULTS)).toEqual([]);
    expect(overridesOf({ ...DEFAULTS, reach: 9, height: 0.4 }, DEFAULTS)).toEqual(["reach", "height"]);
  });

  it("is ordered like the defaults, not like whatever was stored", () => {
    // So the UI marks knobs in the order it draws them.
    const out = overridesOf({ ...DEFAULTS, speed: 3, count: 10 }, DEFAULTS);
    expect(out).toEqual(["count", "speed"]);
  });
});

describe("fromStore — a saved blob cannot break the tool", () => {
  it("fills a knob added since the blob was written from the defaults", () => {
    // undefined in a shader uniform is a black screen with no error, so this
    // is the difference between a new knob and an unexplained blank canvas.
    const old = JSON.stringify({ speed: 2 });
    const withNewKnob = { ...DEFAULTS, drift: 0.3 };
    const loaded = fromStore(withNewKnob, old);
    expect(loaded.drift).toBe(0.3);
    expect(loaded.speed).toBe(2);
  });

  it("ignores anything that is not a finite number", () => {
    const junk = JSON.stringify({ count: "500", reach: null, width: NaN, height: Infinity, speed: 2 });
    const loaded = fromStore(DEFAULTS, junk);
    expect(loaded.count).toBe(DEFAULTS.count);
    expect(loaded.reach).toBe(DEFAULTS.reach);
    expect(loaded.width).toBe(DEFAULTS.width);
    expect(loaded.height).toBe(DEFAULTS.height);
    expect(loaded.speed).toBe(2);
  });

  it("ignores keys the defaults do not have", () => {
    const loaded = fromStore(DEFAULTS, JSON.stringify({ speed: 2, gone: 99 }));
    expect(Object.keys(loaded).sort()).toEqual(Object.keys(DEFAULTS).sort());
  });

  it("opens at the defaults rather than not opening", () => {
    expect(fromStore(DEFAULTS, null)).toEqual(DEFAULTS);
    expect(fromStore(DEFAULTS, "{not json")).toEqual(DEFAULTS);
    expect(fromStore(DEFAULTS, "[]")).toEqual(DEFAULTS);
  });

  it("does not hand back the same object it was given", () => {
    // The caller keeps DEFAULTS around to compare against; mutating the loaded
    // settings must not silently move the thing they are compared to.
    const loaded = fromStore(DEFAULTS, null);
    loaded.count = 1;
    expect(DEFAULTS.count).toBe(270);
  });
});
