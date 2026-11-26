/**
 * Package surface. The engine is a single deterministic function plus its data
 * types. Everything below the type layer (state, atb, damage, ...) is internal.
 */

export { resolveBattle, autoPolicy, firstAvailableSkill, Rng } from "./engine/index";
export type { RngState } from "./engine/index";

export type {
  Stats,
  Skill,
  SkillEffect,
  HeroConfig,
  EffectType,
  TargetType,
  Side,
  AutoHint,
  AutoTarget,
  AutoCondition,
} from "./types/entities";
export type {
  BattleInput,
  BattleResult,
  DecisionMaker,
  DecisionContext,
  Action,
  UnitView,
  UnitSnapshot,
} from "./types/io";
export type { BattleEvent } from "./types/events";
