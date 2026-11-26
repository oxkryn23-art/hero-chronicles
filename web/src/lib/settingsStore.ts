// ===========================================================================
//  settingsStore.ts — the ONE place player settings are read from and written
//  to. Loaded once at boot (main.ts calls loadSettings() BEFORE mounting the
//  app, so every value is already in memory before the first Phaser scene
//  renders) and kept in a module-level cache from then on; every read is
//  synchronous and localStorage-free after that first load.
//
//  Two settings are left, and both are volumes. The keys are the SAME
//  localStorage keys the old DOM Settings.svelte already used ("hc_music" /
//  "hc_sound") — an existing player's saved volumes carry over untouched.
//
//  EVERYTHING ELSE WAS REMOVED, because each switch promised more than it did
//  or could quietly make the game look broken:
//   - 2026-09-14: quality, animated water, particles, fps cap, anti-aliasing
//     and their LOW / MEDIUM / HIGH presets. The developer pressed LOW, forgot,
//     and two days later read the village and the world map as broken. Every
//     scene now runs fixed at what HIGH was.
//   - 2026-09-14: "Reduced motion", which only shortened the summon ritual
//     while its label promised a calmer game. The ritual reads the OS
//     `prefers-reduced-motion` directly now.
//   - 2026-09-14: "Skip summon animation". The ritual is skipped by clicking
//     it, on the screen where it plays.
//
//  THE OLD KEYS ARE IGNORED, NOT DELETED. hc_gfx_quality_v2, _water_v2,
//  _particles_v2, _fpscap_v2, _aa_v2, _reducedmotion_v2 and hc_gfx_skipsummon
//  may still sit in a player's storage. Nothing reads them, so the game
//  behaves the same for everyone; they are not cleared at boot, because a
//  write to every player's storage on every load buys nothing.
// ===========================================================================

import { DEFAULT_MUSIC_SLIDER, DEFAULT_SOUND_SLIDER } from "./audio/levels";

export interface GameSettings {
  /** Music volume, 0-100. */
  music: number;
  /** Sound-effect volume, 0-100. */
  sound: number;
}

/** localStorage key per setting. */
const KEYS: Record<keyof GameSettings, string> = {
  music: "hc_music",
  sound: "hc_sound",
};

/**
 * Which one-time migrations this browser's stored settings have been through.
 * Absent means none (everything saved before 2026-10-03).
 */
const VERSION_KEY = "hc_settings_version";

/**
 * 2 (2026-10-03): BOTH volumes back to the default once. The developer's sound
 * package came with new channel levels (audio/levels.ts) worked out for a
 * slider at 100; a player who had saved, say, music at 70 would have heard
 * the new music at -31.0 LUFS (0.49 x 0.575): 6.2 dB under what a new
 * player hears and 9.2 dB under what they heard the day before. Only a player who has a volume stored at all is
 * touched - one who never moved a slider is on the defaults already - and
 * only once: the version is written whatever happened, so a slider moved
 * after this stays where it was put.
 */
export const SETTINGS_VERSION = 2;

function migrate(): void {
  const stored = Number(readRaw(VERSION_KEY));
  const version = Number.isFinite(stored) ? stored : 0;
  if (version >= SETTINGS_VERSION) return;
  if (version < 2 && (readRaw(KEYS.music) !== null || readRaw(KEYS.sound) !== null)) {
    const d = defaultSettings();
    writeRaw(KEYS.music, String(d.music));
    writeRaw(KEYS.sound, String(d.sound));
  }
  writeRaw(VERSION_KEY, String(SETTINGS_VERSION));
}

/**
 * Defaults: both full. The sliders only ever turn the sound DOWN - how loud
 * "full" is, is the channel levels in audio/levels.ts (2026-10-02; it was
 * 70 / 80 before, and those levels are worked out from that).
 */
export function defaultSettings(): GameSettings {
  return { music: DEFAULT_MUSIC_SLIDER, sound: DEFAULT_SOUND_SLIDER };
}

let cache: GameSettings = defaultSettings();
let loaded = false;

type Listener = (s: GameSettings) => void;
const listeners = new Set<Listener>();

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // private mode / blocked storage — defaults are fine
  }
}

function writeRaw(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* best-effort: a failed write must never break the UI */
  }
}

function clampVolume(v: unknown, fallback: number): number {
  // `Number(null)` and `Number("")` are both 0 (finite!), so an ABSENT key
  // would otherwise silently read as volume 0 instead of the default.
  if (v == null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Read every setting out of localStorage into the module cache. Safe to call
 * more than once (a second call simply re-reads). Called from main.ts before
 * `mount(App)` so no scene can ever render against un-loaded values.
 */
export function loadSettings(): GameSettings {
  migrate();
  const d = defaultSettings();
  cache = {
    music: clampVolume(readRaw(KEYS.music), d.music),
    sound: clampVolume(readRaw(KEYS.sound), d.sound),
  };
  loaded = true;
  return cache;
}

/** The current settings (loads on first use if main.ts somehow hasn't yet). */
export function getSettings(): GameSettings {
  if (!loaded) loadSettings();
  return cache;
}

export function getSetting<K extends keyof GameSettings>(key: K): GameSettings[K] {
  return getSettings()[key];
}

/** Set + persist one setting (a volume clamped to 0-100), then notify subscribers. */
export function setSetting<K extends keyof GameSettings>(key: K, value: GameSettings[K]): void {
  if (!loaded) loadSettings();
  const d = defaultSettings();
  const next = clampVolume(value, d[key]);
  if (cache[key] === next) return;
  cache = { ...cache, [key]: next };
  writeRaw(KEYS[key], String(next));
  for (const fn of listeners) fn(cache);
}

/** Subscribe to any settings change. Returns an unsubscribe function. */
export function subscribeSettings(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Test-only helper: drop the in-memory cache so the next read re-loads. */
export function _resetSettingsCacheForTests(): void {
  loaded = false;
  cache = defaultSettings();
  listeners.clear();
}
