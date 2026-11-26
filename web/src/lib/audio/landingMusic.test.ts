import { describe, expect, it } from "vitest";
import {
  LANDING_FADE_IN_MS,
  LANDING_FADE_OUT_MS,
  LANDING_MUSIC_FILE,
  LANDING_MUSIC_KEY,
  LANDING_TOGGLE_FADE_MS,
  LandingMusic,
  type LandingAudio,
  type LandingMusicDeps,
} from "./landingMusic";

// The developer, 2026-10-12: the landing's own track, looping, faded in on the
// visitor's first press, a remembered switch, faded out into the game.

type Ramp = [string, number, number];
function fake(opts: { stored?: string | null; level?: number } = {}) {
  const ramps: Ramp[] = [];
  const sources: { loop: boolean; started: number; stopped: number; buffer: unknown }[] = [];
  const timers: (() => void)[] = [];
  const store = new Map<string, string>();
  if (opts.stored) store.set(LANDING_MUSIC_KEY, opts.stored);
  let state = "suspended";
  let fetched: string | null = null;
  let closed = false;
  const buffer = { duration: 80 } as AudioBuffer;
  const ctx = {
    currentTime: 10,
    get state() { return state; },
    resume: async () => { state = "running"; },
    close: async () => { closed = true; },
    decodeAudioData: async () => buffer,
    destination: {} as AudioNode,
    createGain: () => {
      const g = {
        value: 0,
        setValueAtTime: (v: number, t: number) => { ramps.push(["set", v, t]); g.value = v; },
        linearRampToValueAtTime: (v: number, t: number) => { ramps.push(["ramp", v, t]); g.value = v; },
        cancelScheduledValues: () => {},
      };
      return { gain: g, connect() {}, disconnect() {} } as unknown as GainNode;
    },
    createBufferSource: () => {
      const s = { loop: false, started: 0, stopped: 0, buffer: null as unknown, connect() {}, disconnect() {},
        start() { s.started++; }, stop() { s.stopped++; } };
      sources.push(s);
      return s as unknown as AudioBufferSourceNode;
    },
  } as unknown as LandingAudio;
  const deps: LandingMusicDeps = {
    makeContext: () => ctx,
    fetchFile: async (url) => { fetched = url; return new ArrayBuffer(8); },
    storage: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) },
    level: () => opts.level ?? 0.5,
    setTimeout: (fn) => { timers.push(fn); return 0; },
  };
  return {
    deps, ramps, sources, store,
    get fetched() { return fetched; },
    get closed() { return closed; },
    runTimers: () => { while (timers.length) timers.shift()!(); },
  };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("the landing page's music", () => {
  it("fetches its file on arrival and makes no sound before a press", async () => {
    const f = fake();
    const m = new LandingMusic(f.deps);
    m.arm();
    await settle();
    expect(f.fetched).toBe(LANDING_MUSIC_FILE);
    expect(f.sources).toHaveLength(0);
    expect(m.on).toBe(true); // nothing stored: on
  });

  it("the first press starts it looping, faded in from silence to the music level", async () => {
    const f = fake({ level: 0.42 });
    const m = new LandingMusic(f.deps);
    m.arm();
    m.firstGesture();
    await settle();
    expect(f.sources).toHaveLength(1);
    expect(f.sources[0]!.loop).toBe(true);
    expect(f.sources[0]!.started).toBe(1);
    expect(f.ramps[0]).toEqual(["set", 0, 10]);
    expect(f.ramps[1]).toEqual(["ramp", 0.42, 10 + LANDING_FADE_IN_MS / 1000]);
    // a second press adds no second voice
    m.firstGesture();
    await settle();
    expect(f.sources).toHaveLength(1);
  });

  it("remembers the switch, and a visitor who turned it off hears nothing next time", async () => {
    const f = fake();
    const m = new LandingMusic(f.deps);
    m.arm();
    m.firstGesture();
    await settle();
    expect(m.toggle()).toBe(false);
    expect(f.store.get(LANDING_MUSIC_KEY)).toBe("off");
    expect(f.ramps.at(-1)).toEqual(["ramp", 0, 10 + LANDING_TOGGLE_FADE_MS / 1000]);
    f.runTimers();
    expect(f.sources[0]!.stopped).toBe(1);

    const g = fake({ stored: "off" });
    const next = new LandingMusic(g.deps);
    next.arm();
    next.firstGesture();
    await settle();
    expect(next.on).toBe(false);
    expect(g.sources).toHaveLength(0);
  });

  it("the very first press landing on the switch plays, it does not turn off", async () => {
    const f = fake();
    const m = new LandingMusic(f.deps);
    m.arm();
    expect(m.toggle()).toBe(true);
    await settle();
    expect(f.sources).toHaveLength(1);
    expect(f.store.get(LANDING_MUSIC_KEY)).toBeUndefined();
  });

  it("going into the game fades it out and lets the audio go - and nothing starts after", async () => {
    const f = fake();
    const m = new LandingMusic(f.deps);
    m.arm();
    m.firstGesture();
    await settle();
    m.leave();
    expect(f.ramps.at(-1)).toEqual(["ramp", 0, 10 + LANDING_FADE_OUT_MS / 1000]);
    expect(f.closed).toBe(false); // not before the fade has run
    f.runTimers();
    expect(f.sources[0]!.stopped).toBe(1);
    expect(f.closed).toBe(true);
    m.firstGesture();
    await settle();
    expect(f.sources).toHaveLength(1);
    expect(m.left).toBe(true);
  });
});
