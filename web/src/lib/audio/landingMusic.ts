/**
 * The landing page's music (the developer, 2026-10-12): his own track, looped,
 * fading in on the visitor's first press - a browser will not let a page make
 * a sound before one - with a quiet switch in the corner that is remembered,
 * and fading out as the player goes into the game.
 *
 * Its own small player rather than a cue in cues.ts: it plays BEFORE the game
 * has started (no account, no engine) and answers to its own switch, not to
 * the game's music slider - which it still respects, so a player who turned
 * the game's music down hears the landing at that level too.
 *
 * The file is mastered like every track (tools/audio/README.md): a crossfaded
 * 80 s loop at -20.0 LUFS, the level of the delivered map and combat loops, so
 * MUSIC_CHANNEL puts it where the game's music sits. Looped by the buffer
 * source (`loop = true`), which is gapless; an <audio loop> is not.
 */
import { audioDebugOn, sliderToGain } from "./engine";
import { MUSIC_CHANNEL } from "./levels";
import { getSetting } from "../settingsStore";

export const LANDING_MUSIC_FILE = "/audio/music_landing.ogg";
/** The visitor's switch, remembered across visits. Absent = on. */
export const LANDING_MUSIC_KEY = "hc_landing_music";
/** Slow: the track is an ambient bed and comes up under the page, not at it. */
export const LANDING_FADE_IN_MS = 4000;
/** The switch, either way. */
export const LANDING_TOGGLE_FADE_MS = 600;
/** Going into the game: under the "Entering" loading screen, which is silent. */
export const LANDING_FADE_OUT_MS = 1500;

/** The parts of Web Audio this uses - a test hands in a fake. */
export interface LandingAudio {
  readonly currentTime: number;
  readonly state: string;
  resume(): Promise<void>;
  close(): Promise<void>;
  decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer>;
  createGain(): GainNode;
  createBufferSource(): AudioBufferSourceNode;
  readonly destination: AudioNode;
}

export interface LandingMusicDeps {
  makeContext: () => LandingAudio | null;
  fetchFile: (url: string) => Promise<ArrayBuffer>;
  storage: { get(key: string): string | null; set(key: string, value: string): void };
  /** The gain at full: the music channel times the game's own music slider. */
  level: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
}

export function browserDeps(): LandingMusicDeps {
  return {
    makeContext: () => {
      const Ctor = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
        ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      try { return Ctor ? (new Ctor() as unknown as LandingAudio) : null; } catch { return null; }
    },
    fetchFile: (url) => fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      return r.arrayBuffer();
    }),
    storage: {
      get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
      set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode: not remembered */ } },
    },
    level: () => MUSIC_CHANNEL * sliderToGain(getSetting("music")),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
  };
}

export class LandingMusic {
  private ctx: LandingAudio | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private buffer: Promise<AudioBuffer | null> | null = null;
  /** The visitor has pressed something, so sound is allowed. */
  private allowed = false;
  private gone = false;
  /** A start is waiting for the file: a second one must not add a second voice. */
  private starting = false;

  constructor(private readonly deps: LandingMusicDeps) {}

  /** What the switch shows: the visitor's choice, remembered. */
  get on(): boolean {
    return this.deps.storage.get(LANDING_MUSIC_KEY) !== "off";
  }

  /** Is it sounding (or fading in) now. */
  get playing(): boolean {
    return this.source !== null;
  }

  /** On the page's arrival: fetch and decode now, so the first press is heard at once. */
  arm(): void {
    if (this.gone || this.buffer) return;
    this.ctx = this.deps.makeContext();
    const ctx = this.ctx;
    if (!ctx) { this.buffer = Promise.resolve(null); return; }
    this.buffer = this.deps.fetchFile(LANDING_MUSIC_FILE)
      .then((data) => ctx.decodeAudioData(data))
      .catch((err) => {
        console.warn("[audio] landing music unavailable", err);
        return null;
      });
  }

  /** The visitor's first press (not the switch, not a play). */
  firstGesture(): void {
    this.allowed = true;
    if (this.on) void this.start();
  }

  /**
   * The switch was pressed; returns what it shows now. The very first press of
   * the page, landing on a switch that says "on" while nothing could play yet,
   * means "play" - not "off".
   */
  toggle(): boolean {
    if (!this.allowed) {
      this.allowed = true;
      if (this.on) { void this.start(); return true; }
    }
    const next = !this.on;
    this.deps.storage.set(LANDING_MUSIC_KEY, next ? "on" : "off");
    if (next) void this.start(LANDING_TOGGLE_FADE_MS);
    else this.stop(LANDING_TOGGLE_FADE_MS);
    return next;
  }

  /** `leave` has run: this player is done. */
  get left(): boolean {
    return this.gone;
  }

  /** Going into the game: fade out, then let go of everything. Final. */
  leave(): void {
    if (this.gone) return;
    this.gone = true;
    this.stop(LANDING_FADE_OUT_MS, true);
  }

  private async start(fadeMs = LANDING_FADE_IN_MS): Promise<void> {
    if (this.gone || this.source || this.starting) return;
    this.arm();
    const ctx = this.ctx;
    if (!ctx) return;
    this.starting = true;
    // resume() inside the press is what the browser accepts; awaiting the
    // buffer first would leave the press behind
    const resumed = ctx.state === "suspended" ? ctx.resume().catch(() => undefined) : Promise.resolve();
    const buffer = await this.buffer;
    await resumed;
    this.starting = false;
    if (!buffer || this.gone || this.source || !this.on) return;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(this.deps.level(), ctx.currentTime + fadeMs / 1000);
    gain.connect(ctx.destination);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain);
    src.start();
    this.gain = gain;
    this.source = src;
    if (audioDebugOn()) console.info(`[audio] landing music loop volume=${this.deps.level().toFixed(4)} duration=${buffer.duration.toFixed(3)}s fade-in ${fadeMs}ms`);
  }

  private stop(fadeMs: number, close = false): void {
    const ctx = this.ctx, gain = this.gain, src = this.source;
    this.gain = null;
    this.source = null;
    if (ctx && gain) {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + fadeMs / 1000);
    }
    this.deps.setTimeout(() => {
      try { src?.stop(); } catch { /* already stopped */ }
      try { src?.disconnect(); gain?.disconnect(); } catch { /* noop */ }
      if (close && ctx) { this.ctx = null; void ctx.close().catch(() => undefined); }
    }, fadeMs + 50);
  }
}

let shared: LandingMusic | null = null;
/** The page's one player. A new one after `leave`, so a landing shown again (a failed login) plays again. */
export function landingMusic(): LandingMusic {
  if (!shared || shared.left) shared = new LandingMusic(browserDeps());
  return shared;
}
