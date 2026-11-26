/**
 * sim.ts - the launch event's Agent against a reasonable player, by level
 * (src/game/trialAgent.ts, src/game/trial.ts).
 *
 *   npx tsx tools/trial_sim/sim.ts [--seeds N] [--player auto|best]
 *
 * Every fight is a trial match as the server makes it: both fours drawn by
 * drawTrialTeams from the match's seed, both sides controlled, every turn
 * decided on the awaiting state the server hands out. The player plays
 * `auto` - the game's own auto policy, what a player who presses AUTO or
 * lets the clock run gets - or `best`, the Agent's own ranking without a
 * mistake (a player who plays well every turn). The Agent plays its level.
 * The sides swap every other seed, so neither engine side's edge counts.
 *
 * The fight rules are the Arena's (pvpFight.ts): sudden death from
 * `afterTurns`, and at the cap the HP left decides - so a draw is an exact
 * tie only. "at cap" counts the fights that went that far. "a cast" is the
 * median cast's take on a target, as a share of that target's max HP.
 *
 * Not modelled: the Arena's minigames and their blessings (both sides play
 * the plain engine), and a player's own mistakes beyond the policy's.
 */
import { DEFAULT_CONFIG } from "../../src/game/config";
import { drawTrialTeams } from "../../src/game/trialTeams";
import { pvpFightRules } from "../../src/game/pvpFight";
import { agentMove, rankMoves } from "../../src/game/trialAgent";
import { autoActionForManual, resolveManual, type ManualOpts } from "../../src/engine/manual";
import type { Action, BattleInput, BattleResult } from "../../src/types/io";
import type { AgentDifficulty } from "../../src/game/types";

const args = process.argv.slice(2);
const at = (flag: string) => args.indexOf(flag);
const SEEDS = at("--seeds") >= 0 ? Number(args[at("--seeds") + 1]) : 100;
const PLAYER = at("--player") >= 0 ? args[at("--player") + 1] : "auto";
const config = { ...DEFAULT_CONFIG, seedSalt: "trial-sim" };
const OPTS: ManualOpts = { controlled: ["ally", "enemy"] };

type Outcome = "player" | "agent" | "draw";

/**
 * Every cast's take on each target it hurt, as a share (0-1) of that target's
 * max HP - what "does a hit hurt" reads as on the screen (config.pvp.pace).
 */
function castShares(result: BattleResult): number[] {
  const maxHp = new Map(result.finalState.map((u) => [u.id, u.maxHp]));
  const out: number[] = [];
  let caster = "";
  let cast = new Map<string, number>();
  const flush = () => {
    for (const [target, amount] of cast) out.push(amount / maxHp.get(target)!);
    cast = new Map();
  };
  for (const e of result.log) {
    if (e.type === "skill-used") {
      flush();
      caster = e.sourceId;
    }
    if (e.type === "damage" && !e.overkill && e.sourceId === caster) cast.set(e.targetId, (cast.get(e.targetId) ?? 0) + e.amount);
  }
  flush();
  return out;
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

function play(seed: string, difficulty: AgentDifficulty, agentSide: "ally" | "enemy"): { outcome: Outcome; turns: number; capped: boolean; casts: number[] } {
  const draw = drawTrialTeams(config, seed);
  const input: BattleInput = { allies: draw.sides[0].team, enemies: draw.sides[1].team, seed, ...pvpFightRules(config) };
  const actions: Action[] = [];
  const level = config.trial.agents[difficulty];
  for (let guard = 0; guard < 2000; guard++) {
    const state = resolveManual(input, actions, OPTS);
    if (state.status === "finished") {
      const o = state.result.outcome;
      const outcome: Outcome = o === "draw" ? "draw" : (o === "win") === (agentSide === "ally") ? "agent" : "player";
      return { outcome, turns: state.result.turns, capped: state.result.turns >= (input.maxTurns ?? Infinity), casts: castShares(state.result) };
    }
    let move: Action | null;
    if (state.actorSide === agentSide) {
      move = agentMove(state, level, `${seed}:${actions.length}`);
    } else if (PLAYER === "best") {
      move = rankMoves(state)[0]?.action ?? null;
    } else {
      move = autoActionForManual(input, actions, OPTS);
    }
    if (!move) throw new Error(`no move at ${seed}`);
    actions.push(move);
  }
  throw new Error(`seed ${seed} never ended`);
}

const levels: AgentDifficulty[] = ["apprentice", "veteran", "champion"];
console.log(`${SEEDS} seeds a level, the player plays "${PLAYER}"`);
for (const difficulty of levels) {
  const tally = { player: 0, agent: 0, draw: 0 };
  const turns: number[] = [];
  const casts: number[] = [];
  let capped = 0;
  let sudden = 0;
  for (let i = 0; i < SEEDS; i++) {
    const r = play(`sim-${i}`, difficulty, i % 2 === 0 ? "enemy" : "ally");
    tally[r.outcome] += 1;
    turns.push(r.turns);
    casts.push(...r.casts);
    if (r.capped) capped += 1;
    if (r.turns > (config.pvp.fight.suddenDeath.afterTurns ?? Infinity)) sudden += 1;
  }
  const pct = (n: number) => `${((100 * n) / SEEDS).toFixed(1)}%`;
  console.log(
    `${difficulty.padEnd(10)} player wins ${pct(tally.player).padStart(6)}  agent ${pct(tally.agent).padStart(6)}  draws ${pct(tally.draw).padStart(5)}  unit-turns median ${median(turns)} avg ${(turns.reduce((a, b) => a + b, 0) / SEEDS).toFixed(0)}  a cast ${(100 * median(casts)).toFixed(1)}% of HP  into sudden death ${pct(sudden)}  at cap ${pct(capped)}`,
  );
}
