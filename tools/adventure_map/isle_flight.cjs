/**
 * isle_flight.cjs - the camera's flight from the PC world map onto Nelychbo and back
 * (Start.js camGlide), played through the real plaque and the real way back: every frame
 * from the press to rest, the close-up's numbers against the pins' box, how each pin stands
 * against the plaque's name, and a series of shots.
 *
 *   node tools/adventure_map/isle_flight.cjs --stack [--size 1920x1080] [--rounds 5] [--shots DIR] [--frames DIR]
 *
 * --frames: the whole move there and back as the browser's own screencast, JPEG files named by ms.
 * Shots are JPEG: a PNG capture stalls with the map on screen.
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack, pickFreePort } = require("../tutorial_walk/walk.cjs");

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i < 0 ? dflt : process.argv[i + 1]; };
const [w, h] = arg("--size", "1920x1080").split("x").map(Number);
const rounds = Number(arg("--rounds", 5));
const shots = arg("--shots", null);
const framesDir = arg("--frames", null);

const ARM = `(() => {
  const s = window.__fl = { frames: [], last: 0, on: true, press: performance.now(), long: [] };
  const f = (t) => { if (!s.on) return; const z = window.__worldmap.scene.cameras.main.zoom; if (s.last) s.frames.push([Math.round(t - s.press), Math.round((t - s.last) * 10) / 10, z !== s.z ? 1 : 0]); s.z = z; s.last = t; requestAnimationFrame(f); };
  requestAnimationFrame(f);
  s.po = new PerformanceObserver((l) => { for (const e of l.getEntries()) s.long.push([Math.round(e.startTime - s.press), Math.round(e.duration)]); });
  s.po.observe({ entryTypes: ["longtask"] });
  return 1;
})()`;
const SCENE = `window.__worldmap.scene`;

async function click(c, x, y) {
  const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount });
  await m("mouseMoved"); await sleep(60);
  await m("mousePressed", "left", 1, 1); await sleep(20);
  await m("mouseReleased", "left", 0, 1);
}

/** The plaque on screen, through the scene's own camera. */
const plaqueAt = (c, id) => c.eval(`(()=>{const s=${SCENE},cam=s.cameras.main,h=s.plaques.${id}.hit;
  return [Math.round((h.x-cam.scrollX-cam.width/2)*cam.zoom+cam.width/2),Math.round((h.y-cam.scrollY-cam.height/2)*cam.zoom+cam.height/2)]})()`);

/** Where the map's box stands under the camera, and the pins' box. */
const FRAMING = `(()=>{const s=${SCENE},cam=s.cameras.main,m=s.map,W=cam.width,H=cam.height;
  const x0=m.x-m.displayWidth/2,y0=m.y-m.displayHeight/2;
  const sx=(x)=>(x-(cam.scrollX+W/2))*cam.zoom+W/2, sy=(y)=>(y-(cam.scrollY+H/2))*cam.zoom+H/2;
  const r=document.querySelector(".isleimg")?.getBoundingClientRect();
  return {camera:{l:sx(x0),b:sy(y0+m.displayHeight),w:m.displayWidth*cam.zoom,zoom:cam.zoom},pins:r?{l:r.left,b:r.bottom,w:r.width}:null}})()`;

async function leg(c, go) {
  await c.eval(ARM);
  const t0 = Date.now();
  await go();
  await c.waitFor(`${SCENE}._busy === true`, 2000, 2);
  await c.waitFor(`${SCENE}._busy !== true`, 8000, 2);
  const settled = Date.now() - t0;
  await sleep(450);
  const d = await c.eval(`(()=>{const s=window.__fl;s.on=false;s.po.disconnect();return {frames:s.frames,long:s.long}})()`);
  return { settled, frames: d.frames, long: d.long };
}

const report = (name, r) => {
  const short = (x) => [x[0], x[1]];
  const moving = r.frames.filter((x) => x[2]);
  const over = moving.filter((x) => x[1] > 20);
  console.log(`${name}: to rest ${r.settled} ms, ${moving.length} frames moving, from ${moving[0]?.[0]} to ${moving.at(-1)?.[0]} ms, longest of them ${Math.max(...moving.map((x) => x[1]))} ms, MOVING over 20 ms [at, ms] ${JSON.stringify(over.map(short))}; standing still over 20 ms ${JSON.stringify(r.frames.filter((x) => !x[2] && x[1] > 20).map(short))}, long tasks ${JSON.stringify(r.long)}`);
  return over;
};

(async () => {
  let stop = async () => {};
  let base = arg("--base", null);
  if (process.argv.includes("--stack")) {
    const s = await startStack({ apiPort: null, vitePort: null, stack: true, devTools: true });
    stop = s.stop; base = `http://127.0.0.1:${s.vitePort}`;
    await sleep(1500);
  }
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
    // the map, through the tapestry
    const tap = await c.eval(`(()=>{const r=document.querySelector(".tapestry").getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
    await click(c, tap[0], tap[1]);
    await sleep(1500);
    if (!(await c.eval(`!${SCENE}.locked.has("nelychbo")`))) {
      await c.eval(`(${SCENE}.locked.delete("nelychbo"), ${SCENE}.applyLocked(), 1)`);
    }

    let worst = 0;
    for (let i = 0; i < rounds; i++) {
      const [x, y] = await plaqueAt(c, "nelychbo");
      const a = await leg(c, () => click(c, x, y));
      for (const f of report(`to the island ${i + 1}`, a)) worst = Math.max(worst, f[1]);
      await sleep(400);
      const fr = await c.eval(FRAMING);
      console.log(`  framing: camera ${JSON.stringify(fr.camera)} pins ${JSON.stringify(fr.pins)}`);
      if (fr.pins) console.log(`  off by px: left ${(fr.camera.l - fr.pins.l).toFixed(2)}, bottom ${(fr.camera.b - fr.pins.b).toFixed(2)}, width ${(fr.camera.w - fr.pins.w).toFixed(2)}`);
      const b = await leg(c, () => c.eval(`(document.querySelector(".backbtn").click(),1)`));
      for (const f of report(`back to the map ${i + 1}`, b)) worst = Math.max(worst, f[1]);
      await sleep(500);
    }
    console.log(`worst moving frame over 20 ms across the rounds: ${worst || "none"}`);

    if (framesDir) {
      fs.mkdirSync(framesDir, { recursive: true });
      let seen = c.events.length, t0 = 0, kept = 0;
      const drain = async () => {
        for (; seen < c.events.length; seen++) {
          const e = c.events[seen];
          if (e.method !== "Page.screencastFrame") continue;
          const ms = e.params.metadata.timestamp * 1000;
          t0 = t0 || ms;
          fs.writeFileSync(path.join(framesDir, `${String(Math.round(ms - t0)).padStart(6, "0")}.jpg`), Buffer.from(e.params.data, "base64"));
          kept++;
          await c.send("Page.screencastFrameAck", { sessionId: e.params.sessionId });
        }
      };
      const until = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { await drain(); await sleep(8); } };
      await c.send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: 960, everyNthFrame: 1 });
      await until(300);
      const [x, y] = await plaqueAt(c, "nelychbo");
      await click(c, x, y);
      await until(2200);
      await c.eval(`(document.querySelector(".backbtn").click(),1)`);
      await until(1700);
      await c.send("Page.stopScreencast");
      await drain();
      console.log(`${kept} screencast frames in ${framesDir}`);
    }

    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      const take = async (name) => {
        const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
        fs.writeFileSync(path.join(shots, `${w}-${name}.jpg`), Buffer.from(r.data, "base64"));
      };
      // Stills of the very same move: the camera's clock frozen at each stage, then the end of it.
      await take("0-map");
      const [x, y] = await plaqueAt(c, "nelychbo");
      await click(c, x, y);
      for (let i = 1; i <= 8; i++) { await take(`in-${i}`); }
      await c.waitFor(`${SCENE}._busy !== true`, 8000, 2);
      await sleep(500);
      await take("in-end");
      await c.eval(`(document.querySelector(".backbtn").click(),1)`);
      for (let i = 1; i <= 6; i++) { await take(`out-${i}`); }
      await c.waitFor(`${SCENE}._busy !== true`, 8000, 2);
      await sleep(400);
      await take("out-end");
    }
    const errs = c.events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
    console.log("page errors:", errs.length ? errs.slice(0, 4).join(" || ").slice(0, 800) : "none");
  } finally { await c.close(); await stop(); }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
