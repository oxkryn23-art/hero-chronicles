// ===========================================================================
//  cues.ts — THE ONE PLACE A SOUND IS DEFINED.
//
//  Every cue in the game is a row in `CUES`. Call sites know only the id
//  (`play("ui.click")`), so swapping a placeholder for a real recording is a
//  change to ONE LINE here and nothing else anywhere.
//
//  ── HOW TO ADD A REAL FILE ────────────────────────────────────────────────
//  Put the file in `web/public/audio/`, then add `file` to its row:
//
//      "ui.click": { bus: "ui", tone: blip(880, 0.04), file: "ui-click.ogg" },
//
//  MUSIC FIRST GOES THROUGH tools/audio/master_music_loop.py — see
//  tools/audio/README.md. The engine loops the whole decoded file and nothing
//  else, so the loop point, the seam and the loudness are fixed there, once.
//  ONE EXCEPTION: the developer's package of 2026-10-02 (web/public/audio,
//  MANIFEST.md) is delivered final and ships as delivered - README says why.
//
//  HOW LOUD is not decided here: every level - the channels, a cue's own
//  level under its channel - lives in levels.ts.
//
//  The placeholder stays in the row on purpose: it is what plays if the file
//  is missing or fails to decode, so a bad deploy is quiet-and-obviously-
//  placeholder rather than silent. Delete the tone only once the file is
//  confirmed live.
//
//  FORMAT: .ogg. Smaller than .m4a at the same quality and supported by every
//  browser this game targets EXCEPT Safari before 17. If Safari support turns
//  out to matter, the fallback is a second field rather than a re-encode of
//  everything — `file` becomes `{ ogg, m4a }` and `loadCue` picks with
//  `canPlayType`. Written down here rather than built now, because building it
//  costs a branch in the loader for a browser nobody has reported yet.
//
//  ── THE PLACEHOLDERS ARE MEANT TO SOUND WRONG ─────────────────────────────
//  They are square and saw waves with hard edges — the sound of a synthesiser
//  test tone, not an attempt at a sword or a coin. That is deliberate: nobody
//  should have to wonder whether a cue is finished. If it sounds like a beep,
//  it has no file yet.
// ===========================================================================


import { ERROR_COOLDOWN_MS } from "./levels";
/**
 * Which volume slider a sound answers to.
 *
 *  music — the looping background tracks.
 *  sfx   — everything else: combat, shop, summon, rewards, and since the
 *          developer's package (2026-10-02) the victory, defeat and level-up
 *          sounds too - they are delivered as effects. The Sound slider.
 *  ui    — clicks and tabs, riding the Sound slider at a fixed fraction.
 */
export type Bus = "music" | "sfx" | "ui";

/**
 * A placeholder tone. Deliberately crude — see the header. `type` is an
 * OscillatorNode wave; `square` and `sawtooth` are the two that cannot be
 * mistaken for a real recording.
 */
export interface Tone {
  type: OscillatorType;
  /** Hz, in order. More than one plays them as a short sequence. */
  freq: number[];
  /** Seconds per step. */
  step: number;
  /** Peak gain before the bus, 0-1. Kept low: square waves are loud. */
  peak: number;
  /** Loop the sequence until stopped. Background music only — a jingle is on
   *  the music bus too, but it must end. */
  loop?: boolean;
}

export interface Cue {
  bus: Bus;
  tone: Tone;
  /** Filename under /audio/. Absent = placeholder only. See the header. */
  file?: string;
  /** At most one playing at a time: a new one is dropped while it sounds. */
  single?: boolean;
  /** Dropped when the last one started less than this many ms ago. */
  cooldownMs?: number;
}

const blip = (hz: number, step = 0.05, peak = 0.18): Tone => ({
  type: "square",
  freq: [hz],
  step,
  peak,
});
const seq = (freq: number[], step = 0.07, peak = 0.16): Tone => ({
  type: "square",
  freq,
  step,
  peak,
});
const rough = (hz: number, step = 0.09, peak = 0.2): Tone => ({
  type: "sawtooth",
  freq: [hz],
  step,
  peak,
});
const drone = (freq: number[], step = 0.6): Tone => ({
  type: "sawtooth",
  freq,
  step,
  peak: 0.05,
  loop: true,
});

/**
 * Every sound in the game.
 *
 * The id is `<area>.<thing>`, and the area is not decoration — it is how a
 * reader finds the call site. Nothing outside this file may invent an id:
 * `play()` takes `CueId`, so a typo does not compile.
 */
/**
 * Declared through RAW so the keys stay literal (that is what makes `CueId`
 * a union of the real ids, and a typo not compile) while the VALUES are the
 * `Cue` interface rather than each row's own narrow inferred shape. Without
 * that, `CUES[id].file` does not typecheck at all for a row that has no file
 * — which is every row that needs asking about.
 */
const RAW = {
  // ── music (looping, one at a time) ──────────────────────────────────────
  // The first real recording in this file: the developer's own village track,
  // mastered by tools/audio/master_music_loop.py into a 52-bar loop (108 BPM,
  // 115.56 s) with its transients compressed. The drone stays on the row as
  // the fallback — see the header — so a bad deploy is an obvious placeholder
  // rather than a silent village.
  "music.village": { bus: "music", tone: drone([196, 262, 233]), file: "music_village.ogg" },
  // The world map (Adventure), its regions and the arena menus.
  "music.worldmap": { bus: "music", tone: drone([175, 220, 196]), file: "music_world_map.ogg" },
  // From the team select into the fight, one track that does not restart.
  "music.combat": { bus: "music", tone: { ...drone([147, 175, 165], 0.5), peak: 0.035 }, file: "music_combat.ogg" },

  // ── ui ──────────────────────────────────────────────────────────────────
  // The first real UI recording. The tone STAYS beside it, per this file's own
  // header: it is what plays if the file is missing, so a bad deploy is an
  // obvious placeholder rather than a mute button.
  "ui.click": { bus: "ui", tone: blip(880, 0.035, 0.12), file: "Click_sound_ui.ogg" },
  // Hover is new - nothing in the game made a sound on mouseover before.
  //
  // ITS TONE IS DELIBERATELY ALMOST SILENT, and that is not the same choice as
  // every other row here. Elsewhere a placeholder should be heard, so the gap
  // is obvious. A hover placeholder would fire on every pointer that crosses
  // any of 179 buttons, which is not "obviously missing", it is unusable - so
  // if the file ever fails to load this goes quiet instead.
  "ui.hover": { bus: "ui", tone: blip(1320, 0.02, 0.01), file: "Hover_sound.ogg" },
  "ui.tab": { bus: "ui", tone: seq([660, 880], 0.045, 0.12) },
  "ui.confirm": { bus: "ui", tone: seq([740, 988], 0.06, 0.14) },
  // On the effects channel at full level: the package's sounds are levelled
  // as effects. One at a time and never twice within ERROR_COOLDOWN_MS, so ten
  // fast taps on a locked island are not ten error sounds stacked.
  "ui.error": { bus: "sfx", tone: seq([220, 165], 0.09, 0.16), file: "sfx_ui_error.ogg", single: true, cooldownMs: ERROR_COOLDOWN_MS },

  // ── shop ────────────────────────────────────────────────────────────────
  "shop.buy": { bus: "sfx", tone: seq([523, 784, 1047], 0.06), file: "sfx_buy.ogg" },
  "shop.sell": { bus: "sfx", tone: seq([784, 523], 0.07), file: "sfx_sell.ogg" },

  // ── equipment ───────────────────────────────────────────────────────────
  // Which one plays is equipCue(slot, class), below.
  "equip.weapon.warrior": { bus: "sfx", tone: seq([330, 247], 0.05), file: "sfx_equip_weapon_warrior.ogg" },
  "equip.weapon.hunter": { bus: "sfx", tone: seq([440, 330], 0.05), file: "sfx_equip_weapon_hunter.ogg" },
  "equip.weapon.mage": { bus: "sfx", tone: seq([587, 440], 0.05), file: "sfx_equip_weapon_mage.ogg" },
  "equip.ring": { bus: "sfx", tone: seq([1175, 1568], 0.04), file: "sfx_equip_ring.ogg" },
  "equip.armor.warrior": { bus: "sfx", tone: seq([220, 165], 0.06), file: "sfx_equip_armor_warrior.ogg" },
  "equip.armor": { bus: "sfx", tone: seq([294, 220], 0.06), file: "sfx_equip_armor.ogg" },
  // Registered, not wired: no upgrade screen exists yet (the developer's call,
  // 2026-10-02). Each file is three hammer strikes and the result, so it is
  // played whole once the result is known - never cut.
  "upgrade.success": { bus: "sfx", tone: seq([523, 659, 784], 0.08), file: "sfx_upgrade_success.ogg" },
  "upgrade.fail": { bus: "sfx", tone: seq([392, 311, 233], 0.08), file: "sfx_upgrade_fail.ogg" },

  // ── summon ──────────────────────────────────────────────────────────────
  "summon.open": { bus: "sfx", tone: seq([330, 440, 554, 659], 0.08) },
  // One per rarity, because the reveal is the whole point of the screen and a
  // single sound would flatten it. Rising length and pitch with rarity.
  "summon.common": { bus: "sfx", tone: seq([440], 0.1) },
  "summon.rare": { bus: "sfx", tone: seq([440, 587], 0.1) },
  "summon.epic": { bus: "sfx", tone: seq([440, 587, 740], 0.1) },
  "summon.legendary": { bus: "sfx", tone: seq([440, 587, 740, 988, 1319], 0.11) },
  "summon.mythical": { bus: "sfx", tone: seq([523, 659, 784, 1047, 1319, 1568], 0.11) },

  // ── battle ──────────────────────────────────────────────────────────────
  "battle.hit.melee": { bus: "sfx", tone: rough(150, 0.08, 0.22) },
  "battle.hit.ranged": { bus: "sfx", tone: rough(300, 0.06, 0.18) },
  "battle.projectile": { bus: "sfx", tone: seq([1200, 800], 0.04, 0.12) },
  "battle.spell1": { bus: "sfx", tone: seq([392, 523], 0.07) },
  "battle.spell2": { bus: "sfx", tone: seq([349, 466, 587], 0.07) },
  "battle.spell3": { bus: "sfx", tone: seq([311, 415, 523, 622], 0.07) },
  // Layered ON TOP of the hit, not instead of it — a crit is a hit that also
  // did something notable, and the sounds should say the same thing.
  "battle.crit": { bus: "sfx", tone: seq([1568, 2093], 0.05, 0.2) },
  "battle.death": { bus: "sfx", tone: seq([196, 147, 110], 0.12, 0.2) },
  "battle.buff": { bus: "sfx", tone: seq([523, 659], 0.08, 0.14) },
  "battle.debuff": { bus: "sfx", tone: seq([415, 311], 0.08, 0.14) },
  "battle.heal": { bus: "sfx", tone: seq([659, 880], 0.09, 0.14) },
  // The 900ms KILLING_BLOW_HOLD_MS in Battle.svelte is an empty pause today.
  // These two are what it is a pause FOR.
  "battle.killingblow": { bus: "sfx", tone: seq([294, 233, 175], 0.14, 0.24) },
  // Effects since the developer's package; the combat music fades out first.
  "battle.victory": { bus: "sfx", tone: seq([523, 659, 784, 1047], 0.14, 0.2), file: "sfx_victory.ogg" },
  "battle.defeat": { bus: "sfx", tone: seq([392, 311, 233], 0.2, 0.18), file: "sfx_defeat.ogg" },
  // The fight really begins: every sheet in, the loading screen gone. Once a battle.
  "battle.start": { bus: "sfx", tone: seq([392, 523], 0.08), file: "sfx_battle_start.ogg" },
  // A hero placed into a team slot (team select). Not on removal.
  "team.slot": { bus: "sfx", tone: blip(660, 0.04, 0.12), file: "sfx_team_slot.ogg" },

  // ── rewards ─────────────────────────────────────────────────────────────
  // The chest's thump and creak, and its glow: two clips of one file, laid
  // on the lid's movement (levels.ts CUE_CLIP, chestTiming.ts).
  "reward.chest": { bus: "sfx", tone: seq([294, 392, 523], 0.09), file: "sfx_chest_open.ogg" },
  "reward.chest.glow": { bus: "sfx", tone: seq([1047, 1319], 0.08), file: "sfx_chest_open.ogg" },
  // The reward scene counts gold, then XP, for exactly as long as these play.
  "reward.gold": { bus: "sfx", tone: seq([1047, 1319], 0.05), file: "sfx_reward_gold_p08.ogg" },
  "reward.xp": { bus: "sfx", tone: seq([784, 988], 0.05), file: "sfx_reward_xp.ogg" },
  // Once per reward scene, however many heroes levelled up.
  "reward.levelup": { bus: "sfx", tone: seq([523, 659, 784, 1047, 1319], 0.1), file: "sfx_levelup.ogg" },
  // Claiming a reward - quests (one or all), event codes and the like.
  "reward.claim": { bus: "sfx", tone: seq([659, 988], 0.06), file: "sfx_claim.ogg" },

  // ── messages, tutorial ──────────────────────────────────────────────────
  // Registered, not wired: the village has no message system to fire it
  // (the developer's call, 2026-10-02).
  "notify": { bus: "sfx", tone: seq([880, 1175], 0.06), file: "sfx_notify.ogg" },
  // The tutorial's typewriter, every second letter (Dialogue.svelte). One at
  // a time; each play detuned at random (levels.ts TEXT_DETUNE_CENTS).
  "tutorial.text": { bus: "sfx", tone: blip(1760, 0.015, 0.06), file: "sfx_text.ogg", single: true },
} satisfies Record<string, Cue>;

export type CueId = keyof typeof RAW;
export const CUES: Record<CueId, Cue> = RAW;

/**
 * The equip sound for a piece of gear on a hero: by slot, then by class.
 * A weapon sounds like its wielder's class; a ring is the same for everyone;
 * helmet, armor, gloves and boots are heavy on a warrior and light on anyone
 * else. A class without a sound of its own - cleric, or a hero with no class -
 * takes the mage's weapon and the light armor (the developer, 2026-10-02).
 */
export function equipCue(slot: string, heroClass: string | null | undefined): CueId {
  if (slot === "ring") return "equip.ring";
  if (slot === "weapon") {
    if (heroClass === "warrior") return "equip.weapon.warrior";
    if (heroClass === "hunter") return "equip.weapon.hunter";
    return "equip.weapon.mage";
  }
  return heroClass === "warrior" ? "equip.armor.warrior" : "equip.armor";
}

/** Rarity → its reveal cue. Kept here so the mapping lives with the cues. */
export function summonCue(rarity: string): CueId {
  switch (rarity) {
    case "mythical":
      return "summon.mythical";
    case "legendary":
      return "summon.legendary";
    case "epic":
      return "summon.epic";
    case "rare":
      return "summon.rare";
    default:
      return "summon.common";
  }
}
