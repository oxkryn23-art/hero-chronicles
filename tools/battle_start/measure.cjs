/**
 * measure.cjs - how long a battle's loading cover stays up, fight after fight in ONE page: the first
 * fight of a page pays for its WebGL context, shaders and textures; from the second on the battle's
 * game is kept (web/src/lib/combat/keptGame.ts) and what is already loaded is not loaded again.
 *
 *   node tools/battle_start/measure.cjs --stack                  # this checkout's throwaway dev stack
 *   node tools/battle_start/measure.cjs --stack --fights 4 --phone 844x390 --cpu-throttle 4 --out r.json
 *   node tools/battle_start/measure.cjs --base http://127.0.0.1:5199   # a dev stack already up
 *
 * Each fight: `__app.startBattle("nelychbo-1")` from the village (the dev account; the dev handle
 * exists only in a dev build), the time until the cover is gone and the fight is on screen, the
 * frames over 34 ms in the fight's first 3 s and the longest, then a forfeit and the defeat chest's
 * CONTINUE back to the village - so the battle leaves the page between fights, as a player's does.
 * A dev build is slower than a release build throughout: compare two trees measured alike, not a
 * number here with a release walk's.
 */
const fs = require("node:fs");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack } = require("../tutorial_walk/walk.cjs");

function parseArgs(argv) {
  const o = { stack: false, base: null, fights: 3, phone: null, cpuThrottle: 1, out: null, dungeon: "nelychbo-1" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === "--stack") o.stack = true;
    else if (a === "--base") o.base = next();
    else if (a === "--fights") o.fights = Number(next());
    else if (a === "--cpu-throttle") o.cpuThrottle = Number(next());
    else if (a === "--out") o.out = next();
    else if (a === "--dungeon") o.dungeon = next();
    else if (a === "--phone") { const m = /^(\d+)x(\d+)$/.exec(next()); o.phone = { width: Number(m[1]), height: Number(m[2]) }; }
    else throw new Error(`unknown argument ${a}`);
  }
  if (o.stack === !!o.base) throw new Error("give exactly one of --stack or --base URL");
  return o;
}

/** Late frames from the page's own requestAnimationFrame beat, recorded from now on. */
const BEAT = `(() => { if (window.__beat) return; const B = window.__beat = { late: [] }; let last = 0;
  const tick = (t) => { if (last && t - last > 34) B.late.push([Math.round(last), Math.round(t - last)]); last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick); })()`;

(async () => {
  const o = parseArgs(process.argv.slice(2));
  let stack = null;
  if (o.stack) {
    stack = await startStack({ apiPort: null, vitePort: null });
    o.base = `http://127.0.0.1:${stack.vitePort}`;
  }
  const chrome = await launch({ ...(o.phone ?? { width: 1920, height: 1080 }) });
  const fights = [];
  try {
    if (o.phone) {
      await chrome.send("Emulation.setDeviceMetricsOverride", { ...o.phone, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: "landscapePrimary", angle: 90 } });
      await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    }
    await chrome.goto(o.base + "/", 1000);
    await chrome.eval(`localStorage.clear(); fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>localStorage.setItem("hc_session",j.token))`);
    await chrome.goto(o.base + "/", 1000);
    if (!(await chrome.waitFor(`window.__app && window.__app.phase() === "home" && !document.querySelector(".loading")`, 120000))) throw new Error("the village never came");
    await sleep(6000); // the village's own start, the map's background boot
    if (o.cpuThrottle > 1) await chrome.send("Emulation.setCPUThrottlingRate", { rate: o.cpuThrottle });
    await chrome.eval(BEAT);
    for (let n = 1; n <= o.fights; n++) {
      const t0 = await chrome.eval(`(window.__t0 = performance.now(), window.__app.startBattle(${JSON.stringify(o.dungeon)}, null), window.__t0)`);
      if (!(await chrome.waitFor(`window.__app.phase() === "battle" && window.__app.battle() && !document.querySelector(".loading")`, 120000, 20))) throw new Error(`fight ${n}: the cover never went`);
      const shown = await chrome.eval(`performance.now()`);
      await sleep(3000);
      const late = await chrome.eval(`window.__beat.late.filter(([t]) => t >= ${shown} && t < ${shown} + 3000).map(([, d]) => d)`);
      const fight = { n, coverMs: Math.round(shown - t0), late50: late.filter((d) => d > 50).length, worstFrame: Math.max(0, ...late) };
      fights.push(fight);
      console.log(`fight ${n}: cover ${fight.coverMs} ms; first 3 s: worst frame ${fight.worstFrame} ms, ${fight.late50} over 50 ms`);
      await chrome.eval(`window.__app.forfeitPve()`);
      if (!(await chrome.waitFor(`document.querySelector(".pbtn.cont")`, 60000))) throw new Error(`fight ${n}: no defeat chest after the forfeit`);
      await sleep(1500);
      await chrome.eval(`document.querySelector(".pbtn.cont").click()`);
      if (!(await chrome.waitFor(`window.__app.phase() === "home" && !document.querySelector(".loading")`, 60000))) throw new Error(`fight ${n}: not back in the village`);
      await sleep(4000);
    }
  } finally {
    await chrome.close();
    if (stack) await stack.stop();
  }
  if (o.out) fs.writeFileSync(o.out, JSON.stringify({ options: { phone: o.phone, cpuThrottle: o.cpuThrottle, dungeon: o.dungeon }, fights }, null, 1));
})().catch((e) => { console.error(e.message || e); process.exit(1); });
