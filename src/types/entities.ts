/**
 * Static combat data model: stats, skills, effects.
 *
 * These types describe the *definitions* fed into the engine (heroes + their
 * skills). Runtime battle state (current HP, ATB, active effects, cooldowns)
 * lives in `src/engine/state.ts` and is never part of the input — the input is
 * pure, serializable data so a battle is fully reproducible from it + a seed.
 */

/** Which side a unit fights on. */
export type Side = "ally" | "enemy";

/**
 * A side-wide reward of the Arena's minigames (src/engine/blessings.ts) - a
 * layer of its own, not an `EffectType`: it sits on no unit and nothing can
 * strip, resist or dispel it.
 */
export type BlessingId = "fury" | "bulwark" | "haste";

/**
 * Combat element. Two structures, both resolved by `BEATS` in
 * `src/engine/damage.ts` (advantage = +bonus dmg, disadvantage = −bonus,
 * anything else = neutral):
 *  - A six-element ring, each beating the next: Fire > Ice > Wind > Earth >
 *    Lightning > Water > Fire. Two ring elements more than one step apart
 *    (e.g. Fire vs Wind) are neutral to each other.
 *  - Light and Dark are a separate, symmetric pair — each beats the other
 *    (attacking either direction is an advantage) — and both are neutral to
 *    every ring element.
 * Optional on a `HeroConfig` so pure-engine fixtures stay element-neutral;
 * the game layer assigns one.
 */
export type Element = "fire" | "water" | "wind" | "earth" | "ice" | "lightning" | "light" | "dark";

/**
 * Core stat block. All integers (deterministic, no float drift).
 * Percent-style stats are whole numbers: critRate 30 = 30%.
 */
export interface Stats {
  /** Max hit points. */
  hp: number;
  /** Attack — scales outgoing damage and heals. */
  atk: number;
  /** Defense — mitigates incoming damage. */
  def: number;
  /** Speed — fills the ATB gauge; higher = acts more often. */
  spd: number;
  /** Crit chance, percent (0-100). */
  critRate: number;
  /** Crit damage bonus, percent. 50 = +50% damage on a crit. */
  critDmg: number;
  /** Accuracy, percent — raises the chance a debuff lands. */
  acc: number;
  /** Resistance, percent — lowers the chance an incoming debuff lands. */
  res: number;
}

/** Who a skill is aimed at. AoE variants ignore the chosen primary target. */
export type TargetType =
  | "enemy-single"
  | "all-enemies"
  | "ally-single"
  | "all-allies"
  | "self";

/**
 * Status effect kinds for v1 (Core combat scope).
 * Buffs auto-apply; debuffs roll ACC vs RES before landing.
 */
export type EffectType =
  // buffs
  | "atk-up"
  | "def-up"
  | "spd-up"
  // debuffs
  | "atk-down"
  | "def-down"
  | "spd-down"
  | "dot-burn"
  | "dot-poison"
  | "dot-bleed"
  | "stun";

/** Effects that must roll ACC vs RES to land. */
export const DEBUFFS: ReadonlySet<EffectType> = new Set<EffectType>([
  "atk-down",
  "def-down",
  "spd-down",
  "dot-burn",
  "dot-poison",
  "dot-bleed",
  "stun",
]);

/** Damage-over-time effect kinds. */
export const DOTS: ReadonlySet<EffectType> = new Set<EffectType>([
  "dot-burn",
  "dot-poison",
  "dot-bleed",
]);

/**
 * One effect a skill may apply.
 * - For stat buffs/debuffs, `value` is the percent magnitude (50 = ±50%).
 * - For DoTs, `value` is percent of the target's max HP dealt each of the
 *   target's own turns.
 * - For stun, `value` is unused.
 * `duration` is counted in the *affected unit's own turns*.
 * `chance` is the base land chance (percent) before ACC/RES.
 */
export interface SkillEffect {
  type: EffectType;
  duration: number;
  value?: number;
  chance: number;
  /** Who receives this effect, relative to the skill's resolution. */
  apply: "primary-target" | "self" | "all-enemies" | "all-allies";
  /**
   * Only on a crit (mohan 1's stun): the effect is attempted only when the
   * crit rolled before the hits came up — the cast's for a single-target
   * spell, that target's for an AoE. Otherwise it is not attempted at all.
   */
  onCrit?: boolean;
  /**
   * Drawn from a set (light/dark's "one of atk down, spd down, def down"):
   * every cast draws one of these, once, and that type goes to every target
   * of the cast. `type` must be one of them — it is what a reader that does
   * not know `oneOf` shows.
   */
  oneOf?: EffectType[];
  /**
   * A bare "debuff": the caster's element decides it at cast time — type,
   * value and duration from src/engine/elementEffects.ts (fire burn, ice spd
   * down, earth def or spd down, ...). An elemental variant, which carries its base's
   * skills, so applies its own element's. `type`/`value`/`duration` stay as
   * written for an element-neutral caster and for readers that do not know
   * this field.
   */
  elementDefault?: boolean;
}

/**
 * How the auto policy should aim a skill. Strategies just reorder the valid
 * target pool (derived from `targetType`); a strategy that doesn't fit the pool
 * falls back to the pool's default ordering. Must stay deterministic — ties are
 * broken by unit id, never randomly.
 */
export type AutoTarget =
  | "default"
  | "lowest-hp-enemy"
  | "lowest-hp-pct-enemy"
  | "highest-hp-enemy"
  | "most-hurt-ally"
  | "lowest-hp-ally";

/**
 * A gate the auto policy checks before using a skill. All conditions on a skill
 * must pass. Lets autofarm be sensible (don't heal at full HP, don't re-apply a
 * live debuff, save AoE for crowds) without any "smart" search.
 */
export type AutoCondition =
  | { kind: "ally-below-hp-pct"; pct: number }
  | { kind: "enemy-count-at-least"; n: number }
  | { kind: "self-missing-effect"; effect: EffectType }
  | { kind: "target-missing-effect"; effect: EffectType }
  /** At least `n` units of the actor's own side fell in this wave (a revive, lich 3). */
  | { kind: "fallen-allies-at-least"; n: number };

/**
 * Optional auto-battle hints on a skill. PURELY for the decision policy — the
 * combat engine never reads this. Omit it and the skill still works (the policy
 * falls back to sensible defaults: priority 0, focus-fire / heal-the-hurt).
 */
export interface AutoHint {
  /** Higher = considered first by the auto policy. Defaults to 0. */
  priority?: number;
  /** Target selection strategy. Defaults to "default" for the skill's pool. */
  target?: AutoTarget;
  /** Conditions that must all hold for the policy to pick this skill. */
  useWhen?: AutoCondition[];
}

/**
 * A skill / spell. Heroes have up to 3 (unlocked at lvl 1/5/10 — that gating
 * lives outside the engine; the engine just receives the currently usable set).
 */
export interface Skill {
  id: string;
  name: string;
  /** Cooldown in the caster's own turns. 0 = usable every turn. */
  cooldown: number;
  targetType: TargetType;
  /**
   * Number of damage instances (multi-hit), each dealing the full
   * `damageMultiplier`. Defaults to 1. Not used together with `hitSplit`.
   */
  hits?: number;
  /**
   * Damage scaling, percent of effective ATK — per hit without a split, the
   * WHOLE spell with `hitSplit`/`critHitSplit`. Omit for non-damage.
   */
  damageMultiplier?: number;
  /**
   * The spell's damage split over its hits, in percent (sums to 100); its
   * length is the hit count (2 hits 40/60, 3 hits 25/30/45, 4 hits
   * 20/20/25/35). See src/engine/hits.ts.
   */
  hitSplit?: number[];
  /**
   * The split — and so the hit count — when the cast crits (mesna 1: one hit,
   * a crit two). Defaults to `hitSplit`, or to the plain hits without one.
   */
  critHitSplit?: number[];
  /**
   * Drain (deathknight 3): after its hits the caster heals this percent of the
   * HP they actually removed (no overkill), summed over every target, capped
   * at its max HP.
   */
  drainPct?: number;
  /**
   * Revive (lich 3): every unit of the caster's side that fell in the CURRENT
   * wave - never one of an earlier wave (ENGINE_VERSION 15) - stands up again
   * with this percent of its max HP (at least 1), its effects gone, its gauge
   * empty and its cooldowns as they were. Each logs `unit-revived`. No RNG is
   * drawn. With nobody of this wave down the skill cannot be cast at all
   * (`castable`, src/engine/state.ts).
   */
  revivePct?: number;
  /** Heal amount, percent of caster's max HP. */
  healMultiplier?: number;
  /** Status effects applied on resolution. */
  effects?: SkillEffect[];
  /** Auto-battle hints (read by the policy, ignored by the engine). */
  auto?: AutoHint;
}

/**
 * A hero as fed into a battle. The engine assigns the runtime unit id
 * (`<side>-<index>`); `name` + `stats` + `skills` is all it needs.
 */
export interface HeroConfig {
  name: string;
  stats: Stats;
  skills: Skill[];
  /** Combat element (optional; undefined = element-neutral, no triangle bonus). */
  element?: Element;
  /**
   * A dungeon's boss — set by the game layer for the one entry its wave
   * marks `boss` (`DungeonEnemy.boss`, buildEnemyTeam), never for a whole wave. Debuffs land on it at a fraction of
   * their chance and value: `BOSS_DEBUFF_FACTOR` in src/engine/effects.ts.
   */
  boss?: boolean;
}
