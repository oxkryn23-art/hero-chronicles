// beside.cjs - the world map, the fight's loading screen, the fight and its result at one window size, with the
// rectangle and the UI around each measured: they must be the same (web/src/lib/combat/battlePort.ts). Also presses
// the map the moment the village is up, and says whether its cover came and how long it stood.
//   node tools/battle_viewport/beside.cjs BASE OUT_DIR 1366x768
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const [, , base, out, size] = process.argv;
const [width, height] = size.split("x").map(Number);
fs.mkdirSync(out, { recursive: true });
const UI = `(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round).join(","); };
  const map = window.__worldmap?.scene?.cameras?.main;
  return { pctop: r(".pctop"), pcnav: r(".pcnav"), chat: r(".chatbox"), port: r(".battleport"), mapCover: r(".maploading"), result: r(".chestreward .panel"), chatBtn: r(".chatreopen"), mapView: map && getComputedStyle(document.querySelector(".maplayer")).visibility === "visible" ? [map.x, map.y, map.width, map.height].map(Math.round).join(",") : null }; })()`;
(async () => {
  const c = await launch({ width, height, port: 9300 + Math.floor(Math.random() * 180) });
  const shot = async (n) => { const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 82 }).catch(() => null); if (r?.data) fs.writeFileSync(path.join(out, `${size}-${n}.jpg`), Buffer.from(r.data, "base64")); else console.log("no shot", n); };
  const click = async (x, y) => { const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount }); await m("mouseMoved"); await sleep(60); await m("mousePressed", "left", 1, 1); await sleep(20); await m("mouseReleased", "left", 0, 1); };
  const knight = async () => { for (let i = 0; i < 12; i++) { if (!(await c.eval(`!!document.querySelector(".dlg")`))) return; await click(width / 2, height / 2); await sleep(350); } };
  const log = async (n) => console.log(size, n, JSON.stringify(await c.eval(UI)));
  try {
    await c.goto(base + "/", 500);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await c.goto(base + "/", 300);
    await c.waitFor(`window.__app && __app.phase() === "home" && !document.querySelector(".battleload")`, 90000, 40);
    // the press the moment the village is up: before the map's background boot has finished
    const t0 = Date.now();
    await c.eval(`void __app.nav("dungeons")`);
    await sleep(350);
    const covered = await c.eval(`!!document.querySelector(".maploading")`);
    console.log(size, "map pressed at once: cover", covered);
    await log("map-cover");
    await shot("map-cover");
    await c.waitFor(`!document.querySelector(".maploading")`, 60000, 50);
    console.log(size, "cover gone after", Date.now() - t0, "ms");
    await c.eval(`__app.closeScreen()`); await sleep(1500);
    await c.eval(`void __app.nav("dungeons")`);
    await sleep(120);
    console.log(size, "map pressed again: cover", await c.eval(`!!document.querySelector(".maploading")`));
    await sleep(1500);
    await knight();
    await log("map"); await shot("1-map");
    await c.eval(`void __app.startBattle("nelychbo-1", { region: "nelychbo", location: 1 }, "normal", "nightfallen")`);
    await sleep(260);
    await log("loading"); await shot("2-loading");
    await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload") && !!document.querySelector(".locintro .card")`, 60000);
    await sleep(800); await shot("3-card");
    await c.waitFor(`!document.querySelector(".locintro")`, 15000);
    await sleep(1500);
    await log("fight"); await shot("4-fight");
    await c.eval(`__app.forfeitPve()`);
    await c.waitFor(`!!document.querySelector(".chestreward .splash")`, 15000);
    await sleep(700); await shot("5-defeat");
    await c.waitFor(`!!document.querySelector(".chestreward .pbtn")`, 25000);
    await sleep(800);
    await log("result"); await shot("6-result");
    await c.eval(`[...document.querySelectorAll(".chestreward .pbtn")].find(b=>/Continue/i.test(b.textContent))?.click()`);
    await c.waitFor(`__app.phase() === "home"`, 15000);
    await sleep(800); await knight();
    await log("back"); await shot("7-back");
  } catch (e) { console.log("ERR", e.message); await shot("error"); }
  await c.close();
})();
