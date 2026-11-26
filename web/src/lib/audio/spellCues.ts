// ===========================================================================
//  spellCues.ts — the battle's spell sounds (2026-10-05).
//
//  A SEPARATE FILE FROM cues.ts ON PURPOSE, FOR NOW: cues.ts has the
//  developer's own unfinished edits in it, so these rows could not go there.
//  Merging is mechanical: move every `SPELL_SFX` row into cues.ts's RAW (the
//  ids are already `spell.*`, no clash), delete audio/table.ts and point
//  engine.ts back at cues.ts's CUES. SPELL_SOUNDS and EFFECT_SOUNDS stay.
//
//  The files are built by tools/audio/battle_sfx.py from
//  tools/audio/battle_sfx.json (what was cut from where, and why), and listed
//  with their levels and md5 in web/public/audio/BATTLE_SFX.md. To swap a
//  sound, change its json entry and rebuild: the file name here stays.
//
//  WHEN EACH PLAYS (Battle.svelte):
//   - cast   - as the caster's take starts (the swing, the draw, the cast);
//   - impact - with the hit's number: once per hit of a multi-hit cast (the
//              hits land on their measured impact frames, combat/hitTiming.ts),
//              once for a whole AoE;
//   - critImpact - instead of `impact` on a crit, where the crit take is a
//              different blow (a kick);
//   - EFFECT_SOUNDS - a DoT tick with its number, and a stun, a buff, a
//              debuff or a heal as it lands, each at most once per moment.
//
//  The tone under each row is the engine's placeholder (cues.ts's header):
//  silent unless the placeholder switch is on, and only if the file fails.
// ===========================================================================

import type { Cue, Tone } from "./cues";

const tick: Tone = { type: "square", freq: [660], step: 0.04, peak: 0.1 };
const row = (file: string): Cue => ({ bus: "sfx", tone: tick, file });

/** Every spell sound file, by id. */
export const SPELL_SFX = {
  "spell.axe.swing": row("sfx_spell_axe_swing.ogg"),
  "spell.axe.hit": row("sfx_spell_axe_hit.ogg"),
  "spell.axe.hitHeavy": row("sfx_spell_axe_hit_heavy.ogg"),
  "spell.cry.maleA": row("sfx_spell_cry_male_a.ogg"),
  "spell.cry.maleB": row("sfx_spell_cry_male_b.ogg"),
  "spell.cry.female": row("sfx_spell_cry_female.ogg"),
  "spell.cry.maleC": row("sfx_spell_cry_male_c.ogg"),
  "spell.cannon.shot": row("sfx_spell_cannon_shot.ogg"),
  "spell.cannon.blast": row("sfx_spell_cannon_blast.ogg"),
  "spell.bow.draw": row("sfx_spell_bow_draw.ogg"),
  "spell.arrow.hit": row("sfx_spell_arrow_hit.ogg"),
  "spell.arrow.pierce": row("sfx_spell_arrow_pierce.ogg"),
  "spell.arrow.rain": row("sfx_spell_arrow_rain.ogg"),
  "spell.arrow.rainFall": row("sfx_spell_arrow_rain_fall.ogg"),
  "spell.arrow.split": row("sfx_spell_arrow_split.ogg"),
  "spell.sword.swing": row("sfx_spell_sword_swing.ogg"),
  "spell.sword.hit": row("sfx_spell_sword_hit.ogg"),
  "spell.sword.strike": row("sfx_spell_sword_strike.ogg"),
  "spell.sword.shield": row("sfx_spell_sword_shield.ogg"),
  "spell.kick": row("sfx_spell_kick.ogg"),
  "spell.kick.heavy": row("sfx_spell_kick_heavy.ogg"),
  "spell.air.whistle": row("sfx_spell_air_whistle.ogg"),
  "spell.air.impact": row("sfx_spell_air_impact.ogg"),
  "spell.water.cast": row("sfx_spell_water_cast.ogg"),
  "spell.water.bolt": row("sfx_spell_water_bolt.ogg"),
  "spell.water.splash": row("sfx_spell_water_splash.ogg"),
  "spell.water.waveCast": row("sfx_spell_water_wave_cast.ogg"),
  "spell.water.wave": row("sfx_spell_water_wave.ogg"),
  "spell.ice.cast": row("sfx_spell_ice_cast.ogg"),
  "spell.ice.hit": row("sfx_spell_ice_hit.ogg"),
  "spell.ice.lanceCast": row("sfx_spell_ice_lance_cast.ogg"),
  "spell.ice.charge": row("sfx_spell_ice_charge.ogg"),
  "spell.ice.burst": row("sfx_spell_ice_burst.ogg"),
  "spell.dark.charge": row("sfx_spell_dark_charge.ogg"),
  "spell.dark.burst": row("sfx_spell_dark_burst.ogg"),
  "spell.dagger.swing": row("sfx_spell_dagger_swing.ogg"),
  "spell.dagger.cut": row("sfx_spell_dagger_cut.ogg"),
  "spell.dagger.rend": row("sfx_spell_dagger_rend.ogg"),
  "spell.punch.swing": row("sfx_spell_punch_swing.ogg"),
  "spell.elbow": row("sfx_spell_elbow.ogg"),
  "spell.fist": row("sfx_spell_fist.ogg"),
  "spell.fist.light": row("sfx_spell_fist_light.ogg"),
  "spell.light.cast": row("sfx_spell_light_cast.ogg"),
  "spell.smite": row("sfx_spell_smite.ogg"),
  "spell.heal.cast": row("sfx_spell_heal_cast.ogg"),
  "spell.blessing": row("sfx_spell_blessing.ogg"),
  "spell.bone.fist": row("sfx_spell_bone_fist.ogg"),
  "spell.bone.crush": row("sfx_spell_bone_crush.ogg"),
  "spell.skull.bash": row("sfx_spell_skull_bash.ogg"),
  "spell.monster.swing": row("sfx_spell_monster_swing.ogg"),
  "spell.stone.growl": row("sfx_spell_stone_growl.ogg"),
  "spell.stone.roar": row("sfx_spell_stone_roar.ogg"),
  "spell.stone.fist": row("sfx_spell_stone_fist.ogg"),
  "spell.stone.pummel": row("sfx_spell_stone_pummel.ogg"),
  "spell.stone.slam": row("sfx_spell_stone_slam.ogg"),
  "spell.hex.cast": row("sfx_spell_hex_cast.ogg"),
  "spell.hex.hit": row("sfx_spell_hex_hit.ogg"),
  "spell.plague.cast": row("sfx_spell_plague_cast.ogg"),
  "spell.plague.hit": row("sfx_spell_plague_hit.ogg"),
  "spell.curse.cast": row("sfx_spell_curse_cast.ogg"),
  "spell.curse.hit": row("sfx_spell_curse_hit.ogg"),
  "spell.banshee.shriek": row("sfx_spell_banshee_shriek.ogg"),
  "spell.banshee.wail": row("sfx_spell_banshee_wail.ogg"),
  // 2026-10-11, the developer: "the banshee's spells sound other than the witch's" - her own landings and veil
  "spell.banshee.boltHit": row("sfx_spell_banshee_bolt_hit.ogg"),
  "spell.banshee.waveHit": row("sfx_spell_banshee_wave_hit.ogg"),
  "spell.banshee.veilCast": row("sfx_spell_banshee_veil_cast.ogg"),
  "spell.banshee.veilHit": row("sfx_spell_banshee_veil_hit.ogg"),
  // 2026-10-11: the witch's three skulls leaving (spell 2), her skulls spinning and their dark blast (spell 3)
  "spell.witch.volley": row("sfx_spell_witch_volley.ogg"),
  "spell.witch.spin": row("sfx_spell_witch_spin.ogg"),
  "spell.witch.blast": row("sfx_spell_witch_blast.ogg"),
  "spell.golem.swing": row("sfx_spell_golem_swing.ogg"),
  "spell.golem.maul": row("sfx_spell_golem_maul.ogg"),
  "spell.golem.roar": row("sfx_spell_golem_roar.ogg"),
  "spell.golem.charge": row("sfx_spell_golem_charge.ogg"),
  "spell.golem.quake": row("sfx_spell_golem_quake.ogg"),
  "spell.lich.bolt": row("sfx_spell_lich_bolt.ogg"),
  "spell.lich.bolt.hit": row("sfx_spell_lich_bolt_hit.ogg"),
  "spell.lich.nova": row("sfx_spell_lich_nova.ogg"),
  "spell.lich.raise": row("sfx_spell_lich_raise.ogg"),
  "spell.lich.rise": row("sfx_spell_lich_rise.ogg"),
  // 2026-10-11 round 2: his bone hands closing (spell 2) - his own, no longer the witch's plague hit
  "spell.lich.grip": row("sfx_spell_lich_grip.ogg"),
  "spell.greatsword.swing": row("sfx_spell_greatsword_swing.ogg"),
  "spell.greatsword.hit": row("sfx_spell_greatsword_hit.ogg"),
  "spell.doom.swing": row("sfx_spell_doom_swing.ogg"),
  "spell.doom.hit": row("sfx_spell_doom_hit.ogg"),
  "spell.soul.cast": row("sfx_spell_soul_cast.ogg"),
  "spell.soul.drain": row("sfx_spell_soul_drain.ogg"),
  // 2026-10-11 round 3, the developer's pick "dark heal B3": the death knight healing from the damage he drains
  "spell.soul.heal": row("sfx_spell_soul_heal.ogg"),
  "spell.shovel.swing": row("sfx_spell_shovel_swing.ogg"),
  "spell.shovel.hit": row("sfx_spell_shovel_hit.ogg"),
  "spell.shovel.slam": row("sfx_spell_shovel_slam.ogg"),
  "spell.shovel.bonk": row("sfx_spell_shovel_bonk.ogg"),
  "spell.zombie.growl": row("sfx_spell_zombie_growl.ogg"),
  "spell.zombie.hiss": row("sfx_spell_zombie_hiss.ogg"),
  // 2026-10-11 round 2, the developer: "add a sound of claws" - his groan and the claws raking the air (spell 1)
  "spell.zombie.clawCast": row("sfx_spell_zombie_claw_cast.ogg"),
  "spell.claw": row("sfx_spell_claw.ogg"),
  "spell.bite": row("sfx_spell_bite.ogg"),
  "spell.lunge.hit": row("sfx_spell_lunge_hit.ogg"),
  "spell.tick.burn": row("sfx_spell_tick_burn.ogg"),
  "spell.tick.poison": row("sfx_spell_tick_poison.ogg"),
  "spell.tick.bleed": row("sfx_spell_tick_bleed.ogg"),
  "spell.stun": row("sfx_spell_stun.ogg"),
  "spell.buff": row("sfx_spell_buff.ogg"),
  "spell.debuff": row("sfx_spell_debuff.ogg"),
  "spell.heal": row("sfx_spell_heal.ogg"),
} satisfies Record<string, Cue>;

export type SpellSfxId = keyof typeof SPELL_SFX;

export interface SpellSound {
  cast?: SpellSfxId;
  /** When the cast sound plays, as a share of the take (2026-10-08) - with its start when absent. */
  castAt?: number;
  impact?: SpellSfxId;
  critImpact?: SpellSfxId;
  /** The cast sound of the crit take, where it is a different blow - with its own moment (`critCastAt`). */
  critCast?: SpellSfxId;
  critCastAt?: number;
  /** An arrow rain's shower, as it starts to fall (Battle.svelte launchRain, 2026-10-11). */
  rain?: SpellSfxId;
}

/** Flena draws her string back from f28 of her take, in all three spells (SPELL_SOUNDS' flena rows). */
export const FLENA_DRAW = 28 / 60;

/**
 * Each spell's sounds, by `<art owner>:<slot>` - the character whose takes
 * play (heroAnims' artIdOf, so an elemental variant sounds like its base) and
 * the skill's 1-based place in its template. The notes are the developer's
 * spellyCharacters.txt.
 */
export const SPELL_SOUNDS: Readonly<Record<string, SpellSound>> = {
  // mesna: one axe swing, two on a crit; a battle cry; two heavy swings, three on a crit
  "mesna:1": { cast: "spell.axe.swing", impact: "spell.axe.hit" },
  "mesna:2": { cast: "spell.cry.maleA" },
  "mesna:3": { cast: "spell.axe.swing", impact: "spell.axe.hitHeavy" },
  // hanca: a hand cannon; a woman's battle cry; the cannon, bigger and harder
  "hanca:1": { impact: "spell.cannon.shot" },
  "hanca:2": { cast: "spell.cry.female" },
  "hanca:3": { impact: "spell.cannon.blast" },
  // longbo: draw and loose; a shower of arrows; a big piercing shot. The draw as he draws, in all three
  // (2026-10-11, the developer: "the bow's draw on the real drawing, as Flena's"): Longshot's string comes back
  // from f28 of 60, Arrow Rain's (41 frames, the bow upright) from f11 (measured on the frames); the rain's
  // shower sounds as it starts to fall, the hit with the numbers
  "longbo:1": { cast: "spell.bow.draw", castAt: 28 / 60, impact: "spell.arrow.hit" },
  "longbo:2": { cast: "spell.bow.draw", castAt: 11 / 41, impact: "spell.arrow.rain", rain: "spell.arrow.rainFall" },
  // the draw as he draws (2026-10-08, measured on spell3: the string comes back from f28)
  "longbo:3": { cast: "spell.bow.draw", castAt: 28 / 60, impact: "spell.arrow.pierce" },
  // flena: Longbo's bow, and one arrow that splits. The draw as she draws, in all three (2026-10-08, the
  // developer, twice: "the bow's draw sounds too early - not straight after the click on the attack"). Her
  // three takes are one take (the sheets are pixel for pixel the same), measured on its frames in both views:
  // an arrow from the quiver f12-16, nocked f17-25, the bow up f25-26, the string
  // hand on the string f27, the string coming back f28 (back view: the hand halfway to the chin; front: at
  // the chest) to full draw f29-30, held until she lets go. Flena 1 and 3 played it with the click.
  "flena:1": { cast: "spell.bow.draw", castAt: FLENA_DRAW, impact: "spell.arrow.hit" },
  "flena:2": { cast: "spell.bow.draw", castAt: FLENA_DRAW, impact: "spell.arrow.pierce" },
  "flena:3": { cast: "spell.bow.draw", castAt: FLENA_DRAW, impact: "spell.arrow.split" },
  // memfis: one swing; a slash sent as air at everyone; a sword and shield slash
  "memfis:1": { cast: "spell.sword.swing", impact: "spell.sword.hit" },
  "memfis:2": { cast: "spell.air.whistle", impact: "spell.air.impact" },
  "memfis:3": { cast: "spell.sword.swing", impact: "spell.sword.shield" },
  // grayet (water): a bolt; bolts at everyone; a wave
  "grayet:1": { cast: "spell.water.cast", impact: "spell.water.bolt" },
  "grayet:2": { cast: "spell.water.cast", impact: "spell.water.splash" },
  "grayet:3": { cast: "spell.water.waveCast", impact: "spell.water.wave" },
  // ryass (ice): a spark; a lance; prepared, then "bum" - unlike Grayet's wave
  "ryass:1": { cast: "spell.ice.cast", impact: "spell.ice.hit" },
  "ryass:2": { cast: "spell.ice.lanceCast", impact: "spell.ice.hit" },
  "ryass:3": { cast: "spell.ice.charge", impact: "spell.ice.burst" },
  // mohan: a swing, a kick on a crit; another, different swing; a darker spell. Lunar Strike's swing
  // (2026-10-11, the developer: "the sword's swish before the impact is missing"): the sword sweeps out
  // f24-28, its blow at f27 (hitTiming.ts) - the swish starts at f19 and peaks 0.14 s in, at f25
  "mohan:1": { cast: "spell.sword.swing", impact: "spell.sword.hit", critImpact: "spell.kick" },
  "mohan:2": { cast: "spell.sword.swing", castAt: 19 / 60, impact: "spell.sword.strike" },
  "mohan:3": { cast: "spell.dark.charge", impact: "spell.dark.burst" },
  // dagerna: two quick knife cuts; a fist/elbow; two big cuts
  "dagerna:1": { cast: "spell.dagger.swing", impact: "spell.dagger.cut" },
  "dagerna:2": { cast: "spell.punch.swing", impact: "spell.elbow" },
  "dagerna:3": { cast: "spell.dagger.swing", impact: "spell.dagger.rend" },
  // feekin: fists; a man's battle cry; a salvo of ~4 punches, a kick on a crit
  "feekin:1": { cast: "spell.punch.swing", impact: "spell.fist" },
  // a darker man's shout (2026-10-08, the developer: "a male shout, not a cheerful one")
  "feekin:2": { cast: "spell.cry.maleC" },
  // the flurry's wind-up (2026-10-11, the developer: "spell 3, normal and crit, the wind-up sound is missing"):
  // he pulls back from f11 into his first punch at f16 (the swish peaks 73 ms in, at f14); the crit's kick
  // winds round from f8 and lands at f25 - its swish from f20
  "feekin:3": { cast: "spell.punch.swing", castAt: 11 / 60, critCast: "spell.punch.swing", critCastAt: 20 / 60, impact: "spell.fist.light", critImpact: "spell.kick.heavy" },
  // lena (light): a smite; heals everyone; blesses her side. Smite without its cast (2026-10-11, the
  // developer: "away with spell 1's first, creaky sound") - the smite alone, as it lands. The blessing's
  // sound as her hand is fully up (2026-10-11): it rises f14-20 and is at its highest at f21-22, both
  // views - and the blessing lands then too (hitTiming.ts SKILL_IMPACT_FRAMES)
  "lena:1": { impact: "spell.smite" },
  "lena:2": { cast: "spell.heal.cast" },
  "lena:3": { cast: "spell.blessing", castAt: 21 / 60 },
  // skeleton: fists; the same harder; a skull headbutt
  "skeleton:1": { cast: "spell.monster.swing", impact: "spell.bone.fist" },
  "skeleton:2": { cast: "spell.monster.swing", impact: "spell.bone.crush" },
  "skeleton:3": { cast: "spell.monster.swing", impact: "spell.skull.bash" },
  // gargoyle: fists; harder; two fast fists
  "gargoyle:1": { cast: "spell.stone.growl", impact: "spell.stone.fist" },
  "gargoyle:2": { cast: "spell.stone.roar", impact: "spell.stone.pummel" },
  "gargoyle:3": { cast: "spell.stone.roar", impact: "spell.stone.slam" },
  // witch: dark magic on every spell. 2026-10-11 (the developer): spell 2's "aeroplane" (the plague's wind) gone -
  // spell 1's cast three times quickly, a skull each; spell 3 her skulls spinning as she casts, then their dark
  // blast where they burst, with the damage
  "witch:1": { cast: "spell.hex.cast", impact: "spell.hex.hit" },
  "witch:2": { cast: "spell.witch.volley", impact: "spell.plague.hit" },
  "witch:3": { cast: "spell.witch.spin", impact: "spell.witch.blast" },
  // banshee (dark, 2026-10-08): a ghost's shriek as she casts her bolt and her wave; since 2026-10-11 (the
  // developer: "other sounds than the witch's") her own ghostly landings and her own death veil
  "banshee:1": { cast: "spell.banshee.shriek", impact: "spell.banshee.boltHit" },
  "banshee:2": { cast: "spell.banshee.wail", impact: "spell.banshee.waveHit" },
  "banshee:3": { cast: "spell.banshee.veilCast", impact: "spell.banshee.veilHit" },
  // bone golem (earth, 2026-10-08, the developer: "heavy bones, crushing, rumbling"): a giant's swing and a
  // bone fist; his roar over his allies (a buff - no impact); the earth rumbling as he gathers, the quake
  "bonegolem:1": { cast: "spell.golem.swing", impact: "spell.golem.maul" },
  "bonegolem:2": { cast: "spell.golem.roar" },
  "bonegolem:3": { cast: "spell.golem.charge", impact: "spell.golem.quake" },
  // lich (dark, the boss since 2026-10-09): a dark push as he throws his bolt and dark magic where it lands;
  // a dark cast and the bone hands closing (spell.lich.grip, 2026-10-11 round 2 - "a dark mage"); a long dark
  // transformation over his raising (a raising - no impact: each one rising sounds as it rises, Battle.svelte
  // REVIVE_SOUND)
  "lich:1": { cast: "spell.lich.bolt", impact: "spell.lich.bolt.hit" },
  "lich:2": { cast: "spell.lich.nova", impact: "spell.lich.grip" },
  "lich:3": { cast: "spell.lich.raise" },
  // deathknight (an elite since 2026-10-09): a big strike; a mega blow; soul harvest heals from its damage
  "deathknight:1": { cast: "spell.greatsword.swing", impact: "spell.greatsword.hit" },
  "deathknight:2": { cast: "spell.doom.swing", impact: "spell.doom.hit" },
  "deathknight:3": { cast: "spell.soul.cast", impact: "spell.soul.drain" },
  // gravedigger: a shovel, or metal
  "gravedigger:1": { cast: "spell.shovel.swing", impact: "spell.shovel.hit" },
  "gravedigger:2": { cast: "spell.shovel.swing", impact: "spell.shovel.slam" },
  "gravedigger:3": { cast: "spell.shovel.swing", impact: "spell.shovel.bonk" },
  // zombie: rather fists - and claws (2026-10-11 round 2: spell 1's cast rakes the air, its impact the claws')
  "zombie:1": { cast: "spell.zombie.clawCast", impact: "spell.claw" },
  "zombie:2": { cast: "spell.zombie.growl", impact: "spell.bite" },
  "zombie:3": { cast: "spell.zombie.hiss", impact: "spell.lunge.hit" },
};

/** The spell's sounds, or undefined for a spell without its own. */
export function spellSoundOf(artId: string, slot: number | null): SpellSound | undefined {
  return slot === null ? undefined : SPELL_SOUNDS[`${artId}:${slot + 1}`];
}

/** A DoT tick's sound, by effect type. */
export const TICK_SOUNDS: Readonly<Record<string, SpellSfxId>> = {
  "dot-burn": "spell.tick.burn",
  "dot-poison": "spell.tick.poison",
  "dot-bleed": "spell.tick.bleed",
};

/** What an effect landing sounds like: a stun has its own, the rest are a buff or a debuff. */
export function effectSoundOf(effect: string, isDebuff: boolean): SpellSfxId {
  if (effect === "stun") return "spell.stun";
  return isDebuff ? "spell.debuff" : "spell.buff";
}

export const HEAL_SOUND: SpellSfxId = "spell.heal";
/** The healers whose heal sounds as their own (2026-10-11): the death knight's is dark - drawn from the damage he drains. */
export const HEAL_SOUND_BY_HEALER: Readonly<Record<string, SpellSfxId>> = { deathknight: "spell.soul.heal" };
/** What a heal landing sounds like, by its healer's art (a variant as its base): its own, else the heal. */
export function healSoundOf(healerArt: string | null | undefined): SpellSfxId {
  return (healerArt && HEAL_SOUND_BY_HEALER[healerArt]) || HEAL_SOUND;
}
/** A fallen fighter rising (a revive - the lich's raising, 2026-10-09), once per moment, however many rise. */
export const REVIVE_SOUND: SpellSfxId = "spell.lich.rise";

/** Voices: at a faster battle they are never sped up (engine.ts fitToSpeed). */
export const VOICE_SFX: ReadonlySet<string> = new Set<SpellSfxId>(["spell.cry.maleA", "spell.cry.maleB", "spell.cry.maleC", "spell.cry.female"]);
