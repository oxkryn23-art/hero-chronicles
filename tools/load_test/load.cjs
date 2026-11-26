#!/usr/bin/env node
/**
 * Load test: N new players at once against a running server, each from its
 * own address, playing the way the web client does - a guest account, a name,
 * the tutorial's first steps (its summon and its first fight), then fights on
 * by hand with the village's polling in between (account, chat, quests,
 * notifications). Prints the latency of every route (p50 / p95 / p99 / max),
 * the errors by code, the requests per second and the server's memory.
 *
 *   node tools/load_test/load.cjs --base http://127.0.0.1:8911 --players 200 --minutes 3
 *
 * It NEVER runs against the developer's servers: :5173, :8787 and anything not
 * on 127.0.0.1 are refused. The server must run with TRUSTED_PROXY=1: every
 * player sends its own X-Forwarded-For (10.x.y.z), which the server reads
 * from a loopback connection only (src/server/rateLimiter.ts), so the limits
 * per address apply per player as they would in production, not to all of
 * them as one machine. A production-like server for it: NODE_ENV=production with TRUSTED_PROXY=1 (.env.example).
 *
 *   --base URL       the server (default http://127.0.0.1:8911)
 *   --players N      players playing at the same time (default 50)
 *   --minutes M      how long they play after the last one joined (default 2)
 *   --ramp S         seconds over which they join (default 30)
 *   --think MS       pause between a player's actions (default 1500, the
 *                    client's own polling is every few seconds)
 *   --pid PID        the server's process id: its memory is sampled (Windows)
 *   --json FILE      the result as JSON as well
 */
"use strict";
const { execFileSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");

const o = { base: "http://127.0.0.1:8911", players: 50, minutes: 2, ramp: 30, think: 1500, pid: 0, json: "" };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i], v = () => process.argv[++i];
  if (a === "--base") o.base = v().replace(/\/$/, "");
  else if (a === "--players") o.players = +v();
  else if (a === "--minutes") o.minutes = +v();
  else if (a === "--ramp") o.ramp = +v();
  else if (a === "--think") o.think = +v();
  else if (a === "--pid") o.pid = +v();
  else if (a === "--json") o.json = v();
  else throw new Error(`unknown option ${a}`);
}
const u = new URL(o.base);
if (u.hostname !== "127.0.0.1" || ["5173", "8787"].includes(u.port)) {
  throw new Error(`refusing ${o.base}: a load test runs only against its own server on 127.0.0.1, never :5173 or :8787`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (ms) => ms * (0.5 + Math.random());
const stats = new Map(); // route -> [ms]
const errors = new Map(); // "route status code" -> n
let requests = 0;
let fightsDone = 0;
const t0 = Date.now();

function routeOf(path) {
  return path.replace(/\/battles\/[^/]+\//, "/battles/:id/").replace(/\?.*$/, "");
}

async function call(p, method, path, body) {
  const headers = { "x-forwarded-for": p.ip, "x-device": p.device };
  if (p.token) headers["x-session"] = p.token;
  if (body !== undefined) headers["content-type"] = "application/json";
  const start = performance.now();
  let res, json = null;
  try {
    res = await fetch(o.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    try { json = JSON.parse(text); } catch { json = null; }
  } catch (e) {
    const k = `${method} ${routeOf(path)} NETWORK ${e.cause?.code ?? e.message}`;
    errors.set(k, (errors.get(k) ?? 0) + 1);
    return { ok: false, status: 0, json: null };
  }
  const ms = performance.now() - start;
  requests++;
  const r = `${method} ${routeOf(path)}`;
  if (!stats.has(r)) stats.set(r, []);
  stats.get(r).push(ms);
  if (!res.ok) {
    const k = `${r} ${res.status} ${json?.code ?? ""}`.trim();
    errors.set(k, (errors.get(k) ?? 0) + 1);
  }
  return { ok: res.ok, status: res.status, json };
}

/**
 * A fight played by hand, the way a new player plays it (auto is locked until
 * a later level): the first ready skill, on the first living enemy - or ally,
 * for a skill that targets one. The client animates every turn; the pause
 * stands in for it.
 */
async function fight(p, location) {
  const heroes = p.heroes.slice(0, 4);
  const start = await call(p, "POST", "/api/battles", { dungeonId: "nelychbo-1", team: heroes, location, difficulty: "normal" });
  if (!start.ok) return false;
  const id = start.json.battleId;
  let st = start.json.state;
  for (let i = 0; i < 400 && st?.status === "awaiting"; i++) {
    const skill = st.availableSkills[0];
    const side = skill.targetType.startsWith("ally") || skill.targetType === "self" || skill.targetType === "all-allies" ? st.allies : st.enemies;
    const target = side.find((u) => u.alive) ?? st.enemies.find((u) => u.alive);
    const s = await call(p, "POST", `/api/battles/${id}/actions`, { skillId: skill.id, targetId: target.id });
    if (!s.ok) break;
    st = s.json;
    await sleep(jitter(600));
  }
  if (st?.status && st.status !== "awaiting") { p.fights = (p.fights ?? 0) + 1; fightsDone++; return true; }
  await call(p, "POST", `/api/battles/${id}/forfeit`);
  return false;
}

async function refresh(p) {
  const a = await call(p, "GET", "/api/account");
  if (a.ok) {
    p.account = a.json;
    p.heroes = (a.json.heroes ?? []).map((h) => h.instanceId ?? h.id).filter(Boolean);
  }
  return a.ok;
}

/** Guest, name, then the tutorial as far as it takes to own heroes. */
async function join(p) {
  const g = await call(p, "POST", "/api/auth/guest", {});
  if (!g.ok) return false;
  p.token = g.json.token;
  await call(p, "POST", "/api/account/name", { name: `Load${p.n}x${Math.random().toString(36).slice(2, 6)}` });
  for (let i = 0; i < 60; i++) {
    if (!(await refresh(p))) return false;
    const t = p.account.tutorial;
    if (!t?.active || p.heroes.length >= 4) break;
    const step = t.current;
    const r = await call(p, "POST", "/api/tutorial/advance", { stepId: step.id });
    if (!r.ok || r.json?.step === t.step) {
      // a step that wants something done first: the summon, or the fight
      if (p.account.scrolls > 0) await call(p, "POST", "/api/summon", { summonId: `load-${p.n}-${i}` });
      else if (p.heroes.length) await fight(p, 1);
      else break;
    }
    await sleep(jitter(300));
  }
  return p.heroes.length > 0;
}

async function play(p, until) {
  while (Date.now() < until) {
    await refresh(p);
    if (p.account.energy >= 5 && p.heroes.length) await fight(p, 1);
    await call(p, "GET", "/api/chat?channel=global");
    await call(p, "GET", "/api/quests");
    await call(p, "GET", "/api/notifications");
    if (Math.random() < 0.1) await call(p, "POST", "/api/chat", { channel: "global", text: `load ${p.n} ${Date.now() % 100000}` });
    await sleep(jitter(o.think));
  }
}

function memMb() {
  if (!o.pid) return null;
  try {
    const out = execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${o.pid}).WorkingSet64`], { encoding: "utf8" });
    return Math.round(+out.trim() / 1048576);
  } catch { return null; }
}

(async () => {
  const until = t0 + o.ramp * 1000 + o.minutes * 60000;
  const mem = [];
  const memTimer = setInterval(() => { const m = memMb(); if (m) mem.push(m); }, 5000);
  let joined = 0, failedJoin = 0;
  const players = Array.from({ length: o.players }, (_, n) => ({
    n, ip: `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${(n & 255) || 1}`, device: `loadtest${String(n).padStart(12, "0")}`,
    token: null, heroes: [], account: null,
  }));
  await Promise.all(players.map(async (p) => {
    await sleep((o.ramp * 1000 * p.n) / o.players);
    if (await join(p)) joined++; else failedJoin++;
    await play(p, until);
  }));
  clearInterval(memTimer);
  const secs = (Date.now() - t0) / 1000;
  const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
  const rows = [...stats.entries()].map(([r, a]) => {
    a.sort((x, y) => x - y);
    return { route: r, n: a.length, p50: +pct(a, 0.5).toFixed(1), p95: +pct(a, 0.95).toFixed(1), p99: +pct(a, 0.99).toFixed(1), max: +a[a.length - 1].toFixed(1) };
  }).sort((x, y) => y.n - x.n);
  const result = {
    players: o.players, joined, failedJoin, fights: fightsDone, seconds: Math.round(secs), requests, rps: +(requests / secs).toFixed(1),
    memMb: mem.length ? { first: mem[0], max: Math.max(...mem), last: mem[mem.length - 1] } : null,
    routes: rows, errors: Object.fromEntries([...errors.entries()].sort((a, b) => b[1] - a[1])),
  };
  console.log(`players ${o.players} (joined ${joined}, failed ${failedJoin}), fights finished ${fightsDone}, ${result.seconds} s, ${requests} requests, ${result.rps}/s`);
  if (result.memMb) console.log(`server memory MB: first ${result.memMb.first}, max ${result.memMb.max}, last ${result.memMb.last}`);
  console.table(rows);
  console.log("errors:", result.errors);
  if (o.json) writeFileSync(o.json, JSON.stringify(result, null, 2));
})().catch((e) => { console.error(e); process.exit(1); });
