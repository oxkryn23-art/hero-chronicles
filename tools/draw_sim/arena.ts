/**
 * arena.ts - why Arena fights at starter levels end as DRAWS, and what each
 * proposed fix would do to them (2026-10-28).
 *
 *   npx tsx tools/draw_sim/arena.ts [--teams N] [--levels 1,3,5] [--cap N]
 *
 * A starter team is what a new account owns: ten Basic Scrolls opened at the
 * summon rates (config.summon.rates), the four best by rarity fielded, every
 * hero at the same level with ONE spell (a summon's; more are bought) and no
 * gear. Each team fights:
 *   - casual Easy / Medium / Hard: the mirror pvp-casual.ts builds (the same
 *     heroes at 0.8 / 1.0 / 1.25x the level, through buildEnemyTeam);
 *   - ranked vs another new player: a second starter team at the same level;
 *   - ranked vs its own copy (the dev Training Bot, makeBot).
 * Both sides play the auto policy. Not modelled: the Arena's minigames and
 * their blessings.
 */
import { resolveBattle } from "../../src/index";
import { DEFAULT_CONFIG as C, SUMMON_POOL, createAccount } from "../../src/game/config";
import { buildEnemyTeam, buildPlayerTeam } from "../../src/game/heroes";
import { DEFAULT_WAVE_MAX_TURNS } from "../../src/engine/state";
import { Rng } from "../../src/engine/rng";
import { rollRarity } from "../../src/game/summon";
import { pvpFightRules } from "../../src/game/pvpFight";
import type { Rarity } from "../../src/game/types";
import type { BattleInput } from "../../src/types/io";
import type { HeroConfig } from "../../src/types/entities";

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const TEAMS = Number(opt("--teams") ?? 100);
const LEVELS = (opt("--levels") ?? "1,3,5,8,12,16,20").split(",").map(Number);
const CAP = Number(opt("--cap") ?? DEFAULT_WAVE_MAX_TURNS);
const SPELLS = Number(opt("--spells") ?? 1);
/** An Arena-wide HP multiplier on both sides (a proposal; 1 = today). */
const HP = Number(opt("--hp") ?? 1);
/** Casual's mirror with the PLAYER's spells instead of an enemy's level-gated ones (casualMirror). */
const MIRROR_SPELLS = args.includes("--mirror-spells");
/** The Arena's fight rules (pvpFight.ts: sudden death, the HP decision at its cap) - on unless --no-rules. */
const RULES = !args.includes("--no-rules");
const ORDER: Rarity[] = ["mythical", "legendary", "epic", "rare", "common"];

function roll(rng: Rng): string {
  const pool = SUMMON_POOL[rollRarity(rng, C.summon.rates)];
  return pool[rng.int(pool.length)]!;
}

/** Ten scrolls, the four best by rarity (a hero once). */
function starterIds(seed: string): string[] {
  const rng = new Rng(seed);
  const pulls = Array.from({ length: 10 }, () => roll(rng));
  const rank = (id: string) => ORDER.indexOf(C.heroes[id]!.rarity as Rarity);
  return [...new Set(pulls)].sort((a, b) => rank(a) - rank(b)).slice(0, 4);
}

function team(ids: string[], level: number): HeroConfig[] {
  const heroes = ids.map((heroId, i) => ({ instanceId: `h${i}`, heroId, level, xp: 0, unlockedSpells: SPELLS }));
  const a = createAccount("sim", 0, C, heroes);
  return scaleHp(buildPlayerTeam(a, a.activeTeam, C));
}

function scaleHp(t: HeroConfig[]): HeroConfig[] {
  if (HP === 1) return t;
  return t.map((h) => ({ ...h, stats: { ...h.stats, hp: Math.max(1, Math.round(h.stats.hp * HP)) } }));
}

interface Row { outcome: string; turns: number; uncapped?: { outcome: string; turns: number }; hits: number[]; hp: number; heal: number; dmg: number }

function run(input: BattleInput): Row {
  const r = resolveBattle(RULES ? { ...input, ...pvpFightRules(C) } : { ...input, maxTurns: CAP });
  const hits = r.log.flatMap((e) => (e.type === "damage" ? [e.amount] : []));
  const heal = r.log.reduce((n, e) => n + (e.type === "heal" ? e.amount : 0), 0);
  const dmg = hits.reduce((a, b) => a + b, 0);
  const hp = input.allies.reduce((n, h) => n + h.stats.hp, 0);
  const row: Row = { outcome: r.outcome, turns: r.turns, hits, hp, heal, dmg };
  if (!RULES && r.outcome === "draw") {
    const u = resolveBattle({ ...input, maxTurns: 3000 });
    row.uncapped = { outcome: u.outcome, turns: u.turns };
  }
  return row;
}

const pct = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]! : NaN);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

function report(name: string, rows: Row[]) {
  const n = (o: string) => rows.filter((r) => r.outcome === o).length;
  const decided = rows.filter((r) => r.outcome !== "draw").map((r) => r.turns);
  const all = rows.map((r) => r.uncapped?.turns ?? r.turns);
  const stuck = rows.filter((r) => r.uncapped?.outcome === "draw").length;
  const hits = rows.flatMap((r) => r.hits);
  console.log(
    `${name.padEnd(30)} win ${String(n("win")).padStart(3)} lose ${String(n("lose")).padStart(3)} draw ${String(n("draw")).padStart(3)}` +
    ` | unit-turns: decided med ${pct(decided, 0.5)}, ${RULES ? "every fight" : "uncapped"} med ${pct(all, 0.5)} p90 ${pct(all, 0.9)}${stuck ? ` (${stuck} never end)` : ""}` +
    ` | hit med ${pct(hits, 0.5)}, side HP ${Math.round(mean(rows.map((r) => r.hp)))}, heal/dmg ${(mean(rows.map((r) => r.heal)) / mean(rows.map((r) => r.dmg))).toFixed(2)}`,
  );
}

console.log(`${RULES ? "" : `cap ${CAP} unit-turns a wave, `}${TEAMS} starter teams per line, ${SPELLS} spell(s), Arena HP x${HP}${MIRROR_SPELLS ? ", casual mirror with the player's spells" : ""}${RULES ? `, the Arena's fight rules (sudden death at ${C.pvp.fight.suddenDeath.afterTurns}, cap ${C.pvp.fight.maxTurns})` : ""}`);
for (const level of LEVELS) {
  console.log(`\n-- level ${level}`);
  const lines: Record<string, Row[]> = {};
  const push = (k: string, r: Row) => (lines[k] ??= []).push(r);
  for (let t = 0; t < TEAMS; t++) {
    const ids = starterIds(`team:${t}`);
    const mine = team(ids, level);
    for (const d of C.pvp.casual.difficulties) {
      const at = Math.max(1, Math.round(level * d.levelScale));
      const enemies = MIRROR_SPELLS ? team(ids, at) : scaleHp(buildEnemyTeam(ids.map((heroId) => ({ heroId, level: at })), C));
      push(`casual ${d.id}`, run({ allies: mine, enemies, seed: `casual:${d.id}:${level}:${t}` }));
    }
    push("ranked vs a new player", run({ allies: mine, enemies: team(starterIds(`other:${t}`), level), seed: `ranked:${level}:${t}` }));
    push("ranked vs its copy (bot)", run({ allies: mine, enemies: team(ids, level), seed: `bot:${level}:${t}` }));
  }
  for (const [k, rows] of Object.entries(lines)) report(k, rows);
}
