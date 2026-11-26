/**
 * Public input/output of the engine: `resolveBattle(input, decisionMaker?)`.
 *
 * `BattleInput` is pure serializable data — persist it together with the seed
 * to replay any battle exactly. The decision-maker is injected separately
 * (it's a function, not data); the SAME engine powers manual / auto / autofarm,
 * differing only in this callback.
 */

import type { Element, HeroConfig, Side, Skill, EffectType } from "./entities";
import type { BattleEvent } from "./events";
import type { SuddenDeath } from "../engine/suddenDeath";

export interface BattleInput {
  allies: HeroConfig[];
  /** Wave 1 enemies (the initial pack). */
  enemies: HeroConfig[];
  /**
   * Later enemy waves (dungeon stages 2..N). When the current enemies are all
   * defeated and a wave remains, the next wave spawns IN THE SAME battle —
   * allies keep their HP/cooldowns/ATB. Win fires only after the last wave.
   */
  enemyWaves?: HeroConfig[][];
  /** Seed for the battle's PRNG. Same seed + same input = identical log. */
  seed: string | number;
  /**
   * Hard cap on unit-turns (both sides) SINCE THE CURRENT WAVE STARTED before
   * the battle is called a draw — measured from `waveStartTurn`, reset on
   * every stage transition, not the running total across all waves (see
   * `DEFAULT_WAVE_MAX_TURNS`'s own doc comment in engine/state.ts for why).
   */
  maxTurns?: number;
  /**
   * The first round is every ally's, then every enemy's, whatever their SPD:
   * the allies in order of SPD, then the enemies in order of SPD, each once,
   * the gauges untouched; from the second round the ATB decides as always.
   * The tutorial's fight, Nelychbo 1-1 (the designer, 2026-10-18), where the
   * player must move first against any line-up a scene gives it.
   */
  alliesFirst?: boolean;
  /**
   * From `afterTurns` unit-turns into the wave, hits land harder each
   * unit-turn and heals weaker (src/engine/suddenDeath.ts), and the cap
   * (`maxTurns`) is decided by the HP left, not drawn. The Arena's fights
   * (config.pvp.suddenDeath); absent everywhere else.
   */
  suddenDeath?: SuddenDeath;
}

/** Read-only view of a unit handed to the decision-maker. */
export interface UnitView {
  id: string;
  name: string;
  side: Side;
  hp: number;
  maxHp: number;
  /** Current ATB gauge value. */
  atb: number;
  alive: boolean;
  /** Active effect types on the unit. */
  effects: EffectType[];
  /** Combat element, DISPLAY-ONLY here — the damage triangle reads it off
   *  `Unit.element` directly (damage.ts), never through this view. null for
   *  an element-neutral unit (a pure-engine fixture with no `element` set). */
  element: Element | null;
  /** DISPLAY-ONLY: the dungeon's boss (Unit.boss, set for the one entry its wave marks) - present,
   *  true, on that unit alone. The client stands it as the boss (web combat/enemyFormation.ts);
   *  until 2026-11-11 it guessed the boss from max HP. No decision reads it. */
  boss?: true;
}

/** Context the decision-maker sees when it's a unit's turn. */
export interface DecisionContext {
  turn: number;
  actor: UnitView;
  /** Actor's skills currently off cooldown (priority order preserved). */
  availableSkills: Skill[];
  /** Living allies of the actor (includes the actor itself). */
  allies: UnitView[];
  /** Living enemies of the actor. */
  enemies: UnitView[];
  /** Units of the actor's own side that fell in THIS wave - what a revive would raise
   *  (src/engine/state.ts raisableAllies); an earlier wave's dead are not here. */
  fallenAllies: UnitView[];
}

/** The chosen action for a turn. */
export interface Action {
  skillId: string;
  /** Primary target id; ignored for AoE/self skills. */
  targetId: string;
  /**
   * PvP skill-check outcome for this cast, as a DAMAGE MULTIPLIER (1 = the
   * skill's normal damage; 1.6 = a perfect hit; 0.5 = a badly missed one).
   * Absent/undefined means "no skill check" and behaves exactly as before, so
   * every PvE battle and every previously-recorded action list is unchanged.
   *
   * It lives on the Action — NOT on some side channel — precisely so it is part
   * of the recorded action list: `{ seed, actions }` still replays a battle
   * byte-for-byte, which is what the audit/anti-cheat trail depends on.
   *
   * The SERVER clamps this to the configured tier values before it is ever
   * stored (see LivePvpService.sanitizePower); the engine trusts what it is
   * handed, like every other already-validated input.
   */
  power?: number;
  /**
   * Dev-only: force every damage hit this cast lands as a guaranteed crit,
   * skipping the RNG crit roll entirely (deterministic — consumes no RNG, so
   * replays stay stable). Same rationale as `power`: it lives on the Action so
   * `{ seed, actions }` still replays byte-for-byte. Set server-side by
   * `BattleSessions.submit` for exactly the next action after
   * `armForceCrit()` was called (see docs on that method) — never trusted from
   * the client directly. Absent/undefined behaves exactly as before.
   */
  forceCrit?: boolean;
}

/** Picks an action for the acting unit. Must be deterministic. */
export type DecisionMaker = (ctx: DecisionContext) => Action;

/** Final per-unit snapshot, for audit/result rendering. */
export interface UnitSnapshot {
  id: string;
  name: string;
  side: Side;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export interface BattleResult {
  seed: string | number;
  outcome: "win" | "lose" | "draw";
  /** Total unit-turns taken. */
  turns: number;
  log: BattleEvent[];
  survivors: { allies: string[]; enemies: string[] };
  finalState: UnitSnapshot[];
}
