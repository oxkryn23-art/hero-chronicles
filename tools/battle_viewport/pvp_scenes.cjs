/**
 * pvp_scenes.cjs - every Arena map (the published Nelychbo scenes the server draws a PvP match's
 * map from, src/game/arenaMap.ts arenaMapPool) in a real casual match on a throwaway stack: each
 * figure's feet and body height as a share of the PICTURE it stands on (the `.ortho-map`
 * element's own rect), read off BattleSpriteScene's own slots, plus its HP bar and click target
 * against its feet. A shot of each map.
 *
 *   node tools/battle_viewport/pvp_scenes.cjs --out DIR --label now --size 1920x1080 --size 1366x768 --phone 844x390
 *
 * Run it from a checkout of any commit: the stack it starts is that checkout's (tutorial_walk's
 * startStack). Two runs - one on a commit before the fight moved into the map's rectangle
 * (eea0376f), one on today's - written to the same DIR give `table.cjs`'s comparison. Shots are
 * JPEG (a PNG capture stalls with the world map on screen).
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack, pickFreePort } = require("../tutorial_walk/walk.cjs");

const REPO = path.resolve(__dirname, "..", "..");
const args = process.argv.slice(2);
const o = { out: null, label: null, sizes: [], only: null, pve: null };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--out") o.out = args[++i];
  else if (a === "--pve") o.pve = args[++i].split(",").map(Number);
  else if (a === "--label") o.label = args[++i];
  else if (a === "--size") o.sizes.push({ size: args[++i], phone: false });
  else if (a === "--phone") o.sizes.push({ size: args[++i], phone: true });
  else if (a === "--only") o.only = args[++i].split(",");
  else throw new Error(`unknown option ${a}`);
}
if (!o.out || !o.label || !o.sizes.length) throw new Error("--out DIR --label NAME --size WxH (or --phone WxH) are needed");
fs.mkdirSync(o.out, { recursive: true });

/** arenaMapPool (src/game/arenaMap.ts), over the release's scenes: one key per distinct picture. */
function arenaPool() {
  const doc = JSON.parse(fs.readFileSync(path.join(REPO, "content", "officialScenes.json"), "utf8"));
  const all = doc.officialScenes || doc;
  const sceneOf = (v) => (v && v.scene && typeof v.scene === "object" ? v.scene : v);
  const count = (v) => (Array.isArray(v) ? v.length : 0);
  const keys = Object.keys(all).filter((k) => /^nelychbo-\d+-\d+$/.test(k))
    .sort((a, b) => { const x = a.split("-").map(Number), y = b.split("-").map(Number); return x[1] - y[1] || x[2] - y[2]; });
  const byBg = new Map();
  for (const k of keys) {
    const s = sceneOf(all[k]);
    if (!s || typeof s.bg !== "string" || !s.bg || !count(s.heroes) || !count(s.enemies)) continue;
    const held = byBg.get(s.bg);
    if (held === undefined || (count(sceneOf(all[held]).enemies) < 4 && count(s.enemies) >= 4)) byBg.set(s.bg, k);
  }
  return [...byBg.values()];
}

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
    if (!s || !u) continue;
    const sx = f.left + s.gx * k, sy = f.top + s.footY * k, bh = s.bodyH * k;
    const el = document.querySelector('.battle .fighter[data-uid="' + id + '"]') || null;
    figs.push({ id, side: u.side, char: sc.sprites.get(id).getData("char"),
      x: (sx - p.left) / p.width, y: (sy - p.top) / p.height, h: bh / p.height,
      px: { x: sx, y: sy, h: bh } });
  }
  // HP bars and click targets in document order, each with the screen point of its centre
  const centre = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, t: r.top, b: r.bottom, w: r.width }; };
  const bars = [...document.querySelectorAll(".battle .fighter .barstack")].map(centre);
  const hits = [...document.querySelectorAll(".battle .hit")].map(centre);
  const skills = [...document.querySelectorAll(".pcb .sk")].map(centre);
  const port = document.querySelector(".battleport"), box = port ? port.getBoundingClientRect() : null;
  return { pic: { l: p.left, t: p.top, w: p.width, h: p.height }, field: { l: f.left, t: f.top, w: f.width, h: f.height },
    view: { w: innerWidth, h: innerHeight }, port: !!port, box: box ? { l: box.left, t: box.top, w: box.width, h: box.height } : null,
    positioned: pic.classList.contains("positioned"), bg: pic.getAttribute("src"), figs, bars, hits, skills };
})()`;

(async () => {
  const pool = arenaPool().filter((k) => !o.only || o.only.includes(k));
  console.log(`${pool.length} arena maps: ${pool.join(" ")}`);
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
      try {
        await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 1, mobile: phone, ...(phone ? { screenOrientation: { type: "landscapePrimary", angle: 90 } } : {}) });
        if (phone) await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
        await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
        await c.goto(base + "/", 800);
        const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
        await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
        await c.goto(base + "/", 800);
        if (!(await c.waitFor(`window.__app && __app.phase() === "home" && !document.querySelector(".battleload")`, 120000))) throw new Error(`${tag}: the village never came up`);
        await sleep(2500); await knight();
        const stageClass = await c.eval(`document.documentElement.className`);
        if (o.pve) {
          // dungeon rows the dev account has open, as tools/battle_viewport/compare.cjs starts them
          result[tag] = { html: stageClass, scenes: {} };
          const dungeonOf = (row) => (row === 8 ? "nelychbo-boss" : row >= 3 ? "nelychbo-2" : "nelychbo-1");
          // the rows before the last asked for, opened as a win opens them: the server's fight wiped with the
          // dev instakill (tools/dungeon_walk clearByInstakill); a fresh dev account has row 1 alone
          for (let row = 1; row < Math.max(...o.pve); row++) {
            const st = await c.eval(`(async()=>{const h={"content-type":"application/json","x-session":localStorage.getItem("hc_session")||""};
              const s=await fetch("/api/battles",{method:"POST",headers:h,body:JSON.stringify({dungeonId:${JSON.stringify(dungeonOf(row))},location:${row},difficulty:"normal"})}).then(r=>r.json());
              if(!s.battleId)return "refused "+JSON.stringify(s).slice(0,120);let st=s.state;
              for(let i=0;i<40&&st.status==="awaiting";i++){const r=await fetch("/api/battles/"+s.battleId+"/instakill",{method:"POST",headers:h}).then(r=>r.json());st=r.state??r;}
              return st.status==="finished"?st.result.outcome:"unfinished"})()`);
            console.log(`${tag} row ${row} opened: ${st}`);
          }
          await c.goto(base + "/", 800);
          await c.waitFor(`window.__app && __app.phase() === "home" && !document.querySelector(".battleload")`, 120000);
          await sleep(2500); await knight();
          for (const row of o.pve) {
            const id = dungeonOf(row);
            await c.eval(`void __app.startBattle(${JSON.stringify(id)}, { region: "nelychbo", location: ${row} }, "normal", "nightfallen")`);
            if (!(await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro") && window.__battleSprites && __battleSprites.scene() && __battleSprites.scene().sprites.size >= 2`, 120000))) { console.log(`${tag} row ${row}: refused`); continue; }
            await c.waitFor(`document.querySelectorAll(".pcb .sk").length > 0 || !document.querySelector(".battleport")`, 20000);
            await sleep(2500);
            const key = `pve-${row}-1`;
            const m = await c.eval(MEASURE);
            result[tag].scenes[key] = m;
            const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 88 }).catch(() => null);
            if (r && r.data) fs.writeFileSync(path.join(o.out, `${o.label}-${tag}-${key}.jpg`), Buffer.from(r.data, "base64"));
            console.log(`${tag} ${key}: ${m ? m.figs.length + " figures, picture " + Math.round(m.pic.w) + "x" + Math.round(m.pic.h) : "NOT MEASURED"}`);
            await c.eval(`void __app.forfeitPve()`);
            await c.waitFor(`!!document.querySelector(".chestreward .pbtn")`, 30000);
            await sleep(600);
            await c.eval(`[...document.querySelectorAll(".chestreward .pbtn")].find(b=>/Continue/i.test(b.textContent))?.click()`);
            await c.waitFor(`__app.phase() !== "battle"`, 20000);
            await sleep(1500); await knight();
          }
          continue;
        }
        await c.eval(`void __app.casualStart("easy")`);
        if (!(await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro") && window.__battleSprites && __battleSprites.scene() && __battleSprites.scene().sprites.size >= 8`, 120000))) throw new Error(`${tag}: the casual match never drew its eight figures`);
        await sleep(2500);
        result[tag] = { html: stageClass, scenes: {} };
        for (const key of pool) {
          await c.eval(`__app.showArenaScene(${JSON.stringify(key)})`);
          await c.waitFor(`(() => { const p = document.querySelector(".battle .ortho-map"); return !!p && p.classList.contains("positioned") && p.complete; })()`, 20000);
          await sleep(1600);
          const m = await c.eval(MEASURE);
          result[tag].scenes[key] = m;
          const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 88 }).catch(() => null);
          if (r && r.data) fs.writeFileSync(path.join(o.out, `${o.label}-${tag}-${key}.jpg`), Buffer.from(r.data, "base64"));
          console.log(`${tag} ${key}: ${m ? m.figs.length + " figures, picture " + Math.round(m.pic.w) + "x" + Math.round(m.pic.h) + (m.port ? " in the box" : " whole window") : "NOT MEASURED"}`);
        }
        await c.eval(`void __app.pvpForfeit()`).catch(() => {});
        await sleep(1500);
      } finally {
        await c.close?.();
      }
    }
  } finally {
    fs.writeFileSync(path.join(o.out, `${o.label}.json`), JSON.stringify(result, null, 1));
    await s.stop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
