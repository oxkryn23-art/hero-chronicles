/**
 * region_box.cjs - the PC region's screen in the world map's rectangle (world/isleFrame.ts regionBox),
 * beside the map and a fight in one window: the same rectangle for all three, the camera against the
 * pins' box, the map covering the box, the chat folded and back, every pin (in every look) against the
 * chat's button, the bars, the menu and the box's edges, each tooltip against the box, the smallest
 * text; a shot of each, and with --frames the move there and back.
 * Exits 1 on a difference.
 *
 *   node tools/adventure_map/region_box.cjs --stack --size 1366x768 --out DIR [--frames] [--region hellvorge]
 *
 * Shots are JPEG: a PNG capture stalls with the map on screen.
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack, pickFreePort } = require("../tutorial_walk/walk.cjs");

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i < 0 ? dflt : process.argv[i + 1]; };
const size = arg("--size", "1920x1080");
const [w, h] = size.split("x").map(Number);
const out = arg("--out", ".");
const wantFrames = process.argv.includes("--frames");
const other = arg("--region", null);
fs.mkdirSync(out, { recursive: true });

const SCENE = `window.__worldmap.scene`;
const box = (s) => `(()=>{const e=document.querySelector(${JSON.stringify(s)});if(!e)return null;const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom}})()`;
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const near = (a, b, px = 0.51) => a && b && ["l", "t", "r", "b"].every((k) => Math.abs(a[k] - b[k]) <= px);
const str = (b) => (b ? [b.l, b.t, b.r, b.b].map((v) => Math.round(v * 10) / 10).join(",") : "none");

/** Whatever a pin draws, each look forced on it in turn, the tooltips shown. */
const PINS = `(()=>{
  const out=[];
  const pins=[...document.querySelectorAll(".isle.over .pin")];
  const was=pins.map((p)=>p.className);
  for(const look of ["cur","lock","done"]){
    pins.forEach((p)=>{ p.classList.remove("cur","lock","done"); p.classList.add(look); });
    pins.forEach((p,i)=>{
      const parts=[p.querySelector(".gem"),p.querySelector(".nm")].filter(Boolean);
      let l=1e9,t=1e9,r=-1e9,b=-1e9;
      for(const e of parts){const q=e.getBoundingClientRect();l=Math.min(l,q.left);t=Math.min(t,q.top);r=Math.max(r,q.right);b=Math.max(b,q.bottom);}
      // a locked pin's tooltip is only in the page while the row is shut: every pin's, drawn by the same rule, measured off the shut ones
      const tip=p.querySelector(".locktip")?.getBoundingClientRect();
      out.push({i:i+1,look,l,t,r,b,tip:tip?{l:tip.left,t:tip.top,r:tip.right,b:tip.bottom}:null,nm:parseFloat(getComputedStyle(p.querySelector(".nm")).fontSize)*p.getBoundingClientRect().width/p.offsetWidth});
    });
  }
  pins.forEach((p,i)=>{ p.className=was[i]; });
  return out;
})()`;
const FRAMING = `(()=>{const s=${SCENE},cam=s.cameras.main,m=s.map,W=cam.width,H=cam.height;
  const x0=m.x-m.displayWidth/2,y0=m.y-m.displayHeight/2;
  const sx=(x)=>(x-(cam.scrollX+W/2))*cam.zoom+W/2, sy=(y)=>(y-(cam.scrollY+H/2))*cam.zoom+H/2;
  const r=document.querySelector(".isleimg")?.getBoundingClientRect();
  return {camera:{l:sx(x0),t:sy(y0),r:sx(x0+m.displayWidth),b:sy(y0+m.displayHeight)},pins:r?{l:r.left,t:r.top,r:r.right,b:r.bottom}:null}})()`;
const TEXT = `(()=>{const seen={};for(const s of [".rmtitle",".rmrowtitle",".rmdropinfo span",".rmdiff span",".rmcost",".rmbattle span",".pin .nm"]){const e=document.querySelector(s);if(!e)continue;const k=e.getBoundingClientRect().height/(e.offsetHeight||1);seen[s]=Math.round(parseFloat(getComputedStyle(e).fontSize)*k*10)/10;}return seen})()`;

(async () => {
  const s = await startStack({ apiPort: null, vitePort: null, stack: true, devTools: true });
  const base = `http://127.0.0.1:${s.vitePort}`;
  await sleep(1500);
  const c = await launch({ width: w, height: h, port: await pickFreePort() });
  const shot = async (n) => {
    const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 85 }).catch(() => null);
    if (r?.data) fs.writeFileSync(path.join(out, `${size}-${n}.jpg`), Buffer.from(r.data, "base64")); else console.log("no shot", n);
  };
  const press = async (x, y) => {
    const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount });
    await m("mouseMoved"); await sleep(60); await m("mousePressed", "left", 1, 1); await sleep(20); await m("mouseReleased", "left", 0, 1);
  };
  const plaque = (id) => c.eval(`(()=>{const s=${SCENE},cam=s.cameras.main,h=s.plaques[${JSON.stringify(id)}].hit;return [Math.round((h.x-cam.scrollX-cam.width/2)*cam.zoom+cam.width/2),Math.round((h.y-cam.scrollY-cam.height/2)*cam.zoom+cam.height/2)]})()`);
  try {
    await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 1, mobile: false });
    await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await c.goto(base + "/", 800);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await c.goto(base + "/", 800);
    if (!(await c.waitFor(`window.__worldmap?.game && !window.__worldmap.game.loop.running`, 120000, 50))) throw new Error("the map never slept");
    await sleep(1200);
    await c.eval(`void __app.nav("dungeons")`);
    await sleep(1500);
    const id = other ?? "nelychbo";
    await c.eval(`(${SCENE}.locked.delete(${JSON.stringify(id)}), ${SCENE}.applyLocked(), 1)`);
    const rect = { l: 220, t: 76, r: w, b: h };
    await shot("1-map");

    // the move there
    const [px, py] = await plaque(id);
    let seen = c.events.length, t0 = 0, kept = 0;
    const frames = path.join(out, `${size}-frames`);
    const drain = async () => {
      for (; seen < c.events.length; seen++) {
        const e = c.events[seen];
        if (e.method !== "Page.screencastFrame") continue;
        const ms = e.params.metadata.timestamp * 1000;
        t0 = t0 || ms;
        fs.writeFileSync(path.join(frames, `${String(Math.round(ms - t0)).padStart(6, "0")}.jpg`), Buffer.from(e.params.data, "base64"));
        kept++;
        await c.send("Page.screencastFrameAck", { sessionId: e.params.sessionId });
      }
    };
    const until = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { await drain(); await sleep(8); } };
    if (wantFrames) {
      fs.mkdirSync(frames, { recursive: true });
      await c.send("Page.startScreencast", { format: "jpeg", quality: 75, maxWidth: 960, everyNthFrame: 1 });
      await until(300);
    }
    await press(px, py);
    if (wantFrames) await until(2200);
    await c.waitFor(`!!document.querySelector(".regionmenu") && ${SCENE}._busy !== true`, 15000, 20);
    await sleep(700);

    const wrap = await c.eval(box(".regionwrap"));
    check(near(wrap, rect), `the region's screen stands in the map's rectangle: ${str(wrap)} against ${str(rect)}`);
    const menu = await c.eval(box(".regionmenu"));
    check(menu.l >= rect.l && menu.r <= rect.r && menu.t >= rect.t && menu.b <= rect.b, `the menu in the box: ${str(menu)}`);
    const back = await c.eval(box(".backbtn"));
    check(back.t >= rect.t && back.r <= rect.r, `the back arrow in the box: ${str(back)}`);
    check((await c.eval(`!!document.querySelector(".pcnav") && !!document.querySelector(".pctop")`)), "the side menu and the top bar stand");
    const nav = await c.eval(box(".pcnav")), top = await c.eval(box(".pctop"));
    const chat = await c.eval(box(".chatreopen"));
    console.log(`     nav ${str(nav)} top ${str(top)} chat's button ${str(chat)} menu ${str(menu)} back ${str(back)}`);
    check(!!chat && !(await c.eval(`!!document.querySelector(".chatbox")`)), "the chat stands folded to its button");
    const hit = await c.eval(`(()=>{const b=document.querySelector(".chatreopen").getBoundingClientRect();const e=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return !!e&&!!e.closest(".chatreopen")})()`);
    check(hit, "a press on its button reaches it");
    console.log("     smallest text", JSON.stringify(await c.eval(TEXT)));
    await shot("2-region");

    if (!other) {
      const fr = await c.eval(FRAMING);
      check(near(fr.camera, fr.pins, 0.6), `the flight lands on the pins' box: camera ${str(fr.camera)} pins ${str(fr.pins)}`);
      check(fr.camera.l <= rect.l && fr.camera.t <= rect.t && fr.camera.r >= rect.r && Math.abs(fr.camera.b - rect.b) < 0.6, "the map covers the box, its foot on the box's bottom");
      const pins = await c.eval(PINS);
      const touch = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
      let worstNm = 99;
      for (const p of pins) {
        const name = `pin ${p.i} (${p.look})`;
        if (chat && touch(p, chat)) check(false, `${name} stands under the chat's button`);
        if (touch(p, menu)) check(false, `${name} stands under the menu`);
        if (p.l < rect.l || p.t < rect.t || p.r > rect.r || p.b > rect.b) check(false, `${name} leaves the box: ${str(p)}`);
        if (p.tip && (p.tip.l < rect.l || p.tip.t < rect.t || p.tip.r > rect.r || p.tip.b > rect.b)) check(false, `${name}'s tooltip leaves the box: ${str(p.tip)}`);
        worstNm = Math.min(worstNm, p.nm);
      }
      check(pins.length === 24, `${pins.length} pin looks gone over`);
      check(worstNm >= 11.9, `a pin's name on screen: ${worstNm.toFixed(1)} px`);
    }
    // the Drop Info
    await c.eval(`(document.querySelector(".rmdropinfo").click(),1)`);
    await sleep(600);
    const drop = await c.eval(box(".veil .panel"));
    check(!!drop && drop.l >= rect.l && drop.r <= rect.r && drop.t >= rect.t && drop.b <= rect.b, `Drop Info in the box: ${str(drop)}`);
    await shot("3-dropinfo");
    await c.eval(`(document.querySelector(".veil .ok").click(),1)`);
    await sleep(300);

    // and back, then the fight
    await c.eval(`(document.querySelector(".backbtn").click(),1)`);
    if (wantFrames) { await until(1700); await c.send("Page.stopScreencast"); await drain(); console.log(`${kept} frames in ${frames}`); }
    await c.waitFor(`${SCENE}._busy !== true && !document.querySelector(".regionwrap")`, 8000, 20);
    await sleep(600);
    check(await c.eval(`!!document.querySelector(".chatbox")`), "the chat is back open on the map");
    await shot("4-map-again");
    if (!other) {
      await c.eval(`void __app.startBattle("nelychbo-1", { region: "nelychbo", location: 1 }, "normal", "nightfallen")`);
      await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro")`, 60000);
      await sleep(1500);
      const port = await c.eval(box(".battleport"));
      check(near(port, rect), `the fight stands in the same box: ${str(port)}`);
      await shot("5-fight");
    }
    const errs = c.events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
    check(!errs.length, `page errors: ${errs.length ? errs.slice(0, 3).join(" || ").slice(0, 600) : "none"}`);
  } finally { await c.close(); await s.stop(); }
  console.log(fails.length ? `${fails.length} FAILED` : "all held");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
