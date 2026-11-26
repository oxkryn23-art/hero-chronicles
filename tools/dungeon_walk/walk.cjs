/**
 * walk.cjs - play EVERY location of every region, wave by wave, the way a
 * player does, and check what each wave shows against what it should field.
 * Written on 2026-10-17 for "after wave 2 of the last location the map did not
 * change, the lich came on the same map, raised and monsters appeared that
 * were never in that fight".
 *
 *   node tools/dungeon_walk/walk.cjs --out DIR --scenes officialScenes.json
 *   node tools/dungeon_walk/walk.cjs --out DIR --scenes S.json --only nightfallen:8 --modes manual
 *   node tools/dungeon_walk/walk.cjs --out DIR --scenes S.json --only hard:verdanthia:8,hard:hellvorge
 *
 * A row `--only` leaves out is not walked but still cleared, with the dev
 * instakill, so the rows and regions after it open as they would.
 *
 * Each location is played twice: `manual` - skill first (its key, 1-3), then
 * the target (a real click on the fighter's hit area), turning through every
 * skill of every hero, area spells, heals and buffs on allies included - and
 * `auto` (AUTO on, the server's policy). Rows are played in order, normal then
 * hard, so every win must open the next row (`stageClears`); a region opens
 * when its gate says so (the first chapter, Nelychbo's row 8).
 *
 * Per wave it records and checks:
 *   - the map: the scene's `bg` while that wave is on screen, and a change
 *     between waves whenever their scenes' maps differ;
 *   - the roster: the server's wave (its `wave-start` units) against the scene
 *     or config (tools/dungeon_walk/expected.ts - NOT the server's resolver);
 *     every enemy drawn belongs to the wave on screen (a unit raised from
 *     another wave is reported as one);
 *   - placement: a scene's wave stands on its authored slots (`.official`),
 *     no two enemies on one spot;
 *   - the boss: the boss layout on the last wave only, the boss bar only on a
 *     chapter boss's last wave and gone with the result;
 *   - the end: the fight finishes (no stall), is won, pays rewards, and the
 *     next row opens; console errors, failed requests and server errors.
 * Writes `<island>-<row>-<difficulty>-<mode>.json` per fight and summary.md.
 *
 * `--scenes FILE` publishes those official scenes to the stack first (the
 * developer's own: GET /api/official-scenes on his server, saved to a file -
 * read, never written back). Without them only config fights are walked.
 *
 * `--prod` plays against a server set up like the public one: the account and
 * its team are made on DEV_TOOLS, then the API stops, the scenes go into its
 * data through scripts/scenes/import-scenes.ts (no
 * publish route), every row of the walked difficulties is opened in the
 * account's data (no dev instakill there to clear a lost row), and the API
 * starts again WITHOUT DEV_TOOLS - checked: /api/dev/login answers 404. The
 * client stays the dev build: the walk drives it through `window.__app` and
 * `window.__battle`, which the client sets up only when the account view says
 * `devTools`, so the walker's Chrome rewrites that one flag in ITS copy of
 * GET /api/account (CDP Fetch). Nothing reaches the server; on the battle
 * screen the flag only adds the dev buttons and lifts the HUD.
 *
 * Its own throwaway stack (tools/tutorial_walk's startStack: temp data dir,
 * free ports, DEV_TOOLS) and its own Chrome; never touches :5173 or :8787.
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack } = require("../tutorial_walk/walk.cjs");

const REPO = path.resolve(__dirname, "..", "..");
const ISLAND_ORDER = ["nightfallen", "windhaven", "verdanthia", "hellvorge"];
const LAST_ROW = 8;

function parseArgs(argv) {
  const o = { out: null, scenes: null, only: null, modes: ["manual", "auto"], diffs: ["normal", "hard"],
    team: ["mesna", "mohan", "feekin", "lena"], battleTimeout: 420, speed: 3, headful: false, prod: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === "--out") o.out = next();
    else if (a === "--scenes") o.scenes = next();
    else if (a === "--only") o.only = next().split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--modes") o.modes = next().split(",");
    else if (a === "--diffs") o.diffs = next().split(",");
    else if (a === "--team") o.team = next().split(",").map((s) => s.trim());
    else if (a === "--battle-timeout") o.battleTimeout = Number(next());
    else if (a === "--speed") o.speed = Number(next());
    else if (a === "--headful") o.headful = true;
    else if (a === "--prod") o.prod = true;
    else throw new Error(`unknown option ${a}`);
  }
  if (!o.out) throw new Error("--out DIR is required");
  return o;
}

/** `--only nightfallen:8,windhaven,hard:hellvorge` - is this location (on this difficulty) wanted? */
function wanted(only, island, row, difficulty = "normal") {
  if (!only) return true;
  return only.some((f) => {
    const parts = f.split(":");
    const d = parts[0] === "normal" || parts[0] === "hard" ? parts.shift() : null;
    const [i, r] = parts;
    return (!d || d === difficulty) && i === island && (!r || Number(r) === row);
  });
}

/** Page side: one row per change of the wave on screen, its map or its enemies. */
const RECORDER = `(() => {
  window.__dw = { rows: [], last: "", errors: [] };
  const tick = () => {
    const a = window.__app, bt = window.__battle;
    if (a && a.phase() === "battle" && bt) {
      const img = document.querySelector(".dungeonbg");
      const bg = img ? decodeURIComponent(img.getAttribute("src") || "") : "";
      const en = [...document.querySelectorAll(".fighter.enemy")].map((el) => {
        const r = el.getBoundingClientRect();
        return [el.dataset.unitId, el.classList.contains("dead") ? 1 : 0, el.classList.contains("boss") ? 1 : 0,
          el.classList.contains("bossbarred") ? 1 : 0, el.classList.contains("official") ? 1 : 0,
          Math.round(r.left + r.width / 2), Math.round(r.bottom)];
      });
      // the PC battle HUD on screen (pc), and the result over the fight (res): the HUD
      // stays until the result comes (2026-10-23: it went for the rest of the fight)
      const hud = document.documentElement.classList.contains("pc") ? (document.querySelector(".pcb") ? 1 : 0) : -1;
      const res = document.querySelector(".chestreward, .resultlay") ? 1 : 0;
      const bar = document.querySelector(".bossbar") ? 1 : 0;
      const key = JSON.stringify([bt.visibleWave(), bg, en.map((e) => e.slice(0, 5)), hud, res, bar]);
      if (key !== window.__dw.last) {
        window.__dw.last = key;
        window.__dw.rows.push({ t: Math.round(performance.now()), wave: bt.visibleWave(), bg, en, hud, res, bar });
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // the latest whole log: an awaiting response carries all of it, a finished one all or only the end
  let last = null, base = [];
  window.__dwLog = [];
  clearInterval(window.__dwLogTimer);
  window.__dwLogTimer = setInterval(() => {
    const b = window.__app && window.__app.battle(); if (!b || b === last) return; last = b;
    if (b.status === "awaiting") { base = [...b.log]; window.__dwLog = base; }
    else if (b.status === "finished") { const l = b.result.log;
      window.__dwLog = l[0] && l[0].type === "battle-start" ? [...l] : [...base, ...l]; }
  }, 20);
})()`;

/** Page side: what the walker needs to take a turn. */
const TURN_STATE = `(() => {
  const a = window.__app, b = a && a.battle(), bt = window.__battle;
  if (!b) return null;
  if (b.status !== "awaiting") return { status: b.status };
  return { status: b.status, busy: a.busy(), playing: bt ? bt.sequencePlaying() : true, auto: a.autoOn(),
    actorId: b.actorId, actorSide: b.actorSide,
    skills: (b.actorSkills || b.availableSkills).map((s) => ({ id: s.id, cd: s.cooldown, t: s.targetType, rem: s.remaining ?? 0 })),
    allies: b.allies.map((u) => ({ id: u.id, hp: u.hp, max: u.maxHp, alive: u.alive })),
    enemies: b.enemies.map((u) => ({ id: u.id, hp: u.hp, max: u.maxHp, alive: u.alive })) };
})()`;

async function api(chrome, method, url, body) {
  return chrome.eval(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { "content-type": "application/json",
    "x-session": localStorage.getItem("hc_session") || "" }, body: ${body ? JSON.stringify(JSON.stringify(body)) : "undefined"} })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))`);
}

async function key(chrome, k) {
  const code = /^\d$/.test(k) ? `Digit${k}` : k;
  const vk = /^\d$/.test(k) ? 48 + Number(k) : 0;
  await chrome.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, text: k, windowsVirtualKeyCode: vk });
  await chrome.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
}

/** A point on `id`'s hit area that IS its hit area (its silhouette is clipped), else its fighter box's. */
async function pointOn(chrome, id) {
  return chrome.eval(`(() => {
    const sel = [".hit[data-hit-id=" + JSON.stringify(${JSON.stringify(id)}) + "]", ".fighter[data-unit-id=" + JSON.stringify(${JSON.stringify(id)}) + "]"];
    for (const s of sel) {
      const el = document.querySelector(s); if (!el) continue;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) for (const fx of [0.5, 0.4, 0.6, 0.3, 0.7]) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy;
        const at = document.elementFromPoint(x, y);
        if (at === el || el.contains(at)) return { x, y, via: s.startsWith(".hit") ? "hit" : "fighter" };
      }
    }
    return null;
  })()`);
}

async function click(chrome, x, y) {
  await chrome.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await chrome.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await chrome.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}

/**
 * One manual turn: the castable skill this hero has used least (so every
 * skill comes round), its key, then a click on a target its type allows -
 * the weakest enemy, the most hurt ally, the caster for a self buff.
 */
async function manualTurn(chrome, st, used, problems) {
  // the panel's order: by cooldown, the basic attack first (Battle.svelte skillCircles)
  const panel = [...st.skills].sort((x, y) => x.cd - y.cd);
  const count = (s) => used.get(`${st.actorId}:${s.id}`) ?? 0;
  const castable = panel.map((s, i) => ({ ...s, key: String(i + 1) })).filter((s) => s.rem === 0);
  if (!castable.length) { problems.push(`turn ${st.actorId}: no castable skill offered`); return false; }
  const pick = [...castable].sort((x, y) => count(x) - count(y) || y.cd - x.cd)[0];
  const living = (us) => us.filter((u) => u.alive);
  let target;
  if (pick.t === "self") target = st.actorId;
  else if (pick.t === "ally-single" || pick.t === "all-allies") target = [...living(st.allies)].sort((x, y) => x.hp / x.max - y.hp / y.max)[0]?.id;
  else target = [...living(st.enemies)].sort((x, y) => x.hp - y.hp)[0]?.id;
  if (!target) { problems.push(`turn ${st.actorId}: no target for ${pick.id}`); return false; }
  await chrome.eval(`window.__dwPrev = window.__app.battle()`);
  await key(chrome, pick.key);
  await sleep(120);
  const pt = await pointOn(chrome, target);
  if (!pt) { problems.push(`turn ${st.actorId}: ${target} has no pressable point for ${pick.id}`); }
  else await click(chrome, pt.x, pt.y);
  const went = await chrome.waitFor(`window.__app.battle() !== window.__dwPrev || window.__app.busy()`, 4000, 50);
  if (!went) {
    // the cast did not go out by the click: Tab + Space is the HUD's other way, then report it
    problems.push(`turn ${st.actorId}: ${pick.id} on ${target} (${pt ? pt.via : "no point"}) did not cast by the click`);
    for (let i = 0; i < 8 && !(await chrome.eval(`window.__app.battle() !== window.__dwPrev || window.__app.busy()`)); i++) {
      await key(chrome, "Tab"); await key(chrome, " "); await sleep(200);
    }
    if (!(await chrome.eval(`window.__app.battle() !== window.__dwPrev || window.__app.busy()`))) return false;
  }
  used.set(`${st.actorId}:${pick.id}`, count(pick) + 1);
  return true;
}

/** Everything wrong with one fight, from its recording and log, against what it should field. */
function checkFight(exp, rec, log, end) {
  const problems = [];
  const starts = [{ wave: 1, units: (log.find((e) => e.type === "battle-start")?.units ?? []).filter((u) => u.side === "enemy") }];
  for (const e of log) if (e.type === "wave-start") starts.push({ wave: e.wave, units: e.units.filter((u) => u.side === "enemy") });
  const waveOf = new Map();
  for (const s of starts) for (const u of s.units) waveOf.set(u.id, s.wave);
  const nameOf = new Map(starts.flatMap((s) => s.units.map((u) => [u.id, u.name])));
  // raised: unit -> the wave it was raised into
  const raisedInto = new Map();
  { let w = 1; for (const e of log) { if (e.type === "wave-start") w = e.wave; else if (e.type === "unit-revived") raisedInto.set(e.unitId, w); } }
  const waves = [];
  for (let i = 0; i < Math.max(exp.waves.length, starts.length); i++) {
    const want = exp.waves[i], got = starts[i];
    const w = { wave: i + 1, expected: want ? want.names : null, server: got ? got.units.map((u) => u.name) : null,
      bgExpected: want ? want.bg : null, bgSeen: [], drawnExtra: [], problems: [] };
    if (!got) w.problems.push("never started");
    else if (!want) w.problems.push(`a wave nobody authored: ${w.server.join(", ")}`);
    else if (JSON.stringify(w.server) !== JSON.stringify(want.names)) w.problems.push(`roster ${w.server.join("+")} != ${want.source} ${want.names.join("+")}`);
    const rows = rec.filter((r) => r.wave === i + 1);
    w.bgSeen = [...new Set(rows.map((r) => r.bg))];
    if (got && !rows.length) w.problems.push("never on screen");
    if (want && want.bg && rows.length) {
      const wrong = w.bgSeen.filter((b) => !b.endsWith(decodeURIComponent(want.bg)));
      if (wrong.length) w.problems.push(`map ${wrong.map((b) => path.basename(b)).join(", ")} instead of ${path.basename(decodeURIComponent(want.bg))}`);
    }
    // every enemy drawn while this wave is on screen belongs to it, or was raised into it
    const drawn = new Set(rows.flatMap((r) => r.en.map((e) => e[0])));
    for (const id of drawn) {
      if (waveOf.get(id) === i + 1) continue;
      const into = raisedInto.get(id);
      w.drawnExtra.push(`${nameOf.get(id) ?? id} (${id}, wave ${waveOf.get(id) ?? "?"}${into ? `, raised into ${into}` : ""})`);
    }
    if (w.drawnExtra.length) w.problems.push(`drawn from another wave: ${w.drawnExtra.join("; ")}`);
    // the boss layout on the last wave only, the boss bar on a chapter boss's last wave only
    const last = i + 1 === starts.length;
    const bossRows = rows.filter((r) => r.en.some((e) => e[2]));
    if (!last && bossRows.length) w.problems.push("boss layout before the last wave");
    const barRows = rows.filter((r) => r.en.some((e) => e[3]));
    if (barRows.length && !(last && exp.chapterBoss)) w.problems.push("boss bar on a wave that is not a chapter boss's last");
    if (last && exp.chapterBoss && rows.length && !barRows.length) w.problems.push("no boss bar on the chapter boss");
    if (rows.some((r) => r.bar && r.res)) w.problems.push("the boss bar over the result");
    if (rows.some((r) => r.hud === 0 && !r.res)) w.problems.push("the PC battle HUD gone before the result");
    // placement: the wave's first frame on its authored slots (the map's box lands a frame or so after
    // the figures: before it they stand on the default formation), before anyone has died
    const ownOf = (r) => r.en.filter((e) => waveOf.get(e[0]) === i + 1);
    const first = rows.find((r) => ownOf(r).length && ownOf(r).every((e) => e[4] && !e[1])) ?? rows.find((r) => r.en.length);
    if (first) {
      const own = ownOf(first);
      if (want && want.source === "scene" && own.some((e) => !e[4])) w.problems.push("a scene wave never on its authored slots (.official missing)");
      for (let a = 0; a < own.length; a++) for (let b = a + 1; b < own.length; b++) {
        if (Math.abs(own[a][5] - own[b][5]) < 8 && Math.abs(own[a][6] - own[b][6]) < 8) w.problems.push(`${own[a][0]} and ${own[b][0]} stand on one spot`);
      }
    }
    waves.push(w);
  }
  // the map changes between two waves whose scenes' maps differ
  for (let i = 1; i < waves.length; i++) {
    const a = exp.waves[i - 1]?.bg, b = exp.waves[i]?.bg;
    const seenA = waves[i - 1].bgSeen.at(-1), seenB = waves[i].bgSeen[0];
    if (a && b && a !== b && seenA && seenB && seenA === seenB) waves[i].problems.push("the map did not change from the wave before");
    if (!b && seenA && seenB && seenA === seenB) waves[i].notes = "no scene: the same map as the wave before";
  }
  // a raising is a problem only across waves: a unit of the wave on screen may be raised
  // (a revive raises only the fallen of the CURRENT wave), a hero belongs to no wave
  const heroes = new Set((log.find((e) => e.type === "battle-start")?.units ?? []).filter((u) => u.side === "ally").map((u) => u.id));
  { let w = 1; for (const e of log) {
    if (e.type === "wave-start") w = e.wave;
    else if (e.type === "unit-revived" && !heroes.has(e.unitId) && waveOf.get(e.unitId) !== w) problems.push(`raised ${nameOf.get(e.unitId) ?? e.unitId} (wave ${waveOf.get(e.unitId)}) into wave ${w}`);
  } }
  if (end.timedOut) problems.push(`did not finish playing in ${end.timeoutS} s`);
  if (end.outcome !== "win") problems.push(`outcome ${end.outcome}`);
  if (end.outcome === "win" && !end.rewards) problems.push("won with no rewards");
  return { waves, problems };
}

async function playOne(chrome, base, exp, difficulty, mode, o, sink) {
  const t0 = Date.now();
  sink.length = 0;
  await chrome.goto(base + "/", 300);
  if (!(await chrome.waitFor(`window.__app && window.__app.phase() === "home"`, 90000))) {
    const seen = await chrome.eval(`({ phase: window.__app ? window.__app.phase() : null, text: (document.body.innerText || "").slice(0, 300) })`);
    throw new Error(`the app never reached home (phase ${seen?.phase}: ${JSON.stringify(seen?.text)})`);
  }
  const before = (await api(chrome, "GET", "/api/account")).body;
  const clearsBefore = before.stageClears?.[exp.island] ?? { normal: 0, hard: 0 };
  // through Adventure, as a player comes: opening it is what loads the published scenes (App's warmOfficialScenes)
  await chrome.eval(`window.__app.nav("dungeons")`);
  if (o.scenes && !(await chrome.waitFor(`Object.keys(JSON.parse(localStorage.getItem("hc_official_scenes_v1") || "{}")).length > 0`, 30000))) {
    throw new Error("Adventure never loaded the official scenes");
  }
  await chrome.eval(RECORDER);
  await chrome.eval(`window.__app.startBattle(${JSON.stringify(exp.dungeonId)}, ${JSON.stringify({ region: exp.sceneRegion, location: exp.row })}, ${JSON.stringify(difficulty)}, ${JSON.stringify(exp.island)})`);
  if (!(await chrome.waitFor(`window.__app.phase() === "battle" && window.__app.battle()`, 120000))) {
    const err = await chrome.eval(`document.querySelector(".err, .error")?.textContent ?? null`);
    return { started: false, startError: err, problems: [`never started${err ? `: ${err}` : ""}`], waves: [] };
  }
  const turnProblems = [], used = new Map();
  if (mode === "auto") { await sleep(800); await chrome.eval(`window.__app.autoOn() || window.__app.toggleAuto()`); }
  const end = { timedOut: true, timeoutS: o.battleTimeout };
  const deadline = Date.now() + o.battleTimeout * 1000;
  let idleSince = null;
  while (Date.now() < deadline) {
    const st = await chrome.eval(TURN_STATE);
    if (!st) { await sleep(200); continue; }
    if (await chrome.eval(`window.__app.phase() !== "battle"`)) { end.timedOut = false; break; }
    if (st.status === "awaiting") {
      idleSince = null;
      if (mode === "manual" && !st.busy && !st.playing && st.actorSide === "ally" && !st.auto) {
        const ok = await manualTurn(chrome, st, used, turnProblems);
        if (!ok) { await chrome.eval(`window.__app.autoOn() || window.__app.toggleAuto()`); await sleep(400); await chrome.eval(`window.__app.autoOn() && window.__app.toggleAuto()`); }
        continue;
      }
      if (mode === "auto" && !st.auto && !st.busy) await chrome.eval(`window.__app.autoOn() || window.__app.toggleAuto()`);
    } else {
      const playing = await chrome.eval(`!!(window.__battle && window.__battle.sequencePlaying())`);
      if (playing) idleSince = null;
      else if (idleSince === null) idleSince = Date.now();
      else if (Date.now() - idleSince > 3000) { end.timedOut = false; break; }
    }
    await sleep(150);
  }
  await sleep(2500);
  const fin = await chrome.eval(`(() => { const b = window.__app.battle(); if (!b || b.status !== "finished") return null;
    return { outcome: b.result.outcome, rewards: b.rewards ? { gold: b.rewards.gold ?? b.rewards.rewards?.gold ?? null, any: true } : null }; })()`);
  end.outcome = fin ? fin.outcome : "unfinished";
  end.rewards = fin ? fin.rewards : null;
  const rec = await chrome.eval(`window.__dw.rows`);
  const log = await chrome.eval(`(clearInterval(window.__dwLogTimer), JSON.parse(JSON.stringify(window.__dwLog)))`);
  const shot = path.join(o.out, `${exp.island}-${exp.row}-${difficulty}-${mode}-end.png`);
  try { await chrome.screenshot(shot); } catch { /* no page */ }
  const after = (await api(chrome, "GET", "/api/account")).body;
  const clearsAfter = after.stageClears?.[exp.island] ?? { normal: 0, hard: 0 };
  const verdict = checkFight(exp, rec, log, end);
  if (end.outcome === "win" && clearsAfter[difficulty] < exp.row) verdict.problems.push(`won, but ${difficulty} clears stay at ${clearsAfter[difficulty]}`);
  for (const p of turnProblems) verdict.problems.push(p);
  const consoleErrors = sink.filter((s) => s.kind !== "server");
  const serverErrors = sink.filter((s) => s.kind === "server");
  for (const c of consoleErrors) verdict.problems.push(`${c.kind}: ${c.text.slice(0, 200)}`);
  for (const c of serverErrors) verdict.problems.push(`server: ${c.text.slice(0, 200)}`);
  return { started: true, island: exp.island, row: exp.row, dungeonId: exp.dungeonId, difficulty, mode, seconds: Math.round((Date.now() - t0) / 1000),
    clearsBefore, clearsAfter, end, turns: [...used.values()].reduce((a, b) => a + b, 0), skillsUsed: Object.fromEntries(used),
    ...verdict, rec, log };
}

/** `--recheck DIR SCENES`: judge saved fights again with the checks as they are now, no replay. */
function recheck(dir, scenes) {
  const expected = JSON.parse(execFileSync(process.platform === "win32" ? "npx.cmd" : "npx",
    ["tsx", path.join("tools", "dungeon_walk", "expected.ts"), path.resolve(scenes)],
    { cwd: REPO, encoding: "utf8", shell: process.platform === "win32", maxBuffer: 64 * 1024 * 1024 }));
  for (const f of fs.readdirSync(dir).filter((x) => /-(manual|auto)\.json$/.test(x)).sort()) {
    const r = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    if (!r.started) { console.log(`${f}: not started`); continue; }
    const exp = expected.find((e) => e.island === r.island && e.row === r.row);
    const v = checkFight(exp, r.rec, r.log, r.end);
    const kept = r.problems.filter((p) => /^(console|exception|http|server|turn |won, )/.test(p));
    const all = [...v.problems, ...kept, ...v.waves.flatMap((w) => w.problems.map((p) => `w${w.wave}: ${p}`))];
    console.log(`${f}: ${r.end.outcome}, ${all.length ? all.length + " problem(s)" : "clean"}`);
    for (const p of all) console.log(`    ${p}`);
  }
}

/**
 * A row both runs lost, cleared anyway so the rows and regions after it can be
 * walked: the server's own fight, every wave wiped with the dev instakill (a
 * DEV_TOOLS route, its turn recorded like any action), settled as a win - the
 * same `stageClears` a real win writes. Reported as such, never as a win.
 */
async function clearByInstakill(chrome, exp, difficulty) {
  const start = await api(chrome, "POST", "/api/battles", { dungeonId: exp.dungeonId, location: exp.row, difficulty });
  if (start.status !== 200) return `could not start: ${JSON.stringify(start.body)}`;
  const id = start.body.battleId;
  let st = start.body.state;
  for (let i = 0; i < 40 && st.status === "awaiting"; i++) {
    const r = await api(chrome, "POST", `/api/battles/${id}/instakill`);
    if (r.status !== 200) return `instakill refused: ${JSON.stringify(r.body)}`;
    st = r.body.state ?? r.body;
  }
  return st.status === "finished" ? `cleared by dev instakill: ${st.result.outcome}` : "instakill never finished it";
}

/**
 * `--prod`: a paused GET /api/account response, given back with `devTools`
 * true in the BROWSER's copy only (the client's hooks need it, see the header);
 * every other paused response goes on untouched.
 */
async function devToolsInView(chrome, p) {
  const plain = new URL(p.request.url).pathname === "/api/account" && p.request.method === "GET" && p.responseStatusCode === 200;
  const { body, base64Encoded } = await chrome.send("Fetch.getResponseBody", { requestId: p.requestId });
  let out = base64Encoded ? Buffer.from(body, "base64").toString("utf8") : body;
  if (plain) { const view = JSON.parse(out); view.devTools = true; out = JSON.stringify(view); }
  await chrome.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: p.responseStatusCode,
    responseHeaders: (p.responseHeaders ?? []).filter((h) => !/^content-(length|encoding)$/i.test(h.name)),
    body: Buffer.from(out, "utf8").toString("base64") });
}

/**
 * `--prod`, while the API is down: the scenes into its data through
 * scripts/scenes/import-scenes.ts, and every row of the walked difficulties open on the
 * walker's account (`stageClears`), which a production server cannot clear.
 */
function prodData(dataDir, accountId, o) {
  if (o.scenes) {
    const out = execFileSync(process.platform === "win32" ? "node.exe" : "node",
      ["--import", "tsx", path.join("scripts", "deploy", "import-scenes.ts"), path.resolve(o.scenes), dataDir],
      { cwd: REPO, encoding: "utf8" });
    console.log(`--prod: ${out.trim()}`);
  }
  const file = path.join(dataDir, "state-stores", "accounts.json");
  const doc = JSON.parse(fs.readFileSync(file, "utf8"));
  const rows = Array.isArray(doc) ? doc : doc.accounts ?? Object.values(doc);
  const acc = rows.find((a) => a && a.id === accountId);
  if (!acc) throw new Error(`--prod: no account ${accountId} in ${file}`);
  // the dev account's top-up runs only on DEV_TOOLS (index.ts /api/account): enough energy for the walk
  acc.energy = Math.max(acc.energy ?? 0, 999);
  acc.stageClears = acc.stageClears ?? {};
  for (const island of ISLAND_ORDER) {
    const c = acc.stageClears[island] ?? { normal: 0, hard: 0 };
    for (const d of o.diffs) c[d] = Math.max(c[d] ?? 0, LAST_ROW - 1);
    if (o.diffs.includes("hard")) c.normal = LAST_ROW;
    acc.stageClears[island] = c;
  }
  fs.writeFileSync(file, JSON.stringify(doc));
}

async function main() {
  if (process.argv[2] === "--recheck") { recheck(process.argv[3], process.argv[4]); return; }
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`walk.cjs: ${e.message}`); process.exit(2); }
  fs.mkdirSync(o.out, { recursive: true });
  const expected = JSON.parse(execFileSync(process.platform === "win32" ? "npx.cmd" : "npx",
    ["tsx", path.join("tools", "dungeon_walk", "expected.ts"), ...(o.scenes ? [path.resolve(o.scenes)] : [])],
    { cwd: REPO, encoding: "utf8", shell: process.platform === "win32", maxBuffer: 64 * 1024 * 1024 }));
  // server errors: the stack prints the API's error lines as "the API: ..." (serverNews)
  const sink = [];
  const log0 = console.log;
  console.log = (...args) => { const s = args.join(" "); if (/^the API: /.test(s) && /error|fail/i.test(s)) sink.push({ kind: "server", text: s }); log0(...args); };
  log0("starting a throwaway stack");
  const stack = await startStack({ apiPort: null, vitePort: null });
  const base = `http://127.0.0.1:${stack.vitePort}`;
  log0(`stack up: API :${stack.apiPort}, Vite :${stack.vitePort}`);
  let chrome = null;
  const results = [];
  try {
    chrome = await launch({ port: 0, width: 1920, height: 1080, headless: !o.headful });
    await chrome.send("Network.enable");
    // console errors, uncaught exceptions and failed requests, filed under the fight that was running
    const seen = new Set();
    const watch = setInterval(() => {
      for (const ev of chrome.events) {
        if (seen.has(ev)) continue; seen.add(ev);
        if (ev.method === "Runtime.consoleAPICalled" && ev.params.type === "error") sink.push({ kind: "console", text: ev.params.args.map((a) => a.value ?? a.description ?? "").join(" ") });
        else if (ev.method === "Runtime.exceptionThrown") sink.push({ kind: "exception", text: ev.params.exceptionDetails.exception?.description ?? ev.params.exceptionDetails.text });
        else if (ev.method === "Network.responseReceived" && ev.params.response.status >= 400 && !/favicon/.test(ev.params.response.url)) sink.push({ kind: "http", text: `${ev.params.response.status} ${ev.params.response.url}` });
        else if (ev.method === "Fetch.requestPaused") devToolsInView(chrome, ev.params).catch((e) => sink.push({ kind: "exception", text: `--prod account view: ${e.message}` }));
      }
      chrome.events.length = 0; seen.clear();
    }, 100);
    await chrome.goto(base + "/", 2000);
    const login = await chrome.eval(`fetch("/api/dev/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.json())`);
    if (!login.token) throw new Error(`dev login failed: ${JSON.stringify(login)}`);
    await chrome.eval(`localStorage.clear(); localStorage.setItem("hc_session", ${JSON.stringify(login.token)}); localStorage.setItem("hc_speed", ${JSON.stringify(String(o.speed))})`);
    if (o.scenes && !o.prod) {
      const scenes = JSON.parse(fs.readFileSync(o.scenes, "utf8"));
      for (const [k, scene] of Object.entries(scenes)) {
        const r = await api(chrome, "POST", "/api/official-scenes", { key: k, scene });
        if (r.status !== 200) throw new Error(`publishing scene ${k} failed: ${JSON.stringify(r)}`);
      }
      log0(`published ${Object.keys(scenes).length} official scene(s)`);
    }
    // the team: strong heroes at the dev account's level, every spell unlocked the player's way (Gold)
    const acc = (await api(chrome, "GET", "/api/account")).body;
    const ids = o.team.map((h) => { const x = (acc.heroes || []).find((y) => y.heroId === h); if (!x) throw new Error(`the dev account has no ${h}`); return x.instanceId; });
    for (const id of ids) for (let i = 0; i < 2; i++) await api(chrome, "POST", "/api/spells/unlock", { instanceId: id });
    const team = await api(chrome, "POST", "/api/team", { instanceIds: ids });
    if (team.status !== 200) throw new Error(`setting the team failed: ${JSON.stringify(team)}`);
    const acc2 = (await api(chrome, "GET", "/api/account")).body;
    log0(`team: ${o.team.map((h) => { const x = acc2.heroes.find((y) => y.heroId === h); return `${h} lv${x.level} spells ${x.unlockedSpells}`; }).join(", ")}`);
    if (o.prod) {
      await sleep(5000); // the server's 3 s flush: a forced stop saves nothing
      await stack.restartApi({ devTools: false, between: (dataDir) => prodData(dataDir, acc2.id ?? "dev", o) });
      await chrome.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/account*", requestStage: "Response" }] });
      const dev = await api(chrome, "POST", "/api/dev/login", {});
      if (dev.status !== 404) throw new Error(`--prod: /api/dev/login answered ${dev.status}, so DEV_TOOLS is still on`);
      const held = Object.keys((await api(chrome, "GET", "/api/official-scenes")).body ?? {}).length;
      log0(`production server (no DEV_TOOLS, /api/dev/login 404), ${held} official scene(s) in its data`);
      await sleep(300); // the probe's own 404 lands before the first fight's errors are collected
    }

    for (const difficulty of o.diffs) {
      for (const island of ISLAND_ORDER) {
        for (let row = 1; row <= LAST_ROW; row++) {
          const exp = expected.find((e) => e.island === island && e.row === row);
          if (!exp) continue;
          if (!wanted(o.only, island, row, difficulty)) {
            if (o.prod) continue; // every row is open already, and there is no instakill
            // not walked, but the rows after it must open: cleared the dev way, unless already cleared
            const acc = (await api(chrome, "GET", "/api/account")).body;
            if ((acc.stageClears?.[island]?.[difficulty] ?? 0) < row) {
              await chrome.goto(base + "/", 300);
              const how = await clearByInstakill(chrome, exp, difficulty);
              if (!/: win$/.test(how)) log0(`${island}-${row}-${difficulty} (skipped): ${how}`);
            }
            continue;
          }
          const outcomes = [];
          for (const mode of o.modes) {
            const name = `${island}-${row}-${difficulty}-${mode}`;
            let r;
            try { r = await playOne(chrome, base, exp, difficulty, mode, o, sink); }
            catch (e) { r = { started: false, island, row, difficulty, mode, problems: [`walker failed: ${e.message}`], waves: [] }; }
            r.island = island; r.row = row; r.difficulty = difficulty; r.mode = mode;
            fs.writeFileSync(path.join(o.out, `${name}.json`), JSON.stringify(r));
            const all = [...r.problems, ...r.waves.flatMap((w) => w.problems.map((p) => `w${w.wave}: ${p}`))];
            log0(`${name}: ${r.end?.outcome ?? "not started"} in ${r.seconds ?? "?"} s, ${all.length ? all.length + " problem(s)" : "clean"}`);
            for (const p of all.slice(0, 12)) log0(`    ${p}`);
            outcomes.push(r.end?.outcome ?? null);
            results.push({ island, row, difficulty, mode, outcome: r.end?.outcome ?? null, problems: all,
              waves: r.waves.map((w) => ({ wave: w.wave, server: w.server, bg: w.bgSeen.map((b) => path.basename(b)), notes: w.notes })) });
            fs.writeFileSync(path.join(o.out, "results.json"), JSON.stringify(results, null, 1));
          }
          if (!outcomes.includes("win") && !o.prod) {
            await chrome.goto(base + "/", 300);
            const how = await clearByInstakill(chrome, exp, difficulty);
            log0(`${island}-${row}-${difficulty}: no run won - ${how}`);
            results.push({ island, row, difficulty, mode: "unlock", outcome: null, problems: [how], waves: [] });
            fs.writeFileSync(path.join(o.out, "results.json"), JSON.stringify(results, null, 1));
          }
        }
      }
    }
    clearInterval(watch);
  } finally {
    console.log = log0;
    if (chrome) await chrome.close();
    await stack.stop();
  }
  // summary: one line per location and difficulty, both modes side by side
  const lines = ["| region | location | difficulty | waves | manual | auto | problems |", "|---|---|---|---|---|---|---|"];
  const keyOf = (r) => `${r.island}|${r.row}|${r.difficulty}`;
  for (const k of [...new Set(results.map(keyOf))]) {
    const [island, row, difficulty] = k.split("|");
    const of = (m) => results.find((r) => keyOf(r) === k && r.mode === m);
    const m = of("manual"), a = of("auto");
    const cell = (r) => (!r ? "-" : `${r.outcome ?? "not started"}${r.problems.length ? ` (${r.problems.length})` : ", clean"}`);
    const waves = (m ?? a ?? u).waves.map((w) => `${w.wave}: ${(w.server ?? []).join("+")}`).join("<br>");
    const u = of("unlock");
    const probs = [...new Set([...(m?.problems ?? []).map((p) => `M ${p}`), ...(a?.problems ?? []).map((p) => `A ${p}`), ...(u?.problems ?? [])])].join("<br>");
    lines.push(`| ${island} | ${row} | ${difficulty} | ${waves} | ${cell(m)} | ${cell(a)} | ${probs || "-"} |`);
  }
  fs.writeFileSync(path.join(o.out, "summary.md"), lines.join("\n") + "\n");
  log0(`summary: ${path.join(o.out, "summary.md")}`);
  process.exit(0);
}

if (require.main === module) main().catch((e) => { console.error(`walk.cjs: ${e.stack || e.message}`); process.exit(1); });

module.exports = { parseArgs, wanted, checkFight };
