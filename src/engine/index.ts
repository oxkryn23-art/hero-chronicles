/**
 * Public entry point: resolveBattle.
 *
 *   resolveBattle(input, decisionMaker?) -> BattleResult
 *
 * Pure and deterministic: same `input` (incl. seed) + same `decisionMaker`
 * always yields a byte-identical `log`. No I/O, no clock, no Math.random.
 * The default decision-maker is the simple auto policy (powers auto/skip and
 * quick play); pass a custom one for manual play.
 */

import { capOutcome } from "./suddenDeath";
import type { BattleInput, BattleResult, DecisionMaker } from "../types/io";
import { nextActor } from "./atb";
import { expireBlessings, type BlessingGrant } from "./blessings";
import { checkOutcome, finalizeResult, introUnits, type Outcome } from "./outcome";
import { autoPolicy } from "./policy";
import { Rng } from "./rng";
import { DEFAULT_WAVE_MAX_TURNS, initState, spawnNextWave } from "./state";
import { markActed, playMinigame, roundGate } from "./rounds";
import { runTurn } from "./turn";
import { ENGINE_VERSION } from "./version";

/** Knobs for a one-shot battle. */
export interface ResolveOpts {
  /**
   * The Arena's minigames, played by nobody at the table (guild wars): each
   * minigame `n` asks this for what the sides won (rounds.ts says when).
   * It MUST be deterministic - its own seeded draw, never the battle's RNG -
   * or the battle no longer replays. Absent: no minigames, and the log is
   * byte for byte what it was before rounds existed.
   */
  minigame?: (n: number) => readonly BlessingGrant[];
}

export function resolveBattle(
  input: BattleInput,
  decide: DecisionMaker = autoPolicy,
  opts: ResolveOpts = {},
): BattleResult {
  const rng = new Rng(input.seed);
  const maxTurns = input.maxTurns ?? DEFAULT_WAVE_MAX_TURNS;
  const state = initState(input.allies, input.enemies, rng, maxTurns, input.enemyWaves, input.alliesFirst);
  state.logRounds = opts.minigame !== undefined;
  if (input.suddenDeath) state.suddenDeath = input.suddenDeath;

  state.log.push({ type: "battle-start", engineVersion: ENGINE_VERSION, units: introUnits(state) });

  let outcome: Outcome = "draw";
  while (true) {
    const decided = checkOutcome(state);
    // Multi-stage dungeons: a cleared wave isn't a win if another stage remains —
    // spawn it (allies keep HP/cooldowns/ATB) and fight on.
    if (decided === "win" && state.pendingWaves.length > 0) {
      spawnNextWave(state);
      continue;
    }
    if (decided) {
      outcome = decided;
      break;
    }
    // Per-wave cap (see DEFAULT_WAVE_MAX_TURNS's own doc comment) — measured
    // from waveStartTurn, not the running total, so a multi-wave dungeon gets
    // a fresh budget per stage instead of splitting one across all of them.
    if (state.turn - state.waveStartTurn >= maxTurns) {
      outcome = capOutcome(state);
      break;
    }
    const due = roundGate(state);
    if (due !== null && opts.minigame) playMinigame(state, due, opts.minigame(due));
    const actor = nextActor(state);
    if (!actor) {
      outcome = "draw";
      break;
    }
    runTurn(state, actor, decide);
    markActed(state, actor.id);
    expireBlessings(state);
  }

  state.log.push({ type: "battle-end", turn: state.turn, outcome });
  return finalizeResult(input.seed, state, outcome);
}

export { resolveArena, resolveManual } from "./manual";
export type { ArenaOutcome, ManualOutcome, ManualAwaiting, ManualFinished, ManualMinigame } from "./manual";
export { autoPolicy, firstAvailableSkill } from "./policy";
export { Rng } from "./rng";
export type { RngState } from "./rng";
