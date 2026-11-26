/**
 * The three rules the SETTINGS window's layout rests on.
 *
 * All three were behaviour in SettingsScene.js before the window moved to DOM
 * (2026-09-18), and each one was a bug there first: a button row that resized
 * itself mid-press, a volume that came back NaN, and a knob that jumped when
 * the pointer left the track.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BTN, TRACK, AUDIO, SIGN_OUT_LABEL,
  accountButtonWidth, clampVolume, volumeFromPointer,
} from "./settingsLayout";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("account button width", () => {
  // A stand-in for the browser's text measuring: one unit per character. The
  // rule under test is WHICH labels are measured, not how wide a glyph is.
  const measure = (t: string) => t.length;

  it("is the widest label the buttons could ever show, plus its padding", () => {
    const labels = [SIGN_OUT_LABEL, "A MUCH LONGER LABEL"];
    expect(accountButtonWidth(measure, labels)).toBe("A MUCH LONGER LABEL".length + BTN.padX * 2);
    expect(accountButtonWidth(measure, [SIGN_OUT_LABEL])).toBe(SIGN_OUT_LABEL.length + BTN.padX * 2);
  });
});

describe("clampVolume", () => {
  it("keeps a real value, rounded, inside 0-100", () => {
    expect(clampVolume(70)).toBe(70);
    expect(clampVolume(70.4)).toBe(70);
    expect(clampVolume(-5)).toBe(0);
    expect(clampVolume(140)).toBe(100);
  });

  it("reads a missing or broken setting as silence, never as NaN", () => {
    // NaN reached the slider's own `left: NaN%` and the row vanished.
    for (const bad of [undefined, null, "", "loud", {}, NaN]) {
      expect(clampVolume(bad)).toBe(0);
    }
  });
});

describe("volumeFromPointer", () => {
  it("maps the pointer across the track's own width", () => {
    expect(volumeFromPointer(300, 300, 400)).toBe(0);
    expect(volumeFromPointer(500, 300, 400)).toBe(50);
    expect(volumeFromPointer(700, 300, 400)).toBe(100);
  });

  it("clamps outside the track instead of running past it", () => {
    // The drag is tracked on the window, so the pointer spends most of a fast
    // drag off the end of the track.
    expect(volumeFromPointer(-9000, 300, 400)).toBe(0);
    expect(volumeFromPointer(9000, 300, 400)).toBe(100);
    expect(volumeFromPointer(500, 300, 0)).toBe(0); // before layout: no width yet
  });
});

describe("the window uses those metrics", () => {
  it("grabs the slider by a band, not by the 8px bar", () => {
    // The knob is centred on each end of the bar, so at 0 and at 100 its outer
    // half sits outside the bar entirely — TRACK.hitPad is what puts it back
    // in reach, and TRACK.hitH is what makes the bar grabbable at all.
    const window = read("src/lib/social/Settings.svelte");
    expect(window).toMatch(/class="st-track"[\s\S]{0,400}?style:height="\{TRACK\.hitH\}px"/);
    expect(window).toMatch(/style:--st-overhang="\{-TRACK\.hitPad\}px"/);
    expect(window).toMatch(/class="st-bar" style:height="\{TRACK\.h\}px"/);
    expect(TRACK.hitH).toBeGreaterThan(TRACK.h);
    expect(TRACK.hitPad).toBeGreaterThanOrEqual(TRACK.knobOuter);
  });

  it("gives the audio row room for the label, the shortest track and the value", () => {
    const window = read("src/lib/social/Settings.svelte");
    expect(window).toMatch(
      /style:min-width="\{AUDIO\.labelW \+ AUDIO\.minTrackW \+ AUDIO\.valueW\}px"/,
    );
    expect(AUDIO.minTrackW).toBeGreaterThan(0);
  });
});
