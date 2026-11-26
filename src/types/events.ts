/**
 * Battle log event types — the deterministic, replayable record of a battle.
 *
 * The log is a discriminated union on `type`. Same input + same seed MUST
 * produce a byte-identical log (this is the anti-cheat / audit guarantee).
 * Keep events as plain serializable data: ids, numbers, enums — no object refs.
 */

import type { BlessingId, EffectType, Side } from "./entities";

/** Snapshot of a unit at battle start (for log readability + replay setup). */
export interface UnitIntro {
  id: string;
  name: string;
  side: Side;
  maxHp: number;
  spd: number;
}

/**
 * No seed here. The log is sent with every state of a battle still being
 * played, and one battle's seed is enough to replay it offline and pick the
 * winning move. A finished `BattleResult` carries the
 * seed itself, for replays and the audit.
 */
export interface BattleStartEvent {
  type: "battle-start";
  /**
   * The rules this log was produced under (src/engine/version.ts). Every log
   * the engine writes now carries it; a stored log without it predates
   * versioning.
   */
  engineVersion?: number;
  units: UnitIntro[];
}

/** A new enemy wave (next dungeon stage) spawns mid-battle; allies keep their state. */
export interface WaveStartEvent {
  type: "wave-start";
  turn: number;
  /** 1-based wave/stage number (wave 1 = the initial enemies). */
  wave: number;
  /** The newly spawned enemy units (for the log/name map). */
  units: UnitIntro[];
}

/** A unit reaches the ATB threshold and begins its turn. */
export interface TurnStartEvent {
  type: "turn-start";
  turn: number;
  unitId: string;
}

/** Turn skipped because the unit is stunned. */
export interface TurnSkippedEvent {
  type: "turn-skipped";
  turn: number;
  unitId: string;
  reason: "stun";
}

export interface SkillUsedEvent {
  type: "skill-used";
  turn: number;
  sourceId: string;
  skillId: string;
  targetIds: string[];
  /**
   * PvP skill-check damage multiplier for this cast (see `Action.power`).
   * The key is only present when a skill check actually ran, so every PvE log
   * stays byte-identical to what it was before skill checks existed.
   */
  power?: number;
}

export interface DamageEvent {
  type: "damage";
  turn: number;
  sourceId: string;
  targetId: string;
  /** Index of this hit within a multi-hit skill (0-based). */
  hitIndex: number;
  amount: number;
  crit: boolean;
  remainingHp: number;
  /**
   * A hit after the one that killed, in the same cast: shown, takes nothing.
   * Present only on such hits (ENGINE_VERSION 11).
   */
  overkill?: true;
}

export interface HealEvent {
  type: "heal";
  turn: number;
  sourceId: string;
  targetId: string;
  amount: number;
  remainingHp: number;
}

export interface EffectAppliedEvent {
  type: "effect-applied";
  turn: number;
  sourceId: string;
  targetId: string;
  effect: EffectType;
  duration: number;
  value: number;
}

export interface EffectResistedEvent {
  type: "effect-resisted";
  turn: number;
  sourceId: string;
  targetId: string;
  effect: EffectType;
}

/** A DoT deals its damage at the start of the affected unit's turn. */
export interface EffectTickEvent {
  type: "effect-tick";
  turn: number;
  targetId: string;
  effect: EffectType;
  amount: number;
  remainingHp: number;
}

export interface EffectExpiredEvent {
  type: "effect-expired";
  turn: number;
  targetId: string;
  effect: EffectType;
}

export interface UnitDefeatedEvent {
  type: "unit-defeated";
  turn: number;
  unitId: string;
}

/**
 * A fallen unit stands up again (a revive, `Skill.revivePct`). ENGINE_VERSION
 * 13; since 15 only a unit that fell in the current wave, never an earlier
 * wave's (a log of version 13 or 14 may still carry one).
 */
export interface UnitRevivedEvent {
  type: "unit-revived";
  turn: number;
  sourceId: string;
  unitId: string;
  /** Its HP after the revive. */
  hp: number;
  maxHp: number;
}

/**
 * A round begins: every unit alive at this moment acts once before the next
 * one (src/engine/rounds.ts). Logged only in a battle with minigames
 * (the Arena), so every other log stays as it was. ENGINE_VERSION 15.
 */
export interface RoundStartEvent {
  type: "round-start";
  /** The last unit-turn played before the round (its first turn is `turn + 1`). */
  turn: number;
  round: number;
}

/**
 * The Arena's minigame `n` was played before the first turn of `round`; the
 * blessings it won follow as `blessing-applied`. ENGINE_VERSION 15.
 */
export interface MinigameEvent {
  type: "minigame";
  turn: number;
  round: number;
  n: number;
}

/**
 * A side wins a blessing (src/engine/blessings.ts) - not an effect on a unit:
 * it holds for the whole side from turn `turn + 1` through `untilTurn`.
 * ENGINE_VERSION 15.
 */
export interface BlessingAppliedEvent {
  type: "blessing-applied";
  turn: number;
  side: Side;
  blessing: BlessingId;
  untilTurn: number;
}

/** A side's blessing ran out after turn `turn`. ENGINE_VERSION 15. */
export interface BlessingExpiredEvent {
  type: "blessing-expired";
  turn: number;
  side: Side;
  blessing: BlessingId;
}

export interface BattleEndEvent {
  type: "battle-end";
  turn: number;
  outcome: "win" | "lose" | "draw";
}

export type BattleEvent =
  | BattleStartEvent
  | WaveStartEvent
  | TurnStartEvent
  | TurnSkippedEvent
  | SkillUsedEvent
  | DamageEvent
  | HealEvent
  | EffectAppliedEvent
  | EffectResistedEvent
  | EffectTickEvent
  | EffectExpiredEvent
  | UnitDefeatedEvent
  | UnitRevivedEvent
  | RoundStartEvent
  | MinigameEvent
  | BlessingAppliedEvent
  | BlessingExpiredEvent
  | BattleEndEvent;
