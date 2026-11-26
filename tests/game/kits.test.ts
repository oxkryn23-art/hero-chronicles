/**
 * The kits as written in spellyCharacters.txt and decided with the designer
 * (2026-10-05).
 * One row per spell, read off the LIVE config, so a kit edit that drifts from
 * the design fails here. Names are placeholders until the designer names the
 * spells.
 */

import { describe, expect, it } from "vitest";
import { validateSkillEffects } from "../../src/engine/effects";
import { validateSkillHits } from "../../src/engine/hits";
import { DEFAULT_CONFIG } from "../../src/game/config";
import type { Skill, SkillEffect } from "../../src/types/entities";

type Want = Partial<Skill> & { id: string; name: string };
const on = (apply: SkillEffect["apply"]) => apply;
/** stat buff/debuff +-30 % for 2 turns, DoT 7.5 % for 3 turns, stun 1 turn */
const stat = (type: SkillEffect["type"], chance: number, apply: SkillEffect["apply"] = "primary-target", extra: Partial<SkillEffect> = {}): SkillEffect =>
  ({ type, duration: 2, value: 30, chance, apply, ...extra });
const dot = (type: SkillEffect["type"], chance: number, apply: SkillEffect["apply"] = "primary-target", extra: Partial<SkillEffect> = {}): SkillEffect =>
  ({ type, duration: 3, value: 7.5, chance, apply, ...extra });
const stun = (chance: number, extra: Partial<SkillEffect> = {}): SkillEffect =>
  ({ type: "stun", duration: 1, chance, apply: "primary-target", ...extra });
const own = { elementDefault: true };

const HERO_KITS: Record<string, Want[]> = {
  mesna: [
    { id: "mesna.axe-swing", name: "Axe Swing", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100, critHitSplit: [40, 60] },
    { id: "mesna.war-roar", name: "War Roar", cooldown: 4, targetType: "self", effects: [stat("atk-up", 100, on("self")), stat("spd-up", 100, on("self"))] },
    { id: "mesna.rending-cleave", name: "Rending Cleave", cooldown: 3, targetType: "enemy-single", damageMultiplier: 155,
      hitSplit: [40, 60], critHitSplit: [25, 30, 45], effects: [dot("dot-bleed", 50)] },
  ],
  hanca: [
    { id: "hanca.cannon-shot", name: "Cannon Shot", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100, effects: [stat("def-down", 25)] },
    { id: "hanca.rally-cry", name: "Rally Cry", cooldown: 3, targetType: "all-allies", effects: [stat("atk-up", 100, "all-allies")] },
    { id: "hanca.heavy-blast", name: "Heavy Blast", cooldown: 2, targetType: "enemy-single", damageMultiplier: 155, effects: [stat("def-down", 75)] },
  ],
  longbo: [
    { id: "longbo.longshot", name: "Longshot", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100, effects: [stat("spd-down", 15, "primary-target", own)] },
    { id: "longbo.arrow-rain", name: "Arrow Rain", cooldown: 4, targetType: "all-enemies", damageMultiplier: 135, effects: [stat("spd-down", 50, "all-enemies")] },
    { id: "longbo.piercing-shot", name: "Piercing Shot", cooldown: 3, targetType: "enemy-single", damageMultiplier: 155, effects: [stat("def-down", 75)] },
  ],
  flena: [
    { id: "flena.quick-shot", name: "Quick Shot", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100, effects: [stat("def-down", 15, "primary-target", own)] },
    { id: "flena.charged-arrow", name: "Charged Arrow", cooldown: 2, targetType: "enemy-single", damageMultiplier: 135, effects: [stat("def-down", 50, "primary-target", own)] },
    { id: "flena.split-arrow", name: "Split Arrow", cooldown: 4, targetType: "all-enemies", damageMultiplier: 125, effects: [stat("def-down", 75, "all-enemies", own)] },
  ],
  memfis: [
    { id: "memfis.blade-strike", name: "Blade Strike", cooldown: 0, targetType: "enemy-single", damageMultiplier: 95, effects: [stat("def-down", 15, "primary-target", own)] },
    { id: "memfis.air-slash", name: "Air Slash", cooldown: 3, targetType: "all-enemies", damageMultiplier: 120 },
    { id: "memfis.crushing-slash", name: "Crushing Slash", cooldown: 4, targetType: "enemy-single", damageMultiplier: 145, effects: [stun(100), dot("dot-bleed", 100)] },
  ],
  grayet: [
    { id: "grayet.arcane-bolt", name: "Arcane Bolt", cooldown: 0, targetType: "enemy-single", damageMultiplier: 90, effects: [stat("def-down", 15, "primary-target", own)] },
    { id: "grayet.bolt-barrage", name: "Bolt Barrage", cooldown: 2, targetType: "all-enemies", damageMultiplier: 115, effects: [stat("def-down", 25, "all-enemies", own)] },
    { id: "grayet.arcane-wave", name: "Arcane Wave", cooldown: 3, targetType: "all-enemies", damageMultiplier: 120, effects: [stat("def-down", 50, "all-enemies", own)] },
  ],
  ryass: [
    { id: "ryass.frost-spark", name: "Frost Spark", cooldown: 0, targetType: "enemy-single", damageMultiplier: 90, effects: [stat("spd-down", 25, "primary-target", own)] },
    { id: "ryass.frost-lance", name: "Frost Lance", cooldown: 3, targetType: "enemy-single", damageMultiplier: 140, effects: [stat("spd-down", 100, "primary-target", own)] },
    { id: "ryass.glacial-burst", name: "Glacial Burst", cooldown: 4, targetType: "all-enemies", damageMultiplier: 130, hitSplit: [30, 70], effects: [stat("spd-down", 50, "all-enemies", own)] },
  ],
  mohan: [
    { id: "mohan.moon-slash", name: "Moon Slash", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100, effects: [dot("dot-bleed", 50), stun(25, { onCrit: true })] },
    { id: "mohan.lunar-strike", name: "Lunar Strike", cooldown: 3, targetType: "enemy-single", damageMultiplier: 155, effects: [stat("atk-down", 100, "primary-target", own)] },
    { id: "mohan.eclipse", name: "Eclipse", cooldown: 5, targetType: "all-enemies", damageMultiplier: 150,
      effects: [stat("atk-down", 100, "all-enemies"), stat("def-down", 100, "all-enemies"), stat("spd-down", 100, "all-enemies")] },
  ],
  dagerna: [
    { id: "dagerna.twin-fangs", name: "Twin Fangs", cooldown: 0, targetType: "enemy-single", damageMultiplier: 110, hitSplit: [40, 60], effects: [dot("dot-bleed", 50)] },
    { id: "dagerna.elbow-smash", name: "Elbow Smash", cooldown: 2, targetType: "enemy-single", damageMultiplier: 140, effects: [stun(75)] },
    { id: "dagerna.shadow-rend", name: "Shadow Rend", cooldown: 3, targetType: "enemy-single", damageMultiplier: 170, hitSplit: [40, 60],
      effects: [dot("dot-bleed", 75), stat("spd-down", 75, "primary-target", own)] },
  ],
  feekin: [
    { id: "feekin.iron-fist", name: "Iron Fist", cooldown: 0, targetType: "enemy-single", damageMultiplier: 110, effects: [stun(15)] },
    { id: "feekin.war-cry", name: "War Cry", cooldown: 4, targetType: "all-allies", effects: [stat("atk-up", 100, "all-allies"), stat("spd-up", 100, "all-allies")] },
    { id: "feekin.fist-flurry", name: "Fist Flurry", cooldown: 3, targetType: "enemy-single", damageMultiplier: 170,
      hitSplit: [20, 20, 25, 35], critHitSplit: [100], effects: [dot("dot-burn", 75, "primary-target", own), stun(75)] },
  ],
  lena: [
    { id: "lena.smite", name: "Smite", cooldown: 0, targetType: "enemy-single", damageMultiplier: 75, effects: [stat("atk-down", 25, "primary-target", own)] },
    { id: "lena.healing-light", name: "Healing Light", cooldown: 2, targetType: "all-allies", healMultiplier: 30 },
    { id: "lena.blessing", name: "Blessing", cooldown: 4, targetType: "all-allies",
      effects: [stat("atk-up", 100, "all-allies"), stat("def-up", 100, "all-allies"), stat("atk-down", 75, "all-enemies", own)] },
  ],
};

/** The fields a kit row pins; `auto` (policy hints) and anything else are left out. */
const KIT_FIELDS = ["id", "name", "cooldown", "targetType", "hits", "damageMultiplier", "hitSplit", "critHitSplit", "drainPct", "revivePct", "healMultiplier", "effects"] as const;
const kitOf = (s: Skill) => Object.fromEntries(KIT_FIELDS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));

/**
 * Every hero spell id the kits of 2026-10-04 had — none may survive. Two ids
 * are reused on purpose and so are not listed: `lena.smite` and
 * `lena.blessing`, whose placeholder names ("Smite", "Blessing") make the same
 * ids; what those spells DO is new and pinned in HERO_KITS above.
 */
const OLD_HERO_IDS = [
  "flena.shot", "flena.pierce", "flena.killshot", "memfis.strike", "memfis.guard", "memfis.slam",
  "lena.heal", "ryass.spark", "ryass.blizzard", "ryass.zero",
  "grayet.bolt", "grayet.ward", "grayet.overload", "dagerna.fangs", "dagerna.crippling", "dagerna.assassinate",
  "longbo.shot", "longbo.volley", "longbo.mark", "hanca.snap", "hanca.powder", "hanca.deadeye",
  "mesna.cleave", "mesna.warcry", "mesna.skullcleaver", "mohan.thread", "mohan.moon", "mohan.veil",
  "feekin.ironfists", "feekin.kindle", "feekin.ironclad",
];

describe("hero kits (spellyCharacters.txt)", () => {
  for (const [hero, want] of Object.entries(HERO_KITS)) {
    it(`${hero}: three spells exactly as designed`, () => {
      const skills = DEFAULT_CONFIG.heroes[hero]!.skills;
      expect(skills.map(kitOf)).toEqual(want);
    });
  }

  it("no spell of the old hero kits is left", () => {
    const ids = new Set(Object.keys(HERO_KITS).flatMap((h) => DEFAULT_CONFIG.heroes[h]!.skills.map((s) => s.id)));
    expect(OLD_HERO_IDS.filter((id) => ids.has(id))).toEqual([]);
  });

  it("every template, variants included, passes the skill validations", () => {
    const bad = Object.values(DEFAULT_CONFIG.heroes).flatMap((t) =>
      t.skills.flatMap((s) => [...validateSkillHits(s), ...validateSkillEffects(s)]));
    expect(bad).toEqual([]);
  });

});

const poison = (chance: number, apply: SkillEffect["apply"] = "primary-target") => dot("dot-poison", chance, apply);

/** The monsters' kits; a monster's bare "debuff" is poison (the txt's monster rule). */
const MONSTER_KITS: Record<string, Want[]> = {
  skeleton: [
    { id: "skeleton.bone-fist", name: "Bone Fist", cooldown: 0, targetType: "enemy-single", damageMultiplier: 95, effects: [poison(15)] },
    { id: "skeleton.bone-crush", name: "Bone Crush", cooldown: 2, targetType: "enemy-single", damageMultiplier: 130, effects: [poison(75)] },
    { id: "skeleton.skull-bash", name: "Skull Bash", cooldown: 2, targetType: "enemy-single", damageMultiplier: 120, effects: [stun(75), poison(75)] },
  ],
  gargoyle: [
    { id: "gargoyle.stone-fist", name: "Stone Fist", cooldown: 0, targetType: "enemy-single", damageMultiplier: 105 },
    { id: "gargoyle.stone-pummel", name: "Stone Pummel", cooldown: 2, targetType: "enemy-single", damageMultiplier: 140, effects: [poison(75)] },
    { id: "gargoyle.twin-slam", name: "Twin Slam", cooldown: 3, targetType: "enemy-single", damageMultiplier: 195, hitSplit: [40, 60], effects: [poison(100)] },
  ],
  witch: [
    { id: "witch.hex-bolt", name: "Hex Bolt", cooldown: 0, targetType: "all-enemies", damageMultiplier: 85, effects: [poison(50, "all-enemies")] },
    { id: "witch.plague-wave", name: "Plague Wave", cooldown: 2, targetType: "all-enemies", damageMultiplier: 115, effects: [poison(50, "all-enemies")] },
    { id: "witch.dark-curse", name: "Dark Curse", cooldown: 4, targetType: "all-enemies", damageMultiplier: 130,
      effects: [poison(75, "all-enemies"), stat("def-down", 75, "all-enemies"), stat("spd-down", 75, "all-enemies")] },
  ],
  // Banshee (2026-10-08): the witch's numbers with single / AoE / single targeting.
  banshee: [
    { id: "banshee.soul-shriek", name: "Soul Shriek", cooldown: 0, targetType: "enemy-single", damageMultiplier: 85, effects: [poison(50)] },
    { id: "banshee.keening-wave", name: "Keening Wave", cooldown: 2, targetType: "all-enemies", damageMultiplier: 115, effects: [poison(50, "all-enemies")] },
    { id: "banshee.death-veil", name: "Death Veil", cooldown: 4, targetType: "enemy-single", damageMultiplier: 130,
      effects: [poison(75), stat("def-down", 75), stat("spd-down", 75)] },
  ],
  // Bone Golem (2026-10-08): an earth tank - an autoattack, a team DEF buff on the buff rule, a charged stun blow.
  bonegolem: [
    { id: "bonegolem.bone-maul", name: "Bone Maul", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100 },
    { id: "bonegolem.ossuary-ward", name: "Ossuary Ward", cooldown: 2, targetType: "all-allies", effects: [stat("def-up", 100, "all-allies")] },
    { id: "bonegolem.grave-quake", name: "Grave Quake", cooldown: 4, targetType: "enemy-single", damageMultiplier: 185, effects: [stun(75)] },
  ],
  // Lich (2026-10-09), the boss: an autoattack, an AoE with a monster's bare debuff (poison), a raising of the fallen.
  lich: [
    { id: "lich.soul-bolt", name: "Soul Bolt", cooldown: 0, targetType: "enemy-single", damageMultiplier: 110 },
    { id: "lich.plague-nova", name: "Plague Nova", cooldown: 3, targetType: "all-enemies", damageMultiplier: 135, effects: [poison(50, "all-enemies")] },
    { id: "lich.raise-the-fallen", name: "Raise the Fallen", cooldown: 6, targetType: "self", revivePct: 30 },
  ],
  // an elite since 2026-10-09 (the lich took the boss's place): the kit kept as it was
  deathknight: [
    { id: "deathknight.death-strike", name: "Death Strike", cooldown: 0, targetType: "enemy-single", damageMultiplier: 120 },
    { id: "deathknight.doom-blade", name: "Doom Blade", cooldown: 2, targetType: "enemy-single", damageMultiplier: 220 },
    { id: "deathknight.soul-harvest", name: "Soul Harvest", cooldown: 5, targetType: "all-enemies", damageMultiplier: 150, drainPct: 50 },
  ],
  gravedigger: [
    { id: "gravedigger.shovel-swing", name: "Shovel Swing", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100, effects: [poison(15)] },
    { id: "gravedigger.grave-strike", name: "Grave Strike", cooldown: 2, targetType: "enemy-single", damageMultiplier: 140, effects: [poison(50)] },
    { id: "gravedigger.grave-slam", name: "Grave Slam", cooldown: 3, targetType: "enemy-single", damageMultiplier: 160, effects: [poison(75), stun(50)] },
  ],
  zombie: [
    { id: "zombie.rotten-claw", name: "Rotten Claw", cooldown: 0, targetType: "enemy-single", damageMultiplier: 95, effects: [poison(15)] },
    { id: "zombie.rotting-bite", name: "Rotting Bite", cooldown: 2, targetType: "enemy-single", damageMultiplier: 125, effects: [poison(50)] },
    { id: "zombie.feral-lunge", name: "Feral Lunge", cooldown: 3, targetType: "enemy-single", damageMultiplier: 145, effects: [poison(75), stun(50)] },
  ],
};

/** Every monster spell id the kits of 2026-10-04 had — none may survive. */
const OLD_MONSTER_IDS = [
  "skeleton.wail", "skeleton.drain", "gargoyle.rake", "gargoyle.stoneskin", "witch.bolt", "witch.hex", "witch.curse",
  "deathknight.chill", "deathknight.nova", "deathknight.doom", "zombie.claw", "zombie.bite", "zombie.resolve",
  "gravedigger.swing", "gravedigger.dig", "gravedigger.unearth",
];

describe("monster kits (spellyCharacters.txt)", () => {
  for (const [monster, want] of Object.entries(MONSTER_KITS)) {
    it(`${monster}: three spells exactly as designed`, () => {
      expect(DEFAULT_CONFIG.heroes[monster]!.skills.map(kitOf)).toEqual(want);
    });
  }

  it("no spell of the old monster kits is left", () => {
    const ids = new Set(Object.keys(MONSTER_KITS).flatMap((m) => DEFAULT_CONFIG.heroes[m]!.skills.map((s) => s.id)));
    expect(OLD_MONSTER_IDS.filter((id) => ids.has(id))).toEqual([]);
  });


  it("a monster's bare debuff is poison, never the element's own", () => {
    const own = Object.keys(MONSTER_KITS).flatMap((m) =>
      DEFAULT_CONFIG.heroes[m]!.skills.flatMap((s) => (s.effects ?? []).filter((e) => e.elementDefault).map(() => s.id)));
    expect(own).toEqual([]);
  });
});
