/**
 * Internal runtime battle state. Built from the pure `BattleInput`, mutated as
 * the battle resolves. Never exposed directly to the decision-maker (it gets
 * read-only `UnitView`s) and never returned (we return snapshots + the log).
 */

import type { EffectType, Element, HeroConfig, Side, Skill, Stats } from "../types/entities";
import type { BattleEvent } from "../types/events";
import type { UnitSnapshot, UnitView } from "../types/io";
import type { ActiveBlessing } from "./blessings";
import type { Rng } from "./rng";
import type { SuddenDeath } from "./suddenDeath";

/** ATB threshold a unit must reach to take a turn. */
export const ATB_THRESHOLD = 1000;
/**
 * Default cap on unit-turns (both sides combined) SINCE THE CURRENT WAVE
 * STARTED, before a draw is declared. Lowered 300 -> 100 (and changed from a
 * whole-battle cap to a PER-WAVE one — see `BattleState.waveStartTurn`) as
 * part of the "shorter battles" balance pass (see game/config.ts's own
 * DIFFICULTY TARGETS block).
 *
 * Three real bugs, found in that order:
 *  1. At the old flat 300, every "hard" difficulty gate was hitting this cap
 *     before the player's team lost — what LOOKED like difficulty was really
 *     a fight that would eventually be won, just not before the timeout,
 *     misread as "not a win" by the win% metric.
 *  2. A naive whole-battle drop to 50 then broke the TUTORIAL (nelychbo-1, 3
 *     waves) outright: allies keep their HP/cooldowns/ATB across waves, but
 *     the old check compared the RUNNING total `state.turn` against a single
 *     50-turn budget for the WHOLE multi-wave fight — nowhere near enough
 *     turns to clear 3 waves even completely unscaled, so it drew every time,
 *     which would have made the tutorial unwinnable (see
 *     tests/difficulty.test.ts's own "no dead end" invariant). Fixed by
 *     resetting the budget every time a new wave spawns
 *     (`BattleState.waveStartTurn`, `spawnNextWave` below) — the check is now
 *     `state.turn - state.waveStartTurn >= maxTurns`, so a stalling SINGLE
 *     wave still times out fast, while a legitimately multi-wave dungeon gets
 *     a fresh budget per stage instead of splitting one budget across all of
 *     them.
 *  3. Even per-wave, 50 was too tight for `dungeonHpMult=0.4`/
 *     `dungeonAtkMult` in the 2-5 range: measured draws on several targets,
 *     INCLUDING the tutorial itself at its own (unscaled) enemy HP. Raised to
 *     100 — every target in config.ts's own difficulty block resolves as a
 *     real win/lose with 0% draws at this value (measured, 60 seeds each).
 *  4. Still not enough for `windhaven-1`'s own wave 2 at its real gate level
 *     (10) with only 1 skill unlocked, no gear: 25% of 60 seeds hit exactly
 *     100 turns-into-wave-2 with the LAST enemy already down to 0.3-3.9% HP
 *     and the surviving ally still holding real HP — the same "timeout masks
 *     an already-decided fight" pattern bug #1 above describes, just scoped
 *     to one wave instead of the whole battle. Raised to 150 — measured 0%
 *     draws on this exact scenario at that value (60 seeds; see
 *     tests/difficulty.test.ts).
 *
 * A multi-wave dungeon's TOTAL length (BattleResult.turns, summed across
 * every wave) can legitimately exceed this — it's a PER-WAVE budget, not a
 * whole-battle one; e.g. a 2-wave dungeon that needs close to a full
 * per-wave budget on both waves can total roughly double this value and
 * still be a genuine win, not a timeout. See tests/difficulty.test.ts's own
 * "no timeout" coverage.
 */
export const DEFAULT_WAVE_MAX_TURNS = 150;

/** An active status effect instance on a unit. */
export interface ActiveEffect {
  type: EffectType;
  /** Remaining duration in the unit's own turns. */
  duration: number;
  /** Percent magnitude (stat mods) or percent-of-maxHp per tick (DoTs). */
  value: number;
  sourceId: string;
}


/** Runtime combat unit. */
export interface Unit {
  id: string;
  name: string;
  side: Side;
  /** Combat element (undefined = neutral; drives the damage triangle). */
  element?: Element;
  /** A boss-wave unit: debuffs land on it weaker (see `BOSS_DEBUFF_FACTOR`). */
  boss?: boolean;
  base: Stats;
  maxHp: number;
  hp: number;
  atb: number;
  alive: boolean;
  skills: Skill[];
  /** Remaining cooldown per skill id (0 = ready). */
  cooldowns: Record<string, number>;
  effects: ActiveEffect[];
  /**
   * The wave (`BattleState.wave`) the unit last fell in; absent while it has
   * never fallen. A revive raises only the fallen of the CURRENT wave
   * (`raisableAllies`), so this is what keeps the monsters of earlier waves
   * down (ENGINE_VERSION 15).
   */
  fellInWave?: number;
}

export interface BattleState {
  units: Unit[];
  rng: Rng;
  log: BattleEvent[];
  /** Total unit-turns elapsed. */
  turn: number;
  /** Per-wave cap — checked against `turn - waveStartTurn`, not `turn` alone
   *  (see `DEFAULT_WAVE_MAX_TURNS`'s own doc comment). */
  maxTurns: number;
  /** `turn` value at which the CURRENT wave began — the anchor `maxTurns` is
   *  measured from. Reset by `spawnNextWave` on every stage transition, so
   *  each wave gets its own fresh turn budget instead of sharing one across
   *  the whole multi-wave battle. */
  waveStartTurn: number;
  /** Enemy waves not yet spawned (dungeon stages 2..N). Spawn when the field clears. */
  pendingWaves: HeroConfig[][];
  /** Total enemies ever spawned — so each wave's unit ids stay unique (enemy-0,1,…). */
  enemiesSpawned: number;
  /** Current wave/stage number (1 = the initial enemies). */
  wave: number;
  /**
   * The round being played (rounds.ts): 0 before the first. A round is every
   * unit alive at its start acting once.
   */
  round: number;
  /** Units of the current round that have not had their turn yet. */
  roundPending: string[];
  /**
   * Log `round-start` and `minigame` - the Arena's battles only, so every
   * other log stays byte for byte what it was before rounds existed.
   */
  logRounds: boolean;
  /** Blessings in force (blessings.ts), removed once their last turn has played. */
  blessings: ActiveBlessing[];
  /** The input's sudden death (suddenDeath.ts), when it has one - the Arena's fights. */
  suddenDeath?: SuddenDeath;
  /**
   * Round 1's fixed order when the input says `alliesFirst` (atb.ts): every
   * ally by SPD, then every enemy by SPD. Empty otherwise. Never mutated -
   * `openingAt` moves through it, so a shallow copy of the state (preview.ts)
   * walks it without moving the battle's own place.
   */
  opening: string[];
  /** The next place in `opening` to look from. */
  openingAt: number;
}

function makeUnit(config: HeroConfig, side: Side, index: number): Unit {
  const cooldowns: Record<string, number> = {};
  for (const skill of config.skills) cooldowns[skill.id] = 0;
  return {
    id: `${side}-${index}`,
    name: config.name,
    side,
    ...(config.element ? { element: config.element } : {}),
    ...(config.boss ? { boss: true } : {}),
    base: { ...config.stats },
    maxHp: config.stats.hp,
    hp: config.stats.hp,
    atb: 0,
    alive: true,
    skills: config.skills,
    cooldowns,
    effects: [],
  };
}

export function initState(
  allies: HeroConfig[],
  enemies: HeroConfig[],
  rng: Rng,
  maxTurns: number,
  enemyWaves: HeroConfig[][] = [],
  alliesFirst = false,
): BattleState {
  const units: Unit[] = [
    ...allies.map((h, i) => makeUnit(h, "ally", i)),
    ...enemies.map((h, i) => makeUnit(h, "enemy", i)),
  ];
  // the faster first, battle order between equals - the ATB's own tie-break
  const bySpd = (side: Side) =>
    units.filter((u) => u.side === side).sort((a, b) => b.base.spd - a.base.spd).map((u) => u.id);
  return {
    units,
    rng,
    log: [],
    turn: 0,
    maxTurns,
    waveStartTurn: 0,
    // Copy: spawnNextWave shift()s this, and resolveBattle must not mutate its input.
    pendingWaves: [...enemyWaves],
    enemiesSpawned: enemies.length,
    wave: 1,
    round: 0,
    roundPending: [],
    logRounds: false,
    blessings: [],
    opening: alliesFirst ? [...bySpd("ally"), ...bySpd("enemy")] : [],
    openingAt: 0,
  };
}

/**
 * Spawn the next enemy wave (the next dungeon stage) into the running battle:
 * allies keep their HP/cooldowns/ATB; the new enemies get fresh state + unique
 * ids. Logs a `wave-start` event with the new units. No-op (false) if none left.
 */
export function spawnNextWave(state: BattleState): boolean {
  const wave = state.pendingWaves.shift();
  if (!wave) return false;
  const newUnits = wave.map((h, i) => makeUnit(h, "enemy", state.enemiesSpawned + i));
  state.enemiesSpawned += wave.length;
  state.wave += 1;
  // Fresh turn budget for the new wave (see DEFAULT_WAVE_MAX_TURNS's own doc
  // comment) — allies keep HP/cooldowns/ATB across this transition, but the
  // draw-timeout clock restarts.
  state.waveStartTurn = state.turn;
  state.units.push(...newUnits);
  state.log.push({
    type: "wave-start",
    turn: state.turn,
    wave: state.wave,
    units: newUnits.map((u) => ({ id: u.id, name: u.name, side: u.side, maxHp: u.maxHp, spd: u.base.spd })),
  });
  return true;
}

export function livingAllies(state: BattleState, side: Side): Unit[] {
  return state.units.filter((u) => u.alive && u.side === side);
}

/**
 * What a revive may raise: the units of `side` that fell in THIS wave, in
 * battle order - never a unit of an earlier wave (the designer, 2026-10-17:
 * the lich raised the monsters the player had cut down two waves before, into
 * a fight they were never in). An ally hero fallen in an earlier wave stays
 * down for the same reason.
 */
export function raisableAllies(state: BattleState, side: Side): Unit[] {
  return state.units.filter((u) => !u.alive && u.side === side && u.fellInWave === state.wave);
}

/** `unit` falls: dead, and remembered as fallen in the current wave. */
export function markFallen(state: BattleState, unit: Unit): void {
  unit.alive = false;
  unit.fellInWave = state.wave;
}

/**
 * Whether `skill` may be cast at all by `caster` now, beyond its cooldown: a
 * revive only with someone to raise (`raisableAllies`). The engine offers and
 * accepts only such skills (turn.ts), so a decision-maker that picks a revive
 * with nobody down - the AI, a player, a bad request - falls back instead.
 */
export function castable(state: BattleState, caster: Unit, skill: Skill): boolean {
  return !skill.revivePct || raisableAllies(state, caster.side).length > 0;
}

export function livingEnemies(state: BattleState, side: Side): Unit[] {
  return state.units.filter((u) => u.alive && u.side !== side);
}

export function getUnit(state: BattleState, id: string): Unit | undefined {
  return state.units.find((u) => u.id === id);
}

export function toView(unit: Unit): UnitView {
  return {
    id: unit.id,
    name: unit.name,
    side: unit.side,
    hp: unit.hp,
    maxHp: unit.maxHp,
    atb: unit.atb,
    alive: unit.alive,
    effects: unit.effects.map((e) => e.type),
    // DISPLAY-ONLY — combat resolution reads unit.element directly
    // (damage.ts's elementMultiplier), never through this view.
    element: unit.element ?? null,
    // DISPLAY-ONLY too: which unit the client stands as the boss (UnitView.boss)
    ...(unit.boss ? { boss: true as const } : {}),
  };
}

export function toSnapshot(unit: Unit): UnitSnapshot {
  return {
    id: unit.id,
    name: unit.name,
    side: unit.side,
    hp: unit.hp,
    maxHp: unit.maxHp,
    alive: unit.alive,
  };
}
