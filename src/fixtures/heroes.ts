/**
 * Sample heroes + enemies for tests and local experimentation.
 *
 * These are NOT balance values — just fixtures that exercise every engine
 * feature (multi-hit damage, crit, heal, buffs/debuffs, DoT, stun,
 * AoE, ACC vs RES). Real hero data and balance numbers live elsewhere and get
 * plugged into the same `HeroConfig` shape later.
 */

import type { HeroConfig, Stats } from "../types/entities";

function stats(s: Stats): Stats {
  return s;
}

/** Aqua — WATER MAGE (staff caster). Spells are listed in UNLOCK ORDER:
 *  [0] free, [1] hero lvl 5 (800 gold), [2] hero lvl 10 (2500 gold).
 *  The skill IDs keep their legacy `knight.*` names for the same reason the
 *  hero id does — save files and replay logs reference them. Declared in
 *  tools/character.py's manifest, which gates her going live. */
export const KNIGHT: HeroConfig = {
  name: "Aqua",
  stats: stats({
    hp: 1200, atk: 80, def: 60, spd: 95,
    critRate: 15, critDmg: 60, acc: 0, res: 15,
  }),
  skills: [
    // spell1 — free. The single-target lance (VFX "bolt").
    { id: "knight.slash", name: "Water Bolt", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100 },
    {
      // spell2 — hero lvl 5. The AoE wave (VFX "wave"): it visibly washes over
      // EVERY enemy, so it targets all of them. Shaped like mage.firestorm
      // (110 / cd 3), which is already balanced for an epic caster.
      id: "knight.smite", name: "Tidal Wave", cooldown: 3, targetType: "all-enemies",
      damageMultiplier: 110,
      effects: [{ type: "def-down", duration: 2, value: 20, chance: 70, apply: "all-enemies" }],
      // Worth the cooldown against a crowd.
      auto: { priority: 25, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
    {
      // spell3 — hero lvl 10. Defensive self-sustain. It was a 30% max-HP
      // shield until the engine lost the shield (2026-10-05); a 30% max-HP
      // self-heal is the nearest effect that still exists, so the fixture
      // keeps the staying power the tests built on it count on.
      id: "knight.guard", name: "Aqua Veil", cooldown: 3, targetType: "self", healMultiplier: 30,
      effects: [{ type: "def-up", duration: 2, value: 20, chance: 100, apply: "self" }],
      // Self-protect, but don't re-cast while the buff is still up.
      auto: { priority: 10, useWhen: [{ kind: "self-missing-effect", effect: "def-up" }] },
    },
  ],
};

/** Support: single-target heal and a team attack buff. */
export const CLERIC: HeroConfig = {
  name: "Zephyr",
  stats: stats({
    hp: 1000, atk: 70, def: 50, spd: 103,
    critRate: 10, critDmg: 50, acc: 25, res: 10,
  }),
  skills: [
    { id: "cleric.smite", name: "Smite", cooldown: 0, targetType: "enemy-single", damageMultiplier: 80 },
    {
      id: "cleric.heal", name: "Heal", cooldown: 2, targetType: "ally-single", healMultiplier: 25,
      // Only heal when someone actually needs it; target the most-hurt ally.
      auto: { priority: 30, target: "most-hurt-ally", useWhen: [{ kind: "ally-below-hp-pct", pct: 60 }] },
    },
    {
      id: "cleric.blessing", name: "Blessing", cooldown: 3, targetType: "all-allies",
      effects: [{ type: "atk-up", duration: 2, value: 20, chance: 100, apply: "all-allies" }],
      // Keep the team ATK buff up, but don't waste it while it's active.
      auto: { priority: 20, useWhen: [{ kind: "self-missing-effect", effect: "atk-up" }] },
    },
  ],
};

/** Fast DoT/control striker: multi-hit, poison, and a stun nuke. */
export const ROGUE: HeroConfig = {
  name: "Cinder",
  stats: stats({
    // critDmg 78 → 70 after the hunter class mod (−10%) — the designer's fixed target.
    hp: 900, atk: 95, def: 40, spd: 120,
    critRate: 40, critDmg: 78, acc: 40, res: 0,
  }),
  skills: [
    { id: "rogue.stab", name: "Stab", cooldown: 0, targetType: "enemy-single", damageMultiplier: 50, hits: 2 },
    {
      id: "rogue.poison", name: "Poison Blades", cooldown: 2, targetType: "enemy-single",
      damageMultiplier: 60,
      effects: [{ type: "dot-poison", duration: 3, value: 5, chance: 80, apply: "primary-target" }],
      // Spread poison onto a target that isn't already poisoned.
      auto: { priority: 20, target: "lowest-hp-pct-enemy", useWhen: [{ kind: "target-missing-effect", effect: "dot-poison" }] },
    },
    {
      id: "rogue.knockout", name: "Knockout", cooldown: 4, targetType: "enemy-single",
      damageMultiplier: 120,
      effects: [{ type: "stun", duration: 1, chance: 60, apply: "primary-target" }],
      // Highest priority: lock down a not-yet-stunned threat.
      auto: { priority: 30, target: "lowest-hp-pct-enemy", useWhen: [{ kind: "target-missing-effect", effect: "stun" }] },
    },
  ],
};

/** Caster DPS: a bolt, an AoE firestorm, and a frost hit that slows. Placeholder
 * name/skills (to be reworked) — the 4th starter so a team fields four. */
export const MAGE: HeroConfig = {
  name: "Thorus",
  stats: stats({
    // critDmg 70 → 80 after the mage class mod (+15%) — the designer's fixed target.
    hp: 850, atk: 100, def: 38, spd: 108,
    critRate: 40, critDmg: 70, acc: 35, res: 5,
  }),
  skills: [
    { id: "mage.bolt", name: "Arcane Bolt", cooldown: 0, targetType: "enemy-single", damageMultiplier: 95 },
    {
      id: "mage.firestorm", name: "Firestorm", cooldown: 3, targetType: "all-enemies", damageMultiplier: 110,
      // AoE nuke — only worth the cooldown against a crowd.
      auto: { priority: 25, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
    {
      id: "mage.frost", name: "Frostbite", cooldown: 2, targetType: "enemy-single",
      damageMultiplier: 70,
      effects: [{ type: "spd-down", duration: 2, value: 20, chance: 75, apply: "primary-target" }],
      // Slow a fast threat that isn't already chilled.
      auto: { priority: 20, target: "lowest-hp-pct-enemy", useWhen: [{ kind: "target-missing-effect", effect: "spd-down" }] },
    },
  ],
};

/** Basic enemy: a hit plus a team armor-break screech. */
export const GOBLIN: HeroConfig = {
  name: "Goblin",
  stats: stats({
    hp: 800, atk: 65, def: 45, spd: 99,
    critRate: 10, critDmg: 50, acc: 10, res: 10,
  }),
  skills: [
    { id: "goblin.claw", name: "Claw", cooldown: 0, targetType: "enemy-single", damageMultiplier: 90 },
    {
      id: "goblin.screech", name: "Screech", cooldown: 3, targetType: "all-enemies",
      effects: [{ type: "def-down", duration: 2, value: 20, chance: 50, apply: "all-enemies" }],
      // AoE armor-break is only worth it against a crowd.
      auto: { priority: 20, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
  ],
};

/** Tanky boss enemy: high HP/DEF, a big single-target smash. */
export const ORC: HeroConfig = {
  name: "Orc",
  stats: stats({
    hp: 1500, atk: 90, def: 70, spd: 85,
    critRate: 15, critDmg: 70, acc: 0, res: 30,
  }),
  skills: [
    { id: "orc.swing", name: "Swing", cooldown: 0, targetType: "enemy-single", damageMultiplier: 110 },
    {
      id: "orc.smash", name: "Smash", cooldown: 2, targetType: "enemy-single", damageMultiplier: 200,
      // Big nuke into the lowest-HP target to secure a kill.
      auto: { priority: 20, target: "lowest-hp-enemy" },
    },
  ],
};

/** Caster enemy: a hex, an all-ally heal, and an ATK-break curse. Changes a fight's
 * tempo by keeping its team alive — the player must burst it down first. */
export const SHAMAN: HeroConfig = {
  name: "Shaman",
  stats: stats({
    hp: 900, atk: 60, def: 45, spd: 105,
    critRate: 10, critDmg: 50, acc: 30, res: 10,
  }),
  skills: [
    { id: "shaman.hex", name: "Hex", cooldown: 0, targetType: "enemy-single", damageMultiplier: 80 },
    {
      id: "shaman.mend", name: "Mend", cooldown: 3, targetType: "all-allies", healMultiplier: 20,
      // Heal the whole team, but only when someone actually needs it.
      auto: { priority: 30, useWhen: [{ kind: "ally-below-hp-pct", pct: 55 }] },
    },
    {
      id: "shaman.curse", name: "Curse", cooldown: 2, targetType: "enemy-single",
      damageMultiplier: 60,
      effects: [{ type: "atk-down", duration: 2, value: 20, chance: 75, apply: "primary-target" }],
      // Blunt the biggest threat — curse a target that isn't already weakened.
      auto: { priority: 20, target: "lowest-hp-pct-enemy", useWhen: [{ kind: "target-missing-effect", effect: "atk-down" }] },
    },
  ],
};

/** Bruiser enemy: tanky, a heavy stun-club and an AoE quake. The wall a player
 * grinds gear to break. */
export const OGRE: HeroConfig = {
  name: "Ogre",
  stats: stats({
    hp: 1800, atk: 85, def: 65, spd: 80,
    critRate: 10, critDmg: 60, acc: 10, res: 25,
  }),
  skills: [
    { id: "ogre.club", name: "Club", cooldown: 0, targetType: "enemy-single", damageMultiplier: 110 },
    {
      id: "ogre.crush", name: "Crush", cooldown: 3, targetType: "enemy-single", damageMultiplier: 180,
      effects: [{ type: "stun", duration: 1, chance: 45, apply: "primary-target" }],
      // Slam the lowest-HP target that isn't already stunned.
      auto: { priority: 25, target: "lowest-hp-pct-enemy", useWhen: [{ kind: "target-missing-effect", effect: "stun" }] },
    },
    {
      id: "ogre.quake", name: "Quake", cooldown: 2, targetType: "all-enemies", damageMultiplier: 90,
      // AoE is only worth it against a crowd.
      auto: { priority: 20, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
  ],
};

/**
 * Skeleton — MONSTER, dark. Fists, a heavier punch that poisons, and a skull
 * headbutt that stuns and poisons.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. A monster's bare "debuff" is
 * poison (the txt's monster rule), written as such.
 */
export const SKELETON: HeroConfig = {
  name: "Skeleton",
  stats: stats({
    hp: 700, atk: 72, def: 35, spd: 115,
    critRate: 20, critDmg: 60, acc: 20, res: 15,
  }),
  skills: [
    {
      id: "skeleton.bone-fist", name: "Bone Fist", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 95,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 15, apply: "primary-target" }],
    },
    {
      id: "skeleton.bone-crush", name: "Bone Crush", // placeholder name
      cooldown: 2, targetType: "enemy-single", damageMultiplier: 130,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 75, apply: "primary-target" }],
      auto: { priority: 20, target: "lowest-hp-pct-enemy" },
    },
    {
      id: "skeleton.skull-bash", name: "Skull Bash", // placeholder name
      cooldown: 2, targetType: "enemy-single", damageMultiplier: 120,
      effects: [
        { type: "stun", duration: 1, chance: 75, apply: "primary-target" },
        { type: "dot-poison", duration: 3, value: 7.5, chance: 75, apply: "primary-target" },
      ],
      auto: { priority: 30, target: "lowest-hp-pct-enemy", useWhen: [{ kind: "target-missing-effect", effect: "stun" }] },
    },
  ],
};

/**
 * Gargoyle — MONSTER, dark. Fists, a harder punch that poisons, and two fast
 * punches (spell3) for a big hit and a sure poison.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. A monster's bare "debuff" is
 * poison (the txt's monster rule), written as such.
 */
export const GARGOYLE: HeroConfig = {
  name: "Gargoyle",
  stats: stats({
    hp: 1100, atk: 76, def: 52, spd: 82,
    critRate: 10, critDmg: 60, acc: 10, res: 25,
  }),
  skills: [
    {
      id: "gargoyle.stone-fist", name: "Stone Fist", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 105,
    },
    {
      id: "gargoyle.stone-pummel", name: "Stone Pummel", // placeholder name
      cooldown: 2, targetType: "enemy-single", damageMultiplier: 140,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 75, apply: "primary-target" }],
      auto: { priority: 20, target: "lowest-hp-pct-enemy" },
    },
    {
      id: "gargoyle.twin-slam", name: "Twin Slam", // placeholder name
      cooldown: 3, targetType: "enemy-single", damageMultiplier: 195, hitSplit: [40, 60],
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 100, apply: "primary-target" }],
      auto: { priority: 30, target: "lowest-hp-pct-enemy" },
    },
  ],
};

/**
 * Witch — MONSTER, dark (water until 2026-10-09), the must-kill unit: every
 * spell hits the whole team, and her third poisons, breaks defense and slows.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. A monster's bare "debuff" is
 * poison (the txt's monster rule), written as such.
 */
export const WITCH: HeroConfig = {
  name: "Witch",
  stats: stats({
    hp: 850, atk: 68, def: 43, spd: 104,
    critRate: 15, critDmg: 55, acc: 35, res: 10,
  }),
  skills: [
    {
      id: "witch.hex-bolt", name: "Hex Bolt", // placeholder name
      cooldown: 0, targetType: "all-enemies", damageMultiplier: 85,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 50, apply: "all-enemies" }],
    },
    {
      id: "witch.plague-wave", name: "Plague Wave", // placeholder name
      cooldown: 2, targetType: "all-enemies", damageMultiplier: 115,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 50, apply: "all-enemies" }],
      auto: { priority: 20, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
    {
      id: "witch.dark-curse", name: "Dark Curse", // placeholder name
      cooldown: 4, targetType: "all-enemies", damageMultiplier: 130,
      effects: [
        { type: "dot-poison", duration: 3, value: 7.5, chance: 75, apply: "all-enemies" },
        { type: "def-down", duration: 2, value: 30, chance: 75, apply: "all-enemies" },
        { type: "spd-down", duration: 2, value: 30, chance: 75, apply: "all-enemies" },
      ],
      auto: { priority: 30, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
  ],
};

/**
 * Banshee — MONSTER, dark, a mage. The designer's brief (2026-10-08): the
 * witch's kit, same structure and the same numbers - stats, multipliers,
 * cooldowns, effect values and chances - with the targeting changed: spell 1
 * and spell 3 strike ONE target, spell 2 the whole team. Her debuffs are the
 * dark monsters' own (a monster's bare "debuff" is poison, never
 * `elementDefault` - see kits.test.ts), with the witch's defense break and
 * slow on spell 3. Spell 3 drops the witch's "at least two enemies" auto
 * condition, which says nothing about a single-target spell. The names are
 * placeholders until the designer names the spells.
 */
export const BANSHEE: HeroConfig = {
  name: "Banshee",
  stats: stats({
    hp: 850, atk: 68, def: 43, spd: 104,
    critRate: 15, critDmg: 55, acc: 35, res: 10,
  }),
  skills: [
    {
      id: "banshee.soul-shriek", name: "Soul Shriek", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 85,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 50, apply: "primary-target" }],
    },
    {
      id: "banshee.keening-wave", name: "Keening Wave", // placeholder name
      cooldown: 2, targetType: "all-enemies", damageMultiplier: 115,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 50, apply: "all-enemies" }],
      auto: { priority: 20, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
    {
      id: "banshee.death-veil", name: "Death Veil", // placeholder name
      cooldown: 4, targetType: "enemy-single", damageMultiplier: 130,
      effects: [
        { type: "dot-poison", duration: 3, value: 7.5, chance: 75, apply: "primary-target" },
        { type: "def-down", duration: 2, value: 30, chance: 75, apply: "primary-target" },
        { type: "spd-down", duration: 2, value: 30, chance: 75, apply: "primary-target" },
      ],
      auto: { priority: 30 },
    },
  ],
};

/**
 * Bone Golem — MONSTER, earth, a melee tank of bone plates bound in chains.
 * The designer's brief (2026-10-08): a classic single-target autoattack, a
 * defense buff for every ally, and a charged single-target blow with very
 * high damage and a high chance to stun. Element earth is his call.
 *
 * - Stats: the zombie's tank build pushed further - the most HP and DEF of
 *   any monster below the boss, slower than anyone.
 * - Spell 2 follows the buff rule every team buff here follows (Lena's
 *   blessing, Hanca's rally, Feekin's cry): +30% for 2 turns, sure to land.
 *   Cooldown 2 as the designer set it. No damage.
 * - Spell 3, cooldown 4 as set: "very high damage" is the spell table's
 *   "mega", x1.85 of his autoattack = 185% (the rule that made the boss's
 *   Doom Blade 220 off 120 and the gargoyle's Twin Slam 195 off 105), one
 *   blow; "a high chance" is the table's "velka" 75: stun 75% for a turn,
 *   as the skeleton's Skull Bash, Feekin's Fist Flurry and Dagerna's Elbow
 *   Smash. A monster's stun is plain, never `elementDefault` (kits.test.ts).
 *   The names are placeholders until the designer names the spells.
 */
export const BONEGOLEM: HeroConfig = {
  name: "Bone Golem",
  stats: stats({
    hp: 2000, atk: 70, def: 75, spd: 78,
    critRate: 10, critDmg: 55, acc: 20, res: 30,
  }),
  skills: [
    {
      id: "bonegolem.bone-maul", name: "Bone Maul", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
    },
    {
      id: "bonegolem.ossuary-ward", name: "Ossuary Ward", // placeholder name
      cooldown: 2, targetType: "all-allies",
      effects: [{ type: "def-up", duration: 2, value: 30, chance: 100, apply: "all-allies" }],
      auto: { priority: 20, useWhen: [{ kind: "self-missing-effect", effect: "def-up" }] },
    },
    {
      id: "bonegolem.grave-quake", name: "Grave Quake", // placeholder name
      cooldown: 4, targetType: "enemy-single", damageMultiplier: 185,
      effects: [{ type: "stun", duration: 1, chance: 75, apply: "primary-target" }],
      auto: { priority: 30, target: "lowest-hp-pct-enemy", useWhen: [{ kind: "target-missing-effect", effect: "stun" }] },
    },
  ],
};

/**
 * Deathknight — MONSTER, dark, an ELITE since 2026-10-09: the lich took his
 * place as the graveyard's boss (the designer's call) and he fights in the
 * wave before him. A heavy single hit, a much heavier one, and an AoE that
 * heals him for half the HP it takes.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05), kept as it was
 * ("the spells stay"); the names are placeholders until the designer names the spells.
 * A monster's bare "debuff" is poison (the txt's monster rule), written as such.
 *
 * Stats re-cut for an elite (placeholder): the
 * strongest monster below the boss - every stat about 0.85 of the boss
 * figures he had (hp 2200 atk 105 def 70 spd 95 crit 20/75 acc 30 res 35),
 * still above the bone golem's attack and the banshee's speed, under the
 * golem's HP and DEF.
 */
export const DEATHKNIGHT: HeroConfig = {
  name: "Deathknight",
  stats: stats({
    hp: 1850, atk: 90, def: 60, spd: 90,
    critRate: 18, critDmg: 65, acc: 25, res: 30,
  }),
  skills: [
    {
      id: "deathknight.death-strike", name: "Death Strike", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 120,
    },
    {
      id: "deathknight.doom-blade", name: "Doom Blade", // placeholder name
      cooldown: 2, targetType: "enemy-single", damageMultiplier: 220,
      auto: { priority: 25, target: "lowest-hp-pct-enemy" },
    },
    {
      // Heals 50% of the HP it actually removes, capped at max HP (src/engine/actions.ts).
      id: "deathknight.soul-harvest", name: "Soul Harvest", // placeholder name
      cooldown: 5, targetType: "all-enemies", damageMultiplier: 150, drainPct: 50,
      auto: { priority: 30, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
  ],
};

/**
 * Lich — MONSTER, dark, the graveyard's boss (2026-10-09, the designer's
 * brief): it took the deathknight's place in every dungeon he was the boss of.
 *
 * - Spell 1: a classic single-target autoattack. 110 - between the mages'
 *   (banshee 85, grayet 90) and the old boss's 120: a caster, but a boss.
 * - Spell 2: an AoE with a debuff. "o trosku vetsi" x1.25 of his autoattack
 *   = 135 on every enemy; the debuff is a monster's bare one, poison 7.5 % for
 *   3 turns at the missing-chance 50 (kits.test.ts: a monster's bare debuff
 *   is poison, never `elementDefault`). Cooldown 3. The AI saves it for two
 *   or more enemies, as the witch's and the banshee's.
 * - Spell 3: raises the allies that fell in HIS wave - never the monsters
 *   of the waves before (the designer, 2026-10-17: they came back into a
 *   fight they were never in) - at 30 % of their max HP (placeholder),
 *   cooldown 6 as the designer set it. No damage. Castable only with an ally
 *   of this wave down (the engine), and the AI casts it only then. Where he
 *   stands alone in his wave he therefore never casts it.
 * - Stats: above the deathknight's boss figures where a caster boss should
 *   be (more HP, ATK, SPD, ACC and RES), a little softer in DEF. The most HP
 *   of the graveyard, so he is the wave's boss whoever he raises.
 *
 * Placeholders: names, revive HP, stats.
 */
export const LICH: HeroConfig = {
  name: "Lich",
  stats: stats({
    hp: 2400, atk: 110, def: 65, spd: 100,
    critRate: 20, critDmg: 75, acc: 35, res: 40,
  }),
  skills: [
    {
      id: "lich.soul-bolt", name: "Soul Bolt", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 110,
    },
    {
      id: "lich.plague-nova", name: "Plague Nova", // placeholder name
      cooldown: 3, targetType: "all-enemies", damageMultiplier: 135,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 50, apply: "all-enemies" }],
      auto: { priority: 20, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
    {
      id: "lich.raise-the-fallen", name: "Raise the Fallen", // placeholder name
      cooldown: 6, targetType: "self", revivePct: 30,
      auto: { priority: 30, useWhen: [{ kind: "fallen-allies-at-least", n: 1 }] },
    },
  ],
};

/**
 * Zombie — MONSTER, dark, shares his kit's shape with the grave digger (the
 * txt gives them one kit) on lighter numbers of his own.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. A monster's bare "debuff" is
 * poison (the txt's monster rule), written as such.
 */
export const ZOMBIE: HeroConfig = {
  name: "Zombie",
  stats: stats({
    hp: 1900, atk: 62, def: 58, spd: 82,
    critRate: 10, critDmg: 55, acc: 10, res: 30,
  }),
  skills: [
    {
      id: "zombie.rotten-claw", name: "Rotten Claw", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 95,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 15, apply: "primary-target" }],
    },
    {
      id: "zombie.rotting-bite", name: "Rotting Bite", // placeholder name
      cooldown: 2, targetType: "enemy-single", damageMultiplier: 125,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 50, apply: "primary-target" }],
      auto: { priority: 20, target: "lowest-hp-pct-enemy" },
    },
    {
      id: "zombie.feral-lunge", name: "Feral Lunge", // placeholder name
      cooldown: 3, targetType: "enemy-single", damageMultiplier: 145,
      effects: [
        { type: "dot-poison", duration: 3, value: 7.5, chance: 75, apply: "primary-target" },
        { type: "stun", duration: 1, chance: 50, apply: "primary-target" },
      ],
      auto: { priority: 30, target: "lowest-hp-pct-enemy" },
    },
  ],
};

/**
 * Flena — HERO, hunter, lightning. Ranged archer: a quick shot, a charged
 * arrow, and an arrow that splits over every enemy.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const FLENA: HeroConfig = {
  name: "Flena",
  stats: stats({
    hp: 780, atk: 100, def: 38, spd: 105,
    critRate: 25, critDmg: 65, acc: 30, res: 10,
  }),
  skills: [
    {
      id: "flena.quick-shot", name: "Quick Shot", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
      effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 15, apply: "primary-target" }],
    },
    {
      id: "flena.charged-arrow", name: "Charged Arrow", // placeholder name
      cooldown: 2, targetType: "enemy-single", damageMultiplier: 135,
      effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 50, apply: "primary-target" }],
      auto: { priority: 20, target: "lowest-hp-pct-enemy" },
    },
    {
      id: "flena.split-arrow", name: "Split Arrow", // placeholder name
      cooldown: 4, targetType: "all-enemies", damageMultiplier: 125,
      effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 75, apply: "all-enemies" }],
      auto: { priority: 25, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
  ],
};

/**
 * Memfis — HERO, earth, sword and shield. Has no spell1 sheet: his
 * autoattack plays spell2 (combat/swingClip.ts falls back to it).
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 *
 * Crushing Slash's stun is the kit's own and GUARANTEED, so it is written as
 * a stun, not as `elementDefault` (the designer, 2026-10-09): every variant
 * stuns with it. Until then it was earth's bare debuff, which was a stun, and
 * every memfis variant but the blocked earth one lost it. Blade Strike's
 * 15% is a bare debuff, and earth's is one of DEF/SPD down since that day.
 */
export const MEMFIS: HeroConfig = {
  name: "Memfis",
  stats: stats({
    hp: 1300, atk: 78, def: 62, spd: 90,
    critRate: 12, critDmg: 58, acc: 15, res: 20,
  }),
  skills: [
    {
      id: "memfis.blade-strike", name: "Blade Strike", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 95,
      effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 15, apply: "primary-target" }],
    },
    {
      // The sword swing, then the air wave: every enemy, one hit each.
      id: "memfis.air-slash", name: "Air Slash", // placeholder name
      cooldown: 3, targetType: "all-enemies", damageMultiplier: 120,
      auto: { priority: 25, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
    {
      id: "memfis.crushing-slash", name: "Crushing Slash", // placeholder name
      cooldown: 4, targetType: "enemy-single", damageMultiplier: 145,
      effects: [
        { type: "stun", duration: 1, chance: 100, apply: "primary-target" },
        { type: "dot-bleed", duration: 3, value: 7.5, chance: 100, apply: "primary-target" },
      ],
      auto: { priority: 30, target: "lowest-hp-pct-enemy" },
    },
  ],
};

/**
 * Lena — HERO, cleric, light. A light autoattack, a heal on the whole team,
 * and a blessing that raises the team and weakens every enemy.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const LENA: HeroConfig = {
  name: "Lena",
  stats: stats({
    hp: 950, atk: 62, def: 48, spd: 102,
    critRate: 10, critDmg: 50, acc: 25, res: 15,
  }),
  skills: [
    {
      id: "lena.smite", name: "Smite", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 75,
      effects: [{ type: "atk-down", elementDefault: true, duration: 2, value: 30, chance: 25, apply: "primary-target" }],
    },
    {
      id: "lena.healing-light", name: "Healing Light", // placeholder name
      cooldown: 2, targetType: "all-allies", healMultiplier: 30,
      auto: { priority: 30, useWhen: [{ kind: "ally-below-hp-pct", pct: 70 }] },
    },
    {
      // No damage: the team's buffs and every enemy's element debuff.
      id: "lena.blessing", name: "Blessing", // placeholder name
      cooldown: 4, targetType: "all-allies",
      effects: [
        { type: "atk-up", duration: 2, value: 30, chance: 100, apply: "all-allies" },
        { type: "def-up", duration: 2, value: 30, chance: 100, apply: "all-allies" },
        { type: "atk-down", elementDefault: true, duration: 2, value: 30, chance: 75, apply: "all-enemies" },
      ],
      auto: { priority: 25, useWhen: [{ kind: "self-missing-effect", effect: "atk-up" }] },
    },
  ],
};

/**
 * Ryass — HERO, mage, ice. A spark, a heavy single-target lance, and a
 * burst over every enemy that winds up before it goes off - two hits, the
 * wave in and the wave out.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const RYASS: HeroConfig = {
  name: "Ryass",
  stats: stats({
    hp: 800, atk: 92, def: 36, spd: 106,
    critRate: 28, critDmg: 62, acc: 30, res: 8,
  }),
  skills: [
    {
      id: "ryass.frost-spark", name: "Frost Spark", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 90,
      effects: [{ type: "spd-down", elementDefault: true, duration: 2, value: 30, chance: 25, apply: "primary-target" }],
    },
    {
      id: "ryass.frost-lance", name: "Frost Lance", // placeholder name
      cooldown: 3, targetType: "enemy-single", damageMultiplier: 140,
      effects: [{ type: "spd-down", elementDefault: true, duration: 2, value: 30, chance: 100, apply: "primary-target" }],
      auto: { priority: 20, target: "lowest-hp-pct-enemy" },
    },
    {
      id: "ryass.glacial-burst", name: "Glacial Burst", // placeholder name
      // two hits (2026-10-08, the designer: "the wave in - the first hit, about 30 % of the damage; the wave
      // out - the rest; the whole damage stays"): his hands come in, then fly out (web spellLooks.ts PINCH)
      cooldown: 4, targetType: "all-enemies", damageMultiplier: 130, hitSplit: [30, 70],
      effects: [{ type: "spd-down", elementDefault: true, duration: 2, value: 30, chance: 50, apply: "all-enemies" }],
      auto: { priority: 25, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
  ],
};

/**
 * Grayet — HERO, mage, water, crystal-topped staff. A bolt, magic bolts on
 * every enemy, and a wave of his element over all of them.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const GRAYET: HeroConfig = {
  name: "Grayet",
  stats: stats({
    hp: 900, atk: 82, def: 44, spd: 98,
    critRate: 18, critDmg: 55, acc: 20, res: 18,
  }),
  skills: [
    {
      id: "grayet.arcane-bolt", name: "Arcane Bolt", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 90,
      effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 15, apply: "primary-target" }],
    },
    {
      id: "grayet.bolt-barrage", name: "Bolt Barrage", // placeholder name
      cooldown: 2, targetType: "all-enemies", damageMultiplier: 115,
      effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 25, apply: "all-enemies" }],
      auto: { priority: 20, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
    {
      id: "grayet.arcane-wave", name: "Arcane Wave", // placeholder name
      cooldown: 3, targetType: "all-enemies", damageMultiplier: 120,
      effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 50, apply: "all-enemies" }],
      auto: { priority: 25, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
  ],
};

/**
 * Dagerna — HERO, hunter, wind, dagger rogue. Two quick knife swings, an
 * elbow that stuns, and two heavy swings that bleed. Her spell1 and spell3
 * play the same sheet (the designer's repack mapping).
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const DAGERNA: HeroConfig = {
  name: "Dagerna",
  stats: stats({
    hp: 800, atk: 86, def: 34, spd: 112,
    critRate: 28, critDmg: 62, acc: 24, res: 12,
  }),
  skills: [
    {
      id: "dagerna.twin-fangs", name: "Twin Fangs", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 110, hitSplit: [40, 60],
      effects: [{ type: "dot-bleed", duration: 3, value: 7.5, chance: 50, apply: "primary-target" }],
    },
    {
      id: "dagerna.elbow-smash", name: "Elbow Smash", // placeholder name
      cooldown: 2, targetType: "enemy-single", damageMultiplier: 140,
      effects: [{ type: "stun", duration: 1, chance: 75, apply: "primary-target" }],
      auto: { priority: 20, target: "lowest-hp-pct-enemy", useWhen: [{ kind: "target-missing-effect", effect: "stun" }] },
    },
    {
      id: "dagerna.shadow-rend", name: "Shadow Rend", // placeholder name
      cooldown: 3, targetType: "enemy-single", damageMultiplier: 170, hitSplit: [40, 60],
      effects: [
        { type: "dot-bleed", duration: 3, value: 7.5, chance: 75, apply: "primary-target" },
        { type: "spd-down", elementDefault: true, duration: 2, value: 30, chance: 75, apply: "primary-target" },
      ],
      auto: { priority: 30, target: "lowest-hp-pct-enemy" },
    },
  ],
};

/**
 * Grave Digger — MONSTER (classless, front-only sprites), a gaunt ghoul with
 * a shovel. Classless means these stats are the ones that actually run: the
 * flat class model in statsAtLevel only applies to a hero with a `class`.
 * Shares his kit's shape with the zombie (the txt gives them one kit) on
 * heavier numbers of his own. spell2 reuses spell1's swing (the designer's
 * mapping).
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. A monster's bare "debuff" is
 * poison (the txt's monster rule), written as such.
 */
export const GRAVEDIGGER: HeroConfig = {
  name: "Grave Digger",
  stats: stats({
    hp: 720, atk: 66, def: 38, spd: 96,
    critRate: 12, critDmg: 55, acc: 18, res: 12,
  }),
  skills: [
    {
      id: "gravedigger.shovel-swing", name: "Shovel Swing", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 15, apply: "primary-target" }],
    },
    {
      id: "gravedigger.grave-strike", name: "Grave Strike", // placeholder name
      cooldown: 2, targetType: "enemy-single", damageMultiplier: 140,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 50, apply: "primary-target" }],
      auto: { priority: 20, target: "lowest-hp-pct-enemy" },
    },
    {
      id: "gravedigger.grave-slam", name: "Grave Slam", // placeholder name
      cooldown: 3, targetType: "enemy-single", damageMultiplier: 160,
      effects: [
        { type: "dot-poison", duration: 3, value: 7.5, chance: 75, apply: "primary-target" },
        { type: "stun", duration: 1, chance: 50, apply: "primary-target" },
      ],
      auto: { priority: 30, target: "lowest-hp-pct-enemy" },
    },
  ],
};

/**
 * Longbo — HERO, hunter, ice. An elf archer with a real bow: a long shot, a
 * rain of arrows on every enemy, and a piercing shot. spell3 reuses spell1's
 * draw-and-loose take (the designer's mapping).
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const LONGBO: HeroConfig = {
  name: "Longbo",
  stats: stats({
    hp: 780, atk: 74, def: 36, spd: 108,
    critRate: 24, critDmg: 60, acc: 22, res: 10,
  }),
  skills: [
    {
      id: "longbo.longshot", name: "Longshot", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
      effects: [{ type: "spd-down", elementDefault: true, duration: 2, value: 30, chance: 15, apply: "primary-target" }],
    },
    {
      id: "longbo.arrow-rain", name: "Arrow Rain", // placeholder name
      cooldown: 4, targetType: "all-enemies", damageMultiplier: 135,
      effects: [{ type: "spd-down", duration: 2, value: 30, chance: 50, apply: "all-enemies" }],
      auto: { priority: 25, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
    {
      id: "longbo.piercing-shot", name: "Piercing Shot", // placeholder name
      cooldown: 3, targetType: "enemy-single", damageMultiplier: 155,
      effects: [{ type: "def-down", duration: 2, value: 30, chance: 75, apply: "primary-target" }],
      auto: { priority: 30, target: "lowest-hp-pct-enemy" },
    },
  ],
};

/**
 * Hanca — HERO, hunter, fire. A flintlock duellist: a shot, a rallying cry
 * for the whole team, and a heavy blast. Her debuffs are the txt's own
 * defense down, not fire's burn. spell3 reuses spell1's take.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const HANCA: HeroConfig = {
  name: "Hanca",
  stats: stats({
    hp: 790, atk: 84, def: 38, spd: 106,
    critRate: 30, critDmg: 64, acc: 26, res: 10,
  }),
  skills: [
    {
      id: "hanca.cannon-shot", name: "Cannon Shot", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
      effects: [{ type: "def-down", duration: 2, value: 30, chance: 25, apply: "primary-target" }],
    },
    {
      id: "hanca.rally-cry", name: "Rally Cry", // placeholder name
      cooldown: 3, targetType: "all-allies",
      effects: [{ type: "atk-up", duration: 2, value: 30, chance: 100, apply: "all-allies" }],
      auto: { priority: 20, useWhen: [{ kind: "self-missing-effect", effect: "atk-up" }] },
    },
    {
      id: "hanca.heavy-blast", name: "Heavy Blast", // placeholder name
      cooldown: 2, targetType: "enemy-single", damageMultiplier: 155,
      effects: [{ type: "def-down", duration: 2, value: 30, chance: 75, apply: "primary-target" }],
      auto: { priority: 30, target: "lowest-hp-pct-enemy" },
    },
  ],
};

/**
 * Mesna — HERO, warrior, earth, a bare-chested axeman. MELEE: his spell1
 * shows the axe in front of him, but it is part of the swing, not a throw.
 * One axe swing (two on a crit, spell1_crit), a battle cry for himself,
 * and two heavy swings that bleed (three on a crit, spell3_crit).
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const MESNA: HeroConfig = {
  name: "Mesna",
  stats: stats({
    hp: 1150, atk: 80, def: 58, spd: 92,
    critRate: 15, critDmg: 58, acc: 18, res: 22,
  }),
  skills: [
    {
      id: "mesna.axe-swing", name: "Axe Swing", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 100, critHitSplit: [40, 60],
    },
    {
      id: "mesna.war-roar", name: "War Roar", // placeholder name
      cooldown: 4, targetType: "self",
      effects: [
        { type: "atk-up", duration: 2, value: 30, chance: 100, apply: "self" },
        { type: "spd-up", duration: 2, value: 30, chance: 100, apply: "self" },
      ],
      auto: { priority: 20, useWhen: [{ kind: "self-missing-effect", effect: "atk-up" }] },
    },
    {
      id: "mesna.rending-cleave", name: "Rending Cleave", // placeholder name
      cooldown: 3, targetType: "enemy-single", damageMultiplier: 155,
      hitSplit: [40, 60], critHitSplit: [25, 30, 45],
      effects: [{ type: "dot-bleed", duration: 3, value: 7.5, chance: 50, apply: "primary-target" }],
      auto: { priority: 30, target: "lowest-hp-pct-enemy" },
    },
  ],
};

/**
 * Mohan — HERO, hunter, light, thin blade and enormous hair. A sword swing
 * that bleeds (a crit is the kick, spell1_crit, and may stun), a heavy
 * lunge, and an AoE spell cast in place that weakens every enemy three ways.
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const MOHAN: HeroConfig = {
  name: "Mohan",
  stats: stats({
    hp: 820, atk: 90, def: 40, spd: 110,
    critRate: 32, critDmg: 66, acc: 28, res: 12,
  }),
  skills: [
    {
      id: "mohan.moon-slash", name: "Moon Slash", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
      effects: [
        { type: "dot-bleed", duration: 3, value: 7.5, chance: 50, apply: "primary-target" },
        { type: "stun", duration: 1, chance: 25, apply: "primary-target", onCrit: true },
      ],
    },
    {
      id: "mohan.lunar-strike", name: "Lunar Strike", // placeholder name
      cooldown: 3, targetType: "enemy-single", damageMultiplier: 155,
      effects: [{ type: "atk-down", elementDefault: true, duration: 2, value: 30, chance: 100, apply: "primary-target" }],
      auto: { priority: 25, target: "lowest-hp-pct-enemy" },
    },
    {
      id: "mohan.eclipse", name: "Eclipse", // placeholder name
      cooldown: 5, targetType: "all-enemies", damageMultiplier: 150,
      effects: [
        { type: "atk-down", duration: 2, value: 30, chance: 100, apply: "all-enemies" },
        { type: "def-down", duration: 2, value: 30, chance: 100, apply: "all-enemies" },
        { type: "spd-down", duration: 2, value: 30, chance: 100, apply: "all-enemies" },
      ],
      auto: { priority: 30, useWhen: [{ kind: "enemy-count-at-least", n: 2 }] },
    },
  ],
};

/**
 * Feekin — HERO, warrior, fire, a bare-fisted brawler. A punch that may
 * stun (a crit plays the longer spell1_crit), a war cry for the whole team,
 * and four fast punches (spell3) — a crit is one kick (spell3_crit).
 *
 * Kit from the designer's spellyCharacters.txt (2026-10-05); the names are
 * placeholders until the designer names the spells. Debuffs marked `elementDefault`
 * are the txt's bare "debuff": the caster's element decides them
 * (src/engine/elementEffects.ts), so an elemental variant applies its own.
 */
export const FEEKIN: HeroConfig = {
  name: "Feekin",
  stats: stats({
    hp: 1180, atk: 86, def: 55, spd: 100,
    critRate: 20, critDmg: 62, acc: 20, res: 20,
  }),
  skills: [
    {
      id: "feekin.iron-fist", name: "Iron Fist", // placeholder name
      cooldown: 0, targetType: "enemy-single", damageMultiplier: 110,
      effects: [{ type: "stun", duration: 1, chance: 15, apply: "primary-target" }],
    },
    {
      id: "feekin.war-cry", name: "War Cry", // placeholder name
      cooldown: 4, targetType: "all-allies",
      effects: [
        { type: "atk-up", duration: 2, value: 30, chance: 100, apply: "all-allies" },
        { type: "spd-up", duration: 2, value: 30, chance: 100, apply: "all-allies" },
      ],
      auto: { priority: 20, useWhen: [{ kind: "self-missing-effect", effect: "atk-up" }] },
    },
    {
      id: "feekin.fist-flurry", name: "Fist Flurry", // placeholder name
      cooldown: 3, targetType: "enemy-single", damageMultiplier: 170,
      hitSplit: [20, 20, 25, 35], critHitSplit: [100],
      effects: [
        { type: "dot-burn", elementDefault: true, duration: 3, value: 7.5, chance: 75, apply: "primary-target" },
        { type: "stun", duration: 1, chance: 75, apply: "primary-target" },
      ],
      auto: { priority: 30, target: "lowest-hp-pct-enemy" },
    },
  ],
};

/** A ready-to-run sample battle: 3 heroes vs 2 goblins + an orc. */
export function sampleBattleInput(seed: string | number = "demo-seed") {
  return {
    allies: [KNIGHT, CLERIC, ROGUE],
    enemies: [GOBLIN, GOBLIN, ORC],
    seed,
  };
}
