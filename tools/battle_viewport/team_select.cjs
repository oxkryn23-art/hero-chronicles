// team_select.cjs - the team select and the Arena's pick on one build, for a comparison against another.
//   node tools/battle_viewport/team_select.cjs BASE OUT_DIR LABEL 1366x768
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const [, , base, out, label, size] = process.argv;
const [width, height] = size.split("x").map(Number);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const c = await launch({ width, height, port: 9050 + Math.floor(Math.random() * 40) });
  const shot = async (name) => { const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 100 }).catch(() => null); if (r?.data) fs.writeFileSync(path.join(out, `${label}-${size}-${name}.jpg`), Buffer.from(r.data, "base64")); else console.log("no shot", name); };
  const click = async (x, y) => {
    const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount });
    await m("mouseMoved"); await sleep(60); await m("mousePressed", "left", 1, 1); await sleep(20); await m("mouseReleased", "left", 0, 1);
  };
  const plaque = (id) => c.eval(`(()=>{const s=window.__worldmap.scene,cam=s.cameras.main,h=s.plaques.${id}.hit;const r=h.getBounds();const b=s.game.canvas.getBoundingClientRect();return [b.left+(r.centerX-cam.worldView.x)*cam.zoom,b.top+(r.centerY-cam.worldView.y)*cam.zoom]})()`);
  const knight = async () => { for (let i = 0; i < 12; i++) { if (!(await c.eval(`!!document.querySelector(".dlg")`))) return; await click(width / 2, height / 2); await sleep(350); } };
  const api = (m, u, b) => c.eval(`fetch(${JSON.stringify(u)},{method:${JSON.stringify(m)},headers:{"x-session":localStorage.getItem("hc_session"),"content-type":"application/json"},body:${b ? JSON.stringify(JSON.stringify(b)) : "undefined"}}).then(r=>r.json())`);
  try {
    await c.goto(base + "/", 500);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await c.goto(base + "/", 500);
    await c.waitFor(`window.__app && __app.phase() === "home" && !document.querySelector(".battleload")`, 90000);
    await sleep(4000);
    await knight();
    await c.eval(`void __app.nav("dungeons")`);
    await c.waitFor(`window.__worldmap?.scene?.plaques?.nelychbo`, 60000);
    await sleep(1800);
    await knight();
    const [x, y] = await plaque("nelychbo");
    await click(x, y);
    await c.waitFor(`!!document.querySelector(".pin:not(.lock)")`, 15000);
    await sleep(1500);
    await c.eval(`document.querySelector(".pin:not(.lock)").click()`);
    await c.waitFor(`!!document.querySelector(".pstart, .startbtn")`, 10000);
    await sleep(2500);
    await shot("prep");
    console.log(label, "prep", await c.eval(`document.querySelector(".pstart, .startbtn").getBoundingClientRect().toJSON()`).then((r) => [r.left, r.top, r.width, r.height].map(Math.round).join()));
    // the rule: the HUD over the team select is the top bar alone, no menu, no chat
    console.log(label, "around", await c.eval(`({ nav: !!document.querySelector(".pcnav"), chat: !!document.querySelector(".chatbox"), top: !!document.querySelector(".pctop") })`).then(JSON.stringify));
    await c.eval(`document.querySelector(".prepclose, .pcancel, .hit.close, .backbtn")?.click()`);
    await sleep(300);
    await c.eval(`__app.closeScreen()`);
    await sleep(900);
    await c.eval(`void __app.nav("dungeons", { adventureView: "arenamodes" })`);
    await sleep(2500);
    await c.eval(`void __app.rankedJoin()`);
    if (await c.waitFor(`!!document.querySelector(".rp-layer")`, 30000)) {
      await sleep(1500);
      await shot("pick");
      console.log(label, "pick", await c.eval(`(document.querySelector(".rp-layer").innerText||"").replace(/\\s+/g," ").slice(0,120)`));
    } else console.log(label, "no pick; phase", await c.eval(`__app.phase()`));
    const q = await api("GET", "/api/pvp/ranked/poll").catch(() => null);
    const id = q?.match?.matchId;
    if (id) await api("POST", `/api/pvp/ranked/${id}/forfeit`, {}).catch(() => null);
  } catch (e) { console.log(label, "ERR", e.message); await shot("error"); }
  await c.close();
})();
