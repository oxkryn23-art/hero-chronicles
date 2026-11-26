/**
 * sim.ts - how long the Nelychbo finale and a ranked fight against the dev
 * Training Bot take, and why a fight ends as a DRAW (2026-10-28, for "the
 * boss 8-3 with a full level 18 team drew on time, and so did both ranked
 * fights against the Training Bot").
 *
 *   npx tsx tools/draw_sim/sim.ts [scenes.json] [--seeds N] [--pvp]
 *
 * --pvp (2026-10-28): the ranked lines only, played under the Arena's own
 * rules (config.pvp.fight through pvpFightRules - the 300 unit-turn sudden
 * death and the 600 cap) beside the bare engine's, with the length of every
 * fight, the share that went into sudden death and how it ended.
 *
 * The fights are built the way the server builds them: the finale through
 * sceneDungeon (the published scene's roster, the config's levels and boss
 * mark) and startRun's own buildEnemyTeam call; the bot as pvp-live.ts's
 * makeBot does (the player's own active team, no gear). Both sides play the
 * auto policy - what auto, the turn clock and the bot do. A draw is the
 * engine's per-wave cap (DEFAULT_WAVE_MAX_TURNS, unit-turns).
 *
 * Not modelled: the Arena's minigames and their blessings (a ranked fight's
 * rounds); the sim plays the plain engine for both.
 */
import { readFileSync } from "node:fs";
import { resolveBattle } from "../../src/index";
import { DEFAULT_CONFIG as C, createAccount, referenceTeam } from "../../src/game/config";
import { autoUnlockCountForLevel, buildEnemyTeam, buildPlayerTeam } from "../../src/game/heroes";
import { rollGearPiece, grantGear } from "../../src/game/gear";
import { sceneDungeon } from "../../src/game/scene-dungeon";
import { DEFAULT_WAVE_MAX_TURNS } from "../../src/engine/state";
import { Rng } from "../../src/engine/rng";
import type { Account, DungeonDef, GearSlot } from "../../src/game/types";
import type { BattleInput } from "../../src/types/io";
import { pvpFightRules } from "../../src/game/pvpFight";

const args = process.argv.slice(2);
const seedsAt = args.indexOf("--seeds");
const SEEDS = seedsAt >= 0 ? Number(args[seedsAt + 1]) : 200;
const scenesFile = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--seeds");
const scenes: Record<string, unknown> = scenesFile ? JSON.parse(readFileSync(scenesFile, "utf8")) : {};
const reader = { get: (k: string) => scenes[k] };

const SLOTS: GearSlot[] = ["weapon", "armor", "boots", "gloves", "helmet", "ring"];
const LEVEL = 18;

/** The pack's team (Thusna, Firyet, Cyhan, Solifist) and the balance reference team. */
const TEAMS: Record<string, string[]> = {
  pack: ["thusna", "embrayet", "cyhan", "feekicee"],
  reference: referenceTeam(LEVEL).map((h) => h.heroId),
};

function account(ids: string[], gearLevel: number | null, seed: string): Account {
  const heroes = ids.map((heroId) => ({
    instanceId: `h-${heroId}`, heroId, level: LEVEL, xp: 0, unlockedSpells: autoUnlockCountForLevel(LEVEL),
  }));
  const a = createAccount("sim", 0, C, heroes);
  a.activeTeam = heroes.map((h) => h.instanceId);
  if (gearLevel !== null) {
    const rng = new Rng(`gear:${seed}`);
    for (const h of a.heroes) {
      for (const slot of SLOTS) {
        const piece = rollGearPiece(rng, C.gear, gearLevel, slot);
        piece.class = C.heroes[h.heroId]!.class ?? "warrior";
        const g = grantGear(a, piece, C);
        h.equipped = { ...(h.equipped ?? {}), [slot]: g.id };
      }
    }
  }
  return a;
}

function finale(): DungeonDef {
  const base = C.dungeons["nelychbo-boss"]!;
  return sceneDungeon(base, 8, C, reader) ?? base;
}

interface Stat { outcome: string; waveTurns: number[]; drawWave?: number; why?: Record<string, unknown>; uncapped?: string }

/** How long a draw would have run on: the same fight with a cap no fight reaches. */
const UNCAPPED = 2000;

function run(input: BattleInput): Stat {
  const r = resolveBattle(input);
  const waveTurns: number[] = [];
  let start = 0, wave = 1;
  for (const e of r.log) {
    if (e.type === "wave-start") { waveTurns.push(e.turn - start); start = e.turn; wave = e.wave; }
  }
  waveTurns.push(r.turns - start);
  const s: Stat = { outcome: r.outcome, waveTurns };
  if (r.outcome === "draw") {
    // the last wave's story: who is left, at what HP, what kept it going
    const last = r.log.filter((e) => "turn" in e && (e as { turn: number }).turn > start);
    const sideOf = new Map<string, string>();
    for (const e of r.log) if (e.type === "battle-start" || e.type === "wave-start") for (const u of e.units) sideOf.set(u.id, u.side);
    const sum = (f: (e: (typeof last)[number]) => number) => last.reduce((n, e) => n + f(e), 0);
    const hp = new Map<string, number>();
    const max = new Map<string, number>();
    for (const e of r.log) {
      if (e.type === "battle-start" || e.type === "wave-start") for (const u of e.units) { hp.set(u.id, u.hp); max.set(u.id, u.maxHp); }
      if ((e.type === "damage" || e.type === "heal" || e.type === "effect-tick") && "remainingHp" in e) hp.set(e.type === "effect-tick" ? e.targetId : e.targetId, e.remainingHp);
      if (e.type === "unit-revived") hp.set(e.unitId, e.hp);
    }
    const left = (side: string) => [...hp].filter(([id, v]) => sideOf.get(id) === side && v > 0 && (side === "ally" || last.some((e) => e.type === "turn-start" && e.unitId === id)))
      .map(([id, v]) => `${id}:${Math.round((100 * v) / (max.get(id) ?? 1))}%`);
    s.drawWave = wave;
    s.why = {
      allies: left("ally"), enemies: left("enemy"),
      dmgByAllies: sum((e) => (e.type === "damage" && sideOf.get(e.sourceId) === "ally" ? e.amount : 0)),
      dmgByEnemies: sum((e) => (e.type === "damage" && sideOf.get(e.sourceId) === "enemy" ? e.amount : 0)),
      healByAllies: sum((e) => (e.type === "heal" && sideOf.get(e.sourceId) === "ally" ? e.amount : 0)),
      healByEnemies: sum((e) => (e.type === "heal" && sideOf.get(e.sourceId) === "enemy" ? e.amount : 0)),
      revives: last.filter((e) => e.type === "unit-revived").length,
      skipped: last.filter((e) => e.type === "turn-skipped").length,
    };
    const longer = resolveBattle({ ...input, maxTurns: UNCAPPED });
    let w0 = 0;
    for (const e of longer.log) if (e.type === "wave-start") w0 = e.turn;
    s.uncapped = `${longer.outcome} after ${longer.turns - w0}`;
  }
  return s;
}

function report(name: string, stats: Stat[]) {
  const by = (o: string) => stats.filter((s) => s.outcome === o).length;
  const waves = Math.max(...stats.map((s) => s.waveTurns.length));
  const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  console.log(`\n== ${name}: ${stats.length} seeds - win ${by("win")}, lose ${by("lose")}, draw ${by("draw")} (cap ${DEFAULT_WAVE_MAX_TURNS} unit-turns per wave)`);
  for (let w = 0; w < waves; w++) {
    const xs = stats.filter((s) => s.waveTurns.length > w && !(s.outcome !== "win" && s.waveTurns.length - 1 === w)).map((s) => s.waveTurns[w]!);
    if (!xs.length) continue;
    console.log(`   wave ${w + 1} (finished): mean ${(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1)}, median ${pct(xs, 0.5)}, p90 ${pct(xs, 0.9)}, max ${Math.max(...xs)} unit-turns (n=${xs.length})`);
  }
  const wins = stats.filter((s) => s.outcome === "win").map((s) => s.waveTurns.reduce((a, b) => a + b, 0));
  if (wins.length) console.log(`   a win, whole fight: mean ${(wins.reduce((a, b) => a + b, 0) / wins.length).toFixed(1)}, median ${pct(wins, 0.5)}, max ${Math.max(...wins)} unit-turns`);
  const draws = stats.filter((x) => x.outcome === "draw");
  if (draws.length) {
    const ends = draws.map((s) => s.uncapped!.split(" ")[0]!);
    const turns = draws.map((s) => Number(s.uncapped!.split(" ").at(-1)));
    console.log(`   the draws without the cap: ${["win", "lose", "draw"].map((o) => `${o} ${ends.filter((e) => e === o).length}`).join(", ")}; that wave's unit-turns median ${pct(turns, 0.5)}, p90 ${pct(turns, 0.9)}, max ${Math.max(...turns)}`);
  }
  for (const s of draws.slice(0, 3)) console.log(`   draw in wave ${s.drawWave}: ${JSON.stringify(s.why)}`);
}

if (args.includes("--pvp")) {
  const rules = pvpFightRules(C);
  const sd = rules.suddenDeath!;
  console.log(`Arena rules: sudden death after ${sd.afterTurns} unit-turns (+${sd.damageStepPct} % damage each, heals at ${sd.healPct} %), cap ${rules.maxTurns}`);
  for (const [teamName, ids] of Object.entries(TEAMS)) {
    for (const gearLevel of [18, null]) {
      const turns: number[] = [];
      const by: Record<string, number> = {};
      let sudden = 0, capped = 0;
      for (let s = 0; s < SEEDS; s++) {
        const a = account(ids, gearLevel, `${teamName}:ranked:${gearLevel}:${s}`);
        const bot = account(ids, null, "bot");
        const r = resolveBattle({ allies: buildPlayerTeam(a, a.activeTeam, C), enemies: buildPlayerTeam(bot, bot.activeTeam, C), seed: `ranked:${teamName}:${gearLevel}:${s}`, ...rules });
        turns.push(r.turns);
        by[r.outcome] = (by[r.outcome] ?? 0) + 1;
        if (r.turns > sd.afterTurns) sudden++;
        if (r.turns >= rules.maxTurns!) capped++;
      }
      const pct = (p: number) => [...turns].sort((x, y) => x - y)[Math.min(turns.length - 1, Math.floor(p * turns.length))];
      const past = turns.filter((t) => t > sd.afterTurns).map((t) => t - sd.afterTurns);
      console.log(`
== Arena rules, ${teamName} lv${LEVEL}, player gear ${gearLevel ?? "none (a mirror)"}: win ${by.win ?? 0}, lose ${by.lose ?? 0}, draw ${by.draw ?? 0} of ${SEEDS}`);
      console.log(`   unit-turns: mean ${(turns.reduce((x, y) => x + y, 0) / turns.length).toFixed(1)}, median ${pct(0.5)}, p90 ${pct(0.9)}, max ${Math.max(...turns)}; into sudden death ${sudden}${past.length ? ` (lasting ${Math.min(...past)}-${Math.max(...past)} unit-turns, median ${[...past].sort((x, y) => x - y)[Math.floor(past.length / 2)]})` : ""}; at the cap ${capped}`);
    }
  }
  process.exit(0);
}

const fight = finale();
console.log(`finale roster: ${[fight.enemies, ...(fight.stages ?? [])].map((w) => w.map((e) => `${e.heroId}${e.boss ? "*" : ""}@${e.level}`).join("+")).join(" | ")}`);

for (const [teamName, ids] of Object.entries(TEAMS)) {
  for (const gearLevel of [18, 16]) {
    const stats: Stat[] = [];
    for (let s = 0; s < SEEDS; s++) {
      const a = account(ids, gearLevel, `${teamName}:${gearLevel}:${s}`);
      stats.push(run({
        allies: buildPlayerTeam(a, a.activeTeam, C),
        enemies: buildEnemyTeam(fight.enemies, C, fight.id, fight.hpScale ?? 1, 1, fight.spdScale ?? 1),
        enemyWaves: (fight.stages ?? []).map((w) => buildEnemyTeam(w, C, fight.id, fight.hpScale ?? 1, 1, fight.spdScale ?? 1)),
        seed: `finale:${teamName}:${gearLevel}:${s}`,
        ...(fight.alliesFirst ? { alliesFirst: true } : {}),
      }));
    }
    report(`finale 8 (scene), ${teamName} lv${LEVEL}, gear lv${gearLevel}`, stats);
  }
  // ranked against the Training Bot: the same heroes, the bot without gear
  for (const gearLevel of [18, null]) {
    const stats: Stat[] = [];
    for (let s = 0; s < SEEDS; s++) {
      const a = account(ids, gearLevel, `${teamName}:ranked:${gearLevel}:${s}`);
      const bot = account(ids, null, "bot");
      stats.push(run({ allies: buildPlayerTeam(a, a.activeTeam, C), enemies: buildPlayerTeam(bot, bot.activeTeam, C), seed: `ranked:${teamName}:${gearLevel}:${s}` }));
    }
    report(`ranked vs Training Bot, ${teamName} lv${LEVEL}, player gear ${gearLevel ?? "none"}`, stats);
  }
}
