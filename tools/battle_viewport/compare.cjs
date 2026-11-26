// compare.cjs - one scene (1-1, 1-4, 8-3, the Arena) on a build: shots, and every figure's and HUD piece's place as a
// share of the rectangle it stands in (the box, or the whole screen). Run on a server with the flag on and on one with it off (the flag's line set to false): the same numbers
// mean the fight in the rectangle is the whole-screen fight, scaled. The account needs rows up to 8 open.
//   node tools/battle_viewport/compare.cjs BASE OUT_DIR rect|full 1366x768
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const [, , base, out, label, size] = process.argv;
const [width, height] = size.split("x").map(Number);
fs.mkdirSync(out, { recursive: true });
const MEASURE = `(() => {
  const rootEl = document.querySelector(".battleport") || document.querySelector(".battle");
  const root = rootEl.getBoundingClientRect();
  const field = document.querySelector(".battle .field").getBoundingClientRect();
  const rel = (e) => { const r = e.getBoundingClientRect(); return { x: +(((r.left + r.width / 2) - root.left) / root.width).toFixed(4), y: +(((r.top + r.height / 2) - root.top) / root.height).toFixed(4), w: +(r.width / root.width).toFixed(4), h: +(r.height / root.height).toFixed(4), out: r.left < root.left - 1 || r.top < root.top - 1 || r.right > root.right + 1 || r.bottom > root.bottom + 1 }; };
  const out = { field: [field.left - root.left, field.top - root.top, field.width, field.height].map((v) => Math.round(v)), root: [root.left, root.top, root.width, root.height].map(Math.round), figs: {}, hud: {} };
  const pic = document.querySelector(".battle .dungeonbg")?.getBoundingClientRect();
  out.picture = pic ? { covers: pic.left <= root.left + 1 && pic.top <= root.top + 1 && pic.right >= root.right - 1 && pic.bottom >= root.bottom - 1, shape: +(pic.width / pic.height).toFixed(3), blurred: !!document.querySelector(".dungeonbg-ext") } : null;
  document.querySelectorAll(".battle .hit").forEach((e, i) => { out.figs["hit" + i] = rel(e); });
  document.querySelectorAll(".battle .fighter .barstack").forEach((e, i) => { out.figs["bar" + i] = rel(e); });
  for (const [k, s] of Object.entries({ turn: ".pcb .tl", match: ".pcb .vs", keys: ".pcb .keys", ctrl: ".pcb .ctrl", log: ".pcb .log", foe: ".pcb .panel.foe", gear: ".pcb .gear", where: ".pcb .where", boss: ".bossbar" })) { const e = document.querySelector(s); if (e) out.hud[k] = rel(e); }
  document.querySelectorAll(".pcb .sk").forEach((e, i) => { out.hud["skill" + i] = rel(e); });
  document.querySelectorAll(".pcb .plate").forEach((e, i) => { out.hud["plate" + i] = rel(e); if (e.classList.contains("now")) out.now = i; });
  out.chat = !!document.querySelector(".chatbox"); out.chatBtn = !!document.querySelector(".chatreopen");
  return out;
})()`;
(async () => {
  const c = await launch({ width, height, port: 9400 + Math.floor(Math.random() * 90) });
  const results = {};
  const shot = async (n) => { const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 85 }).catch(() => null); if (r?.data) fs.writeFileSync(path.join(out, `${label}-${size}-${n}.jpg`), Buffer.from(r.data, "base64")); else console.log("no shot", n); };
  const click = async (x, y) => { const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount }); await m("mouseMoved"); await sleep(60); await m("mousePressed", "left", 1, 1); await sleep(20); await m("mouseReleased", "left", 0, 1); };
  const knight = async () => { for (let i = 0; i < 12; i++) { if (!(await c.eval(`!!document.querySelector(".dlg")`))) return; await click(width / 2, height / 2); await sleep(350); } };
  const inFight = () => c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro")`, 90000);
  const home = () => c.waitFor(`__app.phase() === "home"`, 20000);
  const leave = async () => {
    const pvp = await c.eval(`!!document.querySelector(".pcb .vs")`);
    await c.eval(pvp ? `void __app.pvpForfeit()` : `void __app.forfeitPve()`);
    await c.waitFor(`!!document.querySelector(".chestreward .pbtn")`, 30000);
    await sleep(600);
    await c.eval(`[...document.querySelectorAll(".chestreward .pbtn")].find(b=>/Continue/i.test(b.textContent))?.click()`);
    await home(); await sleep(900); await knight();
  };
  const dungeonOf = (row) => c.eval(`fetch("/api/dungeons",{headers:{"x-session":localStorage.getItem("hc_session")}}).then(r=>r.json()).then(d=>{const x=d.find(k=>k.id==="nelychbo-1"&&k.rows&&k.rows[${row}])||d.find(k=>k.rows&&k.rows[${row}]&&/nelychbo/.test(k.id));return x&&x.id})`);
  try {
    await c.goto(base + "/", 500);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await c.goto(base + "/", 300);
    await c.waitFor(`window.__app && __app.phase() === "home" && !document.querySelector(".battleload")`, 90000);
    await sleep(3000); await knight();
    for (const [name, row, wave] of [["1-1", 1, 1], ["1-4", 4, 1], ["8-3", 8, 3]]) {
      const id = row === 8 ? "nelychbo-boss" : row >= 3 ? "nelychbo-2" : "nelychbo-1";
      await c.eval(`void __app.startBattle(${JSON.stringify(id)}, { region: "nelychbo", location: ${row} }, "normal", "nightfallen")`);
      if (!(await c.waitFor(`__app.phase() === "battle"`, 30000))) { console.log(name, "refused"); continue; }
      await inFight();
      await sleep(1800);
      for (let w = 1; w < wave; w++) {
        const before = await c.eval(`document.querySelector(".battle .bossbar") ? 1 : 0`);
        await c.eval(`document.querySelector('button.hotzone[aria-label="instakill"]')?.click()`);
        await sleep(7000);
      }
      await c.waitFor(`document.querySelectorAll(".pcb .sk").length > 0`, 15000);
      await sleep(600);
      results[name] = await c.eval(MEASURE);
      await shot(name);
      await leave();
    }
    await c.eval(`void __app.casualStart("easy")`);
    await inFight();
    const keyFile = path.join(out, "arena-key.txt");
    if (fs.existsSync(keyFile)) await c.eval(`__app.showArenaScene(${JSON.stringify(fs.readFileSync(keyFile, "utf8"))})`);
    else fs.writeFileSync(keyFile, await c.eval(`__app.arenaScene()`));
    await sleep(2200);
    results.arena = await c.eval(MEASURE);
    await shot("arena");
    await leave();
    // the Champion's Trial (the server needs TRIAL_STARTS_AT): the Event window, the Agent, READY, the same arena's map
    await c.eval(`void __app.nav("event")`);
    await sleep(2000); await knight();
    await c.eval(`(document.querySelector('[aria-label^="Challenge the Agent"]')?.click(),1)`);
    if (await c.waitFor(`!!document.querySelector(".tp-layer")`, 20000)) {
      await sleep(800);
      await c.eval(`(document.querySelector('.tp-layer [aria-label="Ready"]')?.click(),1)`);
      await inFight();
      if (fs.existsSync(keyFile)) await c.eval(`__app.showArenaScene(${JSON.stringify(fs.readFileSync(keyFile, "utf8"))})`);
      await sleep(2600);
      results.trial = await c.eval(MEASURE);
      await shot("trial");
      await leave();
    } else console.log("no Trial preview");
  } catch (e) { console.log("ERR", e.message); await shot("error"); }
  fs.writeFileSync(path.join(out, `${label}-${size}.json`), JSON.stringify(results));
  console.log(label, size, Object.keys(results).join(","), JSON.stringify(results["1-1"]?.field), "chat", results["1-1"]?.chat, results["1-1"]?.chatBtn);
  await c.close();
})();
