import { describe, it, expect, beforeEach } from "vitest";
import { resolve } from "node:path";
import { sourceFiles } from "./test/sourceFiles";
import {
  defaultSettings,
  getSetting,
  getSettings,
  loadSettings,
  setSetting,
  SETTINGS_VERSION,
  subscribeSettings,
  _resetSettingsCacheForTests,
} from "./settingsStore";

// NOTE: this covers the store, not the windows that read it. The Profile and
// Settings windows were Phaser scenes when this was written and had no unit
// tests at all — no Phaser scene in this project does, since they need a real
// WebGL context and jsdom has none. They are DOM now (2026-09-18) and carry
// their own tests (settingsLayout.test.ts, profilePhoto.test.ts); this file
// still covers the one thing neither of them owns: the persisted store.

describe("settingsStore", () => {
  beforeEach(() => {
    localStorage.clear();
    _resetSettingsCacheForTests();
  });

  it("falls back to defaults when nothing is stored", () => {
    expect(loadSettings()).toEqual(defaultSettings());
  });

  it("reads the pre-existing audio keys the old DOM Settings wrote", () => {
    localStorage.setItem("hc_settings_version", String(SETTINGS_VERSION));
    localStorage.setItem("hc_music", "25");
    localStorage.setItem("hc_sound", "60");
    const s = loadSettings();
    expect(s.music).toBe(25);
    expect(s.sound).toBe(60);
  });

  it("clamps and rounds out-of-range / garbage volumes", () => {
    localStorage.setItem("hc_settings_version", String(SETTINGS_VERSION));
    localStorage.setItem("hc_music", "999");
    localStorage.setItem("hc_sound", "not-a-number");
    const s = loadSettings();
    expect(s.music).toBe(100);
    expect(s.sound).toBe(defaultSettings().sound);

    setSetting("music", -40 as never);
    expect(getSetting("music")).toBe(0);
  });

  it("persists a volume change to the same localStorage key", () => {
    loadSettings();
    setSetting("sound", 33);
    expect(localStorage.getItem("hc_sound")).toBe("33");
    _resetSettingsCacheForTests();
    expect(loadSettings().sound).toBe(33);
  });

  it("ignores, and leaves in place, every key the removed settings saved", () => {
    // A profile that pressed LOW, turned reduced motion on and skipped the
    // summon animation — all three things the removed switches could write.
    const removed: Record<string, string> = {
      hc_gfx_quality_v2: "LOW",
      hc_gfx_water_v2: "0",
      hc_gfx_particles_v2: "0",
      hc_gfx_fpscap_v2: "30",
      hc_gfx_aa_v2: "0",
      hc_gfx_reducedmotion_v2: "1",
      hc_gfx_skipsummon: "1",
    };
    for (const [k, v] of Object.entries(removed)) localStorage.setItem(k, v);
    // A surviving key beside them, stored as a non-default value, so this
    // cannot pass by a load that reads nothing at all.
    localStorage.setItem("hc_settings_version", String(SETTINGS_VERSION));
    localStorage.setItem("hc_music", "25");

    const s = loadSettings();
    expect(Object.keys(s).sort()).toEqual(["music", "sound"]);
    expect(s.music).toBe(25);

    setSetting("sound", 12);
    for (const [k, v] of Object.entries(removed)) expect(localStorage.getItem(k)).toBe(v);
  });

  it("no client code still reads a removed setting", () => {
    // world/Start.js and the .svelte scenes are not type-checked by this
    // suite. In plain JS a read of a removed key does not fail — it returns
    // undefined, which quietly means "off": the water gone, the ritual
    // skipped, for everyone.
    // From the repo, not from import.meta.url: vitest does not hand this file
    // a file:// URL (same note as auraPipeline.test.ts).
    const srcDir = resolve(process.cwd(), "src");
    const removed =
      /\b(getQuality|getSupersample|getFpsCap|setSettings|isEnabled|prefersReducedMotion|reducedMotion|skipSummonAnimation|killcamOn)\b|\b(?:getSetting|setSetting)\(\s*["'](quality|animatedWater|particles|fpsCap|antialiasing|killcam)["']/;
    const hits = sourceFiles(srcDir)
      .filter((f) => f.name !== "settingsStore.test.ts" && removed.test(f.text))
      .map((f) => f.path);
    expect(hits).toEqual([]);
  });

  describe("the one-time reset to the new defaults (version 2, 2026-10-03)", () => {
    it("a player with a saved volume gets BOTH back at 100, once", () => {
      localStorage.setItem("hc_music", "70");
      expect(loadSettings()).toEqual({ music: 100, sound: 100 });
      expect(localStorage.getItem("hc_music")).toBe("100");
      expect(localStorage.getItem("hc_sound")).toBe("100");
      expect(localStorage.getItem("hc_settings_version")).toBe("2");
    });

    it("a slider moved afterwards stays where it was put", () => {
      localStorage.setItem("hc_sound", "80");
      loadSettings();
      setSetting("music", 40);
      _resetSettingsCacheForTests();
      expect(loadSettings()).toEqual({ music: 40, sound: 100 });
    });

    it("a player who never moved a slider is left on the defaults, and marked done", () => {
      expect(loadSettings()).toEqual({ music: 100, sound: 100 });
      expect(localStorage.getItem("hc_music")).toBeNull();
      expect(localStorage.getItem("hc_settings_version")).toBe("2");
      // ...so a slider moved later is not reset on the next load either
      setSetting("sound", 30);
      _resetSettingsCacheForTests();
      expect(loadSettings().sound).toBe(30);
    });

    it("a browser already at version 2 keeps what it has", () => {
      localStorage.setItem("hc_settings_version", "2");
      localStorage.setItem("hc_music", "55");
      expect(loadSettings().music).toBe(55);
    });
  });

  it("notifies subscribers only on a real change", () => {
    loadSettings();
    let calls = 0;
    const off = subscribeSettings(() => { calls += 1; });
    setSetting("music", 42);
    setSetting("music", 42); // same value — no notification
    expect(calls).toBe(1);
    off();
    setSetting("music", 43);
    expect(calls).toBe(1);
    expect(getSettings().music).toBe(43);
  });
});
