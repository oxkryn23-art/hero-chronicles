/**
 * The audio engine, tested where there is no audio.
 *
 * jsdom has NO Web Audio API at all, which is exactly why the engine keeps
 * everything that touches the platform behind `Output`. What is asserted here
 * is the part that actually goes wrong — which cue, which bus, which gain,
 * and the three failure modes that are silent by nature:
 *
 *   - a browser that will not let sound play yet, and music asked for before
 *     it will. Get this wrong and music never plays after a reload, with no
 *     error anywhere, and the engine looks broken rather than blocked.
 *   - a file that is missing. It must go quiet, not throw, and not ask again.
 *   - no Web Audio at all. Everything must be a no-op.
 */
import { describe, it, expect, vi, afterAll, beforeAll } from "vitest";
import { AudioEngine, silentOutput, sliderToGain, type Output, type PlayRequest } from "./engine";
import { CUES, equipCue, summonCue, type CueId } from "./cues";
import { CUE_CLIP, CUE_LEVEL, DEFAULT_MUSIC_SLIDER, DEFAULT_SOUND_SLIDER, ERROR_COOLDOWN_MS, MUSIC_CHANNEL, SFX_CHANNEL, UI_OF_SFX } from "./levels";
import { defaultSettings } from "../settingsStore";
import { setPlaceholderTones, _resetPlaceholderCacheForTests } from "./placeholders";

/**
 * This file is about LOOP MECHANICS — remembered, swapped, ducked, resumed —
 * and it needs music cues that make a sound the moment they are asked for.
 * Placeholders - and, since 2026-10-02, a file that has not decoded yet - are
 * silent by default (placeholders.ts). So the tones are switched on for this
 * file, deliberately and visibly, rather than the tests being rewritten around
 * the silence. That the gate itself works is placeholders.test.ts's job.
 */
beforeAll(() => setPlaceholderTones(true));
afterAll(() => {
  setPlaceholderTones(false);
  _resetPlaceholderCacheForTests();
});

/** An Output that records instead of playing. The seam the whole file rests on. */
function fakeOutput(opts: { suspended?: boolean } = {}) {
  let suspended = opts.suspended ?? false;
  /** `buffered` is the half that matters once a cue has a real file: the
   *  engine hands the buffer in only when it has one, so this is how a test
   *  tells the placeholder tone from the recording. */
  const started: (PlayRequest & { buffered: boolean })[] = [];
  const stopped: PlayRequest[] = [];
  const gains = new Map<string, number>();
  const decodes: string[] = [];
  let master = 1;
  let decodeFails = false;
  const decoded: AudioBuffer = { duration: 1.9 } as AudioBuffer;

  const out: Output = {
    available: true,
    suspended: () => suspended,
    resume: async () => {
      suspended = false;
    },
    setBusGain: (bus, g) => gains.set(bus, g),
    setMasterGain: (g) => {
      master = g;
    },
    start: (req, _tone, buffer) => {
      started.push({ ...req, buffered: !!buffer });
      return () => stopped.push(req);
    },
    decode: async (url) => {
      decodes.push(url);
      if (decodeFails) throw new Error("404");
      return decoded;
    },
  };
  return {
    out,
    started,
    stopped,
    decodes,
    gains,
    getMaster: () => master,
    unlockPlatform: () => (suspended = false),
    lockPlatform: () => (suspended = true),
    failDecodes: () => (decodeFails = true),
  };
}

describe("volume", () => {
  it("maps a slider perceptually, not linearly", () => {
    // A linear slider spends its top half sounding identical. Squared is the
    // cheap approximation of how loudness is actually heard.
    expect(sliderToGain(100)).toBe(1);
    expect(sliderToGain(0)).toBe(0);
    expect(sliderToGain(50)).toBe(0.25);
    expect(sliderToGain(150), "clamped").toBe(1);
    expect(sliderToGain(-5), "clamped").toBe(0);
  });

  it("music and effects move independently, and ui rides effects", () => {
    // Three buses, two sliders. `ui` at a fraction of `sound` because clicks
    // are the sound a player hears most and wants least.
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out, music: 100, sound: 100 });
    e.setVolumes(0, 100);
    expect(f.gains.get("music")).toBe(0);
    expect(f.gains.get("sfx")).toBeCloseTo(SFX_CHANNEL, 9);
    expect(f.gains.get("ui")).toBeCloseTo(SFX_CHANNEL * UI_OF_SFX, 9);
    expect(f.gains.get("ui")!).toBeLessThan(f.gains.get("sfx")!);
  });

  it("each channel's level is what levels.ts says, under the player's slider", () => {
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out, music: 100, sound: 100 });
    expect(f.gains.get("music")).toBeCloseTo(MUSIC_CHANNEL, 9);
    e.setVolumes(50, 50);
    expect(f.gains.get("music")).toBeCloseTo(0.25 * MUSIC_CHANNEL, 9);
    expect(f.gains.get("sfx")).toBeCloseTo(0.25 * SFX_CHANNEL, 9);
  });

  it("a new player starts at full, and full is the channel level", () => {
    // The sliders only turn down (the developer, 2026-10-02).
    expect(defaultSettings()).toMatchObject({ music: DEFAULT_MUSIC_SLIDER, sound: DEFAULT_SOUND_SLIDER });
    expect(DEFAULT_MUSIC_SLIDER).toBe(100);
    expect(DEFAULT_SOUND_SLIDER).toBe(100);
  });

  it("the new music at the defaults is ~3 dB under what was heard before", () => {
    // The measured loudness the constant is derived from (levels.ts):
    // yesterday's village loop at the old default slider of 70, and the
    // package's village loop at the new default of 100. If MUSIC_CHANNEL is
    // changed without redoing that sum, this says by how much it is off.
    const db = (g: number) => 20 * Math.log10(g);
    const before = -15.6 + db(sliderToGain(70));
    const after = -20.0 + db(sliderToGain(100) * MUSIC_CHANNEL);
    expect(after - before).toBeCloseTo(-3, 1);
    // ...and the effects at the new default sound as they did at the old one.
    expect(sliderToGain(100) * SFX_CHANNEL).toBeCloseTo(sliderToGain(80), 9);
  });
});

describe("two multipliers on the music bus", () => {
  // They exist as a PAIR on purpose. The tutorial wants the bed quiet for its
  // whole length, and it walks the player through the summon screen, which
  // ducks on entry and restores to FULL when it is destroyed. One shared
  // multiplier would mean that restore un-quiets a tutorial still running —
  // which is the bug, not a detail of the implementation.
  it("a screen's duck and a condition's dim multiply, and neither cancels the other", () => {
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out, music: 100, sound: 100 });

    e.setMusicDim(0.16, 0); // the tutorial starts
    expect(f.gains.get("music")).toBeCloseTo(MUSIC_CHANNEL * 0.16, 5);

    e.duckMusic(0.7, 0); // the player walks onto the summon platform
    expect(f.gains.get("music")).toBeCloseTo(MUSIC_CHANNEL * 0.16 * 0.7, 5);

    e.duckMusic(1, 0); // the summon screen is destroyed and restores to full
    expect(f.gains.get("music"), "the tutorial has not ended").toBeCloseTo(MUSIC_CHANNEL * 0.16, 5);

    e.setMusicDim(1, 0); // the tutorial ends: the volume is the player's again
    expect(f.gains.get("music")).toBeCloseTo(MUSIC_CHANNEL, 9);
  });

  it("the player's slider still owns the ceiling while both are applied", () => {
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out, music: 100, sound: 100 });
    e.setMusicDim(0.16, 0);
    e.duckMusic(0.5, 0);
    // Moving the slider must not drop either multiplier — the same reason the
    // duck survives a slider move (see setVolumes).
    e.setVolumes(50, 100);
    expect(f.gains.get("music")).toBeCloseTo(sliderToGain(50) * MUSIC_CHANNEL * 0.16 * 0.5, 5);
  });
});

describe("the browser will not let sound play yet", () => {
  it("a loop asked for before the unlock plays AFTER it", async () => {
    // The one that would otherwise look like a broken engine: an AudioContext
    // starts suspended until the player interacts, so the music the village
    // asks for on mount cannot start. Dropping it would mean silence for ever
    // after a reload, with nothing logged.
    const f = fakeOutput({ suspended: true });
    const e = new AudioEngine({ output: f.out });

    e.playLoop("music.village");
    expect(f.started, "nothing can start while the platform is suspended").toEqual([]);

    await e.unlock();
    expect(f.started.length, "nothing started after the unlock").toBeGreaterThan(0);
    // Every start is the village loop on the music bus. Not a count: a cue
    // with a real file legitimately starts twice — the placeholder, then the
    // recording once it has decoded. See the swap test below.
    for (const r of f.started) {
      expect(r.cue).toBe("music.village");
      expect(r.loop).toBe(true);
      expect(r.bus).toBe("music");
    }
  });

  it("one-shots asked for while suspended are simply dropped", () => {
    // Unlike music, a click from before the unlock is stale by the time sound
    // is allowed — playing it late would be worse than not playing it.
    const f = fakeOutput({ suspended: true });
    const e = new AudioEngine({ output: f.out });
    e.play("ui.click");
    expect(f.started).toEqual([]);
  });

  it("the remembered loop is the LAST one asked for, not the first", async () => {
    const f = fakeOutput({ suspended: true });
    const e = new AudioEngine({ output: f.out });
    e.playLoop("music.village");
    e.playLoop("music.combat");
    await e.unlock();
    // The tone, then the file once decoded - but only ever the combat track.
    expect(new Set(f.started.map((r) => r.cue))).toEqual(new Set(["music.combat"]));
  });

  it("unlocking twice does not start the music twice", async () => {
    const f = fakeOutput({ suspended: true });
    const e = new AudioEngine({ output: f.out });
    e.playLoop("music.village");
    await e.unlock();
    const afterFirst = f.started.length;
    await e.unlock();
    // Counted against the first unlock rather than against 1, because the
    // first one legitimately starts the placeholder and then the decoded file.
    // What must not happen is a SECOND unlock adding anything.
    expect(f.started.length).toBe(afterFirst);
  });

  it("clearing forgets it, so leaving a screen does not bring its music back", async () => {
    const f = fakeOutput({ suspended: true });
    const e = new AudioEngine({ output: f.out });
    e.playLoop("music.village");
    e.clearLoop();
    await e.unlock();
    expect(f.started).toEqual([]);
  });
});

describe("switching the looping track", () => {
  it("stops the old one and starts the new", () => {
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out });
    e.playLoop("music.village");
    e.playLoop("music.combat");
    expect(f.stopped.map((r) => r.cue)).toEqual(["music.village"]);
    expect(f.started.map((r) => r.cue)).toEqual(["music.village", "music.combat"]);
  });

  it("asking for the track already playing changes nothing", () => {
    // App.svelte drives this from an effect that re-runs freely, so a restart
    // per keystroke would be an audible stutter.
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out });
    e.playLoop("music.village");
    e.playLoop("music.village");
    e.playLoop("music.village");
    expect(f.started).toHaveLength(1);
    expect(f.stopped).toEqual([]);
  });
});

describe("the tab goes to the background", () => {
  it("ducks everything at once, whatever is playing", () => {
    // One gain above the whole graph, which is the reason for the graph: a
    // battle can have a dozen sounds in flight and none of them has to know.
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out });
    e.playLoop("music.combat");
    e.play("battle.hit.melee");
    e.play("battle.crit");
    e.play("battle.death");
    expect(f.started.length).toBeGreaterThan(3);

    e.setHidden(true);
    expect(f.getMaster()).toBe(0);
    e.setHidden(false);
    expect(f.getMaster()).toBe(1);
  });

  it("ducks rather than stops, so the fight is not paused with it", () => {
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out });
    e.playLoop("music.combat");
    e.setHidden(true);
    expect(f.stopped, "nothing is stopped — the battle keeps running").toEqual([]);
  });
});

describe("a cue that HAS a file", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("swaps a running loop from the placeholder to the recording", async () => {
    // The gap that made the first real track inaudible. `warm` runs AFTER
    // `start`, so the first play of any cue is the placeholder and the file is
    // for the next one — which is right for a click and wrong for music: the
    // village loop starts once and runs all session, so "the next one" never
    // comes and the drone would play over the real track's own download.
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out });
    e.playLoop("music.village");
    expect(f.started.map((r) => r.buffered), "the placeholder goes first").toEqual([false]);
    await settle();
    expect(f.started.map((r) => r.buffered), "the recording replaces it").toEqual([false, true]);
    // ...and the placeholder is STOPPED, not left running underneath it
    expect(f.stopped.map((r) => r.cue)).toEqual(["music.village"]);
  });

  it("leaves a one-shot alone, because restarting it would double it", async () => {
    // The inverse, and the reason this is not simply "restart on decode": a
    // 40ms blip that is already sounding must not be cut off and played again.
    const cue = CUES["ui.click"] as { file?: string };
    const before = cue.file;
    cue.file = "click.ogg";
    try {
      const f = fakeOutput();
      const e = new AudioEngine({ output: f.out });
      e.play("ui.click");
      await settle();
      expect(f.started.map((r) => r.buffered)).toEqual([false]);
      expect(f.stopped).toEqual([]);
      // the NEXT one gets the file, which is the behaviour a one-shot wants
      e.play("ui.click");
      expect(f.started.map((r) => r.buffered)).toEqual([false, true]);
    } finally {
      if (before === undefined) delete cue.file;
      else cue.file = before;
    }
  });

  it("does not swap a loop that has since been switched away", async () => {
    // The decode lands late. If it restarted whatever it was asked for rather
    // than checking what is playing NOW, walking into a battle before the
    // village track finished downloading would put the village music back.
    const f = fakeOutput();
    const e = new AudioEngine({ output: f.out });
    e.playLoop("music.village");
    e.playLoop("music.combat");
    await settle();
    // The combat track may swap to its own file; the village never comes back.
    expect(f.started.filter((r) => r.cue === "music.village")).toHaveLength(1);
    expect(f.started.at(-1)!.cue).toBe("music.combat");
  });
});

describe("a file that is not there", () => {
  /**
   * No cue ships with a `file` yet — they are all placeholders — so the test
   * gives one a file for the duration. That is the same code path a real
   * asset takes, and it is the only way to exercise the failure before the
   * first asset lands, which is precisely when it would go unnoticed.
   */
  async function withBrokenFile(fn: (e: AudioEngine, f: ReturnType<typeof fakeOutput>) => Promise<void>) {
    const cue = CUES["ui.click"] as { file?: string };
    const before = cue.file;
    cue.file = "definitely-not-there.ogg";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const f = fakeOutput();
      f.failDecodes();
      await fn(new AudioEngine({ output: f.out }), f);
    } finally {
      if (before === undefined) delete cue.file;
      else cue.file = before;
      warn.mockRestore();
    }
  }

  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("is fetched ONCE however many times the cue plays", async () => {
    // Retrying per play would turn one missing asset into a request per sword
    // swing — the failure mode that is invisible until someone opens devtools.
    await withBrokenFile(async (e, f) => {
      for (let i = 0; i < 12; i++) {
        e.play("ui.click");
        await settle();
      }
      expect(f.decodes, "one attempt, not twelve").toHaveLength(1);
      expect(e.isBroken("ui.click")).toBe(true);
    });
  });

  it("goes on playing the placeholder rather than falling silent", async () => {
    await withBrokenFile(async (e, f) => {
      for (let i = 0; i < 5; i++) {
        e.play("ui.click");
        await settle();
      }
      expect(f.started, "every play still made a sound").toHaveLength(5);
    });
  });

  it("says which file, once, so it can be found", async () => {
    await withBrokenFile(async (e) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      e.play("ui.click");
      await settle();
      e.play("ui.click");
      await settle();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain("definitely-not-there.ogg");
      warn.mockRestore();
    });
  });

  it("a working file is fetched once and then reused", async () => {
    const cue = CUES["ui.click"] as { file?: string };
    const before = cue.file;
    cue.file = "fine.ogg";
    try {
      const f = fakeOutput();
      const e = new AudioEngine({ output: f.out });
      for (let i = 0; i < 6; i++) {
        e.play("ui.click");
        await new Promise((r) => setTimeout(r, 0));
      }
      expect(f.decodes).toEqual(["/audio/fine.ogg"]);
      expect(e.isBroken("ui.click")).toBe(false);
    } finally {
      if (before === undefined) delete cue.file;
      else cue.file = before;
    }
  });
});

describe("no Web Audio at all", () => {
  it("every call is a silent no-op and nothing throws", async () => {
    // jsdom, an old browser, a server render. The engine must not be the
    // reason a page breaks.
    const e = new AudioEngine({ output: silentOutput() });
    expect(() => {
      e.play("ui.click");
      e.playLoop("music.village");
      e.stopLoop();
      e.clearLoop();
      e.setHidden(true);
      e.setVolumes(50, 50);
    }).not.toThrow();
    await expect(e.unlock()).resolves.toBeUndefined();
  });

  it("the default engine in this environment is the silent one", () => {
    // jsdom really has no AudioContext — if it ever gains one, this test says
    // so rather than the suite quietly starting to exercise a different path.
    expect((window as { AudioContext?: unknown }).AudioContext).toBeUndefined();
    expect(() => new AudioEngine().play("ui.click")).not.toThrow();
  });
});

describe("the cue table", () => {
  it("every cue has a placeholder, so nothing is silent by omission", () => {
    for (const [id, cue] of Object.entries(CUES)) {
      expect(cue.tone.freq.length, id).toBeGreaterThan(0);
      expect(cue.tone.peak, id).toBeGreaterThan(0);
      expect(["music", "sfx", "ui"], id).toContain(cue.bus);
    }
  });

  it("placeholders are square or saw — they must not be mistaken for finished", () => {
    // The point of the placeholder is that nobody has to ask whether a cue is
    // done. A sine would sound like an attempt; these sound like a test tone.
    for (const [id, cue] of Object.entries(CUES)) {
      expect(["square", "sawtooth"], id).toContain(cue.tone.type);
    }
  });

  it("only the background tracks loop, and they are on the music bus", () => {
    for (const [id, cue] of Object.entries(CUES)) {
      if (cue.tone.loop) expect(cue.bus, id).toBe("music");
    }
    // Named outright: a looping one-shot would be a victory that never ends.
    const loops = Object.entries(CUES).filter(([, c]) => c.tone.loop).map(([id]) => id).sort();
    expect(loops).toEqual(["music.combat", "music.village", "music.worldmap"]);
    // ...and the music channel is the loops' alone.
    const onMusic = Object.entries(CUES).filter(([, c]) => c.bus === "music").map(([id]) => id).sort();
    expect(onMusic).toEqual(loops);
  });

  it("victory, defeat and level-up are effects since the package, on the sound slider", () => {
    for (const id of ["battle.victory", "battle.defeat", "reward.levelup"] as const) {
      expect(CUES[id].bus, id).toBe("sfx");
    }
  });

  it("every rarity has its own reveal, and an unknown one still answers", () => {
    const ids = ["common", "rare", "epic", "legendary", "mythical"].map(summonCue);
    expect(new Set(ids).size, "five rarities, five sounds").toBe(5);
    for (const id of ids) expect(CUES[id]).toBeDefined();
    expect(summonCue("something-new"), "an unknown rarity is not a crash").toBe("summon.common");
  });
});

/** A file cue, played through an engine whose output records starts and stops. */
function engineWithFiles() {
  const f = fakeOutput();
  const e = new AudioEngine({ output: f.out, music: 100, sound: 100 });
  return { f, e };
}
const settleAll = () => new Promise((r) => setTimeout(r, 0));

describe("the package's cues (2026-10-02)", () => {
  it("every file the package delivers is on a cue, under its own name", () => {
    const files = Object.values(CUES).map((c) => c.file).filter(Boolean);
    for (const name of [
      "music_village.ogg", "music_world_map.ogg", "music_combat.ogg", "sfx_ui_error.ogg", "sfx_buy.ogg", "sfx_sell.ogg",
      "sfx_equip_weapon_warrior.ogg", "sfx_equip_weapon_hunter.ogg", "sfx_equip_weapon_mage.ogg", "sfx_equip_ring.ogg",
      "sfx_equip_armor_warrior.ogg", "sfx_equip_armor.ogg", "sfx_upgrade_success.ogg", "sfx_upgrade_fail.ogg",
      "sfx_victory.ogg", "sfx_defeat.ogg", "sfx_claim.ogg", "sfx_reward_gold_p08.ogg", "sfx_reward_xp.ogg",
      "sfx_chest_open.ogg", "sfx_levelup.ogg", "sfx_notify.ogg", "sfx_team_slot.ogg", "sfx_battle_start.ogg", "sfx_text.ogg",
    ]) expect(files, name).toContain(name);
  });

  it("a cue's own level goes with it to the output, and the rest play at 1", () => {
    const { f, e } = engineWithFiles();
    for (const cue of ["reward.claim", "reward.levelup", "reward.gold", "reward.xp", "shop.buy"] as CueId[]) e.play(cue);
    const gainOf = (cue: CueId) => f.started.find((r) => r.cue === cue)?.gain;
    expect(gainOf("reward.claim")).toBe(0.6);
    expect(gainOf("reward.levelup")).toBe(0.6);
    expect(gainOf("reward.gold")).toBe(0.5);
    expect(gainOf("reward.xp")).toBe(0.5);
    expect(gainOf("shop.buy")).toBe(1);
    expect(e.effectiveVolume("reward.gold")).toBeCloseTo(SFX_CHANNEL * CUE_LEVEL["reward.gold"]!, 9);
  });

  it("the error sound: none within ERROR_COOLDOWN_MS of the last", () => {
    let now = 1000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      const { f, e } = engineWithFiles();
      expect(e.play("ui.error")).not.toBeNull();
      now += ERROR_COOLDOWN_MS - 1;
      expect(e.play("ui.error"), "too soon").toBeNull();
      now += 1;
      // The cooldown has passed - but the first one (a tone here, 0.18 s)
      // is still sounding, and the error is one at a time.
      expect(e.play("ui.error"), "still sounding").toBeNull();
      now += 1000;
      expect(e.play("ui.error")).not.toBeNull();
      expect(f.started.filter((r) => r.cue === "ui.error")).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("ten taps in a burst sound at most once per ERROR_COOLDOWN_MS", async () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      const { f, e } = engineWithFiles();
      e.play("ui.error"); // starts warming the file
      await settleAll();
      f.started.length = 0;
      now = 10_000;
      for (let i = 0; i < 10; i++) { e.play("ui.error"); now += 40; }
      // 400 ms of taps, a 140 ms recording: one per 160 ms (the sound's own
      // length plus the next tap), never two within 120 ms.
      const n = f.started.length;
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(Math.ceil(400 / ERROR_COOLDOWN_MS));
    } finally {
      clock.mockRestore();
    }
  });

  it("a one-at-a-time cue is dropped while it sounds, and plays once it has ended", () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      const { e } = engineWithFiles();
      expect(e.play("tutorial.text")).not.toBeNull();
      expect(e.play("tutorial.text")).toBeNull();
      now += 1000;
      expect(e.play("tutorial.text")).not.toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

  it("a detune goes with the cue to the output", () => {
    const { f, e } = engineWithFiles();
    e.play("tutorial.text", { detune: -37 });
    expect(f.started[0]!.detune).toBe(-37);
  });

  it("stopCue stops every instance of it still sounding, and nothing else", () => {
    const { f, e } = engineWithFiles();
    e.play("reward.gold");
    e.play("reward.xp");
    e.stopCue("reward.gold");
    expect(f.stopped.map((r) => r.cue)).toEqual(["reward.gold"]);
  });

  it("play hands back the decoded length once the file is in", async () => {
    const { e } = engineWithFiles();
    expect(e.play("reward.gold")!.duration, "the tone: no length").toBeNull();
    await settleAll();
    expect(e.duration("reward.gold")).toBe(1.9);
    expect(e.play("reward.gold")!.duration).toBe(1.9);
  });

  it("fadeOutLoop takes the music to silence and then stops it", () => {
    vi.useFakeTimers();
    try {
      const { f, e } = engineWithFiles();
      e.playLoop("music.combat");
      e.fadeOutLoop(600);
      expect(f.gains.get("music")).toBe(0);
      expect(e.currentLoop()).toBe("music.combat");
      vi.advanceTimersByTime(600);
      expect(f.stopped.map((r) => r.cue)).toContain("music.combat");
      expect(e.currentLoop()).toBeNull();
      // and the next track is back at the player's level
      expect(f.gains.get("music")).toBeCloseTo(MUSIC_CHANNEL, 9);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("equipCue", () => {
  const SLOTS = ["weapon", "helmet", "armor", "gloves", "boots", "ring"] as const;
  it("all 18 slot x class pairs of warrior, hunter and mage", () => {
    const want: Record<string, Record<(typeof SLOTS)[number], CueId>> = {
      warrior: { weapon: "equip.weapon.warrior", helmet: "equip.armor.warrior", armor: "equip.armor.warrior", gloves: "equip.armor.warrior", boots: "equip.armor.warrior", ring: "equip.ring" },
      hunter: { weapon: "equip.weapon.hunter", helmet: "equip.armor", armor: "equip.armor", gloves: "equip.armor", boots: "equip.armor", ring: "equip.ring" },
      mage: { weapon: "equip.weapon.mage", helmet: "equip.armor", armor: "equip.armor", gloves: "equip.armor", boots: "equip.armor", ring: "equip.ring" },
    };
    for (const cls of Object.keys(want)) for (const slot of SLOTS) expect(equipCue(slot, cls), `${cls} ${slot}`).toBe(want[cls]![slot]);
  });

  it("a cleric, or a hero with no class, takes the mage's weapon and the light armor", () => {
    for (const cls of ["cleric", null, undefined]) {
      expect(equipCue("weapon", cls)).toBe("equip.weapon.mage");
      expect(equipCue("boots", cls)).toBe("equip.armor");
      expect(equipCue("ring", cls)).toBe("equip.ring");
    }
  });
});

describe("a cue that plays only part of its file (CUE_CLIP, 2026-10-03)", () => {
  it("the chest's creak and glow go out as clips of the one file, the glow at its own level", () => {
    const { f, e } = engineWithFiles();
    e.play("reward.chest");
    e.play("reward.chest.glow");
    expect(CUES["reward.chest"].file).toBe(CUES["reward.chest.glow"].file);
    expect(f.started[0]!.clip).toEqual(CUE_CLIP["reward.chest"]);
    expect(f.started[1]!.clip).toEqual(CUE_CLIP["reward.chest.glow"]);
    expect(f.started[1]!.gain).toBe(CUE_LEVEL["reward.chest.glow"]);
    expect(CUE_LEVEL["reward.chest.glow"]!).toBeLessThan(1);
  });

  it("play reports the CLIP's length, not the file's", async () => {
    const { e } = engineWithFiles();
    e.play("reward.chest.glow");
    e.play("shop.buy");
    await settleAll();
    // the stand-in file is 1.9 s; the clip is shorter, and that is what lasts
    expect(e.play("reward.chest.glow")!.duration).toBe(CUE_CLIP["reward.chest.glow"]!.duration);
    expect(e.play("shop.buy")!.duration, "a cue without a clip: the file").toBe(1.9);
  });

  it("the clips lie inside the 3.12 s file, the creak before the glow", () => {
    const creak = CUE_CLIP["reward.chest"]!, glow = CUE_CLIP["reward.chest.glow"]!;
    expect(creak.offset + creak.duration).toBeLessThanOrEqual(glow.offset);
    expect(glow.offset + glow.duration).toBeLessThanOrEqual(3.12);
    for (const c of [creak, glow]) expect(c.fadeOut).toBeLessThanOrEqual(c.duration);
  });
});
