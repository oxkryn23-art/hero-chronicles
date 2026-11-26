// ===========================================================================
//  engine.ts — plays the cues in cues.ts, and does nothing else.
//
//  WHY WEB AUDIO AND NOT <audio> ELEMENTS. Two reasons, both load-bearing.
//  The placeholders are generated tones, which an <audio> element cannot make
//  at all. And ducking on tab-hide has to work with a dozen sounds already in
//  flight mid-battle — one gain node above everything does that in one
//  assignment, where elements would mean chasing a list.
//
//  THE GRAPH: source -> bus gain (music | sfx | ui) -> master gain -> output.
//  A slider moves one bus. Hiding the tab moves the master. Nothing has to
//  know what is currently playing.
//
//  THE OUTPUT SEAM. Everything that touches the real AudioContext lives behind
//  `Output`. Tests run in jsdom, which has NO Web Audio at all, so without this
//  the whole module would be untestable and the mapping from event to sound —
//  the part that actually goes wrong — would go unchecked. The test Output
//  records what it was asked to play; the assertions are about that.
//
//  AUTOPLAY POLICY, which is the thing most likely to look like a broken
//  engine. A browser hands you a SUSPENDED context until the player has
//  interacted with the page. Music started before that would be dropped on the
//  floor and never heard, so a reload would mean silence for ever with no
//  error anywhere. Instead the requested loop is remembered and started the
//  moment the context unlocks. See `unlock()` and `pendingLoop`.
//
//  LOOPS ARE THE FILE'S JOB. A looping cue wraps at the end of its decoded
//  buffer and nowhere else. The loop point, the seam and the loudness are fixed
//  once, offline, by tools/audio/master_music_loop.py, which every music file
//  goes through (tools/audio/README.md). This engine used to trim trailing
//  silence at runtime; that was deleted, because it would cut the rest bar off
//  a loop that was already cut right.
// ===========================================================================

// The cue table and its ids include spellCues.ts's spell sounds (audio/table.ts,
// temporary until they move into cues.ts).
import { type Bus, type Tone } from "./cues";
import { TABLE as CUES, type AnyCueId as CueId } from "./table";
import { placeholderTonesOn } from "./placeholders";
import { CUE_CLIP, CUE_LEVEL, MUSIC_CHANNEL, SFX_CHANNEL, UI_OF_SFX, type Clip } from "./levels";

/** Where a real file lives, if a cue has one. */
const AUDIO_DIR = "/audio/";

/** Tab-hide duck, and the ramp that stops it clicking. */
const HIDDEN_GAIN = 0;
const RAMP_S = 0.12;

/**
 * 0-100 slider to gain. Squared, not linear: loudness is roughly logarithmic,
 * so a linear slider spends its whole top half sounding the same.
 */
export function sliderToGain(v: number): number {
  const clamped = Math.max(0, Math.min(100, v)) / 100;
  return clamped * clamped;
}

/** One thing asked to be played. The test Output keeps these; the real one plays them. */
export interface PlayRequest {
  cue: CueId;
  bus: Bus;
  loop: boolean;
  /** The cue's own level under its channel (levels.ts CUE_LEVEL). Absent: 1. */
  gain?: number;
  /** Pitch shift in cents, for a file. Absent: 0. */
  detune?: number;
  /** Play only this part of the file, fading out at its end (levels.ts CUE_CLIP). */
  clip?: Clip;
  /** playbackRate for a file at a faster battle (fitToSpeed). Absent: 1. */
  rate?: number;
}

/**
 * HOW A SOUND KEEPS UP WITH A FASTER BATTLE (2026-10-05).
 *
 * At 2x and 3x every animation and every pause is that much shorter
 * (Battle.svelte's paced(), anims.timeScale); a sound used to play at its own
 * length, so at 3x a cast rang on through the next two turns.
 *
 * A sound longer than its event at this speed - `max(window, length) / speed`,
 * where `window` is how long the event lasts on screen at 1x - is played a
 * little faster: playbackRate, only as much as that takes and at most
 * maxRateAt(speed). An AudioBufferSourceNode cannot keep the pitch while it
 * does that (preservesPitch belongs to media elements), so the cap is what
 * keeps the pitch shift small: 1.125x at 2x is +2.0 semitones (a whole tone),
 * 1.25x at 3x +3.9 - a hit, a swing or a spell still reads as itself; more
 * would start to sound like a different, smaller sound. A voice (a battle cry)
 * is not sped up at all (`fixedPitch`).
 *
 * Nothing is cut here: a sound plays to its end unless it is still sounding
 * when the next beat starts, and only then Battle.svelte fades it out over
 * CUT_FADE_S (Playing.fadeOut) - never cut off flat. A cut worked out in
 * advance took the loudest part of the sounds whose peak comes late (the
 * hex's hit peaks 1.08 s into 1.2 s) even when no next turn followed.
 * At 1x nothing changes.
 */
export const CUT_FADE_S = 0.08;
export function maxRateAt(speed: number): number {
  return speed <= 1 ? 1 : Math.min(1.25, 1 + 0.125 * (speed - 1));
}
export function fitToSpeed(lengthS: number, speed: number, windowS = 0, fixedPitch = false): { rate: number } {
  if (!(speed > 1) || fixedPitch) return { rate: 1 };
  const allowed = Math.max(windowS, lengthS) / speed;
  if (lengthS <= allowed) return { rate: 1 };
  return { rate: Math.min(lengthS / allowed, maxRateAt(speed)) };
}

/** What `play` hands back: a way to stop it, and how long it lasts, when known. */
export interface Playing {
  stop: () => void;
  /** Fade out over this many seconds, then stop (a faster battle's next beat, Battle.svelte). */
  fadeOut: (seconds: number) => void;
  /** Seconds, from the decoded file; null for a placeholder tone. */
  duration: number | null;
}

/**
 * Everything that touches the platform. Swapped wholesale in tests.
 *
 * `start` returns a stop function rather than a handle, so a caller can never
 * hold a node it might use after the graph has been rebuilt.
 */
export interface Output {
  /** False when there is no Web Audio at all — the engine then does nothing. */
  readonly available: boolean;
  /** True while the browser has not yet allowed sound. */
  suspended(): boolean;
  /** Ask the platform to allow sound. Safe to call repeatedly. */
  resume(): Promise<void>;
  /** `rampSeconds` fades instead of stepping; omitted keeps the old 10 ms
   *  smoothing, which is a de-click, not a fade. */
  setBusGain(bus: Bus, gain: number, rampSeconds?: number): void;
  setMasterGain(gain: number, rampSeconds: number): void;
  /** Play a tone, or a decoded file if `buffer` is given. Returns a stop fn. */
  /** Returns the stop: at once, or faded out over `fadeS` seconds. */
  start(req: PlayRequest, tone: Tone, buffer: AudioBuffer | null): (fadeS?: number) => void;
  /** Fetch + decode. Rejects if either fails — the caller decides what that means. */
  decode(url: string): Promise<AudioBuffer>;
}

/** The real one. Constructed lazily: creating an AudioContext at boot is what
 *  browsers warn about, and it would also be work done before anyone asked. */
export function browserOutput(): Output {
  const Ctor: typeof AudioContext | undefined =
    typeof window === "undefined"
      ? undefined
      : (window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!Ctor) return silentOutput();

  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  const buses = new Map<Bus, GainNode>();
  const wanted = new Map<Bus, number>();
  let wantedMaster = 1;

  const build = (): AudioContext => {
    if (ctx) return ctx;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = wantedMaster;
    master.connect(ctx.destination);
    for (const bus of ["music", "sfx", "ui"] as const) {
      const g = ctx.createGain();
      g.gain.value = wanted.get(bus) ?? 1;
      g.connect(master);
      buses.set(bus, g);
    }
    return ctx;
  };

  return {
    available: true,
    suspended: () => (ctx ? ctx.state === "suspended" : true),
    resume: async () => {
      const c = build();
      if (c.state === "suspended") await c.resume();
    },
    setBusGain: (bus, gain, rampSeconds) => {
      wanted.set(bus, gain);
      const g = buses.get(bus);
      if (!g || !ctx) return;
      if (rampSeconds === undefined) {
        // The original behaviour: a 10 ms constant to stop a step clicking.
        g.gain.setTargetAtTime(gain, ctx.currentTime, 0.01);
        return;
      }
      // A real fade, scheduled the same way setMasterGain does it - cancel,
      // pin the value we are actually at, then ramp. Without the pin an
      // interrupted fade jumps to wherever the last schedule left the curve.
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
      g.gain.linearRampToValueAtTime(gain, ctx.currentTime + rampSeconds);
    },
    setMasterGain: (gain, rampSeconds) => {
      wantedMaster = gain;
      if (master && ctx) {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
        master.gain.linearRampToValueAtTime(gain, ctx.currentTime + rampSeconds);
      }
    },
    start: (req, tone, buffer) => {
      const c = build();
      const dest = buses.get(req.bus)!;
      if (buffer) {
        const src = c.createBufferSource();
        src.buffer = buffer;
        src.loop = req.loop;
        if (req.detune) src.detune.value = req.detune;
        if (req.rate && req.rate !== 1) src.playbackRate.value = req.rate;
        const clip = req.clip;
        // every file plays through a level of its own, so a stop can fade it (below)
        const level = c.createGain();
        const g = req.gain ?? 1;
        level.gain.value = g;
        if (clip && clip.fadeOut > 0) {
          // Flat to the fade, then a straight ramp to silence at the clip's end
          // (in play time: a faster rate ends the clip sooner).
          const t0 = c.currentTime, r = req.rate ?? 1;
          level.gain.setValueAtTime(g, t0 + Math.max(0, (clip.duration - clip.fadeOut) / r));
          level.gain.linearRampToValueAtTime(0, t0 + clip.duration / r);
        }
        src.connect(level);
        level.connect(dest);
        if (clip) src.start(0, clip.offset, clip.duration);
        else src.start();
        return (fadeS?: number) => {
          try {
            if (!fadeS) {
              src.stop();
              return;
            }
            // from wherever the level is now, a straight ramp to silence, then stop
            const now = c.currentTime;
            level.gain.cancelScheduledValues(now);
            level.gain.setValueAtTime(level.gain.value, now);
            level.gain.linearRampToValueAtTime(0, now + fadeS);
            src.stop(now + fadeS + 0.02);
          } catch {
            /* already stopped */
          }
        };
      }
      // The placeholder: an oscillator stepping through the tone's frequencies
      // with a short envelope, so it does not click on and off.
      const osc = c.createOscillator();
      const env = c.createGain();
      osc.type = tone.type;
      osc.connect(env);
      env.connect(dest);
      const t0 = c.currentTime;
      const total = tone.step * tone.freq.length;
      tone.freq.forEach((f, i) => osc.frequency.setValueAtTime(f, t0 + i * tone.step));
      env.gain.setValueAtTime(0, t0);
      env.gain.linearRampToValueAtTime(tone.peak, t0 + 0.008);
      if (req.loop) {
        // A looping placeholder holds its level; the frequencies are
        // re-scheduled by the caller restarting it.
        env.gain.setValueAtTime(tone.peak, t0 + total);
      } else {
        env.gain.setValueAtTime(tone.peak, t0 + Math.max(0.01, total - 0.03));
        env.gain.linearRampToValueAtTime(0, t0 + total);
      }
      osc.start(t0);
      if (!req.loop) osc.stop(t0 + total + 0.02);
      return () => {
        try {
          env.gain.cancelScheduledValues(c.currentTime);
          env.gain.linearRampToValueAtTime(0, c.currentTime + 0.05);
          osc.stop(c.currentTime + 0.06);
        } catch {
          /* already stopped */
        }
      };
    },
    decode: async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status}`);
      return build().decodeAudioData(await res.arrayBuffer());
    },
  };
}

/** No Web Audio here (jsdom, an old browser, SSR). Everything is a no-op. */
export function silentOutput(): Output {
  return {
    available: false,
    suspended: () => true,
    resume: async () => {},
    setBusGain: () => {},
    setMasterGain: () => {},
    start: () => () => {},
    decode: async () => {
      throw new Error("no audio");
    },
  };
}

/** How one play is asked for. `speed` and `windowMs` come from a battle (fitToSpeed). */
export interface PlayOptions {
  detune?: number;
  /** The battle's speed, 1/2/3. Absent: played as it is. */
  speed?: number;
  /** How long the sound's event lasts on screen at 1x, in ms. Absent: 0. */
  windowMs?: number;
  /** A voice: never sped up (fitToSpeed). */
  fixedPitch?: boolean;
}

export interface EngineOptions {
  output?: Output;
  /** Slider values, 0-100. Re-read through `setVolumes` when they change. */
  music?: number;
  sound?: number;
}

export class AudioEngine {
  private readonly out: Output;
  /** Decoded files, by cue. A cue that failed is marked and never retried. */
  private readonly buffers = new Map<CueId, AudioBuffer>();
  private readonly broken = new Set<CueId>();
  private readonly loading = new Map<CueId, Promise<void>>();
  private stopMusic: (() => void) | null = null;
  /** 0-1, multiplied into the music bus on top of the slider. See duckMusic. */
  private musicDuck = 1;
  /** 0-1, a SECOND multiplier beside the duck, for a condition that outlives
   *  any one screen. See setMusicDim. */
  private musicDim = 1;
  /** The fade before a victory / defeat sound (fadeOutLoop). */
  private musicFade = 1;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  /** When each cue last started, and until when it sounds (ms, performance clock). */
  private readonly lastStart = new Map<CueId, number>();
  private readonly soundingUntil = new Map<CueId, number>();
  /** Every one-shot still sounding, so it can be stopped (stopCue). */
  private readonly live = new Map<CueId, Set<() => void>>();
  /**
   * The loop that should be playing. Set even while the context is suspended,
   * which is the whole point: the browser will not let us start until the
   * player has clicked something, and dropping the request would mean music
   * never comes back after a reload.
   */
  private pendingLoop: CueId | null = null;
  private hidden = false;
  private music = 100;
  private sound = 100;

  constructor(opts: EngineOptions = {}) {
    this.out = opts.output ?? browserOutput();
    this.setVolumes(opts.music ?? 100, opts.sound ?? 100);
  }

  /** Slider values, 0-100. `ui` rides `sound` — see UI_OF_SFX. */
  setVolumes(music: number, sound: number): void {
    this.music = music;
    this.sound = sound;
    // The duck MULTIPLIES the slider, it does not replace it. Opening the
    // settings while the summon screen has the music down must not undo the
    // duck, and pulling the slider must not undo it either.
    this.applyMusicGain();
    this.out.setBusGain("sfx", this.busGain("sfx"));
    this.out.setBusGain("ui", this.busGain("ui"));
  }

  /**
   * Fade the MUSIC bus to a fraction of what the slider asks for.
   *
   * `target` is 0-1 and rides on top of the volume setting: 0.7 means "seven
   * tenths of whatever the player chose", not "0.7 gain". 1 is unducked.
   *
   * The music bus only, never the master: `setHidden` owns the master and the
   * two must be able to overlap - a tab hidden during a ducked ritual has to
   * come back to the duck, not to full volume, and the multiply is what makes
   * that come out right without either side knowing about the other.
   */
  duckMusic(target: number, ms: number): void {
    this.musicDuck = Math.max(0, Math.min(1, target));
    this.applyMusicGain(ms);
  }

  /**
   * Hold the music down for as long as some CONDITION lasts, not for as long
   * as a screen is open.
   *
   * Separate from `duckMusic` for the same reason the master is separate from
   * the duck: the two overlap and neither may know about the other. The
   * tutorial wants the bed quiet the whole way through, while the summon
   * screen ducks and then restores to 1 when it is destroyed — one multiplier
   * shared between them would mean walking out of the summon un-quiets a
   * tutorial that is still running. Multiplying is what makes both come out
   * right.
   *
   * `target` is a fraction of the player's own volume, like the duck's.
   */
  setMusicDim(target: number, ms: number): void {
    this.musicDim = Math.max(0, Math.min(1, target));
    this.applyMusicGain(ms);
  }

  /** What the music bus is currently scaled by, 0-1. Test and probe hook. */
  musicDuckLevel(): number {
    return this.musicDuck;
  }

  /** The long-lived scale, 0-1. Test and probe hook. */
  musicDimLevel(): number {
    return this.musicDim;
  }

  /** The one place the music bus's gain is computed: slider × duck × dim. */
  /** A bus's gain now: the player's slider, the channel level (levels.ts), and for music the duck, dim and fade. */
  busGain(bus: Bus): number {
    if (bus === "music") return sliderToGain(this.music) * MUSIC_CHANNEL * this.musicDuck * this.musicDim * this.musicFade;
    const sfx = sliderToGain(this.sound) * SFX_CHANNEL;
    return bus === "ui" ? sfx * UI_OF_SFX : sfx;
  }

  /** What a cue plays at: its bus, times its own level. */
  effectiveVolume(cue: CueId): number {
    const def = CUES[cue];
    return def ? this.busGain(def.bus) * ((CUE_LEVEL as Partial<Record<CueId, number>>)[cue] ?? 1) : 0;
  }

  /** Seconds of a cue's decoded file, or null while it is not decoded (or has none). */
  duration(cue: CueId): number | null {
    return this.buffers.get(cue)?.duration ?? null;
  }

  /** Load these cues' files now, so the first play is the file and not silence. */
  async preload(cues: readonly CueId[]): Promise<void> {
    await Promise.all(cues.map((c) => this.warm(c)));
  }

  /** The looping track asked for last (playing, or waiting for the unlock), or null. */
  currentLoop(): CueId | null {
    return this.pendingLoop;
  }

  /**
   * Fade the music out over `ms` and stop it - before a victory or defeat
   * sound. The fade has its own multiplier, so a screen's duck and the
   * tutorial's dim are left as they were; it is back to 1 once the loop is gone.
   */
  fadeOutLoop(ms: number): void {
    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    this.musicFade = 0;
    this.applyMusicGain(ms);
    this.fadeTimer = setTimeout(() => {
      this.fadeTimer = null;
      this.clearLoop();
      this.musicFade = 1;
      this.applyMusicGain();
    }, ms);
  }

  /** Stop every instance of a one-shot that is still sounding. */
  stopCue(cue: CueId): void {
    for (const stop of this.live.get(cue) ?? []) stop();
    this.live.delete(cue);
    this.soundingUntil.delete(cue);
  }

  private applyMusicGain(ms?: number): void {
    const gain = this.busGain("music");
    if (ms === undefined) this.out.setBusGain("music", gain);
    else this.out.setBusGain("music", gain, ms / 1000);
    if (audioDebugOn()) console.info(`[audio] music bus=${gain.toFixed(4)}${ms ? ` over ${ms}ms` : ""}`);
  }

  /** Tab hidden → duck everything, in one place, whatever is playing. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.out.setMasterGain(hidden ? HIDDEN_GAIN : 1, RAMP_S);
  }

  isHidden(): boolean {
    return this.hidden;
  }

  /**
   * A user gesture happened, so sound is allowed now. Starts whatever loop was
   * asked for while we were not allowed to.
   */
  async unlock(): Promise<void> {
    if (!this.out.available) return;
    await this.out.resume();
    if (this.pendingLoop && !this.stopMusic) this.startLoop(this.pendingLoop);
    // Every effect with a file, loaded now: they are small, and a first play
    // that finds its file still loading would otherwise be silent.
    void this.preload((Object.keys(CUES) as CueId[]).filter((c) => CUES[c].file && CUES[c].bus !== "music"));
  }

  /**
   * Would this cue play nothing but its synthetic placeholder, with the
   * placeholders off?
   *
   * A row with NO `file` has no recording anywhere, so by default it makes no
   * sound — see placeholders.ts. Since the developer's package (2026-10-02) the
   * same holds for a row whose file is not decoded YET, or failed to load: a
   * beep standing in for a finished recording is worse than a moment of
   * silence. The effects are all loaded at the unlock (`unlock`), and a loop
   * asked for before its file is in starts the moment it is (`warm`). With the
   * placeholders ON, the tone covers both gaps as it always did.
   */
  private mutedPlaceholder(cue: CueId, def: { file?: string }): boolean {
    if (placeholderTonesOn()) return false;
    return !def.file || !this.buffers.has(cue);
  }

  /**
   * Play a cue once. Null when nothing was started: no audio, not unlocked, a
   * placeholder that is off, or the cue's own limits (`single`, `cooldownMs`).
   */
  play(cue: CueId, opts: PlayOptions = {}): Playing | null {
    if (!this.out.available || this.out.suspended()) return null;
    const def = CUES[cue];
    if (!def) return null;
    if (this.mutedPlaceholder(cue, def)) {
      void this.warm(cue);
      return null;
    }
    const now = performance.now();
    if (def.cooldownMs !== undefined && now - (this.lastStart.get(cue) ?? -Infinity) < def.cooldownMs) return null;
    if (def.single && now < (this.soundingUntil.get(cue) ?? 0)) return null;
    const buffer = this.buffers.get(cue) ?? null;
    const gain = (CUE_LEVEL as Partial<Record<CueId, number>>)[cue] ?? 1;
    const clip = (CUE_CLIP as Partial<Record<CueId, Clip>>)[cue];
    // A clip lasts as long as the clip, not the file it is cut from.
    const full = buffer ? (clip ? Math.min(clip.duration, buffer.duration - clip.offset) : buffer.duration) : null;
    // a faster battle: a little faster where it would outlast its event (fitToSpeed)
    const fit = full !== null && opts.speed ? fitToSpeed(full, opts.speed, (opts.windowMs ?? 0) / 1000, opts.fixedPitch) : { rate: 1 };
    const stopIt = this.out.start({
      cue, bus: def.bus, loop: false, gain, detune: opts.detune, ...(clip ? { clip } : {}),
      ...(fit.rate !== 1 ? { rate: fit.rate } : {}),
    }, def.tone, buffer);
    void this.warm(cue);
    const duration = full === null ? null : full / fit.rate;
    const lengthMs = (duration ?? def.tone.step * def.tone.freq.length) * 1000;
    this.lastStart.set(cue, now);
    this.soundingUntil.set(cue, now + lengthMs);
    const set = this.live.get(cue) ?? new Set<() => void>();
    const stop = () => { stopIt(); set.delete(stop); };
    set.add(stop);
    this.live.set(cue, set);
    setTimeout(() => set.delete(stop), lengthMs + 50);
    const fadeOut = (seconds: number) => {
      const left = lengthMs - (performance.now() - now);
      if (left <= 0) return; // already over
      if (audioDebugOn()) console.info(`[audio] fade ${cue} after ${((performance.now() - now) / 1000).toFixed(3)}s of ${(lengthMs / 1000).toFixed(3)}s over ${seconds}s`);
      stopIt(seconds);
      set.delete(stop);
    };
    if (audioDebugOn()) {
      console.info(`[audio] ${cue} volume=${this.effectiveVolume(cue).toFixed(3)} duration=${duration === null ? "tone" : duration.toFixed(3) + "s"}` +
        (opts.detune ? ` detune=${opts.detune.toFixed(1)}c` : "") +
        (opts.speed ? ` speed=${opts.speed} rate=${fit.rate.toFixed(3)}` : ""));
    }
    return { stop, fadeOut, duration };
  }

  /**
   * Play a looping cue, replacing whatever loop is running. Remembered even if
   * it cannot start yet — see `pendingLoop`.
   */
  playLoop(cue: CueId): void {
    if (this.pendingLoop === cue && this.stopMusic) return;
    this.pendingLoop = cue;
    this.stopLoop();
    if (!this.out.available || this.out.suspended()) return;
    this.startLoop(cue);
  }

  private startLoop(cue: CueId): void {
    const def = CUES[cue];
    if (!def) return;
    // `pendingLoop` is set by the caller and left alone, so turning the switch
    // on (or adding a file) and asking again starts the right thing. What is
    // skipped is only the VOICE.
    if (this.mutedPlaceholder(cue, def)) {
      void this.warm(cue);
      return;
    }
    const buffer = this.buffers.get(cue) ?? null;
    this.stopMusic = this.out.start({ cue, bus: def.bus, loop: true }, def.tone, buffer);
    if (audioDebugOn()) {
      console.info(`[audio] ${cue} loop volume=${this.effectiveVolume(cue).toFixed(4)} duration=${buffer ? buffer.duration.toFixed(3) + "s" : "tone"}`);
    }
    void this.warm(cue);
  }

  /** Stop the loop but keep remembering it, so `unlock()` can bring it back. */
  stopLoop(): void {
    this.stopMusic?.();
    this.stopMusic = null;
  }

  /** Stop the loop and forget it. Leaving a screen that owns its own music. */
  clearLoop(): void {
    this.stopLoop();
    this.pendingLoop = null;
  }

  /**
   * Fetch a cue's file if it has one and we have not already tried.
   *
   * Tried ONCE. A missing or undecodable file marks the cue broken for the
   * life of the page: retrying on every play would turn one missing asset into
   * a request per sword swing.
   */
  private async warm(cue: CueId): Promise<void> {
    const def = CUES[cue];
    if (!def?.file || this.buffers.has(cue) || this.broken.has(cue) || this.loading.has(cue)) return;
    const task = this.out
      .decode(AUDIO_DIR + def.file)
      .then((buf) => {
        this.buffers.set(cue, buf);
        // A LOOP THAT IS ALREADY RUNNING HAS TO BE SWAPPED, or it never
        // becomes the file. `warm` is called AFTER `start`, so the first play
        // of any cue is the placeholder and the file is for the next one —
        // which is right for a click, and wrong for music: the village loop
        // starts once and runs for the whole session, so "the next one" never
        // comes and the drone plays over the real track's download. One-shots
        // are left alone; restarting a 40ms blip mid-flight would double it.
        //
        // And a loop asked for while its file was still loading, with the
        // placeholders off, never started at all: it starts now - unless sound
        // is not allowed yet, and then `unlock` starts it.
        if (this.pendingLoop === cue && this.stopMusic) {
          this.stopLoop();
          this.startLoop(cue);
        } else if (this.pendingLoop === cue && this.out.available && !this.out.suspended()) {
          this.startLoop(cue);
        }
      })
      .catch((err: unknown) => {
        this.broken.add(cue);
        // Once, by name, so a missing asset is findable — and then never again.
        console.warn(`[audio] ${cue}: ${def.file} unavailable, using the placeholder tone`, err);
      })
      .finally(() => {
        this.loading.delete(cue);
      });
    this.loading.set(cue, task);
    await task;
  }

  /** Test hook: has this cue's file been given up on? */
  isBroken(cue: CueId): boolean {
    return this.broken.has(cue);
  }
}

/**
 * `localStorage.hc_audio_debug = "1"` logs every sound as it starts - its key,
 * the volume it plays at and its length - for checking the levels in a browser.
 */
export function audioDebugOn(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem("hc_audio_debug") === "1";
  } catch {
    return false;
  }
}
