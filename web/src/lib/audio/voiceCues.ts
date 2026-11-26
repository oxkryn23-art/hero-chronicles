// ===========================================================================
//  voiceCues.ts - a fighter's voice when it is hit and when it dies
//  (2026-10-06).
//
//  Its own file, beside spellCues.ts and for the same reason: cues.ts has the
//  developer's unfinished edits in it. The rows reach the engine through
//  audio/table.ts, as the spell rows do; merging them into cues.ts later is
//  the same mechanical move spellCues.ts's header describes.
//
//  The files are built by tools/audio/battle_sfx.py from
//  tools/audio/battle_sfx.json (roles `voice-hit` and `voice-death`: what was
//  cut from where, and why) and listed in web/public/audio/BATTLE_SFX.md.
//
//  A VOICE OF ITS OWN FOR EVERY CHARACTER (the developer, 2026-10-06): each
//  hero and each monster sounds like a different person or creature - its
//  own speaker from the sound folder where there is one, a changed take
//  where there is not (Flena's). The sex is the character's (Memfis and
//  Ryass are men). An elemental variant changes the element, never
//  the sex: it is looked up by its base (heroAnims' artIdOf), so it has its
//  base's voice. A character's hit voices take turns, so two hits in a row
//  are never the same grunt.
//
//  WHEN (Battle.svelte, applyEvents): a hit voice beside the blow's own sound,
//  quieter (its level is under the impacts'), at most once per fighter per
//  moment and at most two at one moment; a DoT tick plays one too, with its
//  hit take, once per turn. A blow or a tick that kills plays the death cry
//  INSTEAD, with the death take. Voices are never sped up at 2x/3x
//  (engine.ts fitToSpeed, fixedPitch).
//
//  TWO HIT VOICES, NOT THREE, where the developer struck one out after
//  listening (2026-10-08): Mesna keeps hit a and c, Mohan hit b and c (his a
//  was a woman's voice); the skeleton hit a and b (2026-10-08, fourth listening:
//  'hit c remove'). The ids keep their letters - the files are the same.
// ===========================================================================

import type { Cue, Tone } from "./cues";

const tick: Tone = { type: "square", freq: [330], step: 0.04, peak: 0.08 };
const row = (file: string): Cue => ({ bus: "sfx", tone: tick, file });

/** A hero's sex; a monster has none, it has its kind. */
export type Sex = "male" | "female";

/**
 * Every character with a voice, by its art owner: its sex (null for a
 * monster) and how many hit voices it has (`sfx_voice_<id>_hit_<a-d>.ogg`).
 */
export const VOICES = {
  mesna: { sex: "male", hits: 2 },
  feekin: { sex: "male", hits: 3 },
  mohan: { sex: "male", hits: 2 },
  longbo: { sex: "male", hits: 3 },
  ryass: { sex: "male", hits: 4 },
  grayet: { sex: "male", hits: 3 },
  memfis: { sex: "male", hits: 3 },
  dagerna: { sex: "female", hits: 3 },
  lena: { sex: "female", hits: 3 },
  hanca: { sex: "female", hits: 3 },
  flena: { sex: "female", hits: 3 },
  skeleton: { sex: null, hits: 2 },
  zombie: { sex: null, hits: 4 },
  gargoyle: { sex: null, hits: 3 },
  witch: { sex: null, hits: 3 },
  gravedigger: { sex: null, hits: 3 },
  deathknight: { sex: null, hits: 3 },
  banshee: { sex: null, hits: 3 },
  bonegolem: { sex: null, hits: 3 },
  lich: { sex: null, hits: 3 },
} as const satisfies Record<string, { sex: Sex | null; hits: number }>;

/** Every voice file, by id: `voice.<character>.hit.<a-d>` and `voice.<character>.death`. */
export const VOICE_SFX_ROWS = {
  "voice.mesna.hit.a": row("sfx_voice_mesna_hit_a.ogg"),
  "voice.mesna.hit.c": row("sfx_voice_mesna_hit_c.ogg"),
  "voice.mesna.death": row("sfx_voice_mesna_death.ogg"),
  "voice.feekin.hit.a": row("sfx_voice_feekin_hit_a.ogg"),
  "voice.feekin.hit.b": row("sfx_voice_feekin_hit_b.ogg"),
  "voice.feekin.hit.c": row("sfx_voice_feekin_hit_c.ogg"),
  "voice.feekin.death": row("sfx_voice_feekin_death.ogg"),
  "voice.mohan.hit.b": row("sfx_voice_mohan_hit_b.ogg"),
  "voice.mohan.hit.c": row("sfx_voice_mohan_hit_c.ogg"),
  "voice.mohan.death": row("sfx_voice_mohan_death.ogg"),
  "voice.longbo.hit.a": row("sfx_voice_longbo_hit_a.ogg"),
  "voice.longbo.hit.b": row("sfx_voice_longbo_hit_b.ogg"),
  "voice.longbo.hit.c": row("sfx_voice_longbo_hit_c.ogg"),
  "voice.longbo.death": row("sfx_voice_longbo_death.ogg"),
  "voice.ryass.hit.a": row("sfx_voice_ryass_hit_a.ogg"),
  "voice.ryass.hit.b": row("sfx_voice_ryass_hit_b.ogg"),
  "voice.ryass.hit.c": row("sfx_voice_ryass_hit_c.ogg"),
  "voice.ryass.hit.d": row("sfx_voice_ryass_hit_d.ogg"),
  "voice.ryass.death": row("sfx_voice_ryass_death.ogg"),
  "voice.grayet.hit.a": row("sfx_voice_grayet_hit_a.ogg"),
  "voice.grayet.hit.b": row("sfx_voice_grayet_hit_b.ogg"),
  "voice.grayet.hit.c": row("sfx_voice_grayet_hit_c.ogg"),
  "voice.grayet.death": row("sfx_voice_grayet_death.ogg"),
  "voice.memfis.hit.a": row("sfx_voice_memfis_hit_a.ogg"),
  "voice.memfis.hit.b": row("sfx_voice_memfis_hit_b.ogg"),
  "voice.memfis.hit.c": row("sfx_voice_memfis_hit_c.ogg"),
  "voice.memfis.death": row("sfx_voice_memfis_death.ogg"),
  "voice.dagerna.hit.a": row("sfx_voice_dagerna_hit_a.ogg"),
  "voice.dagerna.hit.b": row("sfx_voice_dagerna_hit_b.ogg"),
  "voice.dagerna.hit.c": row("sfx_voice_dagerna_hit_c.ogg"),
  "voice.dagerna.death": row("sfx_voice_dagerna_death.ogg"),
  "voice.lena.hit.a": row("sfx_voice_lena_hit_a.ogg"),
  "voice.lena.hit.b": row("sfx_voice_lena_hit_b.ogg"),
  "voice.lena.hit.c": row("sfx_voice_lena_hit_c.ogg"),
  "voice.lena.death": row("sfx_voice_lena_death.ogg"),
  "voice.hanca.hit.a": row("sfx_voice_hanca_hit_a.ogg"),
  "voice.hanca.hit.b": row("sfx_voice_hanca_hit_b.ogg"),
  "voice.hanca.hit.c": row("sfx_voice_hanca_hit_c.ogg"),
  "voice.hanca.death": row("sfx_voice_hanca_death.ogg"),
  "voice.flena.hit.a": row("sfx_voice_flena_hit_a.ogg"),
  "voice.flena.hit.b": row("sfx_voice_flena_hit_b.ogg"),
  "voice.flena.hit.c": row("sfx_voice_flena_hit_c.ogg"),
  "voice.flena.death": row("sfx_voice_flena_death.ogg"),
  "voice.skeleton.hit.a": row("sfx_voice_skeleton_hit_a.ogg"),
  "voice.skeleton.hit.b": row("sfx_voice_skeleton_hit_b.ogg"),
  "voice.skeleton.death": row("sfx_voice_skeleton_death.ogg"),
  "voice.zombie.hit.a": row("sfx_voice_zombie_hit_a.ogg"),
  "voice.zombie.hit.b": row("sfx_voice_zombie_hit_b.ogg"),
  "voice.zombie.hit.c": row("sfx_voice_zombie_hit_c.ogg"),
  "voice.zombie.hit.d": row("sfx_voice_zombie_hit_d.ogg"),
  "voice.zombie.death": row("sfx_voice_zombie_death.ogg"),
  "voice.gargoyle.hit.a": row("sfx_voice_gargoyle_hit_a.ogg"),
  "voice.gargoyle.hit.b": row("sfx_voice_gargoyle_hit_b.ogg"),
  "voice.gargoyle.hit.c": row("sfx_voice_gargoyle_hit_c.ogg"),
  "voice.gargoyle.death": row("sfx_voice_gargoyle_death.ogg"),
  "voice.witch.hit.a": row("sfx_voice_witch_hit_a.ogg"),
  "voice.witch.hit.b": row("sfx_voice_witch_hit_b.ogg"),
  "voice.witch.hit.c": row("sfx_voice_witch_hit_c.ogg"),
  "voice.witch.death": row("sfx_voice_witch_death.ogg"),
  "voice.gravedigger.hit.a": row("sfx_voice_gravedigger_hit_a.ogg"),
  "voice.gravedigger.hit.b": row("sfx_voice_gravedigger_hit_b.ogg"),
  "voice.gravedigger.hit.c": row("sfx_voice_gravedigger_hit_c.ogg"),
  "voice.gravedigger.death": row("sfx_voice_gravedigger_death.ogg"),
  "voice.deathknight.hit.a": row("sfx_voice_deathknight_hit_a.ogg"),
  "voice.deathknight.hit.b": row("sfx_voice_deathknight_hit_b.ogg"),
  "voice.deathknight.hit.c": row("sfx_voice_deathknight_hit_c.ogg"),
  "voice.deathknight.death": row("sfx_voice_deathknight_death.ogg"),
  "voice.banshee.hit.a": row("sfx_voice_banshee_hit_a.ogg"),
  "voice.banshee.hit.b": row("sfx_voice_banshee_hit_b.ogg"),
  "voice.banshee.hit.c": row("sfx_voice_banshee_hit_c.ogg"),
  "voice.banshee.death": row("sfx_voice_banshee_death.ogg"),
  "voice.bonegolem.hit.a": row("sfx_voice_bonegolem_hit_a.ogg"),
  "voice.bonegolem.hit.b": row("sfx_voice_bonegolem_hit_b.ogg"),
  "voice.bonegolem.hit.c": row("sfx_voice_bonegolem_hit_c.ogg"),
  "voice.bonegolem.death": row("sfx_voice_bonegolem_death.ogg"),
  "voice.lich.hit.a": row("sfx_voice_lich_hit_a.ogg"),
  "voice.lich.hit.b": row("sfx_voice_lich_hit_b.ogg"),
  "voice.lich.hit.c": row("sfx_voice_lich_hit_c.ogg"),
  "voice.lich.death": row("sfx_voice_lich_death.ogg"),
} satisfies Record<string, Cue>;

export type VoiceSfxId = keyof typeof VOICE_SFX_ROWS;
/** The character a voice belongs to (an art owner in VOICES). */
export type VoiceKind = keyof typeof VOICES;

const ids = Object.keys(VOICE_SFX_ROWS) as VoiceSfxId[];
const KINDS = Object.keys(VOICES) as VoiceKind[];
/** A value for every character - Object.fromEntries loses the keys' type, so it is put back here, once. */
const perKind = <T>(f: (k: VoiceKind) => T): Readonly<Record<VoiceKind, T>> =>
  Object.fromEntries(KINDS.map((k) => [k, f(k)])) as unknown as Record<VoiceKind, T>;

/** A character's hit voices, in the order they take turns. */
export const HIT_VOICES = perKind((k) => ids.filter((id) => id.startsWith(`voice.${k}.hit.`)) as readonly VoiceSfxId[]);

/** A character's death cry. */
export const DEATH_VOICE = perKind((k) => ids.find((id) => id === `voice.${k}.death`)!);

/**
 * The voice of an art owner (heroAnims' artIdOf - the caller passes it, so an
 * elemental variant gets its base's), or undefined for one without. Takes the
 * art owner rather than looking it up, so the audio layer does not import the
 * sprite tables.
 */
export function voiceKindOf(artId: string): VoiceKind | undefined {
  return artId in VOICES ? (artId as VoiceKind) : undefined;
}

/** Every voice id: the engine never speeds one up. */
export const VOICE_IDS: ReadonlySet<string> = new Set(Object.keys(VOICE_SFX_ROWS));

/**
 * Hit voices taking turns, per character: each call gives its next variant,
 * so the same grunt never plays twice in a row. One per battle screen; it
 * keeps no clock and no randomness, so a replay sounds the same.
 */
export function hitVoiceRotation(): (kind: VoiceKind) => VoiceSfxId {
  const next: Partial<Record<VoiceKind, number>> = {};
  return (kind) => {
    const list = HIT_VOICES[kind];
    const i = next[kind] ?? 0;
    next[kind] = (i + 1) % list.length;
    return list[i]!;
  };
}
