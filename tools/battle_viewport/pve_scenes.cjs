/**
 * pve_scenes.cjs - every published Nelychbo dungeon scene (content/officialScenes.json
 * `nelychbo-<row>-<wave>`) in a real fight, wave by wave: each figure's feet and body height as a
 * share of the PICTURE it stands on (the `.ortho-map` element's own rect), read off
 * BattleSpriteScene's own slots, plus its HP bar and click target against its feet, and the skill
 * buttons. A shot of every wave. The pvp_scenes.cjs of the dungeons.
 *
 *   node tools/battle_viewport/pve_scenes.cjs --out DIR --label now --size 1920x1080 --size 1366x768 --phone 844x390
 *
 * Run it from a checkout of any commit: the stack it starts is that checkout's (tutorial_walk's
 * startStack), on a DEV_TOOLS dev account. Each row is opened as a win opens it (the server's dev
 * instakill, as dungeon_walk's clearByInstakill), then played: a wave is measured once it stands
 * still, and `__app.instakill` (the HUD's KILL) wipes it for the next one. A commit older than
 * __app.instakill needs that one word added to App.svelte's __app for the run. Two runs into the
 * same DIR give pvp_table.cjs's comparison (`--pve`). Shots are JPEG (a PNG capture stalls with the
 * world map on screen).
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack, pickFreePort } = require("../tutorial_walk/walk.cjs");

const REPO = path.resolve(__dirname, "..", "..");
const args = process.argv.slice(2);
const o = { out: null, label: null, sizes: [], rows: null, shots: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--out") o.out = args[++i];
  else if (a === "--label") o.label = args[++i];
  else if (a === "--size") o.sizes.push({ size: args[++i], phone: false });
  else if (a === "--phone") o.sizes.push({ size: args[++i], phone: true });
  else if (a === "--rows") o.rows = args[++i].split(",").map(Number);
  else if (a === "--no-shots") o.shots = false;
  else throw new Error(`unknown option ${a}`);
}
if (!o.out || !o.label || !o.sizes.length) throw new Error("--out DIR --label NAME --size WxH (or --phone WxH) are needed");
fs.mkdirSync(o.out, { recursive: true });

const doc = JSON.parse(fs.readFileSync(path.join(REPO, "content", "officialScenes.json"), "utf8"));
const ALL = doc.officialScenes || doc;
const sceneOf = (v) => (v && v.scene && typeof v.scene === "object" ? v.scene : v);
const published = (k) => { const s = ALL[k] && sceneOf(ALL[k]); return !!s && typeof s.bg === "string" && !!s.bg && ((s.heroes || []).length || (s.enemies || []).length); };
const ROWS = o.rows || [1, 2, 3, 4, 5, 6, 7, 8];
const dungeonOf = (row) => (row === 8 ? "nelychbo-boss" : row >= 3 ? "nelychbo-2" : "nelychbo-1");

/** Every figure against the picture: feet x, feet y, body height, as shares of the picture's width and height. */
const MEASURE = `(() => {
  const sc = window.__battleSprites && window.__battleSprites.scene();
  const pic = document.querySelector(".battle .ortho-map");
  const field = document.querySelector(".battle .field");
  if (!sc || !pic || !field) return null;
  const p = pic.getBoundingClientRect(), f = field.getBoundingClientRect();
  const k = f.height / 1080;
  const units = sc.lastUnits || [];
  const figs = [];
  for (const id of sc.sprites.keys()) {
    const s = sc._slot(id); const u = units.find((x) => x.id === id);
    if (!s || !u || u.dead) continue;
    const sx = f.left + s.gx * k, sy = f.top + s.footY * k, bh = s.bodyH * k;
    const el = document.querySelector('.battle .fighter[data-unit-id="' + id + '"]');
    figs.push({ id, side: u.side, char: sc.sprites.get(id).getData("char"), slot: typeof u.slot === "number" ? u.slot : -1,
      boss: !!el && el.classList.contains("boss"), official: !!el && el.classList.contains("official"),
      x: (sx - p.left) / p.width, y: (sy - p.top) / p.height, h: bh / p.height,
      px: { x: sx, y: sy, h: bh } });
  }
  const centre = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, t: r.top, b: r.bottom, w: r.width }; };
  const bars = [...document.querySelectorAll(".battle .fighter:not(.dead) .barstack")].map(centre);
  const hits = [...document.querySelectorAll(".battle .hit")].map(centre);
  const skills = [...document.querySelectorAll(".pcb .sk")].map(centre);
  const port = document.querySelector(".battleport");
  const box = port ? port.getBoundingClientRect() : null;
  return { pic: { l: p.left, t: p.top, w: p.width, h: p.height }, field: { l: f.left, t: f.top, w: f.width, h: f.height },
    view: { w: innerWidth, h: innerHeight }, port: !!port, box: box ? { l: box.left, t: box.top, w: box.width, h: box.height } : null,
    positioned: pic.classList.contains("positioned"), bg: decodeURIComponent(pic.getAttribute("src") || ""),
    bossbar: !!document.querySelector(".bossbar"), figs, bars, hits, skills };
})()`;

const ENEMIES = `(() => { const sc = window.__battleSprites && window.__battleSprites.scene(); if (!sc) return ""; return (sc.lastUnits || []).filter((u) => u.side === "enemy" && !u.dead).map((u) => u.id).sort().join(","); })()`;
const STILL = `__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro") && !document.querySelector(".travel") && window.__battleSprites && __battleSprites.scene() && __battleSprites.scene().sprites.size >= 2`;

(async () => {
  const s = await startStack({ apiPort: null, vitePort: null, stack: true, devTools: true });
  const base = `http://127.0.0.1:${s.vitePort}`;
  const result = {};
  try {
    for (const { size, phone } of o.sizes) {
      const [w, h] = size.split("x").map(Number);
      const tag = `${phone ? "phone" : "pc"}-${size}`;
      const c = await launch({ width: w, height: h, port: await pickFreePort() });
      const press = async (x, y) => {
        const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount });
        await m("mouseMoved"); await sleep(60); await m("mousePressed", "left", 1, 1); await sleep(20); await m("mouseReleased", "left", 0, 1);
      };
      const knight = async () => { for (let i = 0; i < 12; i++) { if (!(await c.eval(`!!document.querySelector(".dlg")`))) return; await press(w / 2, h / 2); await sleep(350); } };
      const home = async () => {
        await c.goto(base + "/", 800);
        if (!(await c.waitFor(`window.__app && __app.phase() === "home" && !document.querySelector(".battleload")`, 120000))) throw new Error(`${tag}: the village never came up`);
        await sleep(2500); await knight();
      };
      try {
        await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 1, mobile: phone, ...(phone ? { screenOrientation: { type: "landscapePrimary", angle: 90 } } : {}) });
        if (phone) await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
        await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
        await c.goto(base + "/", 800);
        const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
        await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
        // every row before the last asked for, opened as a win opens it
        for (let row = 1; row < Math.max(...ROWS); row++) {
          const st = await c.eval(`(async()=>{const h={"content-type":"application/json","x-session":localStorage.getItem("hc_session")||""};
            const s=await fetch("/api/battles",{method:"POST",headers:h,body:JSON.stringify({dungeonId:${JSON.stringify(dungeonOf(row))},location:${row},difficulty:"normal"})}).then(r=>r.json());
            if(!s.battleId)return "refused "+JSON.stringify(s).slice(0,120);let st=s.state;
            for(let i=0;i<40&&st.status==="awaiting";i++){const r=await fetch("/api/battles/"+s.battleId+"/instakill",{method:"POST",headers:h}).then(r=>r.json());st=r.state??r;}
            return st.status==="finished"?st.result.outcome:"unfinished"})()`);
          if (st !== "win") console.log(`${tag} row ${row} opened: ${st}`);
        }
        await home();
        result[tag] = { html: await c.eval(`document.documentElement.className`), scenes: {} };
        for (const row of ROWS) {
          await c.eval(`void __app.startBattle(${JSON.stringify(dungeonOf(row))}, { region: "nelychbo", location: ${row} }, "normal", "nightfallen")`);
          if (!(await c.waitFor(STILL, 120000))) { console.log(`${tag} row ${row}: never came up`); await home(); continue; }
          if (await c.eval(`typeof __app.instakill !== "function"`)) throw new Error("this build's __app has no instakill - add it to App.svelte's __app for the run");
          for (let wave = 1; wave <= 6; wave++) {
            await c.waitFor(`document.querySelectorAll(".pcb .sk").length > 0 || !document.querySelector(".battleport")`, 20000);
            await sleep(2500);
            const key = `nelychbo-${row}-${wave}`;
            const m = await c.eval(MEASURE);
            if (published(key)) {
              const want = sceneOf(ALL[key]).bg;
              if (m && m.bg !== decodeURIComponent(want)) console.log(`${tag} ${key}: picture ${m.bg} on screen, the scene's is ${want}`);
              result[tag].scenes[key] = m;
              if (o.shots) {
                const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 88 }).catch(() => null);
                if (r && r.data) fs.writeFileSync(path.join(o.out, `${o.label}-${tag}-${key}.jpg`), Buffer.from(r.data, "base64"));
              }
              console.log(`${tag} ${key}: ${m ? m.figs.length + " figures, picture " + Math.round(m.pic.w) + "x" + Math.round(m.pic.h) + (m.port ? " in the box" : " whole window") : "NOT MEASURED"}`);
            }
            const before = await c.eval(ENEMIES);
            await c.eval(`void __app.instakill()`);
            // the next wave on screen (new enemies, the travel overlay gone), or the result
            const next = await c.waitFor(`(() => { if (document.querySelector(".chestreward, .resultlay")) return true; if (!(${STILL})) return false;
              const e = ${ENEMIES}; return e !== "" && e !== ${JSON.stringify(before)}; })()`, 30000);
            if (!next) { console.log(`${tag} ${key}: the next wave never came`); break; }
            if (await c.eval(`!!document.querySelector(".chestreward, .resultlay")`)) break;
          }
          await sleep(800);
          await home();
        }
      } finally {
        await c.close?.();
      }
    }
  } finally {
    fs.writeFileSync(path.join(o.out, `${o.label}.json`), JSON.stringify(result, null, 1));
    await s.stop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
