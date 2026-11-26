// all_locations.cjs - every wave of Nelychbo 1-1 to 8-3, normal and hard, casual, ranked and the Champion's Trial on one
// build: each figure's place and size as a share of the field, the map's box against the field, a shot of each. Run it on a
// server with BATTLE_IN_VIEWPORT on and on one with it off (the flag's line set to false), then --table compares the two and exits
// 1 where a figure or the map stands elsewhere. The servers need DEV_TOOLS (the wave's kill button, the dev account) and
// their data open from row 1: each row won opens the next one. One account: run one build at a time.
//   node tools/battle_viewport/all_locations.cjs BASE OUT rect|full 1366x768 [--diffs normal,hard] [--rows 1,8] [--no-pvp]
//   node tools/battle_viewport/all_locations.cjs --table OUT rect-1366x768.json full-1366x768.json
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");

/** % of the field a figure or the map may differ by: one screen px at 1366 is 0.07 % of the width, 0.13 % of the height. */
const TOLERANCE = 0.2;

if (process.argv[2] === "--table") {
  const [, , , out, a, b] = process.argv;
  const A = JSON.parse(fs.readFileSync(path.join(out, a), "utf8")), B = JSON.parse(fs.readFileSync(path.join(out, b), "utf8"));
  const pct = (v) => (Math.abs(v) * 100);
  const lines = ["| location | wave | figures | figure place, max diff (% of field) | figure size, max diff (%) | map box, max diff (%) | |", "|---|---|---|---|---|---|---|"];
  let bad = 0, rows = 0;
  for (const key of Object.keys(A)) {
    const x = A[key], y = B[key];
    if (!y) { lines.push(`| ${key} | | | not on the other build | | | FAIL |`); bad++; continue; }
    let place = 0, size = 0, map = 0;
    const ids = Object.keys(x.figs);
    for (const id of ids) {
      const f = x.figs[id], g = y.figs[id];
      if (!g) { place = 9; continue; }
      place = Math.max(place, pct(f.x - g.x), pct(f.y - g.y));
      size = Math.max(size, pct(f.w - g.w), pct(f.h - g.h));
    }
    if (x.map && y.map) for (const k of ["l", "t", "w", "h"]) map = Math.max(map, pct(x.map[k] - y.map[k]));
    const good = place <= TOLERANCE && size <= TOLERANCE && map <= TOLERANCE && ids.length === Object.keys(y.figs).length;
    rows++; if (!good) bad++;
    const [where, wave] = key.split("@");
    lines.push(`| ${where} | ${wave} | ${ids.length} | ${place.toFixed(2)} | ${size.toFixed(2)} | ${map.toFixed(2)} | ${good ? "ok" : "FAIL"} |`);
  }
  fs.writeFileSync(path.join(out, "table.md"), lines.join("\n") + "\n");
  console.log(lines.join("\n"));
  console.log(`${rows} waves compared, ${bad} off by more than ${TOLERANCE} %`);
  process.exit(bad ? 1 : 0);
}

const [, , base, out, label, size, ...rest] = process.argv;
const [width, height] = size.split("x").map(Number);
const opt = (name, d) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : d; };
const DIFFS = opt("--diffs", "normal,hard").split(",");
const ROWS = opt("--rows", "1,2,3,4,5,6,7,8").split(",").map(Number);
const PVP = !rest.includes("--no-pvp");
fs.mkdirSync(out, { recursive: true });

const MEASURE = `(() => {
  const field = document.querySelector(".battle .field").getBoundingClientRect();
  const rel = (r) => ({ x: (r.left + r.width / 2 - field.left) / field.width, y: (r.bottom - field.top) / field.height, w: r.width / field.width, h: r.height / field.height });
  const figs = {};
  for (const side of ["ally", "enemy"]) [...document.querySelectorAll(".battle .fighter." + side)].forEach((el, i) => {
    const f = rel(el.getBoundingClientRect());
    figs[side + i] = f;
  });
  const bg = document.querySelector(".battle .dungeonbg");
  const m = bg ? bg.getBoundingClientRect() : null;
  return { figs, map: m ? { l: (m.left - field.left) / field.width, t: (m.top - field.top) / field.height, w: m.width / field.width, h: m.height / field.height } : null, bg: bg ? decodeURIComponent(bg.getAttribute("src") || "").split("/").pop() : null };
})()`;

(async () => {
  const c = await launch({ width, height, port: 9700 + Math.floor(Math.random() * 200) });
  const results = {};
  const save = () => fs.writeFileSync(path.join(out, `${label}-${size}.json`), JSON.stringify(results));
  const shot = async (n) => { const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 80 }).catch(() => null); if (r?.data) fs.writeFileSync(path.join(out, `${label}-${size}-${n}.jpg`), Buffer.from(r.data, "base64")); };
  const click = async (x, y) => { const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount }); await m("mouseMoved"); await sleep(60); await m("mousePressed", "left", 1, 1); await sleep(20); await m("mouseReleased", "left", 0, 1); };
  const knight = async () => { for (let i = 0; i < 12; i++) { if (!(await c.eval(`!!document.querySelector(".dlg")`))) return; await click(width / 2, height / 2); await sleep(350); } };
  const inFight = () => c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro")`, 90000);
  // no __battle here: a release-mode build (the flag off) has no debug hooks, only the page
  const settled = () => c.waitFor(`__app.battleStatus() !== "awaiting" || (!document.querySelector(".battle.seqlock") && !document.querySelector(".battle .travel"))`, 30000, 100);
  const roster = () => c.eval(`[...document.querySelectorAll(".battle .fighter.enemy")].map((e) => e.dataset.unitId).join(",")`);
  const cont = async () => {
    await c.waitFor(`!!document.querySelector(".chestreward .pbtn") || !!document.querySelector(".pvpresultlayer button")`, 40000);
    await sleep(500);
    await c.eval(`(()=>{const b=[...document.querySelectorAll(".chestreward .pbtn, .pvpresultlayer button")].find(b=>/Continue|OK|Close/i.test(b.textContent||b.getAttribute("aria-label")||""));if(b)b.click();})()`);
    await c.waitFor(`__app.phase() === "home"`, 25000);
    await sleep(900); await knight();
  };
  const measure = async (key, shotName) => {
    results[key] = await c.eval(MEASURE);
    await shot(shotName);
    save();
    console.log(key, Object.keys(results[key].figs).length, "figures", results[key].bg);
  };
  const scene = async (keyFile) => {
    const f = path.join(out, keyFile);
    if (fs.existsSync(f)) await c.eval(`__app.showArenaScene(${JSON.stringify(fs.readFileSync(f, "utf8"))})`);
    else fs.writeFileSync(f, String(await c.eval(`__app.arenaScene()`)));
    await sleep(2500);
  };
  try {
    await c.goto(base + "/", 500);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});localStorage.setItem("hc_speed","3");return 1})()`);
    await c.goto(base + "/", 300);
    await c.waitFor(`window.__app && __app.phase() === "home" && !document.querySelector(".battleload")`, 90000);
    await sleep(2500); await knight();
    for (const diff of DIFFS) for (const row of ROWS) {
      const id = row === 8 ? "nelychbo-boss" : row >= 3 ? "nelychbo-2" : "nelychbo-1";
      await c.eval(`void __app.startBattle(${JSON.stringify(id)}, { region: "nelychbo", location: ${row} }, ${JSON.stringify(diff)}, "nightfallen")`);
      if (!(await c.waitFor(`__app.phase() === "battle"`, 30000))) { console.log(diff, row, "refused"); continue; }
      await inFight();
      let wave = 0, seen = "";
      for (let guard = 0; guard < 8; guard++) {
        await settled();
        if (await c.eval(`__app.battleStatus() === "finished"`)) break;
        const now = await roster();
        if (now !== seen) {
          seen = now; wave++;
          await sleep(1200);
          await measure(`${diff}:${row}@${wave}`, `${diff}-${row}-${wave}`);
        }
        await c.eval(`document.querySelector('button.hotzone[aria-label="instakill"]')?.click()`);
        await c.waitFor(`__app.battleStatus() === "finished" || [...document.querySelectorAll(".battle .fighter.enemy")].map((e) => e.dataset.unitId).join(",") !== ${JSON.stringify(seen)}`, 12000, 100);
      }
      await cont();
    }
    if (PVP) {
      // casual, on the map the first build drew
      await c.eval(`void __app.casualStart("easy")`);
      await inFight(); await scene("casual-key.txt");
      await measure("arena:casual@1", "arena-casual");
      await c.eval(`void __app.pvpForfeit()`); await cont();
      await c.eval(`__app.closeScreen()`); await sleep(800);
      // ranked against the dev bot
      await c.eval(`void __app.nav("dungeons", { adventureView: "arenamodes" })`); await sleep(2000);
      await c.eval(`void __app.rankedJoin()`);
      await c.waitFor(`!!document.querySelector(".rp-layer")`, 30000); await sleep(1500);
      const press = (re) => c.eval(`(()=>{const b=[...document.querySelectorAll("button,[role=button]")].filter(b=>b.getBoundingClientRect().width>0).find(b=>${re}.test(b.textContent||""));b?.click();return !!b})()`);
      await press("/CONFIRM|READY|LOCK/i");
      if (await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload")`, 60000)) {
        await sleep(2500); await scene("ranked-key.txt");
        await measure("arena:ranked@1", "arena-ranked");
        await c.eval(`void __app.pvpForfeit()`); await cont();
        await c.eval(`__app.closeScreen()`); await sleep(800);
      } else console.log("ranked never reached the fight");
      // the Champion's Trial from the Event window
      await c.eval(`void __app.nav("event")`); await sleep(2500); await knight();
      await press("/APPRENTICE/i"); await sleep(3000);
      await press("/READY/i");
      if (await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload")`, 40000)) {
        await sleep(3000); await scene("trial-key.txt");
        await measure("trial:apprentice@1", "trial");
        await c.eval(`void __app.pvpForfeit()`); await cont();
      } else console.log("the trial never reached the fight");
    }
  } catch (e) { console.log("ERR", e.message); await shot("error"); }
  save();
  console.log(label, size, Object.keys(results).length, "waves");
  await c.close();
})();
