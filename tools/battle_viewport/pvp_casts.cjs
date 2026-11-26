/**
 * pvp_casts.cjs - a casual match on one Arena map, played by hand as a player plays it: skill 1 by its key, then a
 * press on an opponent's figure, for a few turns. Shots while each cast lands (the target's ring, the effect, the
 * damage number) and every damage number's place against its target's feet, read off the page.
 *
 *   node tools/battle_viewport/pvp_casts.cjs --out DIR --label fix --size 1366x768 --scene nelychbo-8-2 [--turns 4]
 *   node tools/battle_viewport/pvp_casts.cjs --out DIR --label fix --size 1366x768 --pve 8 --wave 3
 *
 * --pve ROW plays that Nelychbo row's dungeon instead (the rows before it opened as a win opens them, the waves
 * before --wave wiped with the dev __app.instakill), on its published scene: nelychbo-ROW-WAVE.
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack, pickFreePort } = require("../tutorial_walk/walk.cjs");

const a = process.argv.slice(2);
const opt = (n, d) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
const pveRow = opt("--pve") ? Number(opt("--pve")) : null, pveWave = Number(opt("--wave", "1"));
const out = opt("--out"), label = opt("--label", "run"), size = opt("--size", "1920x1080"), turns = Number(opt("--turns", "4"));
const scene = pveRow ? `nelychbo-${pveRow}-${pveWave}` : opt("--scene", "nelychbo-8-2");
const dungeonOf = (row) => (row === 8 ? "nelychbo-boss" : row >= 3 ? "nelychbo-2" : "nelychbo-1");
const ENEMIES = `(() => { const sc = window.__battleSprites && window.__battleSprites.scene(); if (!sc) return ""; return (sc.lastUnits || []).filter((u) => u.side === "enemy" && !u.dead).map((u) => u.id).sort().join(","); })()`;
const [w, h] = size.split("x").map(Number);
fs.mkdirSync(out, { recursive: true });

(async () => {
  const s = await startStack({ apiPort: null, vitePort: null, stack: true, devTools: true });
  const c = await launch({ width: w, height: h, port: await pickFreePort() });
  const report = { scene, size, casts: [] };
  try {
    const press = async (x, y) => {
      const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount });
      await m("mouseMoved"); await sleep(60); await m("mousePressed", "left", 1, 1); await sleep(20); await m("mouseReleased", "left", 0, 1);
    };
    const key = async (k) => { await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, text: k }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k }); };
    const shot = async (n) => { const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 88 }).catch(() => null); if (r && r.data) fs.writeFileSync(path.join(out, `${label}-${size}-${scene}-${n}.jpg`), Buffer.from(r.data, "base64")); };
    await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 1, mobile: false });
    const base = `http://127.0.0.1:${s.vitePort}`;
    await c.goto(base + "/", 800);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await c.goto(base + "/", 800);
    await c.waitFor(`window.__app && __app.phase() === "home" && !document.querySelector(".battleload")`, 120000);
    await sleep(2500);
    for (let i = 0; i < 12 && (await c.eval(`!!document.querySelector(".dlg")`)); i++) { await press(w / 2, h / 2); await sleep(350); }
    if (pveRow) {
      for (let row = 1; row < pveRow; row++) {
        await c.eval(`(async()=>{const h={"content-type":"application/json","x-session":localStorage.getItem("hc_session")||""};
          const s=await fetch("/api/battles",{method:"POST",headers:h,body:JSON.stringify({dungeonId:${JSON.stringify(dungeonOf(row))},location:${row},difficulty:"normal"})}).then(r=>r.json());
          if(!s.battleId)return 0;let st=s.state;for(let i=0;i<40&&st.status==="awaiting";i++){const r=await fetch("/api/battles/"+s.battleId+"/instakill",{method:"POST",headers:h}).then(r=>r.json());st=r.state??r;}return 1})()`);
      }
      await c.goto(base + "/", 800);
      await c.waitFor(`window.__app && __app.phase() === "home" && !document.querySelector(".battleload")`, 120000);
      await sleep(2500);
      for (let i = 0; i < 12 && (await c.eval(`!!document.querySelector(".dlg")`)); i++) { await press(w / 2, h / 2); await sleep(350); }
      await c.eval(`void __app.startBattle(${JSON.stringify(dungeonOf(pveRow))}, { region: "nelychbo", location: ${pveRow} }, "normal", "nightfallen")`);
      const still = `__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro") && !document.querySelector(".travel") && window.__battleSprites && __battleSprites.scene() && __battleSprites.scene().sprites.size >= 2`;
      await c.waitFor(still, 120000);
      for (let wv = 1; wv < pveWave; wv++) {
        await sleep(2000);
        const before = await c.eval(ENEMIES);
        await c.eval(`void __app.instakill()`);
        await c.waitFor(`(() => { if (!(${still})) return false; const e = ${ENEMIES}; return e !== "" && e !== ${JSON.stringify(before)}; })()`, 30000);
      }
      await sleep(2500);
      report.bossbar = await c.eval(`!!document.querySelector(".bossbar")`);
      report.boss = await c.eval(`[...document.querySelectorAll(".fighter.enemy.boss")].length`);
    } else {
      await c.eval(`void __app.casualStart("easy")`);
      await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro") && window.__battleSprites && __battleSprites.scene() && __battleSprites.scene().sprites.size >= 8`, 120000);
      await c.eval(`__app.showArenaScene(${JSON.stringify(scene)})`);
      await sleep(2500);
    }
    for (let t = 0; t < turns; t++) {
      // our turn: the skills stand by the acting hero
      if (!(await c.waitFor(`document.querySelectorAll(".pcb .sk").length > 0 || !!document.querySelector(".chestreward, .resultlay")`, 60000)) || (await c.eval(`!!document.querySelector(".chestreward, .resultlay")`))) { report.casts.push({ t, error: "no turn of ours" }); break; }
      await sleep(500);
      await shot(`t${t}-0-turn`);
      await key("1");
      await sleep(400);
      // the first living opponent from the left: its click target
      const tgt = await c.eval(`(()=>{const sc=__battleSprites.scene();const us=(sc.lastUnits||[]).filter(u=>u.side==="enemy"&&!u.dead);if(!us.length)return null;
        const f=document.querySelector(".battle .field").getBoundingClientRect(),k=f.height/1080;
        const all=us.map(u=>{const s=sc._slot(u.id);return {id:u.id,x:f.left+s.gx*k,y:f.top+s.footY*k,h:s.bodyH*k}}).sort((a,b)=>a.x-b.x);
        const u=all[${t}%all.length];const hit=document.querySelector('.hit[data-hit-id="'+u.id+'"]').getBoundingClientRect();
        return {...u,hit:{x:hit.left+hit.width/2,y:hit.top+hit.height/2,l:hit.left,r:hit.right,t:hit.top,b:hit.bottom}}})()`);
      if (!tgt) break;
      await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: tgt.hit.x, y: tgt.hit.y });
      await sleep(250);
      await shot(`t${t}-1-aim`);
      await press(tgt.hit.x, tgt.hit.y);
      // the damage number on the target, while it rises
      let num = null;
      for (let i = 0; i < 60 && !num; i++) {
        await sleep(60);
        num = await c.eval(`(()=>{const e=[...document.querySelectorAll(".battle .floater, .battle .dmg, .battle [class*='float']")].map(e=>({c:e.className,r:e.getBoundingClientRect(),t:e.textContent.trim()})).filter(e=>e.r.width>0&&/\\d/.test(e.t));return e.length?e.map(x=>({c:String(x.c),x:x.r.left+x.r.width/2,y:x.r.top+x.r.height/2,t:x.t})):null})()`);
      }
      await shot(`t${t}-2-hit`);
      report.casts.push({ t, target: tgt, numbers: num });
      await sleep(4500);
    }
  } finally {
    fs.writeFileSync(path.join(out, `${label}-${size}-${scene}-casts.json`), JSON.stringify(report, null, 1));
    await c.close();
    await s.stop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
