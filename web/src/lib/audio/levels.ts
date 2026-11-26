/**
 * EVERY LEVEL THE AUDIO PLAYS AT, in one place (2026-10-02). Nothing else in
 * the code holds a volume: the engine reads the channels from here and the
 * cue table reads each cue's own level from here.
 *
 * THE FILES ARE LEVELLED ALREADY. The developer's package (web/public/audio,
 * MANIFEST.md) is delivered at its final loudness and is never re-encoded,
 * so what is decided here is where each CHANNEL sits, and a few cues that sit
 * under the rest of their channel.
 */
import type { CueId } from "./cues";

/**
 * The music channel's gain at a slider of 100 %.
 *
 * ASKED FOR: the new music about 3 dB quieter than what a player hears today
 * at the defaults. Today: the village loop, measured at -15.6 LUFS integrated
 * (BS.1770, tools/audio/master_music_loop.py), on a music slider defaulting to
 * 70 whose gain is squared (sliderToGain: 0.70^2 = 0.49, -6.20 dB) - heard at
 * -15.6 - 6.2 = -21.8 LUFS. Target: -24.8 LUFS. The new village track measures
 * -20.0 LUFS (the map and combat tracks -20.1), on a slider now defaulting to
 * 100 (gain 1). So the channel takes -24.8 - (-20.0) = -4.8 dB:
 * 10^(-4.8 / 20) = 0.575.
 */
export const MUSIC_CHANNEL = 0.575;

/**
 * The effects channel's gain at a slider of 100 %, which every SFX and UI
 * sound rides. 0.64 is exactly what the effects bus gave at the OLD default
 * slider of 80 (0.80^2): with the default now 100, the click and hover - and
 * every effect - sound as loud at the defaults as they did before.
 */
export const SFX_CHANNEL = 0.64;

/** UI sounds relative to the effects slider (the click and hover). */
export const UI_OF_SFX = 0.6;

/** Default slider positions for a new player: full, and the sliders only ever turn down. */
export const DEFAULT_MUSIC_SLIDER = 100;
export const DEFAULT_SOUND_SLIDER = 100;

/** A cue's own level against the rest of its channel. Absent: 1. */
export const CUE_LEVEL: Readonly<Partial<Record<CueId, number>>> = {
  "reward.claim": 0.6,
  "reward.levelup": 0.6,
  "reward.gold": 0.5,
  "reward.xp": 0.5,
  // The chest's glow, "a little quieter" (the developer, 2026-10-03): -4.4 dB.
  "reward.chest.glow": 0.6,
};

/** Part of a file: from `offset`, for `duration` seconds, the last `fadeOut` of them ramped to silence. */
export interface Clip {
  offset: number;
  duration: number;
  fadeOut: number;
}

/**
 * Cues that play only PART of their file (2026-10-03). The file itself is the
 * developer's and is never cut; the cut is here.
 *
 * sfx_chest_open.ogg (3.12 s) is three things, measured (50 ms windows): a
 * low thump to 0.05 s, the creak to ~0.70 s (noisy, centroid ~1.7-2 kHz,
 * decaying -16 -> -24 dB), and from 0.72 s a steady tonal glow (~3.5-4 kHz,
 * -20.5 dB) to the end. The developer asked for the creak to sit on the lid
 * and the glow to be shorter and over before the gold counts - so they are
 * two cues, each a clip, laid on the lid by chestTiming.ts.
 */
export const CUE_CLIP: Readonly<Partial<Record<CueId, Clip>>> = {
  // the thump and the creak, the tail faded so it ends with the lid
  "reward.chest": { offset: 0, duration: 0.56, fadeOut: 0.1 },
  // 0.4 s of the glow at full (its own level above), then 0.35 s to silence
  "reward.chest.glow": { offset: 0.72, duration: 0.75, fadeOut: 0.35 },
};

/** The error sound: none closer than this to the last, and one at a time. */
export const ERROR_COOLDOWN_MS = 120;

/** The tutorial typewriter's sound: a random detune within +-this, in cents. */
export const TEXT_DETUNE_CENTS = 40;

/** The combat music fades out over this before the victory / defeat sound. */
export const RESULT_MUSIC_FADE_MS = 600;

/**
 * The reward scene's gold and XP count for exactly as long as their sound.
 * This is the length used when the sound is not there to be measured (not
 * loaded, or the effects are off) - the package's own 1.900 s.
 */
export const REWARD_COUNT_FALLBACK_S = 1.9;
