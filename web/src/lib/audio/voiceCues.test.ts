/**
 * The voice table (voiceCues.ts) against the game: every character that can
 * fight has a voice of its own - an elemental variant its base's - with at
 * least three hit voices and a death cry, cut from sources no other
 * character's voice uses; every row has its file, and the hit voices take
 * turns.
 */
import { describe, it, expect } from "vitest";
import { HAS_AUDIO } from "../test/pipelineSources";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { ELEMENTAL_VARIANTS } from "../../../../src/game/variants";
import { artIdOf } from "../heroAnims";
import { DEATH_VOICE, HIT_VOICES, VOICES, VOICE_SFX_ROWS, hitVoiceRotation, voiceKindOf, type VoiceKind } from "./voiceCues";

const AUDIO = resolve(__dirname, "../../../public/audio");
type Layer = { src: string; start?: number; dur?: number; pitch?: number };
const BUILD = JSON.parse(readFileSync(resolve(__dirname, "../../../../tools/audio/battle_sfx.json"), "utf8")) as {
  files: { file: string; role: string; layers: Layer[] }[];
};
const CHARS = Object.keys(VOICES) as VoiceKind[];

describe("fighters' voices", () => {
  it("every character in the game has a voice, a variant its base's", () => {
    const silent = Object.keys(DEFAULT_CONFIG.heroes).filter((id) => !voiceKindOf(artIdOf(id)));
    expect(silent).toEqual([]);
  });

  it("heroes by sex - Memfis and Ryass are men", () => {
    const by = (sex: string | null) => CHARS.filter((id) => VOICES[id].sex === sex).sort();
    expect(by("male")).toEqual(["feekin", "grayet", "longbo", "memfis", "mesna", "mohan", "ryass"]);
    expect(by("female")).toEqual(["dagerna", "flena", "hanca", "lena"]);
    expect(by(null)).toEqual(["banshee", "bonegolem", "deathknight", "gargoyle", "gravedigger", "lich", "skeleton", "witch", "zombie"]);
  });

  // An elemental variant changes the element, never the sex (the developer, 2026-10-06)
  it("every elemental variant has its base's sex and voice - all of them, Dohan a man as Mohan", () => {
    expect(ELEMENTAL_VARIANTS.length).toBeGreaterThan(80);
    for (const v of ELEMENTAL_VARIANTS) expect(voiceKindOf(artIdOf(v.id)), `${v.id} (${v.name})`).toBe(v.base);
    expect(VOICES[voiceKindOf(artIdOf("nightveil"))!]!.sex).toBe("male");
    expect(VOICES[voiceKindOf(artIdOf("embermis"))!]!.sex, "a Memfis is a man").toBe("male");
  });

  // 2026-10-08, the developer after listening: Mesna keeps hit a and c, Mohan b and c - two is as few as
  // taking turns allows; everyone else keeps three or more. The fourth listening struck out the skeleton's hit c
  const TWO_HITS = new Set<string>(["mesna", "mohan", "skeleton"]);
  it("each of the 20 has at least three hit voices and a death cry - Mesna, Mohan and the skeleton two, as struck out", () => {
    expect(CHARS).toHaveLength(20);
    for (const id of CHARS) {
      if (TWO_HITS.has(id)) expect(HIT_VOICES[id]!.length, id).toBe(2);
      else expect(HIT_VOICES[id]!.length, id).toBeGreaterThanOrEqual(3);
      expect(HIT_VOICES[id]!.length, `${id}: VOICES says how many`).toBe(VOICES[id].hits);
      expect(VOICE_SFX_ROWS[DEATH_VOICE[id]!], id).toBeDefined();
    }
    expect(HIT_VOICES.mesna).toEqual(["voice.mesna.hit.a", "voice.mesna.hit.c"]);
    expect(HIT_VOICES.mohan).toEqual(["voice.mohan.hit.b", "voice.mohan.hit.c"]);
    expect(HIT_VOICES.skeleton).toEqual(["voice.skeleton.hit.a", "voice.skeleton.hit.b"]);
  });

  it("a struck-out voice is gone from the build and the game, not just from the table", () => {
    for (const f of ["sfx_voice_mesna_hit_b.ogg", "sfx_voice_mohan_hit_a.ogg", "sfx_voice_skeleton_hit_c.ogg"]) {
      expect(BUILD.files.map((x) => x.file), f).not.toContain(f);
      expect(existsSync(resolve(AUDIO, f)), f).toBe(false);
    }
  });

  // A voice of its own (the developer, 2026-10-06): nobody sounds like anybody
  // else. Read from the build list itself - what each file is cut from. Two
  // characters may share a recording only where the folder ran out - and then
  // never the same moment of it, and changed (a pitch of its own): Flena's
  // grunts are other grunts of Dagerna's take, two semitones higher. One pair
  // shares a take unchanged by the developer's own call: Lena took Dagerna's hit
  // voices and Dagerna kept her death from the same take (2026-10-08) - other
  // moments of it still.
  it("no two characters' voices are cut from the same moment of a recording, or from one unchanged", () => {
    const cuts: { char: string; src: string; from: number; to: number; pitch: number }[] = [];
    for (const f of BUILD.files.filter((x) => x.role === "voice-hit" || x.role === "voice-death")) {
      const char = f.file.replace(/^sfx_voice_/, "").replace(/_(hit_[a-d]|death)\.ogg$/, "");
      expect(CHARS as string[], f.file).toContain(char);
      for (const l of f.layers) cuts.push({ char, src: l.src, from: l.start ?? 0, to: (l.start ?? 0) + (l.dur ?? 99), pitch: l.pitch ?? 0 });
    }
    for (const a of cuts) {
      for (const b of cuts) {
        if (a.char >= b.char || a.src !== b.src) continue;
        const where = `${a.src}: ${a.char} ${a.from}-${a.to}, ${b.char} ${b.from}-${b.to}`;
        expect(a.to <= b.from || b.to <= a.from, `the same moment - ${where}`).toBe(true);
        if (`${a.char}+${b.char}` === "dagerna+lena" && a.src === "heroes/female_hit/female_hurt_grunts_groans_1.ogg") continue;
        expect(a.pitch, `one recording unchanged for both - ${where}`).not.toBe(b.pitch);
      }
    }
    expect(new Set(cuts.map((c) => c.char)).size).toBe(20);
  });

  it.skipIf(!HAS_AUDIO)("every row's file is in web/public/audio, and the build makes every row", () => {
    const built = new Set(BUILD.files.map((f) => f.file));
    for (const [id, row] of Object.entries(VOICE_SFX_ROWS)) {
      expect(existsSync(resolve(AUDIO, row.file!)), `${id}: ${row.file}`).toBe(true);
      expect(built.has(row.file!), `${id} is built`).toBe(true);
    }
  });

  it("the hit voices take turns: never the same twice in a row, every one heard", () => {
    const next = hitVoiceRotation();
    for (const id of CHARS) {
      const heard = Array.from({ length: HIT_VOICES[id]!.length * 2 }, () => next(id));
      for (let i = 1; i < heard.length; i++) expect(heard[i], `${id} #${i}`).not.toBe(heard[i - 1]);
      expect(new Set(heard).size).toBe(HIT_VOICES[id]!.length);
    }
  });
});
// The developer's listening round, 2026-10-08: proved from the build list - what each file is cut from
describe("fighters' voices after the 2026-10-08 listening", () => {
  const layersOf = (file: string) => BUILD.files.find((f) => f.file === file)!.layers;
  const srcs = (char: string, kind: RegExp) =>
    BUILD.files.filter((f) => f.file.startsWith(`sfx_voice_${char}_`) && kind.test(f.file)).flatMap((f) => f.layers.map((l) => l.src));

  it("Lena has Dagerna's old hits (her groans take) and Dagerna Lena's (the VO_001 takes)", () => {
    expect(new Set(srcs("lena", /_hit_/))).toEqual(new Set(["heroes/female_hit/female_hurt_grunts_groans_1.ogg"]));
    expect(srcs("dagerna", /_hit_/).every((s) => s.startsWith("heroes/female_hit/VO_001_Female_"))).toBe(true);
    expect(layersOf("sfx_voice_lena_hit_a.ogg")[0]!.start, "Dagerna's old hit a, from 2.11 s").toBe(2.11);
    expect(srcs("dagerna", /_death/), "her death stays her own").toEqual(["heroes/female_hit/female_hurt_grunts_groans_1.ogg"]);
  });

  it("the skeleton is bones: nothing cut from a voice folder", () => {
    const all = srcs("skeleton", /./);
    expect(all.length).toBeGreaterThanOrEqual(8);
    for (const s of all) expect(s, s).not.toMatch(/(male_hit|female_hit|death_sound|monsters\/universal\/|zombie_hit|vocal)/); // the monsters' voices, not hits_universal's knocks
  });

  it("the grave digger has one voice, the witch's hits her death's", () => {
    expect(new Set(srcs("gravedigger", /./))).toEqual(new Set(["monsters/death_sound/gravediggerv2.wav"]));
    // 2026-10-11, the developer: "from the delivered death a new death and a new hit" - his new file; round 2: "the new
    // hit_b and the old hit_a and hit_b, taking turns" - her two old hits back from witch.wav, the new one third
    expect(new Set(srcs("witch", /_death/))).toEqual(new Set(["NovejsiZvuk/monstrum/witch/death.wav"]));
    expect(["a", "b", "c"].map((k) => layersOf(`sfx_voice_witch_hit_${k}.ogg`)[0]!.src)).toEqual(
      ["monsters/death_sound/witch.wav", "monsters/death_sound/witch.wav", "NovejsiZvuk/monstrum/witch/death.wav"]);
  });
});

// The developer's second listening round, 2026-10-08: the build list proves where each new sound comes from
describe("sounds after the second 2026-10-08 listening", () => {
  type Entry = { file: string; role: string; layers: (Layer & { offset?: number; gain_db?: number })[]; lowpass_hz?: number; shelf_hz?: number; shelf_db?: number; drive_db?: number; preview_only?: boolean } & Record<string, unknown>;
  const files = BUILD.files as Entry[];
  const entry = (f: string) => files.find((x) => x.file === f)!;
  const BONES = "Breaking_Bones_-_Sound_Effect_for_editing_JeRaKBQrxmg.wav";

  // "FINITO (lock, do not change)": every hero's hits and death as of d8e2dc9, the zombie, the witch, the grave digger.
  // 2026-10-11 the developer's own list re-opened the witch (a new death and hits from his new file) and the grave
  // digger (longer hits): both left the lock until he has listened; the hash below was taken from the json BEFORE
  // that night, so it still proves every other locked voice untouched
  it("the locked voices are exactly as approved - 48 entries, their build unchanged", () => {
    const LOCKED = ["mesna", "feekin", "mohan", "longbo", "ryass", "grayet", "memfis", "dagerna", "lena", "hanca", "flena", "zombie"];
    const locked = files.filter((f) => /^sfx_voice_/.test(f.file) && LOCKED.includes(f.file.split("_")[2]!)).sort((a, b) => (a.file < b.file ? -1 : 1));
    const strip = ({ why: _why, ...rest }: Entry) => rest;
    expect(locked).toHaveLength(48);
    expect(createHash("sha256").update(JSON.stringify(locked.map(strip))).digest("hex"), "a locked voice changed").toBe(
      "37b6f220b9ec5833aa474f1f076cbdb8e5780d4e0a8c5f32674ba12a13cbc02b");
  });

  // "All the sounds are FINITO now - lock them as the others" (the developer, 2026-10-08, after the fourth round's
  // preview): the skeleton, the gargoyle, the death knight, Feekin's cry and the debuff join the lock
  // 2026-10-11: the death knight left this lock as the witch left the one above - the developer asked for his hits
  // and death from his new file, "less muffled"; the hash is the 2026-10-10 json's for the nine that stay
  it("the sounds locked after the fourth listening are exactly as approved - 9 entries, their build unchanged", () => {
    const LOCKED = ["skeleton", "gargoyle"];
    const locked = files.filter((f) => (/^sfx_voice_/.test(f.file) && LOCKED.includes(f.file.split("_")[2]!))
      || f.file === "sfx_spell_cry_male_c.ogg" || f.file === "sfx_spell_debuff.ogg").sort((a, b) => (a.file < b.file ? -1 : 1));
    const strip = ({ why: _why, ...rest }: Entry) => rest;
    expect(locked).toHaveLength(9);
    expect(createHash("sha256").update(JSON.stringify(locked.map(strip))).digest("hex"), "a locked sound changed").toBe(
      "104e9a35eb6769580e8042e98cade62a5e2c24774b734dc8a807a0e44ca89ce3");
  });

  // The approved monster voices, locked like the other approved sets. The hash was taken from the json the moment they were approved.
  const APPROVED_1011 = [
    "sfx_voice_bonegolem_death.ogg", "sfx_voice_bonegolem_hit_a.ogg", "sfx_voice_bonegolem_hit_b.ogg", "sfx_voice_bonegolem_hit_c.ogg",
    "sfx_spell_golem_maul.ogg", "sfx_spell_golem_quake.ogg",
    "sfx_voice_witch_death.ogg", "sfx_voice_witch_hit_a.ogg", "sfx_voice_witch_hit_b.ogg", "sfx_voice_witch_hit_c.ogg", "sfx_spell_witch_volley.ogg",
    "sfx_spell_bone_fist.ogg", "sfx_spell_skull_bash.ogg", "sfx_spell_stun.ogg",
    "sfx_spell_stone_fist.ogg", "sfx_spell_stone_pummel.ogg", "sfx_spell_stone_slam.ogg",
    "sfx_voice_gravedigger_hit_a.ogg", "sfx_voice_gravedigger_hit_b.ogg", "sfx_voice_gravedigger_hit_c.ogg",
    "sfx_spell_lich_bolt.ogg",
  ];
  it("the sounds approved on 2026-10-11 are exactly as approved - 21 entries, their build unchanged", () => {
    const locked = files.filter((f) => APPROVED_1011.includes(f.file)).sort((a, b) => (a.file < b.file ? -1 : 1));
    const strip = ({ why: _why, ...rest }: Entry) => rest;
    expect(locked).toHaveLength(21);
    expect(createHash("sha256").update(JSON.stringify(locked.map(strip))).digest("hex"), "an approved sound changed").toBe(
      "97ef0f1d6555da652111021af720059897e461310f8a6d7cbb0de7c11e57d3a8");
    // approved, so no longer offered: none of them has a candidate left in the preview
    for (const f of APPROVED_1011) expect(files.some((x) => x.preview_only && x.file.startsWith(f.replace(".ogg", "_cand_"))), f).toBe(false);
  });

  // Round 3 (the developer's picks from round 2's preview), locked the same way
  const APPROVED_1011_R3 = [
    "sfx_spell_witch_spin.ogg", "sfx_spell_witch_blast.ogg",
    "sfx_voice_deathknight_hit_c.ogg", "sfx_spell_greatsword_swing.ogg", "sfx_spell_doom_swing.ogg", "sfx_spell_soul_heal.ogg",
    "sfx_voice_banshee_hit_a.ogg", "sfx_voice_banshee_hit_b.ogg", "sfx_voice_banshee_hit_c.ogg", "sfx_spell_banshee_bolt_hit.ogg",
    "sfx_spell_lich_nova.ogg", "sfx_spell_lich_raise.ogg", "sfx_spell_lich_rise.ogg",
    "sfx_spell_golem_roar.ogg", "sfx_spell_golem_swing.ogg", "sfx_spell_golem_charge.ogg",
  ];
  it("the sounds approved in round 3 are exactly as approved - 16 entries, their build unchanged", () => {
    const locked = files.filter((f) => APPROVED_1011_R3.includes(f.file)).sort((a, b) => (a.file < b.file ? -1 : 1));
    const strip = ({ why: _why, ...rest }: Entry) => rest;
    expect(locked).toHaveLength(16);
    expect(createHash("sha256").update(JSON.stringify(locked.map(strip))).digest("hex"), "an approved sound changed").toBe(
      "b9196cc83b57278173f15d478d10d27b0598f2e2d51177d6757b947727836ab8");
    for (const f of APPROVED_1011_R3) expect(files.some((x) => x.preview_only && x.file.startsWith(f.replace(".ogg", "_cand_"))), f).toBe(false);
  });

  // Round 4 (the developer's picks from round 3's preview): the death knight's death and hits a/b, the banshee's and the
  // lich's sounds with their alternatives in (veil hit "dark", grip "combo"), the zombie's but spell 1 and 2's sounds
  const APPROVED_1011_R4 = [
    "sfx_voice_deathknight_death.ogg", "sfx_voice_deathknight_hit_a.ogg", "sfx_voice_deathknight_hit_b.ogg",
    "sfx_voice_banshee_death.ogg", "sfx_spell_banshee_wave_hit.ogg", "sfx_spell_banshee_veil_cast.ogg", "sfx_spell_banshee_veil_hit.ogg",
    "sfx_voice_lich_death.ogg", "sfx_voice_lich_hit_a.ogg", "sfx_voice_lich_hit_b.ogg", "sfx_voice_lich_hit_c.ogg",
    "sfx_spell_lich_bolt_hit.ogg", "sfx_spell_lich_grip.ogg",
    "sfx_spell_zombie_hiss.ogg", "sfx_spell_claw.ogg", "sfx_spell_lunge_hit.ogg",
  ];
  it("the sounds approved in round 4 are exactly as approved - 16 entries, their build unchanged", () => {
    const locked = files.filter((f) => APPROVED_1011_R4.includes(f.file)).sort((a, b) => (a.file < b.file ? -1 : 1));
    const strip = ({ why: _why, ...rest }: Entry) => rest;
    expect(locked).toHaveLength(16);
    expect(createHash("sha256").update(JSON.stringify(locked.map(strip))).digest("hex"), "an approved sound changed").toBe(
      "73238d936ecad0c17882e5228a6010470b39a30a005aa79bc3009574ec3c213f");
    for (const f of APPROVED_1011_R4) expect(files.some((x) => x.preview_only && x.file.startsWith(f.replace(".ogg", "_cand_"))), f).toBe(false);
  });

  // Round 5 (2026-10-12, the developer: "the zombie changes approved, lock them"): spell 1's cast without its swish,
  // spell 2's cast without the hiss, spell 2's landing the swish over the impact cut from his hits_universal/2.ogg
  const APPROVED_1012_ZOMBIE = ["sfx_spell_zombie_claw_cast.ogg", "sfx_spell_zombie_growl.ogg", "sfx_spell_bite.ogg"];
  it("the zombie's last three sounds are exactly as approved - their build unchanged", () => {
    const locked = files.filter((f) => APPROVED_1012_ZOMBIE.includes(f.file)).sort((a, b) => (a.file < b.file ? -1 : 1));
    const strip = ({ why: _why, ...rest }: Entry) => rest;
    expect(locked).toHaveLength(3);
    expect(createHash("sha256").update(JSON.stringify(locked.map(strip))).digest("hex"), "an approved sound changed").toBe(
      "81a2185e816da90ae622d25d1668697f1e5c2c0c747d15e83c6c9c082b80ad57");
    for (const f of APPROVED_1012_ZOMBIE) expect(files.some((x) => x.preview_only && x.file.startsWith(f.replace(".ogg", "_cand_"))), f).toBe(false);
  });

  // third listening: "a blow on bone (a blunt, dry tok/klap) more than a whole crack; the crack only a short addition";
  // the death "a heap of bones thrown on the floor - falling, bouncing, clattering, rolling away"
  const KNOCKS = ["heroes/archer_sounds/Shoot_sounsd/0009_combat_bow_impact_d.wav", "UI/back_001.ogg", "UI/back_002.ogg",
    "heroes/Fist_sounds/Fist_impacts/punch_blocked_02.wav", "hits_universal/impact.4.ogg", "hits_universal/impact.8.ogg"];
  // fourth listening: the death's first blow the heaviest - a dull floor thud under it
  const THUD = "heroes/Fist_sounds/Fist_impacts/IMPACT_LOW_THUD_10.wav";
  it("the skeleton is knocks on bone - each hit its own - with a Breaking Bones crack only as a short, quiet touch", () => {
    const sk = ["hit_a", "hit_b", "death"].map((n) => entry(`sfx_voice_skeleton_${n}.ogg`));
    for (const e of sk) {
      for (const l of e.layers) {
        if (l.src === THUD) expect(e.file === "sfx_voice_skeleton_death.ogg" && (l.offset ?? 0) === 0, `${e.file}: the floor thud only under the death's first blow`).toBe(true);
        else expect([...KNOCKS, BONES], `${e.file}: ${l.src}`).toContain(l.src);
      }
      expect(KNOCKS, `${e.file} opens on a knock`).toContain(e.layers[0]!.src);
      for (const c of e.layers.filter((l) => l.src === BONES)) {
        expect(c.dur!, `${e.file}: the crack short`).toBeLessThanOrEqual(0.1);
        expect(c.gain_db!, `${e.file}: and quiet`).toBeLessThanOrEqual(-8);
      }
    }
    expect(new Set(sk.slice(0, 2).map((e) => JSON.stringify(e.layers))).size, "no two hits built alike").toBe(2);
  });

  // fourth listening: "too funky, arcade-like - irregular timing, no rhythm and no repeat of one same knock, a varied
  // loudness and colour of the bones, a heavier first blow, then a rattle dying away"
  it("the skeleton's death is real bones: the heaviest blow first, then a rattle off the beat, no knock twice alike, dying away", () => {
    const layers = entry("sfx_voice_skeleton_death.ogg").layers as (Layer & { offset?: number; gain_db?: number; lowpass_hz?: number })[];
    const later = layers.filter((l) => (l.offset ?? 0) > 0.05);
    expect(later.length, "many bones").toBeGreaterThanOrEqual(10);
    const loudest = Math.max(...layers.map((l) => l.gain_db ?? 0));
    expect(layers[0]!.offset ?? 0, "the first blow first").toBe(0);
    expect(layers[0]!.gain_db ?? 0, "and the loudest").toBe(loudest);
    expect(Math.max(...later.map((l) => l.gain_db ?? 0)), "every bone after it under it").toBeLessThan(loudest - 3);
    const keys = layers.map((l) => JSON.stringify([l.src, l.start, l.pitch, l.lowpass_hz]));
    expect(new Set(keys).size, "no knock twice alike").toBe(keys.length);
    expect(new Set(later.map((l) => l.lowpass_hz ?? 0)).size, "bones of more than one colour").toBeGreaterThanOrEqual(4);
    // off the beat: the gaps between knocks scattered, not one step or one curve
    const at = later.map((l) => l.offset!).sort((a, b) => a - b);
    const gaps = at.slice(1).map((t, i) => t - at[i]!);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length);
    expect(sd / mean, "no rhythm").toBeGreaterThan(0.5);
    const ratios = gaps.slice(1).map((g, i) => g / gaps[i]!).filter((r) => Number.isFinite(r));
    expect(ratios.filter((r) => Math.abs(r - ratios[0]!) < 0.05).length, "nor one bounce curve").toBeLessThan(ratios.length / 3);
    const third = at[at.length - 1]! / 3;
    const loud = (ls: typeof later) => ls.reduce((a, l) => a + (l.gain_db ?? 0), 0) / ls.length;
    expect(loud(later.filter((l) => l.offset! >= 2 * third)), "dying away").toBeLessThan(loud(later.filter((l) => l.offset! < third)) - 4);
  });

  it("the debuff is MAGEvil slowed with curse5 under it; Feekin's cry one take as shouted; the knight's hits a roar with a throat, cut milder", () => {
    const deb = entry("sfx_spell_debuff.ogg");
    // the fourth round's pick, 'Deep': MAGEvil's second half lower and slowed, curse5 under it, a long tail
    expect(new Set(deb.layers.map((l) => l.src))).toEqual(new Set(["heroes/spells/MAGEvil_Dark Spell Dark Energy Attack_RogueWaves_DruidMagic.wav", "heroes/spells/curse5.ogg"]));
    expect(deb.layers.some((l) => (l as { stretch?: number }).stretch! > 1), "slowed, its pitch kept").toBe(true);
    expect(deb.tail_s, "a long tail").toBe(0.8);
    // third listening: "a human voice - the energy from the delivery, not from effects"; fourth: "powering up 14 is
    // good, put it in the game - only shorten its start a little"
    const cry = entry("sfx_spell_cry_male_c.ogg");
    expect(cry.layers.map((l) => l.src)).toEqual(["heroes/Fist_sounds/Fist_impacts/Hand-to-Hand Combat - Vocal Excursion - Male - Powering Up 14.wav"]);
    expect(cry.layers.every((l) => !l.pitch && !l.offset), "one take, its own pitch, not doubled").toBe(true);
    expect(cry.layers[0]!.start!, "its start trimmed - the preview's 'trimmed more', from 0.55 s").toBe(0.55);
    for (const k of ["drive_db", "tail_s", "shelf_hz", "lowpass_hz"]) expect(cry[k], `no ${k}`).toBeUndefined();
    // 2026-10-11, the developer: "hit and death from the delivered file, less muffled" - his new file alone, no
    // lowpass at all (the old ones were cut at 3.2 kHz), the death as loud as his hits (the fourth listening's ruling)
    const DK = "NovejsiZvuk/monstrum/deathknight/VO_ETC_523_Male_HumanUndead_Death_01.wav";
    for (const n of ["a", "b", "c", "death"]) {
      const dk = entry(n === "death" ? "sfx_voice_deathknight_death.ogg" : `sfx_voice_deathknight_hit_${n}.ogg`);
      expect(dk.layers.map((l) => l.src), `${n}: from his new file`).toEqual([DK]);
      expect(dk.lowpass_hz, `${n}: not muffled`).toBeUndefined();
    }
    expect(entry("sfx_voice_deathknight_death.ogg").target, "as loud as his hits").toBe(entry("sfx_voice_deathknight_hit_b.ogg").target);
    // the preview's candidates are never shipped
    for (const f of files.filter((x) => x.preview_only)) expect(existsSync(resolve(AUDIO, f.file)), f.file).toBe(false);
  });
});
