/**
 * pace.ts - how long an Arena fight is in every mode, on every footing a
 * player meets it, under the one pace lever (config.pvp.pace, arenaRules.ts).
 *
 *   npx tsx tools/draw_sim/pace.ts [--teams N] [--hp X] [--def X] [--no-minigames]
 *       [--today] [--only ranked,casual,war,trial] [--trial-seeds N]
 *
 * A line is one mode at one footing, both sides on the game's auto policy (the
 * trial: the Agent against auto, on the states the server hands out):
 *   L5   a new player: ten scrolls' four rarest, level 5, one spell, no gear;
 *   L10 / L15 / L20  the same heroes at that level with the spells it opens and
 *        a piece rolled at the level in every slot;
 *   casual Easy / Medium / Hard the mirror pvp-casual.ts builds; ranked two
 *   different players; a guild war the
 *   same at L15 and L20, its minigames its own rates; the trial its drawn fours.
 *
 * The minigames ARE played, at the engine's own rounds (MINIGAME_EVERY_ROUNDS):
 * both sides at casual Medium's pass rate through the server's own draws
 * (botPasses, rewardFor). --no-minigames plays the plain engine.
 *
 * --today plays each mode with the scales it had before the one lever
 * (arena HP x0.5, trial DEF x0.3, a guild war nothing), to read a table's
 * "before" against another engine's cadence.
 *
 * Columns: median / p10-p90 / max unit-turns; under 20 (ranked's reward
 * floor before the faster pace), under 12 (its floor since: a real win there
 * pays nothing); into sudden death; drawn; minigames a fight (mean, p90, max);
 * the first cast's and the median cast's share of the target's max HP;
 * heal/damage. The last line: the fights that reached sudden death, how long
 * it lasted and how many minigames came inside it.
 */
import { DEFAULT_CONFIG, SUMMON_POOL, createAccount } from "../../src/game/config";
import { autoUnlockCountForLevel, buildPlayerTeam } from "../../src/game/heroes";
import { casualMirror } from "../../src/game/pvp-casual";
import { arenaInput } from "../../src/game/arenaRules";
import { botPasses, rewardFor } from "../../src/game/minigame";
import { drawTrialTeams } from "../../src/game/trialTeams";
import { agentMove } from "../../src/game/trialAgent";
import { grantGear, rollGearPiece } from "../../src/game/gear";
import { rollRarity } from "../../src/game/summon";
import { resolveBattle } from "../../src/index";
import { Rng } from "../../src/engine/rng";
import { autoActionForManual, resolveArena, type ArenaOpts } from "../../src/engine/manual";
import { MINIGAME_EVERY_ROUNDS } from "../../src/engine/rounds";
import { pvpFightRules } from "../../src/game/pvpFight";
import type { BlessingGrant, MinigameRecord } from "../../src/engine/blessings";
import type { Account, AgentDifficulty, GameConfig, GearSlot, Rarity } from "../../src/game/types";
import type { Action, BattleInput, BattleResult } from "../../src/types/io";
import type { HeroConfig } from "../../src/types/entities";

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const TEAMS = Number(opt("--teams") ?? 100);
const TRIAL_SEEDS = Number(opt("--trial-seeds") ?? 60);
const MINIGAMES = !args.includes("--no-minigames");
const TODAY = args.includes("--today");
const ONLY = (opt("--only") ?? "casual,ranked,war,trial").split(",");

const base: GameConfig = structuredClone(DEFAULT_CONFIG);
base.seedSalt = "pace-sim";
if (opt("--hp")) base.pvp.pace.hpScale = Number(opt("--hp"));
if (opt("--def")) base.pvp.pace.defScale = Number(opt("--def"));
if (opt("--after")) base.pvp.fight.suddenDeath.afterTurns = Number(opt("--after"));
const SD = base.pvp.fight.suddenDeath.afterTurns;
/** The config a mode plays under: the lever, or with --today what that mode had before it. */
function configOf(mode: "arena" | "war" | "trial"): GameConfig {
  if (!TODAY) return base;
  const c = structuredClone(base);
  c.pvp.pace = mode === "arena" ? { hpScale: 0.5, defScale: 1 } : mode === "trial" ? { hpScale: 1, defScale: 0.3 } : { hpScale: 1, defScale: 1 };
  return c;
}

const ORDER: Rarity[] = ["mythical", "legendary", "epic", "rare", "common"];
const SLOTS: GearSlot[] = ["weapon", "armor", "boots", "gloves", "helmet", "ring"];
const PASS = base.pvp.casual.difficulties.find((d) => d.id === "medium")!.minigamePass;

function starterIds(seed: string): string[] {
  const rng = new Rng(seed);
  const pulls = Array.from({ length: 10 }, () => {
    const pool = SUMMON_POOL[rollRarity(rng, base.summon.rates)];
    return pool[rng.int(pool.length)]!;
  });
  const rank = (id: string) => ORDER.indexOf(base.heroes[id]!.rarity as Rarity);
  return [...new Set(pulls)].sort((a, b) => rank(a) - rank(b)).slice(0, 4);
}

function account(ids: string[], level: number, seed: string): Account {
  const spells = level <= 5 ? 1 : autoUnlockCountForLevel(level);
  const heroes = ids.map((heroId, i) => ({ instanceId: `h${i}`, heroId, level, xp: 0, unlockedSpells: spells }));
  const a = createAccount("sim", 0, base, heroes);
  a.activeTeam = heroes.map((h) => h.instanceId);
  if (level > 5) {
    const rng = new Rng(`gear:${seed}`);
    for (const h of a.heroes) {
      for (const slot of SLOTS) {
        const piece = rollGearPiece(rng, base.gear, level, slot);
        piece.class = base.heroes[h.heroId]!.class ?? "warrior";
        const g = grantGear(a, piece, base);
        h.equipped = { ...(h.equipped ?? {}), [slot]: g.id };
      }
    }
  }
  return a;
}

/** Every fight that reached sudden death: its unit-turns past the start, its minigames past it. */
const suddenFights: { past: number; minigames: number }[] = [];

interface Row { outcome: string; turns: number; minigames: number; firstCast: number | null; casts: number[]; heal: number; dmg: number }

function shares(r: BattleResult): { first: number | null; casts: number[]; heal: number; dmg: number } {
  const maxHp = new Map(r.finalState.map((u) => [u.id, u.maxHp]));
  const casts: number[] = [];
  let caster = "";
  let cast = new Map<string, number>();
  let first: number | null = null;
  let heal = 0, dmg = 0;
  const flush = () => {
    for (const [t, amount] of cast) {
      const share = amount / maxHp.get(t)!;
      casts.push(share);
      first ??= share;
    }
    cast = new Map();
  };
  for (const e of r.log) {
    if (e.type === "skill-used") { flush(); caster = e.sourceId; }
    if (e.type === "damage") {
      dmg += e.amount;
      if (!e.overkill && e.sourceId === caster) cast.set(e.targetId, (cast.get(e.targetId) ?? 0) + e.amount);
    }
    if (e.type === "heal") heal += e.amount;
  }
  flush();
  return { first, casts, heal, dmg };
}

function row(r: BattleResult): Row {
  const s = shares(r);
  if (r.turns > SD) suddenFights.push({ past: r.turns - SD, minigames: r.log.filter((e) => e.type === "minigame" && e.turn >= SD).length });
  return { outcome: r.outcome, turns: r.turns, minigames: r.log.filter((e) => e.type === "minigame").length, firstCast: s.first, casts: s.casts, heal: s.heal, dmg: s.dmg };
}

function minigameOf(config: GameConfig, mode: string, seed: string): { minigame?: (n: number) => BlessingGrant[] } {
  if (!MINIGAMES) return {};
  return {
    minigame: (n) => {
      const reward = rewardFor(config.seedSalt, mode, seed, n);
      return (["ally", "enemy"] as const)
        .filter((side) => botPasses(config.seedSalt, mode, seed, n, side, PASS))
        .map((side) => ({ side, id: reward }));
    },
  };
}

function fight(allies: HeroConfig[], enemies: HeroConfig[], seed: string, mode: "arena" | "war"): Row {
  const config = configOf(mode);
  return row(resolveBattle(arenaInput(allies, enemies, seed, config), undefined, minigameOf(config, mode, seed)));
}

function trialFight(seed: string, difficulty: AgentDifficulty, agentSide: "ally" | "enemy"): Row {
  const config = configOf("trial");
  const draw = drawTrialTeams(config, seed);
  // the draw has already put the fours at the pace, as beginTrial finds them
  const input: BattleInput = { allies: draw.sides[0].team, enemies: draw.sides[1].team, seed, ...pvpFightRules(config) };
  const grantsOf = minigameOf(config, "trial", seed).minigame;
  const opts: ArenaOpts = { controlled: ["ally", "enemy"], minigames: [] };
  const played: MinigameRecord[] = [];
  const actions: Action[] = [];
  for (let guard = 0; guard < 2000; guard++) {
    const state = resolveArena(input, actions, { ...opts, minigames: played });
    if (state.status === "finished") return row(state.result);
    if (state.status === "minigame") {
      played.push({ n: state.n, grants: grantsOf ? grantsOf(state.n) : [] });
      continue;
    }
    const move = state.actorSide === agentSide
      ? agentMove(state, config.trial.agents[difficulty], `${seed}:${actions.length}`)
      : autoActionForManual(input, actions, { ...opts, minigames: played });
    if (!move) throw new Error(`no move at ${seed}`);
    actions.push(move);
  }
  throw new Error(`seed ${seed} never ended`);
}

const q = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]! : NaN);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pc = (n: number) => `${(100 * n).toFixed(1)}%`;

function report(name: string, rows: Row[]) {
  const t = rows.map((r) => r.turns);
  const share = (f: (r: Row) => boolean) => rows.filter(f).length / rows.length;
  console.log(
    `${name.padEnd(24)} n ${String(rows.length).padStart(4)} | med ${String(q(t, 0.5)).padStart(3)} p10 ${String(q(t, 0.1)).padStart(3)} p90 ${String(q(t, 0.9)).padStart(3)} max ${String(Math.max(...t)).padStart(3)}` +
    ` | <12 ${pc(share((r) => r.turns < 12)).padStart(5)} <20 ${pc(share((r) => r.turns < 20)).padStart(5)} sudden ${pc(share((r) => r.turns > SD)).padStart(5)} draw ${pc(share((r) => r.outcome === "draw")).padStart(5)}` +
    ` | win ${pc(share((r) => r.outcome === "win")).padStart(5)} | mg ${mean(rows.map((r) => r.minigames)).toFixed(1)} p90 ${q(rows.map((r) => r.minigames), 0.9)} max ${Math.max(...rows.map((r) => r.minigames))}` +
    ` | 1st ${pc(q(rows.flatMap((r) => (r.firstCast === null ? [] : [r.firstCast])), 0.5)).padStart(5)} cast ${pc(q(rows.flatMap((r) => r.casts), 0.5)).padStart(5)}` +
    ` | heal/dmg ${(mean(rows.map((r) => r.heal)) / mean(rows.map((r) => r.dmg))).toFixed(2)}`,
  );
}

console.log(`${TODAY ? "today's per-mode scales" : `pace hp x${base.pvp.pace.hpScale} def x${base.pvp.pace.defScale}`}, minigames ${MINIGAMES ? `every ${MINIGAME_EVERY_ROUNDS} rounds, pass ${PASS}` : "off"}, sudden death after ${SD}`);
const allTurns: number[] = [];
for (const level of [5, 10, 15, 20]) {
  const lines: Record<string, Row[]> = {};
  const push = (k: string, r: Row) => { (lines[k] ??= []).push(r); allTurns.push(r.turns); };
  for (let i = 0; i < TEAMS; i++) {
    const ids = starterIds(`team:${i}`);
    const a = account(ids, level, `a:${level}:${i}`);
    const mine = buildPlayerTeam(a, a.activeTeam, base);
    if (ONLY.includes("casual")) {
      for (const d of base.pvp.casual.difficulties) {
        push(`L${level} casual ${d.id}`, fight(mine, casualMirror(a, d, base), `casual:${d.id}:${level}:${i}`, "arena"));
      }
    }
    if (ONLY.includes("ranked") || ONLY.includes("war")) {
      const b = account(starterIds(`other:${i}`), level, `b:${level}:${i}`);
      const theirs = buildPlayerTeam(b, b.activeTeam, base);
      if (ONLY.includes("ranked")) push(`L${level} ranked`, fight(mine, theirs, `ranked:${level}:${i}`, "arena"));
      if (ONLY.includes("war") && level >= 15) push(`L${level} guild war`, fight(mine, theirs, `war:${level}:${i}`, "war"));
    }
  }
  for (const [k, rows] of Object.entries(lines)) report(k, rows);
}
if (ONLY.includes("trial")) {
  for (const difficulty of ["apprentice", "veteran", "champion"] as AgentDifficulty[]) {
    const rows = Array.from({ length: TRIAL_SEEDS }, (_, i) => trialFight(`sim-${i}`, difficulty, i % 2 === 0 ? "enemy" : "ally"));
    allTurns.push(...rows.map((r) => r.turns));
    report(`trial vs ${difficulty}`, rows);
  }
}
if (suddenFights.length) {
  const past = suddenFights.map((f) => f.past), mgs = suddenFights.map((f) => f.minigames);
  console.log(`into sudden death: ${suddenFights.length} of ${allTurns.length} (${pc(suddenFights.length / allTurns.length)}), it lasted median ${q(past, 0.5)} max ${Math.max(...past)} unit-turns, minigames inside it median ${q(mgs, 0.5)} max ${Math.max(...mgs)}`);
}
console.log(`every fight: median ${q(allTurns, 0.5)}, p10 ${q(allTurns, 0.1)}, p90 ${q(allTurns, 0.9)}, n ${allTurns.length}`);
