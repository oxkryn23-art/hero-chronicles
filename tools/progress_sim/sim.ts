/**
 * sim.ts - what a new player's team is when they first reach each Nelychbo
 * row, and how often it wins there (2026-10-28, for "the boss 8-3: find out
 * from the progression what level and gear a typical player has on the first
 * try - computed from the XP rewards and energy, not guessed").
 *
 *   npx tsx tools/progress_sim/sim.ts [--players N] [--policy push|farm]
 *       [--table] [--rows] [--from N] [--lv "3=4"] [--atk "3=0.3"]
 *       [--hp "3=0.6"] [--def "3=0.8"] [--drop "3=5"] [--levels "3/1:zombie=5"]
 *       [--golem L] [--lich L] [--scene "3:bonegolem=16"] [--plus K]
 *       [--trials T] [--at L,..] [--no-enhance]
 *
 * The chapter curve (2026-10-29, config.ts NELYCHBO_ROWS) was tuned with
 *   --policy farm --table, on --from 0, 1000 and 2000
 *
 * Every player is a fresh account on the server's own GameService, with the
 * published scenes (content/officialScenes.json): the ten starter scrolls as
 * one x10 summon, the four rarest heroes as the team, then instant runs
 * (runDungeon - the same fight, loot, XP, gold, stage gate and energy as the
 * game), a row at a time. After every run the player spends like a careful
 * player does: the next spell whenever a hero may have it and the gold is
 * there (800 at level 5, 2500 at 10), the best piece each hero can wear in
 * every slot (the highest required level, then rarity), then the Upgrade
 * building's enhancement of the worn pieces, least enhanced first, while the
 * gold and iron last (from player level 10; --no-enhance leaves it out). Out of energy, the
 * clock moves on to the next point (20 min each); the days are the clock's.
 *
 * The tutorial is applied as its grants, not walked: row 1 won with no XP
 * kept, the active team raised to level 5 (xp 0), the level-1 ring, 800 + 1000
 * gold, 30 energy (config.ts tutorial steps; service.ts raiseTeamLevel). Not
 * modelled: quests (energy, gold, scrolls only - they change the days, the
 * gold a little), later summons (a level-1 hero does not join a level-7 team),
 * fusion, the market, PvP.
 *
 * Policies: `push` attempts the newest open row every time; `farm` after a
 * loss wins the newest row it has cleared once before trying again (the
 * curve's measurements are farm's). The runs keep no results, so a wall
 * thousands of runs long fits in memory.
 *
 * --table plays every player through the whole chapter (Lord's Grave won)
 * and prints a line a row: the first try's win and where it was lost, the
 * attempts at that row until it was won (mean, p90), the team on arrival
 * (hero level, spells, pieces worn @ their level) and what the row cost from
 * arriving at it to arriving at the next (runs, energy, days - the farming
 * of the row before it included). --from N takes another sample of players.
 *
 * A row's settings, on top of the config's, where the server reads them
 * (the dungeon's `rows`, dungeonRows.ts): --lv every scene monster's level
 * (as sceneLevels), --atk / --hp / --def / --drop its atkScale, hpScale, defScale, dropLevel;
 * --levels one wave's monsters by hero ("row/wave:hero=lv"); --golem /
 * --lich / --scene the 8-3 scene's. --plus K also measures the arrival
 * team K hero levels on, farmed the way the game allows it (row 7 wins);
 * --rows prints every row's first-attempt team and its win by level.
 */
import { readFileSync } from "node:fs";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { rollGearPiece, grantGear } from "../../src/game/gear";
import { Rng } from "../../src/engine/rng";
import { regenerate } from "../../src/game/energy";
import { gearFitsClass, gearFitsLevel, type Account, type DungeonRowFight, type GameConfig, type Rarity } from "../../src/game/types";

const args = process.argv.slice(2);
const opt = (name: string, d: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1]! : d; };
const PLAYERS = Number(opt("players", "200"));
const POLICY = opt("policy", "push");
const TRIALS = Number(opt("trials", "1"));
const PLUS = opt("plus", "").split(",").filter(Boolean).map(Number);
const GOLEM = opt("golem", "");
const LICH = opt("lich", "");
const ROWS = args.includes("--rows");
const ENHANCE = !args.includes("--no-enhance");

const scenes = JSON.parse(readFileSync("content/officialScenes.json", "utf8")) as Record<string, unknown>;
const reader = { get: (k: string) => scenes[k] };

const ROW_DUNGEON = (row: number) => (row <= 2 ? "nelychbo-1" : row <= 7 ? "nelychbo-2" : "nelychbo-boss");

const C: GameConfig = structuredClone(DEFAULT_CONFIG);
{
  // A row's settings live where the server reads them: on its dungeon's row
  // (dungeonRows.ts) - Lord's Grave's too, as its row 8.
  const holderOf = (row: number): Omit<DungeonRowFight, "enemies"> => {
    const d = C.dungeons[ROW_DUNGEON(row)]!;
    return ((d.rows ??= {})[row] ??= {});
  };
  const set = (row: number, wave: number, hero: string, lv: number) => {
    const holder = holderOf(row);
    holder.sceneLevels = { ...(holder.sceneLevels ?? {}) };
    holder.sceneLevels[wave] = { ...(holder.sceneLevels[wave] ?? {}), [hero]: lv };
  };
  if (GOLEM) set(8, 3, "bonegolem", Number(GOLEM));
  if (LICH) set(8, 3, "lich", Number(LICH));
  // --scene "2:witch=15,skeleton=15;3:bonegolem=16" sets 8-3's waves;
  // --levels "3/1:gravedigger=5,zombie=5;6/3:deathknight=9" any row's (3-8)
  for (const part of opt("scene", "").split(";").filter(Boolean)) {
    const [wave, list] = part.split(":");
    for (const kv of list!.split(",")) { const [h, l] = kv.split("="); set(8, Number(wave), h!, Number(l)); }
  }
  // --hp / --atk / --def / --drop "3=0.25;4=0.5" a row's own hpScale, atkScale,
  // defScale, dropLevel; --lv "3=4;6=9" every scene monster of a row at one level
  for (const [flag, key] of [["hp", "hpScale"], ["atk", "atkScale"], ["def", "defScale"], ["drop", "dropLevel"]] as const) {
    for (const part of opt(flag, "").split(";").filter(Boolean)) {
      const [row, v] = part.split("=").map(Number);
      holderOf(row!)[key] = v!;
    }
  }
  for (const part of opt("levels", "").split(";").filter(Boolean)) {
    const [at, list] = part.split(":");
    const [row, wave] = at!.split("/").map(Number);
    for (const kv of list!.split(",")) { const [h, l] = kv.split("="); set(row!, wave!, h!, Number(l)); }
  }
  for (const part of opt("lv", "").split(";").filter(Boolean)) {
    const [row, lv] = part.split("=").map(Number);
    for (let wave = 1; wave <= 3; wave++) {
      const figs = (scenes[`nelychbo-${row}-${wave}`] as { enemies?: { id: string }[] } | undefined)?.enemies ?? [];
      for (const f of figs) set(row!, wave, f.id, lv!);
    }
  }
}
const RARITY: Rarity[] = ["common", "rare", "epic", "legendary", "mythical"];
const REGEN = C.energy.regenMs;

function world(start: number) {
  let t = start;
  const accounts = new InMemoryAccountRepository();
  const clock = { now: () => t };
  // Every request id here is new, so nothing is ever read back: a store that
  // keeps no results lets a player run thousands of times without the heap
  // filling with battle logs (a wall the curve forces ran out at 4 GB).
  const idempotency = new InMemoryIdempotencyStore<unknown>();
  idempotency.record = () => {};
  const service = new GameService({ notify: new NotificationStore(50), accounts, idempotency, clock, config: C, officialScenes: reader });
  return { accounts, service, advance: (ms: number) => (t += ms), now: () => t };
}

/** The careful player's spending after a run: spells, then the best gear per slot. */
function spend(w: ReturnType<typeof world>, id: string, n: { k: number }) {
  let a = w.accounts.get(id)!;
  for (const iid of a.activeTeam) {
    for (;;) {
      a = w.accounts.get(id)!;
      const h = a.heroes.find((x) => x.instanceId === iid)!;
      const tier = C.spellUnlock.tiers[h.unlockedSpells - 1];
      if (!tier || h.level < tier.requiredLevel || a.gold < tier.goldCost) break;
      try { w.service.unlockSpell({ accountId: id, instanceId: iid, unlockId: `u${n.k++}` }); } catch { break; }
    }
  }
  a = w.accounts.get(id)!;
  for (const iid of a.activeTeam) {
    const h = a.heroes.find((x) => x.instanceId === iid)!;
    const cls = C.heroes[h.heroId]!.class;
    for (const slot of ["weapon", "armor", "boots", "gloves", "helmet", "ring"] as const) {
      const worn = new Set(a.heroes.flatMap((x) => Object.values(x.equipped ?? {})));
      const score = (g: { requiredLevel: number; rarity: Rarity }) => g.requiredLevel * 10 + RARITY.indexOf(g.rarity);
      const mine = a.gear.find((g) => g.id === h.equipped?.[slot]);
      const best = a.gear
        .filter((g) => g.slot === slot && !worn.has(g.id) && gearFitsClass(slot, g.class, cls) && gearFitsLevel(g.requiredLevel, h.level))
        .sort((x, y) => score(y) - score(x))[0];
      if (best && (!mine || score(best) > score(mine))) {
        a = w.service.equipGear({ accountId: id, instanceId: iid, gearId: best.id });
      }
    }
  }
  if (!ENHANCE) return;
  // then the Upgrade building (player level 10): the worn pieces, the least
  // enhanced first, while the gold and iron last
  for (let tries = 0; tries < 200; tries++) {
    a = w.accounts.get(id)!;
    const worn = a.activeTeam.flatMap((iid) => Object.values(a.heroes.find((h) => h.instanceId === iid)!.equipped ?? {}));
    const piece = a.gear.filter((g) => worn.includes(g.id) && (g.level ?? 0) < C.gear.upgrade.enhance.maxLevel).sort((x, y) => (x.level ?? 0) - (y.level ?? 0))[0];
    if (!piece) return;
    try { w.service.enhanceGear({ accountId: id, gearId: piece.id, upgradeId: `e${n.k++}` }); } catch { return; }
  }
}

interface Snapshot { account: Account; attempts: number; losses: number; energy: number; days: number }

/** One run at `row`; waits for energy first. */
function play(w: ReturnType<typeof world>, id: string, row: number, n: { k: number }, spent: { e: number }) {
  const a = w.accounts.get(id)!;
  const dungeonId = ROW_DUNGEON(row);
  const cost = C.dungeons[dungeonId]!.energyCost;
  for (let i = 0; i < 400; i++) {
    const now = w.accounts.get(id)!;
    regenerate(now, w.now(), C); // what runDungeon does first
    if (now.energy >= cost) break;
    w.advance(REGEN);
  }
  const r = w.service.runDungeon({ accountId: id, dungeonId, teamHeroInstanceIds: a.activeTeam, runId: `r${n.k++}`, location: row });
  spent.e += r.energySpent;
  spend(w, id, n);
  return r.outcome;
}

/**
 * A new player through the whole chapter: snapshots[row] is the state just
 * before the first attempt at `row`, snapshots[9] the state once Lord's Grave
 * is won; tries[row] the attempts at `row` itself until it was won.
 */
function journey(p: number, upTo = 8): { snaps: Record<number, Snapshot>; tries: Record<number, number>; w: ReturnType<typeof world>; id: string; n: { k: number } } {
  const start = 1_000_000_000;
  const w = world(start);
  const id = `p${p}`;
  const n = { k: 0 };
  const acc = createAccount(id, start, C, [], id);
  acc.inventory.scrolls = 10; // the tutorial's take-scrolls (STARTER_SCROLLS)
  w.accounts.save(acc);
  w.service.summonBatch({ accountId: id, count: 10, batchId: `sum-${p}` });
  let a = w.accounts.get(id)!;
  const rank = (heroId: string) => RARITY.indexOf(C.heroes[heroId]!.rarity as Rarity);
  a.activeTeam = [...a.heroes].sort((x, y) => rank(y.heroId) - rank(x.heroId)).slice(0, 4).map((h) => h.instanceId);
  w.accounts.save(a);
  const spent = { e: 0 };
  const snaps: Record<number, Snapshot> = {};
  let attempts = 0, losses = 0;
  const snap = (row: number) => {
    snaps[row] = { account: structuredClone(w.accounts.get(id)!), attempts, losses, energy: spent.e, days: (w.now() - start) / 86_400_000 };
  };
  // the tutorial's fight, then its grants
  snap(1);
  play(w, id, 1, n, spent);
  a = w.accounts.get(id)!;
  for (const h of a.heroes) if (a.activeTeam.includes(h.instanceId) && h.level < 5) { h.level = 5; h.xp = 0; }
  const ring = rollGearPiece(new Rng(`ring:${p}`), C.gear, 1, "ring", { min: 1, max: 1 });
  grantGear(a, ring, C);
  a.gold += 800 + 1000;
  a.energy += 30;
  a.tutorialDone = true;
  a.stageClears = { ...(a.stageClears ?? {}), nightfallen: { normal: Math.max(1, a.stageClears?.nightfallen?.normal ?? 0), hard: 0 } };
  w.accounts.save(a);
  spend(w, id, n);
  let lastLost = false;
  const tries: Record<number, number> = { 1: 1 };
  for (let guard = 0; guard < 6000; guard++) {
    const cleared = w.accounts.get(id)!.stageClears?.nightfallen?.normal ?? 0;
    const next = cleared + 1;
    if (!snaps[next]) snap(next);
    if (next > upTo) break;
    const row = POLICY === "farm" && lastLost && cleared >= 2 ? cleared : next;
    attempts++;
    const out = play(w, id, row, n, spent);
    if (row === next) {
      tries[row] = (tries[row] ?? 0) + 1;
      lastLost = out !== "win";
      if (lastLost) losses++;
    } else if (out === "win") lastLost = false;
  }
  return { snaps, tries, w, id, n };
}

/** Where the fights that were not won ended, since the last report. */
let lostIn: Record<string, number> = {};
/** The unit-turns of the fights played since the last report, whole fight, every wave. */
let foughtTurns: number[] = [];
/** Each account's wins at `row` out of TRIALS fights, each on its own copy. */
function winsOf(accounts: Account[], row: number): number[] {
  return accounts.map((acc, i) => {
    let wins = 0;
    for (let t = 0; t < TRIALS; t++) {
      const w = world(2_000_000_000);
      const a = structuredClone(acc);
      a.energy = 999;
      w.accounts.save(a);
      const r = w.service.runDungeon({ accountId: a.id, dungeonId: ROW_DUNGEON(row), teamHeroInstanceIds: a.activeTeam, runId: `try-${row}-${i}-${t}`, location: row });
      foughtTurns.push(r.battle.turns);
      if (r.outcome === "win") wins++;
      else {
        const wave = r.battle.log.filter((e) => e.type === "wave-start").length + 1;
        lostIn[`${r.outcome} in wave ${wave}`] = (lostIn[`${r.outcome} in wave ${wave}`] ?? 0) + 1;
      }
    }
    return wins;
  });
}
const winRate = (accounts: Account[], row: number) => (100 * winsOf(accounts, row).reduce((s, x) => s + x, 0)) / (accounts.length * TRIALS);
const teamLevel = (a: Account) => a.activeTeam.reduce((s, iid) => s + a.heroes.find((h) => h.instanceId === iid)!.level, 0) / a.activeTeam.length;

/** The win rate at `row` by the team's mean level, and overall. */
function byLevel(accounts: Account[], row: number): string {
  const wins = winsOf(accounts, row);
  const buckets: [string, (l: number) => boolean][] = [["<=15", (l) => l <= 15], ["15-17", (l) => l > 15 && l <= 17], ["17-19", (l) => l > 17 && l < 19], ["19-20", (l) => l >= 19]];
  const parts = buckets.map(([name, f]) => {
    const idx = accounts.map((a, i) => (f(teamLevel(a)) ? i : -1)).filter((i) => i >= 0);
    return idx.length ? `lv ${name}: ${((100 * idx.reduce((s, i) => s + wins[i]!, 0)) / (idx.length * TRIALS)).toFixed(0)} % (n=${idx.length})` : `lv ${name}: - (n=0)`;
  });
  const where = Object.entries(lostIn).sort().map(([k, v]) => `${k} ${v}`).join(", ");
  lostIn = {};
  return `[${where}] win ${((100 * wins.reduce((s, x) => s + x, 0)) / (accounts.length * TRIALS)).toFixed(1)} %; ${parts.join(", ")}`;
}

/** The same accounts with every team hero at level `lv` (gear and spells as they are). */
const atLevel = (accounts: Account[], lv: number) => accounts.map((acc) => {
  const a = structuredClone(acc);
  for (const h of a.heroes) if (a.activeTeam.includes(h.instanceId)) { h.level = lv; h.xp = 0; }
  return a;
});

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]!;

function describe(accs: Account[]) {
  const lv = accs.map((a) => mean(a.activeTeam.map((iid) => a.heroes.find((h) => h.instanceId === iid)!.level)));
  const spells = accs.map((a) => mean(a.activeTeam.map((iid) => a.heroes.find((h) => h.instanceId === iid)!.unlockedSpells)));
  const worn = accs.map((a) => a.activeTeam.reduce((s, iid) => s + Object.keys(a.heroes.find((h) => h.instanceId === iid)!.equipped ?? {}).length, 0));
  const gearLv = accs.map((a) => {
    const ids = a.activeTeam.flatMap((iid) => Object.values(a.heroes.find((h) => h.instanceId === iid)!.equipped ?? {}));
    return ids.length ? mean(ids.map((g) => a.gear.find((x) => x.id === g)!.requiredLevel)) : 0;
  });
  const plus = accs.map((a) => {
    const ids = a.activeTeam.flatMap((iid) => Object.values(a.heroes.find((h) => h.instanceId === iid)!.equipped ?? {}));
    return ids.length ? mean(ids.map((g) => a.gear.find((x) => x.id === g)!.level ?? 0)) : 0;
  });
  return `hero lv mean ${mean(lv).toFixed(1)} (p10 ${pct(lv, 0.1).toFixed(1)}, median ${pct(lv, 0.5).toFixed(1)}, p90 ${pct(lv, 0.9).toFixed(1)}), spells ${mean(spells).toFixed(2)}, pieces worn ${mean(worn).toFixed(1)}/24, worn piece lv ${mean(gearLv.filter((x) => x > 0)).toFixed(1)} +${mean(plus).toFixed(1)}, player lv ${mean(accs.map((a) => a.playerLevel)).toFixed(1)}, gold ${mean(accs.map((a) => a.gold)).toFixed(0)}`;
}

const t0 = Date.now();
// --from N: another sample of players (ids pN..), to check a tuning holds
const FROM = Number(opt("from", "0"));
const players = Array.from({ length: PLAYERS }, (_, p) => journey(FROM + p));
console.log(`policy ${POLICY}, ${PLAYERS} players, scenes content/officialScenes.json, 8-3 sceneLevels ${JSON.stringify(C.dungeons["nelychbo-boss"]!.sceneLevels ?? {})}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);

if (ROWS) {
  for (let row = 1; row <= 8; row++) {
    const s = players.map((p) => p.snaps[row]).filter((x): x is Snapshot => !!x);
    const accs = s.map((x) => x.account);
    console.log(`row ${row}: n=${s.length}, ${describe(accs)}; before it: attempts ${mean(s.map((x) => x.attempts)).toFixed(1)}, losses ${mean(s.map((x) => x.losses)).toFixed(1)}, energy ${mean(s.map((x) => x.energy)).toFixed(0)}, days ${mean(s.map((x) => x.days)).toFixed(2)}; FIRST ATTEMPT ${byLevel(accs, row)}`);
  }
}

if (args.includes("--table")) {
  // one line a row: the first try's win, the attempts at the row until it was
  // won, the team on arrival, and what the row cost from arriving at it to
  // arriving at the next (runs, energy, days - farming the row before it included)
  console.log("\nrow | 1st try win | unit-turns mean (median) | lost in | tries mean (p90) | arrival: hero lv, spells, pieces @ lv | runs, energy, days to the next row");
  for (let row = 1; row <= 8; row++) {
    const ps = players.filter((p) => p.snaps[row]);
    const accs = ps.map((p) => p.snaps[row]!.account);
    foughtTurns = [];
    const win = byLevel(accs, row);
    const fought = foughtTurns;
    const t = ps.map((p) => p.tries[row] ?? 0);
    const done = ps.filter((p) => p.snaps[row + 1]);
    const d = (f: (s: Snapshot) => number) => mean(done.map((p) => f(p.snaps[row + 1]!) - f(p.snaps[row]!)));
    const lv = mean(accs.map(teamLevel));
    const sp = mean(accs.map((a) => mean(a.activeTeam.map((iid) => a.heroes.find((h) => h.instanceId === iid)!.unlockedSpells))));
    const worn = accs.map((a) => a.activeTeam.flatMap((iid) => Object.values(a.heroes.find((h) => h.instanceId === iid)!.equipped ?? {})).map((g) => a.gear.find((x) => x.id === g)!.requiredLevel));
    console.log(`TABLE ${row} | ${win.match(/win ([\d.]+) %/)![1]} % | ${mean(fought).toFixed(1)} (${pct(fought, 0.5)}) | ${win.match(/^\[(.*?)\]/)![1] || "-"} | ${mean(t).toFixed(2)} (${pct(t, 0.9)}) | ${lv.toFixed(1)}, ${sp.toFixed(2)}, ${mean(worn.map((x) => x.length)).toFixed(1)} @ ${mean(worn.flat()).toFixed(1)} | ${d((s) => s.attempts + 0).toFixed(1)}, ${d((s) => s.energy).toFixed(0)}, ${d((s) => s.days).toFixed(2)}${done.length < ps.length ? ` (${ps.length - done.length} stuck)` : ""}`);
  }
  const fin = players.filter((p) => p.snaps[9]).map((p) => p.snaps[9]!);
  console.log(`chapter done: ${fin.length}/${players.length}, runs ${mean(fin.map((s) => s.attempts)).toFixed(0)}, energy ${mean(fin.map((s) => s.energy)).toFixed(0)}, days ${mean(fin.map((s) => s.days)).toFixed(2)}, hero lv ${mean(fin.map((s) => teamLevel(s.account))).toFixed(1)}`);
  if (!ROWS && !args.includes("--boss")) process.exit(0);
}

const reached = players.filter((p) => p.snaps[8]);
if (reached.length < players.length) console.log(`${players.length - reached.length} player(s) never reached row 8 within the guard`);
const arrive = reached.map((p) => p.snaps[8]!.account);
console.log(`\nrow 8, first attempt: ${describe(arrive)}`);
console.log(`  ${byLevel(arrive, 8)}  (${arrive.length} players x ${TRIALS})`);
for (const lv of opt("at", "").split(",").filter(Boolean).map(Number)) {
  console.log(`  the same teams at level ${lv}: win ${winRate(atLevel(arrive, lv), 8).toFixed(1)} %`);
}
for (const k of PLUS) {
  // the same players, farming row 7 until the team is k levels on
  const farmed = reached.map(({ w, id, n, snaps }) => {
    const base = mean(snaps[8]!.account.activeTeam.map((iid) => snaps[8]!.account.heroes.find((h) => h.instanceId === iid)!.level));
    const w2 = world(w.now());
    w2.accounts.save(structuredClone(snaps[8]!.account));
    for (let i = 0; i < 500; i++) {
      const a = w2.accounts.get(id)!;
      const lv = mean(a.activeTeam.map((iid) => a.heroes.find((h) => h.instanceId === iid)!.level));
      if (lv >= base + k) break;
      play(w2, id, 7, n, { e: 0 });
    }
    return w2.accounts.get(id)!;
  });
  console.log(`row 8, first attempt +${k} levels (farmed on row 7): ${describe(farmed)}`);
  console.log(`  win ${winRate(farmed, 8).toFixed(1)} %`);
}
