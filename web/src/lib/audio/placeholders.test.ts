/**
 * A CUE WITH NO RECORDING MAKES NO SOUND.
 *
 * Some cues have a real file; the rest are square and saw test tones that
 * were always meant to be obviously unfinished — and were always audible,
 * which meant a synthetic drone buzzing under every fight and a beep for every
 * unfinished cue. They are off by default now and live behind a switch in the
 * developer's own dev row. Since the developer's package (2026-10-02) the same
 * switch covers a cue whose file has not loaded YET: off, it waits in silence
 * for its file rather than beeping.
 *
 * What is asserted is the thing that would go wrong: whether a VOICE is
 * started. The engine's Output seam records every start, so "did this make a
 * sound" is a count, not an opinion — the same seam engine.test.ts rests on.
 * The cue ids are picked out of CUES by whether they carry a `file`, not typed
 * in, so this keeps testing the real division after someone adds a recording.
 */
import { afterEach, describe, expect, it } from "vitest";
import { AudioEngine, type Output, type PlayRequest } from "./engine";
import { CUES, type CueId } from "./cues";
import { _resetPlaceholderCacheForTests, placeholderTonesOn, setPlaceholderTones } from "./placeholders";

/** An Output that records instead of playing — engine.test.ts's own seam.
 *  `buffered`: the recording was handed in, not the tone. */
function fakeOutput() {
  const started: (PlayRequest & { buffered: boolean })[] = [];
  const out: Output = {
    available: true,
    suspended: () => false,
    resume: async () => {},
    setBusGain: () => {},
    setMasterGain: () => {},
    start: (req, _tone, buffer) => {
      started.push({ ...req, buffered: !!buffer });
      return () => {};
    },
    decode: async () => ({ duration: 1 }) as AudioBuffer,
  };
  return { out, started };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

const ids = Object.keys(CUES) as CueId[];
const WITH_FILE = ids.filter((id) => CUES[id].file);
const WITHOUT_FILE = ids.filter((id) => !CUES[id].file);

afterEach(() => {
  setPlaceholderTones(false);
  _resetPlaceholderCacheForTests();
});

describe("the two kinds of cue", () => {
  it("there are some of each, or nothing below means anything", () => {
    expect(WITH_FILE.length).toBeGreaterThan(0);
    expect(WITHOUT_FILE.length).toBeGreaterThan(0);
  });

  it("every looping track has a recording", () => {
    // The complaint that started this: a synthetic drone under every fight.
    // Since the package (2026-10-02) no loop is a placeholder any more.
    const loops = ids.filter((id) => CUES[id].tone.loop);
    expect(loops.length).toBeGreaterThan(0);
    for (const id of loops) expect(CUES[id].file, id).toBeTruthy();
  });
});

describe("with the switch off (the default)", () => {
  it("is off when nothing has ever set it", () => {
    _resetPlaceholderCacheForTests();
    expect(placeholderTonesOn()).toBe(false);
  });

  it("a cue with no file starts no voice at all", () => {
    const { out, started } = fakeOutput();
    const e = new AudioEngine({ music: 100, sound: 100, output: out });
    for (const id of WITHOUT_FILE) e.play(id);
    expect(started).toEqual([]);
  });

  it("a cue WITH a file is silent until its file is in, then plays the file", async () => {
    const { out, started } = fakeOutput();
    const e = new AudioEngine({ music: 100, sound: 100, output: out });
    const shots = WITH_FILE.filter((id) => !CUES[id].tone.loop);
    for (const id of shots) e.play(id);
    expect(started, "no beep standing in for a recording").toEqual([]);
    await settle();
    for (const id of shots) e.play(id);
    expect(started.map((r) => r.cue)).toEqual(shots);
    expect(started.every((r) => r.buffered), "every one of them the recording").toBe(true);
  });

  it("a loop whose file is not in yet starts nothing - and then starts the file", async () => {
    // What must NOT happen: silencing the voice also forgetting the request,
    // which would leave the music off for good once the file arrives.
    const { out, started } = fakeOutput();
    const e = new AudioEngine({ music: 100, sound: 100, output: out });
    e.playLoop("music.combat");
    expect(started).toEqual([]);
    await settle();
    expect(started.map((r) => r.cue)).toEqual(["music.combat"]);
    expect(started[0]!.loop).toBe(true);
    expect(started[0]!.buffered).toBe(true);
  });

  it("a loop switched away from before its file came in does not start", async () => {
    const { out, started } = fakeOutput();
    const e = new AudioEngine({ music: 100, sound: 100, output: out });
    e.playLoop("music.village");
    e.clearLoop();
    await settle();
    expect(started).toEqual([]);
  });
});

describe("with the switch on", () => {
  it("every placeholder is audible again", () => {
    setPlaceholderTones(true);
    const { out, started } = fakeOutput();
    const e = new AudioEngine({ music: 100, sound: 100, output: out });
    for (const id of WITHOUT_FILE) e.play(id);
    expect(started.map((r) => r.cue)).toEqual(WITHOUT_FILE);
  });

  it("and the recordings are unaffected", () => {
    setPlaceholderTones(true);
    const { out, started } = fakeOutput();
    const e = new AudioEngine({ music: 100, sound: 100, output: out });
    for (const id of WITH_FILE) e.play(id);
    expect(started.map((r) => r.cue)).toEqual(WITH_FILE);
  });

  it("takes effect on the next sound, with no reload", () => {
    const { out, started } = fakeOutput();
    const e = new AudioEngine({ music: 100, sound: 100, output: out });
    e.play("ui.tab");
    expect(started).toEqual([]);
    setPlaceholderTones(true);
    e.play("ui.tab");
    expect(started).toHaveLength(1);
    setPlaceholderTones(false);
    e.play("ui.tab");
    expect(started).toHaveLength(1);
  });
});

describe("the switch itself", () => {
  it("persists across a fresh read", () => {
    setPlaceholderTones(true);
    _resetPlaceholderCacheForTests();
    expect(placeholderTonesOn()).toBe(true);
    setPlaceholderTones(false);
    _resetPlaceholderCacheForTests();
    expect(placeholderTonesOn()).toBe(false);
  });

  it("leaves no key behind when off", () => {
    setPlaceholderTones(true);
    expect(localStorage.getItem("hc_audio_placeholders")).toBe("1");
    setPlaceholderTones(false);
    expect(localStorage.getItem("hc_audio_placeholders")).toBeNull();
  });
});
