/**
 * preload.cjs - what the world map's background load costs the village it runs
 * behind (the PC map in the village, featureFlags ADVENTURE_IN_VILLAGE): from
 * the village being up until the map is ready and asleep, every animation frame
 * and every long task, with a real PC window and the GPU on.
 *
 *   node tools/adventure_map/preload.cjs --stack [--size 1920x1080] [--cpu 4] [--runs 3] [--out FILE] [--profile]
 *
 * --stack starts a throwaway stack from THIS checkout (the walk's startStack:
 * own ports, own data). --base URL uses a running one with DEV_TOOLS. Each run
 * is a cold page in a fresh profile, so nothing is in the HTTP or shader cache.
 * Goal: no frame over 100 ms (`worstFrame`), on an idle machine - a walk or a
 * suite running beside it inflates every number here.
 */
const fs = require("node:fs");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack, pickFreePort } = require("../tutorial_walk/walk.cjs");

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i < 0 ? dflt : process.argv[i + 1]; };
const has = (name) => process.argv.includes(name);
const [w, h] = arg("--size", "1920x1080").split("x").map(Number);
const cpu = Number(arg("--cpu", 0));
const runs = Number(arg("--runs", 3));
const out = arg("--out", null);

// The frames from `window.__pl.start()` on. A frame is one requestAnimationFrame
// delta; a long task is the browser's own count of the main thread held over 50 ms.
const WATCH = `(() => {
  const s = window.__pl = { frames: [], long: [], last: 0, on: true, t0: performance.now() };
  const f = (t) => { if (!s.on) return; if (s.last) s.frames.push([Math.round(t - s.t0), Math.round((t - s.last) * 10) / 10]); s.last = t; requestAnimationFrame(f); };
  requestAnimationFrame(f);
  s.po = new PerformanceObserver((l) => { for (const e of l.getEntries()) s.long.push([Math.round(e.startTime - s.t0), Math.round(e.duration)]); });
  s.po.observe({ entryTypes: ["longtask"] });
  return 1;
})()`;
const REPORT = `(() => {
  const s = window.__pl; s.on = false; s.po.disconnect();
  const d = s.frames.map((x) => x[1]).sort((a, b) => a - b);
  return { ms: Math.round(performance.now() - s.t0), frames: d.length, p50: d[d.length >> 1], p99: d[Math.floor(d.length * 0.99)], worstFrame: d[d.length - 1],
    over50: s.frames.filter((x) => x[1] > 50), over100: s.frames.filter((x) => x[1] > 100), long: s.long };
})()`;

/** --profile: each stretch of the main thread busy over 40 ms, and what it spent the time on. */
function printProfile(p) {
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of p.nodes) for (const k of n.children ?? []) parent.set(k, n.id);
  const nameOf = (id) => { const f = byId.get(id).callFrame; return `${f.functionName || "(anon)"} ${f.url.split("/").pop().split("?")[0]}:${f.lineNumber + 1}`; };
  let run = null, t = 0;
  const end = () => {
    if (run && run.ms > 40) {
      const top = [...run.self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${Math.round(v)} ${k}`);
      const roots = [...run.roots.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${Math.round(v)} ${k}`);
      console.log(`  @${Math.round(run.at)} ${Math.round(run.ms)} ms\n    self: ${top.join(" | ")}\n    under: ${roots.join(" | ")}`);
    }
    run = null;
  };
  p.samples.forEach((id, i) => {
    const dt = (p.timeDeltas[i] ?? 0) / 1000;
    t += dt;
    const fn = byId.get(id).callFrame.functionName;
    if (fn === "(idle)" || fn === "(root)") return end();
    if (fn === "(program)" && !run) return;
    run ??= { at: t, ms: 0, self: new Map(), roots: new Map() };
    run.ms += dt;
    const k = nameOf(id);
    run.self.set(k, (run.self.get(k) ?? 0) + dt);
    // the nearest ancestor that is the app's own, not Phaser's or the runtime's
    let a = id;
    while (a && !/\/src\/|Start\.js|svelte/.test(byId.get(a).callFrame.url)) a = parent.get(a);
    const r = a ? nameOf(a) : "(engine)";
    run.roots.set(r, (run.roots.get(r) ?? 0) + dt);
  });
  end();
}

async function run(base) {
  const c = await launch({ width: w, height: h, port: await pickFreePort() });
  try {
    await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 1, mobile: false });
    await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await c.goto(base + "/", 1000);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await c.goto(base + "/", 200);
    // from the first moment the app is there: the watcher must already run when the village comes up
    if (!(await c.waitFor(`document.documentElement.classList.contains("pc") && !!window.__app`, 90000, 20))) throw new Error("no app");
    if (cpu) await c.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    // Not from the village's own boot, which runs under its loading screen and
    // holds the thread for longer than anything here (1.7 s, texture uploads):
    // from the moment the map's load starts, which is once the island is drawn.
    if (!(await c.waitFor(`performance.getEntriesByName("worldmap:preload").length > 0`, 120000, 5))) throw new Error("the map's load never started");
    if (has("--profile")) { await c.send("Profiler.enable"); await c.send("Profiler.setSamplingInterval", { interval: 1000 }); await c.send("Profiler.start"); }
    await c.eval(WATCH);
    const t0 = Date.now();
    if (!(await c.waitFor(`!!window.__worldmap?.game`, 120000, 50))) throw new Error("the map never came up");
    await sleep(2500); // past its warm frames and its sleep
    const rep = await c.eval(REPORT);
    rep.mapReadyAfterMs = Date.now() - t0 - 2500;
    rep.mapLoop = await c.eval(`window.__worldmap.game.loop.running`);
    if (has("--profile")) printProfile((await c.send("Profiler.stop")).profile);
    return rep;
  } finally { await c.close(); }
}

(async () => {
  let stop = async () => {};
  let base = arg("--base", null);
  if (has("--stack")) {
    const stack = await startStack({ apiPort: null, vitePort: null, stack: true, devTools: true });
    stop = stack.stop; base = `http://127.0.0.1:${stack.vitePort}`;
    await sleep(1500);
  }
  const results = [];
  try {
    for (let i = 0; i < runs; i++) {
      const r = await run(base);
      results.push(r);
      console.log(`run ${i + 1}: worst ${r.worstFrame} ms, over 100 ms ${JSON.stringify(r.over100)}, over 50 ms ${r.over50.length}, longest task ${Math.max(0, ...r.long.map((x) => x[1]))} ms, ready in ${r.mapReadyAfterMs} ms, loop running ${r.mapLoop}`);
    }
  } finally {
    if (out) fs.writeFileSync(out, JSON.stringify({ size: [w, h], cpu, results }, null, 1));
    await stop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
