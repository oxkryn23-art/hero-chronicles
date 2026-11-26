/**
 * flight.cjs - the camera's move between the village and the world map (world/
 * villageFly.js), played through the real buttons: press to rest per direction,
 * every frame under it, and a shot at each stage. Metrics alone are not enough here:
 * a version with perfect numbers once drew black where the village belongs, so look
 * at the shots.
 *
 *   node tools/adventure_map/flight.cjs --stack [--size 1920x1080] [--rounds 8] [--fresh 5] [--shots DIR]
 *
 * --fresh N: N more cold pages, each with its first flight only: what a player meets once.
 *
 * Shots are JPEG: a PNG capture stalls with the map on screen.
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack, pickFreePort } = require("../tutorial_walk/walk.cjs");

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i < 0 ? dflt : process.argv[i + 1]; };
const [w, h] = arg("--size", "1920x1080").split("x").map(Number);
const rounds = Number(arg("--rounds", 8));
const shots = arg("--shots", null);

// from the press: every frame, until the move has rested (mapFlying is not reachable
// from here, so: the map's layer and the stage's visibility say where it is)
const ARM = `(() => {
  const s = window.__fl = { frames: [], last: 0, on: true, press: 0 };
  window.addEventListener("pointerup", () => { s.press = performance.now(); }, { once: true, capture: true });
  const f = (t) => { if (!s.on) return; if (s.press && s.last) s.frames.push([Math.round(t - s.press), Math.round((t - s.last) * 10) / 10]); s.last = t; requestAnimationFrame(f); };
  requestAnimationFrame(f);
  s.long = []; s.po = new PerformanceObserver((l) => { for (const e of l.getEntries()) if (s.press) s.long.push([Math.round(e.startTime - s.press), Math.round(e.duration)]); });
  s.po.observe({ entryTypes: ["longtask"] });
  return 1;
})()`;
const FLYING = `window.__worldmap.scene._busy === true`;

async function press(c, x, y) {
  const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount });
  await m("mouseMoved"); await sleep(40);
  await m("mousePressed", "left", 1, 1); await sleep(20);
  await m("mouseReleased", "left", 0, 1);
}
const centre = (c, sel) => c.eval(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.getBoundingClientRect().width>0 && x.textContent.trim().toLowerCase().startsWith("village") || ${JSON.stringify(sel)}===".tapestry");const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);

async function leg(c, sel, shotAt) {
  const [x, y] = await centre(c, sel);
  await c.eval(ARM);
  const t0 = Date.now();
  await press(c, x, y);
  // the move starts within a few frames of the press, and ends when the scene takes input again
  await c.waitFor(FLYING, 2000, 2);
  const stamps = [];
  for (const ms of shotAt) {
    await sleep(Math.max(0, ms - (Date.now() - t0)));
    stamps.push(await shotAt.take?.(ms));
  }
  await c.waitFor(`!(${FLYING})`, 8000, 2);
  const settled = Date.now() - t0;
  await sleep(120);
  const d = await c.eval(`(()=>{const s=window.__fl;s.on=false;s.po.disconnect();return {frames:s.frames,long:s.long}})()`);
  return { settled, frames: d.frames, long: d.long };
}

(async () => {
  let stop = async () => {};
  let base = arg("--base", null);
  if (process.argv.includes("--stack")) {
    const s = await startStack({ apiPort: null, vitePort: null, stack: true, devTools: true });
    stop = s.stop; base = `http://127.0.0.1:${s.vitePort}`;
    await sleep(1500);
  }
  for (let i = 0; i < Number(arg("--fresh", 0)); i++) await page(base, 1, null, `first flight ${i + 1}`);
  await page(base, rounds, shots, "");
  await stop();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

async function page(base, rounds, shots, label) {
  const c = await launch({ width: w, height: h, port: await pickFreePort() });
  try {
    await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 1, mobile: false });
    await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await c.goto(base + "/", 800);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await c.goto(base + "/", 800);
    if (!(await c.waitFor(`window.__worldmap?.game && !window.__worldmap.game.loop.running`, 120000, 50))) throw new Error("the map never slept");
    await sleep(1200);
    const all = { toMap: [], toVillage: [] };
    const report = (name, r) => {
      const over = r.frames.filter((x) => x[1] > 20);
      console.log(`${name}: press to rest ${r.settled} ms, ${r.frames.length} frames, longest ${Math.max(...r.frames.map((x) => x[1]))} ms, over 20 ms [at, ms] ${JSON.stringify(over)}, long tasks ${JSON.stringify(r.long)}`);
    };
    for (let i = 0; i < rounds; i++) {
      const a = await leg(c, ".tapestry", []);
      report(label || `to the map ${i + 1}`, a); all.toMap.push(a);
      if (label) continue;
      await sleep(500);
      const b = await leg(c, ".pcnav .item", []);
      report(`to the village ${i + 1}`, b); all.toVillage.push(b);
      await sleep(500);
    }
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      const take = async (name) => {
        const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 90 });
        fs.writeFileSync(path.join(shots, `${w}-${name}.jpg`), Buffer.from(r.data, "base64"));
      };
      // Stepping the real move is not possible from outside: a slow flight of 6 s, frozen shots by time.
      await take("0-village");
      for (const [dir, sel] of [["tomap", ".tapestry"], ["toback", ".pcnav .item"]]) {
        const [x, y] = await centre(c, sel);
        await press(c, x, y);
        for (let i = 0; i < 6; i++) { await sleep(55); await take(`${dir}-${i}`); }
        await sleep(1000);
        await take(`${dir}-end`);
      }
    }
    const errs = c.events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
    console.log("page errors:", errs.length ? errs.slice(0, 4).join(" || ").slice(0, 800) : "none");
  } finally { await c.close(); }
}
