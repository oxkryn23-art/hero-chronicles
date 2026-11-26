/**
 * Sounds at a faster battle (2026-10-05, engine.ts fitToSpeed): at 2x and 3x
 * a sound longer than its event is played a little faster, within
 * maxRateAt(speed), and never cut in advance; one still sounding when the
 * next beat starts is faded out (Playing.fadeOut), never stopped flat. At 1x,
 * for music and for a sound that fits its event, nothing changes.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { AudioEngine, CUT_FADE_S, browserOutput, fitToSpeed, maxRateAt, type Output, type PlayRequest } from "./engine";

describe("fitToSpeed", () => {
  it("changes nothing at 1x, however long the sound", () => {
    expect(fitToSpeed(5, 1, 0.2)).toEqual({ rate: 1 });
  });

  it("leaves a sound alone that fits its event at this speed", () => {
    // a 0.21 s punch in a 1.2 s hit window: 0.4 s at 3x, still fits
    expect(fitToSpeed(0.21, 3, 1.2)).toEqual({ rate: 1 });
  });

  it("speeds a long sound up, never past its cap", () => {
    for (const speed of [2, 3, 4]) {
      const { rate } = fitToSpeed(1.5, speed, 1.3);
      expect(rate, `${speed}x`).toBeGreaterThan(1);
      expect(rate, `${speed}x`).toBe(maxRateAt(speed));
    }
    expect(maxRateAt(2)).toBe(1.125); // +2.0 semitones
    expect(maxRateAt(3)).toBe(1.25); // +3.9 semitones
    expect(maxRateAt(4)).toBe(1.25);
  });

  it("speeds up only as much as it takes", () => {
    // 0.55 s at 2x with a 1.0 s window: 0.5 s at this speed, so 1.1x
    expect(fitToSpeed(0.55, 2, 1.0)).toEqual({ rate: 1.1 });
  });

  it("never cuts a sound in advance - it returns a rate and nothing else", () => {
    for (const len of [0.05, 0.6, 1.6, 3]) for (const win of [0, 0.5, 1.3]) for (const speed of [1, 2, 3]) {
      expect(Object.keys(fitToSpeed(len, speed, win))).toEqual(["rate"]);
    }
  });

  it("does not speed up a voice", () => {
    expect(fitToSpeed(1.6, 3, 0, true)).toEqual({ rate: 1 });
  });
});

describe("the engine at a faster battle", () => {
  function engine() {
    const started: PlayRequest[] = [];
    const stops: (number | undefined)[] = [];
    const out: Output = {
      available: true, suspended: () => false, resume: async () => {}, setBusGain: () => {}, setMasterGain: () => {},
      start: (req) => { started.push(req); return (fadeS) => { stops.push(fadeS); }; },
      decode: async () => ({ duration: 1.5 } as AudioBuffer),
    };
    return { e: new AudioEngine({ output: out }), started, stops };
  }

  it("hands the rate to the platform for a file played at speed, and nothing at 1x", async () => {
    const { e, started } = engine();
    await e.preload(["spell.heal.cast"]);
    const fast = e.play("spell.heal.cast", { speed: 3, windowMs: 0 })!;
    e.play("spell.heal.cast", { speed: 1, windowMs: 0 });
    expect(started[0]).toMatchObject({ rate: 1.25 });
    expect(fast.duration).toBeCloseTo(1.5 / 1.25, 6);
    expect(started[1]!.rate).toBeUndefined();
  });

  it("fades a sound that is still sounding, and leaves one that is over", async () => {
    const { e, stops } = engine();
    await e.preload(["spell.heal.cast"]);
    const p = e.play("spell.heal.cast", { speed: 2 })!;
    p.fadeOut(CUT_FADE_S);
    expect(stops).toEqual([CUT_FADE_S]);
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const q = e.play("spell.heal.cast", { speed: 2 })!;
      vi.advanceTimersByTime(2000); // past its 1.33 s
      q.fadeOut(CUT_FADE_S);
      expect(stops).toEqual([CUT_FADE_S]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never touches the music", async () => {
    const { e, started } = engine();
    await e.preload(["music.combat"]);
    e.playLoop("music.combat");
    expect(started.at(-1)).toMatchObject({ cue: "music.combat", loop: true });
    expect(started.at(-1)!.rate).toBeUndefined();
  });
});

describe("the platform's fade", () => {
  // the few Web Audio calls browserOutput makes, recorded
  const calls: string[] = [];
  class FakeParam {
    constructor(public value: number, private name: string) {}
    setValueAtTime(v: number, t: number) { calls.push(`${this.name}.set ${v}@${t}`); }
    linearRampToValueAtTime(v: number, t: number) { calls.push(`${this.name}.ramp ${v}@${t}`); }
    setTargetAtTime() {}
    cancelScheduledValues(t: number) { calls.push(`${this.name}.cancel@${t}`); }
  }
  class FakeCtx {
    currentTime = 10;
    state = "running";
    destination = {};
    createGain() { return { gain: new FakeParam(1, "level"), connect() {} }; }
    createBufferSource() {
      return {
        buffer: null, loop: false, detune: new FakeParam(0, "detune"), playbackRate: new FakeParam(1, "rate"),
        connect() {}, start: () => calls.push("start"), stop: (t?: number) => calls.push(t === undefined ? "stop now" : `stop@${t}`),
      };
    }
  }
  afterEach(() => { delete (window as { AudioContext?: unknown }).AudioContext; calls.length = 0; });

  it("ramps the level to silence first, and stops only after the ramp", () => {
    (window as { AudioContext?: unknown }).AudioContext = FakeCtx;
    const stop = browserOutput().start({ cue: "spell.heal.cast", bus: "sfx", loop: false, rate: 1.25 }, { type: "sine", freq: [], step: 0, peak: 0 }, {} as AudioBuffer);
    stop(CUT_FADE_S);
    expect(calls).toEqual(["start", "level.cancel@10", "level.set 1@10", `level.ramp 0@${10 + CUT_FADE_S}`, `stop@${10 + CUT_FADE_S + 0.02}`]);
    expect(calls).not.toContain("stop now");
  });
});
