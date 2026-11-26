/**
 * timing.cjs - read the runs record.cjs wrote with --timing and say how the
 * battle is timed (2026-10-12):
 *
 *   node tools/battle_positions/timing.cjs DIR [DIR...]
 *
 *  - every shot (an arrow, a cannonball, a spell's flight): when it left,
 *    when it landed on each target, and when that target's number, hit take
 *    and death take came - a negative "after landing" is a reaction BEFORE
 *    the shot arrived;
 *  - every turn: how long the stage stood still (no take playing, nobody
 *    moving) before the turn's own take started, for a hero's turn and a
 *    monster's;
 *  - the end: from the last death take to the victory screen.
 *
 * The figures' rows say what is playing on every frame: a take is "still" when
 * its animation is an idle (or the figure is dead and done) and nobody moves.
 */
const fs = require("node:fs");
const path = require("node:path");

const isIdle = (anim) => !anim || /idle/.test(anim);

function analyse(run) {
  const ev = (run.hp && run.hp.rows) || [];
  const col = Object.fromEntries(run.columns.map((c, i) => [c, i]));
  const shots = [];
  for (const r of ev) {
    if (r[1] !== "shot") continue;
    shots.push({ t: r[0], caster: r[2], targets: String(r[3]).split(",").filter(Boolean) });
  }
  // what reached each target after each shot (before the caster's next shot)
  const report = [];
  shots.forEach((s, i) => {
    const until = shots.slice(i + 1).find((n) => n.caster === s.caster)?.t ?? Infinity;
    const within = (r) => r[0] >= s.t - 5 && r[0] < until;
    for (const tid of s.targets) {
      const land = ev.find((r) => r[1] === "land" && r[2] === tid && r[3] === s.caster && within(r));
      // the number may come BEFORE the shot leaves on a broken build - look from the caster's take on
      const first = (kind) => ev.find((r) => r[1] === kind && r[2] === tid && r[0] >= s.t - 1500 && r[0] < until);
      const num = first("floater"), hit = first("hitanim"), death = first("deathanim");
      report.push({
        t: s.t, caster: s.caster, target: tid, flight: land ? land[0] - s.t : null,
        number: num && land ? num[0] - land[0] : null,
        hitTake: hit && land ? hit[0] - land[0] : null,
        deathTake: death && land ? death[0] - land[0] : null,
      });
    }
  });
  // the still stretch before every take that is a turn's (not a hit, not an idle)
  const byT = new Map();
  for (const r of run.rows) {
    const t = r[col.t];
    if (!byT.has(t)) byT.set(t, []);
    byT.get(t).push(r);
  }
  const frames = [...byT.keys()].sort((a, b) => a - b);
  const busy = new Map();
  for (const t of frames) {
    const rows = byT.get(t);
    busy.set(t, rows.some((r) => r[col.moving] === 1 || (!isIdle(r[col.anim]) && !(r[col.dead] === 1 && r[col.deathOutcome]))));
  }
  const takes = ev.filter((r) => r[1] === "take" && !isIdle(r[3]));
  const turns = [];
  for (const tk of takes) {
    let lastBusy = null;
    for (const t of frames) {
      if (t >= tk[0]) break;
      if (busy.get(t)) lastBusy = t;
    }
    if (lastBusy === null) continue;
    turns.push({ t: tk[0], id: tk[2], anim: tk[3], side: /^e|enemy|^m/i.test(String(tk[2])) ? "enemy" : "ally", stillMs: tk[0] - lastBusy });
  }
  const deaths = ev.filter((r) => r[1] === "deathanim");
  const result = ev.find((r) => r[1] === "result");
  const kb = ev.find((r) => r[1] === "killingblow");
  const end = result && deaths.length ? { lastDeath: deaths[deaths.length - 1][0], killingBlow: kb ? kb[0] : null, result: result[0] } : null;
  return { shots: report, turns, end };
}

function summarise(name, a) {
  const lines = [`== ${name}`];
  const early = a.shots.filter((s) => [s.number, s.hitTake, s.deathTake].some((v) => v !== null && v < -20));
  lines.push(`shots: ${a.shots.length} target-landings, ${a.shots.filter((s) => s.flight !== null).length} with a landing drawn; `
    + `${early.length} with a number/hit/death more than 20 ms BEFORE the landing`);
  for (const s of a.shots.slice(0, 400)) {
    lines.push(`  t=${s.t} ${s.caster} -> ${s.target}: flight ${s.flight ?? "-"} ms; after landing: number ${s.number ?? "-"}, hit take ${s.hitTake ?? "-"}, death take ${s.deathTake ?? "-"}`);
  }
  for (const side of ["ally", "enemy"]) {
    const ts = a.turns.filter((t) => t.side === side).map((t) => t.stillMs).sort((x, y) => x - y);
    if (!ts.length) continue;
    const q = (f) => ts[Math.min(ts.length - 1, Math.floor(f * ts.length))];
    lines.push(`still before a turn, ${side}: n=${ts.length} median ${q(0.5)} ms, p90 ${q(0.9)} ms, max ${ts[ts.length - 1]} ms`);
  }
  for (const t of a.turns) lines.push(`  turn t=${t.t} ${t.side} ${t.id} ${t.anim}: still ${t.stillMs} ms`);
  if (a.end) lines.push(`end: last death take t=${a.end.lastDeath}, killing blow t=${a.end.killingBlow}, victory screen t=${a.end.result} `
    + `(${a.end.result - a.end.lastDeath} ms after the last death take)`);
  return lines.join("\n");
}

if (require.main === module) {
  const dirs = process.argv.slice(2);
  for (const d of dirs) {
    for (const f of fs.readdirSync(d).filter((x) => x.endsWith(".json"))) {
      const run = JSON.parse(fs.readFileSync(path.join(d, f), "utf8"));
      if (!run.hp) continue;
      console.log(summarise(path.join(d, f), analyse(run)));
    }
  }
}

module.exports = { analyse, summarise };
