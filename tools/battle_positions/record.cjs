/**
 * record.cjs - play real battles in headless Chrome and record, on every
 * frame, where EVERY figure on the battle scene stands: its position, its
 * rest position, origin, scale, flip, texture, frame, animation, alpha,
 * rotation and whether it is dead. Written to find figures that move when
 * they die or are hit (2026-10-04); kept because "does anything move that
 * should not?" is a question every change to the battle scene owes.
 *
 *   node tools/battle_positions/record.cjs --out DIR
 *   node tools/battle_positions/record.cjs --out DIR --scenario nelychbo-1@1 --speed 3
 *   node tools/battle_positions/record.cjs --out DIR --scenario nelychbo-2 --hp
 *   node tools/battle_positions/record.cjs --out DIR --size 1366x650 --hits
 *   node tools/battle_positions/record.cjs --out DIR --size 844x390 --phone
 *
 * Each scenario is `<dungeonId>[@<row>]` (a dungeon, or one row of it, run on
 * auto by the dev account's team) or `casual:<difficulty>` (casual PvP, the
 * team against a mirror of itself - the only fight where HEROES die on both
 * sides). `--team a,b,c,d` picks the dev account's heroes by template id.
 * Every scenario runs at every `--speed` given (default 1). Writes
 * `<scenario>-x<speed>.json` per run: { scenario, speed, status, columns,
 * rows, units } - `rows` one per figure per frame (`columns` names the
 * fields; `moving` marks the figure an approach is moving), `units` every
 * list the scene was handed (each unit's id, slot and death) with the
 * battle's dyingIds at that moment. The run ends once the beat queue has
 * stayed drained - the server settles a fight long before it has played.
 *
 * `--scenes FILE` publishes an officialScenes.json (key -> scene) to the
 * throwaway stack first: the official dungeons as the developer's server
 * plays them (their slots, their art, their map). `--trace` records what
 * moves the whole picture and when a fighter is shown dead (traceSample).
 *
 * `--throttle KBPS` turns the HTTP cache off and slows the line to KBPS:
 * every sheet arrives late, as on a player's first visit - the way to see
 * what a take still loading does to its beat.
 *
 * `--size WxH` plays in a window that size (default 1600x900), `--phone` as a
 * phone on its side (mobile metrics + touch: the landscape stage). The battle
 * field is a 1920x1080 layer scaled into the window (web/src/lib/combat/
 * fieldZone.ts), so the recorded positions are the field's at every size -
 * two sizes' rest positions must agree (2026-10-13).
 *
 * `--lead` (2026-10-28) samples, every poll, how far the server's log runs
 * ahead of what the screen has played (Battle's `logPlayed`) and prints the
 * most it ran ahead, what was left to play when the server finished, and the
 * seconds a unit-turn took on auto - auto waits for the screen since then
 * (web/src/lib/combat/autoPace.ts).
 * `--killcam on|off` plays every run with the killcam switched so (2026-10-09,
 * combat/killcam.ts; the `killcam` setting, localStorage `hc_killcam_on`),
 * and names its files `<scenario>-x<speed>-kc<on|off>.json`.
 *
 * `--log` also writes the server's whole battle log (`log`: every wave-start,
 * death and raising, gathered in the page) - what a sandbox that
 * claims to field the same fight is compared against (2026-10-09).
 * `--hits` also records every fighter's click target (2026-10-11): per frame,
 * whether it is shown dead, whether it has a hit area (`.hit`, its silhouette -
 * combat/hitShape.ts), whether its own box lets presses through, and whether
 * the element at the hit area's centre IS the hit area. Prints the frames a
 * dead fighter could still be pressed (must be 0) - the check the hit areas
 * were verified with. A centre that is briefly not its own hit area is an
 * approach: the walker's hit area passes over the others while input is
 * locked.
 *
 * `--timing` (2026-10-12) also records when each shot leaves and lands, each
 * hit and death take, the killing blow and the victory screen
 * (timingSample), in the --hp rows - what tools/battle_positions/timing.cjs
 * reads: a hit before its shot landed, the gap before each turn, the wait
 * for the victory screen.
 *
 * `--hp` also records the HP bars (2026-10-05): every change of a fighter's
 * bar and every damage/heal number the moment it is born, per frame, written
 * as `hp: { columns, rows, final }` (`final` the server's HP at the end), and
 * prints for each run how many bar changes came with a number on that unit
 * in the same frame and whether every bar ended on the server's HP - the
 * check the HP bar fix was verified with (a bar must move with its number,
 * never when the response lands).
 *
 * It starts its own throwaway stack (tools/tutorial_walk's startStack: a
 * temp data dir, free ports, DEV_TOOLS) and its own Chrome (cdp.cjs, port 0),
 * and stops all of it. It never touches the developer's :5173 or :8787.
 * The page-side hooks it uses are dev-only: App's window.__app and the
 * battle scene's window.__battleSprites.
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack } = require("../tutorial_walk/walk.cjs");

function parseArgs(argv) {
  const o = { out: null, scenarios: [], speeds: [], team: null, headful: false, battleTimeout: 240, hp: false, killcam: null, width: 1600, height: 900, phone: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === "--out") o.out = next();
    else if (a === "--scenario") o.scenarios.push(next());
    else if (a === "--speed") o.speeds.push(Number(next()));
    else if (a === "--team") o.team = next().split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--battle-timeout") o.battleTimeout = Number(next());
    else if (a === "--headful") o.headful = true;
    else if (a === "--hp") o.hp = true;
    else if (a === "--log") o.log = true;
    else if (a === "--hits") o.hits = true;
    else if (a === "--trace") { o.trace = true; o.hp = true; }
    else if (a === "--timing") { o.timing = true; o.hp = true; }
    else if (a === "--scenes") o.scenes = next();
    else if (a === "--throttle") o.throttle = Number(next());
    else if (a === "--killcam") o.killcam = next();
    else if (a === "--lead") o.lead = true;
    else if (a === "--size") {
      const m = /^(\d+)x(\d+)$/.exec(next());
      if (!m) throw new Error("--size needs WIDTHxHEIGHT, e.g. 2560x1440");
      o.width = Number(m[1]); o.height = Number(m[2]);
    }
    else if (a === "--phone") o.phone = true;
    else throw new Error(`unknown option ${a}`);
  }
  if (!o.out) throw new Error("--out DIR is required");
  if (!o.scenarios.length) o.scenarios = ["nelychbo-1@1", "nelychbo-2", "windhaven-1", "hellvorge-1", "casual:hard"];
  if (!o.speeds.length) o.speeds = [1];
  return o;
}

/**
 * --hp, one frame: pushes [t, "hp", unitId, width] for every fighter whose HP
 * bar changed since the last frame (its first draw included) and
 * [t, "floater", unitId, text] for every damage/heal number born since. Runs
 * in the page (pasted into the recorder) and in tests, so it may use nothing
 * but its arguments.
 */
function hpSample(doc, mem, t, out) {
  for (const f of doc.querySelectorAll(".fighter[data-unit-id]")) {
    const id = f.dataset.unitId;
    const span = f.querySelector(".hpbar span");
    const w = span ? span.style.width : null;
    if (mem.last.get(id) !== w) { mem.last.set(id, w); out.push([t, "hp", id, w]); }
    for (const fl of f.querySelectorAll(".floater")) {
      if (mem.seen.has(fl)) continue;
      mem.seen.add(fl);
      out.push([t, "floater", id, fl.textContent]);
    }
  }
}
const HP_COLUMNS = ["t", "kind", "id", "value"];

/**
 * --hits, one frame: pushes [t, id, dead, hasHit, centreIsHit, pressThrough] for every fighter whose
 * state changed since the last frame. Runs in the page, so it may use nothing but its arguments.
 */
function hitSample(doc, mem, t, out) {
  for (const f of doc.querySelectorAll(".fighter[data-unit-id]")) {
    const id = f.dataset.unitId;
    const dead = f.classList.contains("dead") ? 1 : 0;
    const hit = doc.querySelector(`.hit[data-hit-id="${id}"]`);
    let centre = 0;
    if (hit) {
      const r = hit.getBoundingClientRect();
      centre = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === hit ? 1 : 0;
    }
    const through = getComputedStyle(f).pointerEvents === "none" ? 1 : 0;
    const v = `${dead}${hit ? 1 : 0}${centre}${through}`;
    if (mem.get(id) !== v) { mem.set(id, v); out.push([t, id, dead, hit ? 1 : 0, centre, through]); }
  }
}
const HIT_COLUMNS = ["t", "id", "dead", "hasHit", "centreIsHit", "pressThrough"];

/** What a --hits run says: frames a corpse was pressable, fighters that never got a hit area, centres off the figure. */
function summariseHits(rows) {
  const pressableDead = rows.filter((r) => r[2] === 1 && (r[3] === 1 || r[5] === 0));
  const everHit = new Set(rows.filter((r) => r[3] === 1).map((r) => r[1]));
  const all = new Set(rows.map((r) => r[1]));
  const offCentre = rows.filter((r) => r[3] === 1 && r[4] === 0);
  return { pressableDead, neverHit: [...all].filter((id) => !everHit.has(id)), offCentre };
}

/**
 * --trace, one frame (2026-10-09): pushes a row whenever something that moves
 * the WHOLE picture changes - the stage's, the backdrop's and the canvas's
 * boxes on the page ("stage", "bg", "canvas"), the Phaser camera ("cam") -
 * and whenever a fighter is shown dead or alive again ("dead", its
 * .fighter.dead class: the bars go with it), and the turn the replay is on
 * ("turn": cursor and whose). Same shape as the --hp rows, so both land in
 * `hp.rows`. Runs in the page, so it may use nothing but its arguments.
 */
function traceSample(doc, mem, t, out, scene, battle) {
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height].map((v) => +v.toFixed(2)).join(",");
  };
  const put = (kind, id, v) => {
    const k = `${kind}:${id}`;
    if (mem.trace.get(k) !== v) { mem.trace.set(k, v); out.push([t, kind, id, v]); }
  };
  put("stage", "", box(doc.querySelector(".stage")));
  put("bg", "", box(doc.querySelector(".stage .dungeonbg")));
  put("canvas", "", box(doc.querySelector(".stage .fighters canvas")));
  const cam = scene && scene.cameras && scene.cameras.main;
  if (cam) put("cam", "", [cam.scrollX, cam.scrollY, cam.zoom, cam.x, cam.y].map((v) => +(+v).toFixed(2)).join(","));
  for (const f of doc.querySelectorAll(".fighter[data-unit-id]")) put("dead", f.dataset.unitId, f.classList.contains("dead") ? 1 : 0);
  if (battle && battle.turnCursor) put("turn", "", `${battle.turnCursor()}:${battle.displayActorId()}`);
  // every take asked of the scene ("swing"): whether it started at once, and if not, why - its sheet loading,
  // the loader busy with another batch; its start, when it comes later, is the sprite's own anim row
  if (scene && scene.playSwing && !scene.__traced) {
    scene.__traced = true;
    const orig = scene.playSwing.bind(scene);
    scene.playSwing = (id, anim, ...rest) => {
      const sp = scene.sprites.get(id);
      const before = sp && sp.anims && sp.anims.currentAnim ? sp.anims.currentAnim.key : null;
      const busy = !!scene._loaderBusy, loading = scene.loading ? scene.loading.size : 0;
      const r = orig(id, anim, ...rest);
      const after = sp && sp.anims && sp.anims.currentAnim ? sp.anims.currentAnim.key : null;
      const started = !!after && after !== before && !/idle/.test(after);
      out.push([Math.round(performance.now() - mem.t0), "swing", id, `${anim}:${started ? "started" : `NOT STARTED (loader busy ${busy}, loading ${loading})`}`]);
      return r;
    };
  }
}
/**
 * --timing, once per scene (2026-10-12): wraps the scene's own entry points so
 * every moment the battle's timing is judged by lands in the same rows as the
 * --hp ones - a shot leaving ("shot": caster, its targets), a blow landing
 * where it is drawn ("land": victim, caster; a shot's flight ends here), a
 * hit take and a death take asked of a figure ("hitanim", "deathanim"), any
 * other take ("take": id, anim), the killing blow's hold ("killingblow"), the
 * victory screen mounting ("result") and the beat queue playing or not
 * ("playing"). The numbers come from hpSample. Runs in the page, so it may
 * use nothing but its arguments.
 */
function timingSample(doc, mem, t, out, scene, battle) {
  const now = () => Math.round(performance.now() - mem.t0);
  if (scene && !scene.__timed && scene.fireProjectile) {
    scene.__timed = true;
    const wrap = (name, fn) => { const orig = scene[name].bind(scene); scene[name] = (...a) => { fn(...a); return orig(...a); }; };
    wrap("fireProjectile", (id, targetId, _k, _t, _s, targetIds) => out.push([now(), "shot", id, (targetIds && targetIds.length ? targetIds : [targetId]).join(",")]));
    wrap("_landAt", (slot, cast) => out.push([now(), "land", slot && slot.id, cast && cast.casterId]));
    wrap("playSwing", (id, anim) => out.push([now(), anim === "hit" ? "hitanim" : "take", id, anim]));
    wrap("playDeath", (id) => out.push([now(), "deathanim", id, ""]));
  }
  const kb = battle && battle.killingBlowSeq ? battle.killingBlowSeq() : 0;
  if (kb !== mem.kb) { if (mem.kb !== undefined) out.push([t, "killingblow", "", kb]); mem.kb = kb; }
  const res = !!doc.querySelector(".chestreward, .resultlay");
  if (res !== mem.res) { mem.res = res; if (res) out.push([t, "result", "", ""]); }
  const playing = battle && battle.sequencePlaying ? (battle.sequencePlaying() ? 1 : 0) : null;
  if (playing !== mem.playing) { mem.playing = playing; out.push([t, "playing", "", playing]); }
}

/** A number counts as "with" a bar change on its unit within this many ms (a frame or two). */
const HP_SAME_FRAME_MS = 40;

/**
 * What a --hp run says: the bar changes (a unit's first draw is not one), how
 * many came with a number on that unit in the same frame, the ones that did
 * not, and whether every bar's last width is the server's final HP.
 */
function summariseHp(rows, final) {
  const drawn = new Set();
  const changes = [];
  const numbers = rows.filter((r) => r[1] === "floater");
  const lastWidth = new Map();
  for (const r of rows) {
    if (r[1] !== "hp") continue;
    lastWidth.set(r[2], r[3]);
    if (!drawn.has(r[2])) { drawn.add(r[2]); continue; }
    changes.push(r);
  }
  const withoutNumber = changes.filter((c) => !numbers.some((n) => n[2] === c[2] && Math.abs(n[0] - c[0]) <= HP_SAME_FRAME_MS));
  const endMatchesServer = final.every(([id, hp, maxHp]) => !lastWidth.has(id)
    || Math.abs(parseFloat(lastWidth.get(id)) - (100 * hp) / maxHp) < 0.01);
  return { changes: changes.length, withNumber: changes.length - withoutNumber.length, withoutNumber, endMatchesServer };
}

/** Page side: one row per figure per animation frame, pushed to window.__posRec (and with --hp, window.__hpRec). */
const recorderScript = (hp, trace = false, hits = false, timing = false) => `(() => {
  if (window.__posRecOn) return;
  window.__posRecOn = true;
  window.__posRec = [];
  window.__posUnits = [];
  const t0 = performance.now();
  let lastList = null;
  ${hp ? `window.__hpRec = [];
  const hpMem = { last: new Map(), seen: new WeakSet() };
  const hpSample = ${hpSample.toString()};` : ""}
  ${hits ? `window.__hitRec = [];
  const hitMem = new Map();
  const hitSample = ${hitSample.toString()};` : ""}
  ${trace ? `hpMem.trace = new Map();
  hpMem.t0 = t0;
  const traceSample = ${traceSample.toString()};` : ""}
  ${timing ? `const timingMem = { t0 };
  const timingSample = ${timingSample.toString()};` : ""}
  const tick = () => {
    if (!window.__posRecOn) return;
    const bs = window.__battleSprites;
    const inBattle = window.__app && window.__app.phase() === "battle";
    ${hp ? `if (inBattle) hpSample(document, hpMem, Math.round(performance.now() - t0), window.__hpRec);` : ""}
    const scene = inBattle && bs && bs.scene && bs.scene();
    ${hits ? `if (inBattle) hitSample(document, hitMem, Math.round(performance.now() - t0), window.__hitRec);` : ""}
    ${trace ? `if (inBattle) traceSample(document, hpMem, Math.round(performance.now() - t0), window.__hpRec, scene, window.__battle);` : ""}
    ${timing ? `if (inBattle) timingSample(document, timingMem, Math.round(performance.now() - t0), window.__hpRec, scene, window.__battle);` : ""}
    if (scene && scene.sprites) {
      const t = Math.round(performance.now() - t0);
      // what the scene was last TOLD: every unit's id, slot and death, in order
      if (scene.lastUnits && scene.lastUnits !== lastList) {
        lastList = scene.lastUnits;
        const b = window.__battle;
        window.__posUnits.push([t, scene.lastUnits.map((u) => [u.id, Math.round(u.x), Math.round(u.y), u.dead ? 1 : 0]),
          b && b.dyingIds ? b.dyingIds() : null]);
      }
      const mover = bs.fastPathStats ? bs.fastPathStats().lastOverrideId : null;
      for (const [id, sp] of scene.sprites) {
        const an = sp.anims && sp.anims.currentAnim;
        window.__posRec.push([t, id, +sp.x.toFixed(2), +sp.y.toFixed(2), +(sp.restX ?? NaN).toFixed(2), +(sp.restY ?? NaN).toFixed(2),
          +sp.originX.toFixed(4), +sp.originY.toFixed(4), +sp.scaleX.toFixed(4), sp.flipX ? 1 : 0,
          sp.texture && sp.texture.key, sp.frame && sp.frame.name, an ? an.key : null,
          +sp.alpha.toFixed(3), +sp.rotation.toFixed(4), sp.getData("dead") ? 1 : 0, sp.getData("deathOutcome") ?? null,
          mover === id ? 1 : 0, sp.visible ? 1 : 0]);
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})()`;
/** Page side: one move in casual PvP, once the client waits for one. */
const PLAY_ONE = `(() => {
  const a = window.__app, b = a.battle();
  if (!b || b.status !== "awaiting" || a.busy() || (window.__battle && window.__battle.sequencePlaying())) return "wait";
  const skills = b.availableSkills || [];
  // the strongest skill on an enemy (longest cooldown), on the weakest enemy
  const sk = skills.filter((s) => /enem/.test(s.targetType)).sort((x, y) => y.cooldown - x.cooldown)[0] || skills[0];
  if (!sk) return "no skill";
  const pool = (/enem/.test(sk.targetType) ? b.enemies : b.allies).filter((u) => u.alive).sort((x, y) => x.hp - y.hp);
  const t = pool[0] || { id: b.actorId };
  a.pvpSubmit(sk.id, t.id);
  return "acted";
})()`;
const COLUMNS = ["t", "id", "x", "y", "restX", "restY", "originX", "originY", "scale", "flipX", "texture", "frame", "anim",
  "alpha", "rotation", "dead", "deathOutcome", "moving", "visible"];

async function api(chrome, method, url, body) {
  return chrome.eval(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { "content-type": "application/json",
    "x-session": localStorage.getItem("hc_session") || "" }, body: ${body ? JSON.stringify(JSON.stringify(body)) : "undefined"} }).then((r) => r.json())`);
}

async function runOne(chrome, base, scenario, speed, team, o) {
  await chrome.goto(base + "/", 500);
  await chrome.eval(`localStorage.setItem("hc_speed", ${JSON.stringify(String(speed))})`);
  if (o.killcam) await chrome.eval(`localStorage.setItem("hc_killcam_on", ${JSON.stringify(o.killcam === "off" ? "0" : "1")})`);
  await chrome.goto(base + "/", 500);
  if (!(await chrome.waitFor(`window.__app && window.__app.phase() === "home"`, 90000))) throw new Error("the app never reached home");
  if (team) {
    const acc = await api(chrome, "GET", "/api/account");
    const ids = team.map((h) => {
      const hero = (acc.heroes || []).find((x) => x.heroId === h);
      if (!hero) throw new Error(`the dev account has no ${h}`);
      return hero.instanceId;
    });
    const r = await api(chrome, "POST", "/api/team", { instanceIds: ids });
    if (!r.activeTeam) throw new Error(`setting the team failed: ${JSON.stringify(r)}`);
    await chrome.goto(base + "/", 500); // App reads the team from the account on boot
    if (!(await chrome.waitFor(`window.__app && window.__app.phase() === "home"`, 90000))) throw new Error("the app never came back home");
  }
  // the slow line only for the fight: the app itself boots at full speed
  const line = (kbps) => chrome.send("Network.emulateNetworkConditions", { offline: false, latency: kbps ? 20 : 0, downloadThroughput: kbps ? kbps * 1024 : -1, uploadThroughput: kbps ? kbps * 1024 : -1 });
  if (o.throttle) await line(o.throttle);
  // --log: an awaiting response carries the whole log so far, the finished one either the whole log (a fight
  // over in one response) or only the events since the last response - so the page keeps the latest whole
  // log and adds the end to it. Read off the app, not the
  // network: api.ts holds its own fetch.
  if (o.log) await chrome.eval(`(() => { window.__logRec = []; let last = null, base = []; clearInterval(window.__logTimer);
    window.__logTimer = setInterval(() => { const b = window.__app.battle(); if (!b || b === last) return; last = b;
      if (b.status === "awaiting") { base = [...b.log]; window.__logRec = base; }
      else if (b.status === "finished") { const l = b.result.log;
        window.__logRec = l[0] && l[0].type === "battle-start" ? [...l] : [...base, ...l]; } }, 20); })()`);
  if (scenario.startsWith("casual:")) {
    await chrome.eval(`window.__app.casualStart(${JSON.stringify(scenario.slice(7))})`);
  } else {
    const [dungeon, row] = scenario.split("@");
    const region = dungeon.split("-")[0];
    await chrome.eval(`window.__app.startBattle(${JSON.stringify(dungeon)}, ${row ? JSON.stringify({ region, location: Number(row) }) : "null"})`);
  }
  if (!(await chrome.waitFor(`window.__app.phase() === "battle" && window.__battleSprites && window.__battleSprites.scene() && window.__battleSprites.scene().sprites.size > 0`, 120000))) {
    throw new Error("the battle never drew a figure");
  }
  await chrome.eval(recorderScript(o.hp, o.trace, o.hits, o.timing));
  await sleep(1500);
  const casual = scenario.startsWith("casual:");
  if (!casual) await chrome.eval(`window.__app.autoOn() || window.__app.toggleAuto()`);
  // --lead (2026-10-28): how far the server's log runs ahead of what the
  // screen has played, every poll - auto waits for the screen since then
  // (web/src/lib/combat/autoPace.ts) - and how long the fight played
  const lead = [];
  const autoAt = Date.now();
  const LEAD = `(() => { const b = window.__app.battle(); if (!b || !window.__battle) return null;
    const log = b.status === "finished" ? b.result.log : b.log;
    return { t: Date.now(), status: b.status, events: log.length, played: window.__battle.logPlayed(), turns: b.status === "finished" ? b.result.turns : b.turn }; })()`;
  // The server settles the fight long before the client has PLAYED it: wait
  // for the status, then for the beat queue to stay drained for a while - or
  // for the app to leave the battle screen, which ends it too.
  const end = Date.now() + o.battleTimeout * 1000;
  let idleSince = null, timedOut = true;
  while (Date.now() < end) {
    // casual PvP has no auto: play it (PLAY_ONE)
    if (casual) await chrome.eval(PLAY_ONE);
    const s = await chrome.eval(`({ phase: window.__app.phase(), status: window.__app.battleStatus(), playing: !!(window.__battle && window.__battle.sequencePlaying()) })`);
    if (o.lead) { const l = await chrome.eval(LEAD); if (l) lead.push(l); }
    if (s.phase !== "battle") { timedOut = false; break; }
    const settled = s.status && s.status !== "awaiting" && !s.playing;
    if (!settled) idleSince = null;
    else if (idleSince === null) idleSince = Date.now();
    else if (Date.now() - idleSince > 3000) { timedOut = false; break; }
    await sleep(250);
  }
  if (timedOut) throw new Error(`the battle did not finish playing in ${o.battleTimeout} s`);
  await sleep(5000); // the last death clip and its fade
  if (o.throttle) await line(0);
  await chrome.eval(`window.__posRecOn = false`);
  // in chunks: one CDP message per run did not come back for a long fight
  const total = await chrome.eval(`window.__posRec.length`);
  const rows = [];
  for (let i = 0; i < total; i += 20000) rows.push(...await chrome.eval(`window.__posRec.slice(${i}, ${i + 20000})`));
  const units = await chrome.eval(`window.__posUnits`);
  const status = await chrome.eval(`window.__app.battleStatus()`);
  const out = { scenario, speed, status, columns: COLUMNS, rows, units };
  if (o.hp) {
    const final = await chrome.eval(`(() => { const b = window.__app.battle(); if (!b) return [];
      const us = b.status === "awaiting" ? [...b.allies, ...b.enemies] : b.result.finalState;
      return us.map((u) => [u.id, u.hp, u.maxHp]); })()`);
    out.hp = { columns: HP_COLUMNS, rows: await chrome.eval(`window.__hpRec`), final };
  }
  if (o.log) out.log = await chrome.eval(`(clearInterval(window.__logTimer), JSON.parse(JSON.stringify(window.__logRec)))`);
  if (o.hits) out.hits = { columns: HIT_COLUMNS, rows: await chrome.eval(`window.__hitRec`) };
  if (o.lead) out.lead = { autoAt, samples: lead };
  return out;
}

async function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`record.cjs: ${e.message}`); process.exit(2); }
  fs.mkdirSync(o.out, { recursive: true });
  console.log("starting a throwaway stack");
  const stack = await startStack({ apiPort: null, vitePort: null });
  const base = `http://127.0.0.1:${stack.vitePort}`;
  console.log(`stack up: API :${stack.apiPort}, Vite :${stack.vitePort}`);
  let chrome = null, failed = 0;
  try {
    chrome = await launch({ port: 0, width: o.width, height: o.height, headless: !o.headful });
    // --phone: a phone on its side - mobile metrics and touch, so the page takes the landscape stage
    // (web/src/lib/landscapeStage.ts: hover none, pointer coarse); a desktop window of a phone's size
    // is not one (2026-10-13)
    if (o.phone) {
      await chrome.send("Emulation.setDeviceMetricsOverride", { width: o.width, height: o.height, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: "landscapePrimary", angle: 90 } });
      await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    }
    // --throttle KBPS: no HTTP cache and a slow line - every sheet arrives late, as on a first visit
    if (o.throttle) {
      await chrome.send("Network.enable");
      await chrome.send("Network.setCacheDisabled", { cacheDisabled: true });
      console.log(`network: no cache, ${o.throttle} KB/s from each battle's start`);
    }
    await chrome.goto(base + "/", 2000);
    const login = await chrome.eval(`fetch("/api/dev/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.json())`);
    if (!login.token) throw new Error(`dev login failed: ${JSON.stringify(login)}`);
    await chrome.eval(`localStorage.clear(); localStorage.setItem("hc_session", ${JSON.stringify(login.token)})`);
    // --scenes FILE: the official scenes (an officialScenes.json, key -> scene) published to the throwaway
    // stack, so the battles are the ones the designer's own server plays - read, never written back
    if (o.scenes) {
      const scenes = JSON.parse(fs.readFileSync(o.scenes, "utf8"));
      for (const [key, scene] of Object.entries(scenes)) {
        const r = await api(chrome, "POST", "/api/official-scenes", { key, scene });
        if (!r.ok) throw new Error(`publishing scene ${key} failed: ${JSON.stringify(r)}`);
      }
      console.log(`published ${Object.keys(scenes).length} official scene(s) from ${o.scenes}`);
    }
    for (const scenario of o.scenarios) {
      for (const speed of o.speeds) {
        const name = `${scenario.replace(/[:@]/g, "_")}-x${speed}${o.killcam ? `-kc${o.killcam}` : ""}`;
        try {
          const r = await runOne(chrome, base, scenario, speed, o.team, o);
          fs.writeFileSync(path.join(o.out, `${name}.json`), JSON.stringify(r));
          console.log(`${name}: ${r.status}, ${r.rows.length} rows`);
          if (r.hp) {
            const s = summariseHp(r.hp.rows, r.hp.final);
            console.log(`  hp: ${s.changes} bar changes, ${s.withNumber} with a number in the same frame, `
              + `${s.withoutNumber.length} without; every bar ends on the server's HP: ${s.endMatchesServer ? "yes" : "NO"}`);
            for (const c of s.withoutNumber.slice(0, 5)) console.log(`    no number: ${JSON.stringify(c)}`);
          }
          if (r.lead) {
            const s = r.lead.samples;
            const ahead = s.map((x) => x.events - x.played);
            const fin = s.find((x) => x.status === "finished");
            const done = [...s].reverse().find((x) => x.played >= x.events && x.status === "finished") ?? s[s.length - 1];
            const secs = done ? (done.t - r.lead.autoAt) / 1000 : 0;
            console.log(`  lead: the server ahead of the screen by at most ${Math.max(0, ...ahead)} events; `
              + `when it finished the screen had ${fin ? fin.events - fin.played : "?"} still to play; `
              + `${done ? done.turns : "?"} unit-turns played in ${secs.toFixed(1)} s on auto `
              + `(${done && done.turns ? (secs / done.turns).toFixed(2) : "?"} s a unit-turn)`);
          }
          if (r.hits) {
            const h = summariseHits(r.hits.rows);
            console.log(`  hits: ${h.pressableDead.length} frames a dead fighter could be pressed (must be 0), `
              + `${h.offCentre.length} changes with the hit area's centre off it, never a hit area: [${h.neverHit.join(", ")}]`);
            for (const c of h.pressableDead.slice(0, 5)) console.log(`    pressable corpse: ${JSON.stringify(c)}`);
          }
        } catch (e) {
          failed++;
          console.log(`${name}: FAILED - ${e.message}`);
          try { await chrome.screenshot(path.join(o.out, `${name}-failed.png`)); } catch { /* no page */ }
        }
      }
    }
  } finally {
    if (chrome) await chrome.close();
    await stack.stop();
  }
  process.exit(failed ? 1 : 0);
}

if (require.main === module) main().catch((e) => { console.error(`record.cjs: ${e.message}`); process.exit(1); });

module.exports = { parseArgs, COLUMNS, HP_COLUMNS, HIT_COLUMNS, hpSample, hitSample, traceSample, timingSample, summariseHp, summariseHits, recorderScript };
