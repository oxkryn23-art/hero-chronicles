/**
 * Turns owned hero instances (template + level) into engine `HeroConfig`s:
 * leveled stats + the skills unlocked at that level (lvl 1 / 5 / 10 = spell
 * 1 / 2 / 3). This is the bridge from persistent game state to the pure combat
 * engine input.
 */

import type { HeroConfig, Skill, Stats } from "../types/entities";
import { CLASS_MODS } from "./config";
import { applyGear } from "./gear";
import type { Account, CoreStatBlock, DungeonEnemy, GameConfig, HeroClass, HeroTemplate, LevelingConfig, Team } from "./types";
import { RunError } from "./types";

/** Level gates for each spell slot (spell 1 @lvl1, spell 2 @lvl5, spell 3 @lvl10). */
export const SPELL_UNLOCK_LEVELS = [1, 5, 10] as const;

/**
 * How many spells an unmanaged unit (enemy) has at `level` — auto-unlocked by
 * the level gates. Player heroes instead use their purchased `unlockedSpells`.
 */
export function autoUnlockCountForLevel(level: number): number {
  let count = 0;
  for (const gate of SPELL_UNLOCK_LEVELS) if (level >= gate) count++;
  return count;
}

/** The first `count` spells (capped by how many the template actually has). */
export function activeSkills(skills: Skill[], count: number): Skill[] {
  return skills.slice(0, Math.max(0, Math.min(count, skills.length)));
}

/**
 * Stat block for a template at a given level.
 *
 * Two models:
 * - CLASSED (playable) heroes with a `leveling` config use the flat-growth
 *   table: `base(rarity) + gain(class) × rarityGainMult(rarity) × (level-1)`
 *   for the four core stats — SPD and HP grow with level here. The class's
 *   crit/critDmg/acc/res stay flat from the template (identity stats).
 * - Classless (monster/enemy) templates — or any call without `leveling` —
 *   keep the legacy `growthPct` percent model (HP/ATK/DEF scale; rest flat).
 */
export function statsAtLevel(
  template: HeroTemplate,
  level: number,
  leveling?: LevelingConfig,
): Stats {
  const b = template.base;
  if (template.class && leveling) {
    const base = leveling.baseByRarity[template.rarity];
    const gain = leveling.gainByClass[template.class];
    const mult = leveling.rarityGainMult[template.rarity];
    const accRes = leveling.accResBonusByRarity[template.rarity];
    const grow = (key: keyof CoreStatBlock): number =>
      Math.floor(base[key] + gain[key] * mult * (level - 1));
    return {
      hp: grow("hp"),
      atk: grow("atk"),
      def: grow("def"),
      spd: grow("spd"),
      // Crit stats get NO rarity/level scaling (identity only); ACC/RES get a
      // small flat rarity perk, and RES additionally grows a touch per level.
      critRate: b.critRate,
      critDmg: b.critDmg,
      acc: b.acc + accRes,
      res: Math.floor(b.res + accRes + gain.res * mult * (level - 1)),
    };
  }
  const factor = 1 + (template.growthPct / 100) * (level - 1);
  return {
    hp: Math.floor(b.hp * factor),
    atk: Math.floor(b.atk * factor),
    def: Math.floor(b.def * factor),
    spd: b.spd,
    critRate: b.critRate,
    critDmg: b.critDmg,
    acc: b.acc,
    res: b.res,
  };
}

/**
 * Apply a hero's class-intrinsic stat modifiers (relative % multipliers, e.g. a
 * mage's Intelligence — which is just `atk` under the hood — runs hot at +20%
 * while its HP/DEF/Resistance run cold). No-op when `cls` is undefined (monsters
 * are classless). Runs BEFORE gear in the stat pipeline (`buildPlayerTeam`) —
 * class is an intrinsic trait of the hero, gear layers on top of it.
 */
export function applyClassMods(base: Stats, cls: HeroClass | undefined): Stats {
  if (!cls) return base;
  const mods = CLASS_MODS[cls];
  // HP/ATK/DEF/SPD floor at 1 (a 0-value core stat would be a broken unit); the
  // percent-style stats (crit/acc/res) legitimately start at 0 for many heroes, so
  // they're only floored at 0 (never forced UP to 1 by a modifier).
  const bumpCore = (key: "hp" | "atk" | "def" | "spd"): number => {
    const pct = mods[key];
    return pct ? Math.max(1, Math.floor(base[key] * (1 + pct / 100))) : base[key];
  };
  const bumpPct = (key: "critRate" | "critDmg" | "acc" | "res"): number => {
    const pct = mods[key];
    return pct ? Math.max(0, Math.floor(base[key] * (1 + pct / 100))) : base[key];
  };
  return {
    hp: bumpCore("hp"), atk: bumpCore("atk"), def: bumpCore("def"), spd: bumpCore("spd"),
    critRate: bumpPct("critRate"), critDmg: bumpPct("critDmg"), acc: bumpPct("acc"), res: bumpPct("res"),
  };
}

/**
 * Build a single engine HeroConfig: stats at `level`, plus the first
 * `spellCount` spells. Player heroes pass their purchased `unlockedSpells`;
 * enemies pass the auto-unlock count for their level.
 */
export function buildHeroConfig(
  template: HeroTemplate,
  level: number,
  spellCount: number,
  /** Optional pre-battle stat transform (player heroes inject gear here). */
  statMod?: (stats: Stats) => Stats,
  /** Flat-growth table for classed heroes (monsters ignore it). */
  leveling?: LevelingConfig,
): HeroConfig {
  const leveled = statsAtLevel(template, level, leveling);
  return {
    name: template.name,
    element: template.element,
    stats: statMod ? statMod(leveled) : leveled,
    skills: activeSkills(template.skills, spellCount),
  };
}

/**
 * Build the enemy team for a dungeon from its `{heroId, level}` entries.
 *
 * The boss is the ENTRY marked `boss` (DungeonEnemy.boss), wherever it
 * stands: that unit alone is flagged `boss` (debuffs land on it weaker, see
 * BOSS_DEBUFF_FACTOR in src/engine/effects.ts) and gets
 * `difficulty.bossStatMult`. The rest of its wave fight at their own stats.
 * Until 2026-10-18 the caller flagged a whole wave, the last one, and a
 * published scene's three or four monsters there all became bosses.
 */
export function buildEnemyTeam(
  enemies: DungeonEnemy[],
  config: GameConfig,
  /**
   * The dungeon this team belongs to — OPT-IN. Omitted (undefined) means "no
   * dungeon difficulty scaling", which is the correct default for a caller
   * building a team for something that isn't a real dungeon run (PvP's own
   * mirror-match NPC in pvp-casual.ts has its own separate `levelScale` knob;
   * a test/dev tool building a team just to inspect its stats shouldn't get a
   * balance multiplier it never asked about either).
   *
   * When given and it is NOT the tutorial ("nelychbo-1" — see config.ts's own
   * difficulty block: "the tutorial: any team, no preparation"),
   * `difficulty.dungeonHpMult`/`dungeonAtkMult` scale this team's HP/ATK —
   * see `DifficultyConfig.dungeonHpMult`'s own doc comment for why this
   * exists (real losses instead of a 300-turn draw timeout). The tutorial
   * itself gets its OWN separate, HP-only cut instead (`tutorialHpMult` —
   * see its own doc comment): it must stay trivially winnable, so it never
   * gets `dungeonAtkMult`, only a shorter HP pool.
   */
  dungeonId?: string,
  /**
   * A further cut to this team's HP, on top of everything above: a dungeon's
   * own `hpScale` (DungeonDef), e.g. Nelychbo 1-1's tutorial row at a quarter
   * of the HP the rest of its dungeon has. 1 = none.
   */
  hpScale = 1,
  /**
   * Hard mode (GameConfig.hardMode): the same enemies with their HP, ATK and
   * DEF multiplied, on top of everything above. 1 = normal.
   */
  statMult = 1,
  /**
   * A cut to this team's SPD (DungeonDef.spdScale): Nelychbo 1-1, the
   * tutorial's stage, so that the player always takes the first turn there.
   * 1 = none.
   */
  spdScale = 1,
  /**
   * A further factor on this team's ATK (DungeonDef.atkScale), on top of
   * dungeonAtkMult: Nelychbo's rows ramp the dungeon ATK in. 1 = none.
   */
  atkScale = 1,
  /**
   * A cut to this team's DEF (DungeonDef.defScale), on top of `statMult`:
   * Nelychbo's rows, for a quicker fight. 1 = none.
   */
  defScale = 1,
): Team {
  const isTutorial = dungeonId === "nelychbo-1";
  const scaled = dungeonId !== undefined && !isTutorial;
  const teamHpMult =
    statMult *
    hpScale *
    (scaled
      ? (config.difficulty?.dungeonHpMult ?? 1)
      : isTutorial
        ? (config.difficulty?.tutorialHpMult ?? 1)
        : 1);
  const teamAtkMult = statMult * atkScale * (scaled ? (config.difficulty?.dungeonAtkMult ?? 1) : 1); // tutorial ATK never scaled by the dungeon
  const teamDefMult = statMult * defScale; // the global dungeon scaling never touches DEF - only HP/ATK, see the doc comment above; a row's own cut may
  return enemies.map((e) => {
    const template = config.heroes[e.heroId];
    if (!template) throw new RunError("UNKNOWN_DUNGEON", `unknown enemy hero ${e.heroId}`);
    // The boss's own multiplier, on its own entry only (see the doc comment).
    const bossMult = e.boss ? (config.difficulty?.bossStatMult ?? 1) : 1;
    const hpMult = teamHpMult * bossMult;
    const atkMult = teamAtkMult * bossMult;
    const defMult = teamDefMult * bossMult;
    const hero = {
      ...buildHeroConfig(template, e.level, autoUnlockCountForLevel(e.level), undefined, config.leveling),
      ...(e.boss ? { boss: true } : {}),
    };
    if (hpMult === 1 && atkMult === 1 && defMult === 1 && spdScale === 1) return hero;
    // Scale the combat stats only — crit/acc/res are percentages and would
    // become nonsense if multiplied (a 1.5x on 80% accuracy is not "harder",
    // it is out of range).
    return {
      ...hero,
      stats: {
        ...hero.stats,
        hp: Math.max(1, Math.round(hero.stats.hp * hpMult)),
        atk: Math.max(1, Math.round(hero.stats.atk * atkMult)),
        def: Math.max(1, Math.round(hero.stats.def * defMult)),
        spd: Math.max(1, Math.round(hero.stats.spd * spdScale)),
      },
    };
  });
}

/** Build the player's team from owned hero instance ids (order preserved). */
export function buildPlayerTeam(
  account: Account,
  instanceIds: string[],
  config: GameConfig,
): Team {
  if (instanceIds.length === 0) throw new RunError("EMPTY_TEAM", "team is empty");
  if (instanceIds.length > 4) throw new RunError("TEAM_TOO_LARGE", "max team size is 4");
  // Anti-glitch: a crafted request must not field the same hero instance twice
  // (every team-building path — battles, runs, PvP — goes through here).
  if (new Set(instanceIds).size !== instanceIds.length) {
    throw new RunError("DUPLICATE_HERO", "a hero can only be on the team once");
  }

  return instanceIds.map((id) => {
    const instance = account.heroes.find((h) => h.instanceId === id);
    if (!instance) throw new RunError("UNOWNED_HERO", `account does not own hero ${id}`);
    const template = config.heroes[instance.heroId];
    if (!template) throw new RunError("UNOWNED_HERO", `no template for hero ${instance.heroId}`);
    // Class-intrinsic mods first (an innate trait of the hero), then equipped
    // gear on top (pre-battle math; the engine itself never sees class or gear).
    return buildHeroConfig(
      template,
      instance.level,
      instance.unlockedSpells,
      (s) => applyGear(applyClassMods(s, template.class), instance, account, config.gear),
      config.leveling,
    );
  });
}
