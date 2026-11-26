/**
 * analyze.cjs - what colours the PC HUD, the windows and the scenes really show:
 * opens screens on a dev stack (stack.cjs) at 1920x1080 and, for every probe
 * (a selector and the part of its box to read), writes the box, its computed
 * colours and a screenshot. palette.py turns that into the palette sheet.
 *
 *   node tools/ui_themes/analyze.cjs BASE OUT_DIR
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const [, , base, out] = process.argv;
if (!out) { console.error("usage: analyze.cjs BASE OUT_DIR"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });

// [name, selector, inset into the box as a share {x0,y0,x1,y1}]
const P = (name, sel, box) => ({ name, sel, box: box || [0.3, 0.3, 0.7, 0.7] });
const SCREENS = [
  { id: "home", nav: null, probes: [
    P("hud bar", ".pctop", [0.32, 0.15, 0.55, 0.85]),
    P("hud menu", ".pcnav", [0.1, 0.4, 0.6, 0.6]),
    P("hud edge", ".pcnav", [0.0, 0.5, 0.012, 0.6]),
    P("hud chip", ".chip", [0.55, 0.2, 0.9, 0.8]),
    P("village", "body", [0.5, 0.45, 0.7, 0.6]),
  ] },
  { id: "shop", nav: "shop", probes: [
    P("win body", ".pc-win", [0.02, 0.85, 0.06, 0.95]),
    P("win head", ".pc-win-head", [0.3, 0.1, 0.4, 0.9]),
    P("win frame", ".pc-win", [-0.0015, 0.5, 0.0005, 0.6]),
    P("kit button", ".ui-kit-btn", [0.1, 0.3, 0.25, 0.7]),
    P("kit slot", ".ui-kit-slot", [0.05, 0.05, 0.15, 0.15]),
    P("kit panel", ".ui-kit-panel.ui-kit-fill", [0.02, 0.4, 0.05, 0.6]),
    P("tab on", ".pc-tab.on", [0.05, 0.1, 0.12, 0.5]),
  ] },
  { id: "character", nav: "character", probes: [
    P("win body", ".pc-win", [0.5, 0.97, 0.6, 0.985]),
    P("kit slot", ".ui-kit-slot", [0.05, 0.05, 0.15, 0.15]),
    P("kit panel", ".ui-kit-panel.ui-kit-fill", [0.02, 0.4, 0.05, 0.6]),
  ] },
  { id: "map", nav: "dungeons", probes: [P("map viewport", "body", [0.5, 0.3, 0.8, 0.7])] },
];
const RECT = (sel, box) => `(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((el) => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !el.closest("[inert]"); });
  if (!e) return null; const r = e.getBoundingClientRect(); const b = ${JSON.stringify(box)}; const cs = getComputedStyle(e);
  return { x0: r.left + r.width * b[0], y0: r.top + r.height * b[1], x1: r.left + r.width * b[2], y1: r.top + r.height * b[3],
    bg: cs.backgroundImage !== "none" ? cs.backgroundImage.slice(0, 300) : cs.backgroundColor, color: cs.color, shadow: cs.boxShadow.slice(0, 300) }; })()`;

(async () => {
  const chrome = await launch({ width: 1920, height: 1080, port: 0 });
  const res = {};
  try {
    await chrome.goto(base + "/", 2000);
    const tok = await chrome.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await chrome.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await chrome.goto(base + "/", 2000);
    if (!(await chrome.waitFor(`window.__app && window.__app.phase()==="home" && window.__app.nav && !document.getElementById("boot-splash")`, 90000))) throw new Error("no home");
    await sleep(3500);
    for (const sc of SCREENS) {
      if (sc.nav) { await chrome.eval(`(() => { void window.__app.nav(${JSON.stringify(sc.nav)}); return 1; })()`); await sleep(sc.nav === "dungeons" ? 6000 : 3500); }
      const shot = path.join(out, `${sc.id}.png`);
      if (sc.nav === "dungeons") fs.writeFileSync(shot.replace(".png", ".jpg"), Buffer.from((await chrome.send("Page.captureScreenshot", { format: "jpeg", quality: 92 })).data, "base64"));
      else await chrome.screenshot(shot);
      res[sc.id] = { shot: sc.nav === "dungeons" ? shot.replace(".png", ".jpg") : shot, probes: {} };
      for (const p of sc.probes) res[sc.id].probes[p.name] = await chrome.eval(RECT(p.sel, p.box));
      if (sc.nav) { await chrome.eval(`(() => { window.__app.closeScreen(); return 1; })()`); await sleep(1500); }
    }
    // a fight in the box
    await chrome.eval(`(() => { void window.__app.nav("dungeons"); return 1; })()`); await sleep(500);
    await chrome.eval(`(() => { void window.__app.startBattle?.("nelychbo-1"); return 1; })()`);
    if (await chrome.waitFor(`window.__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro")`, 90000)) {
      await sleep(2500);
      const shot = path.join(out, "battle.jpg");
      fs.writeFileSync(shot, Buffer.from((await chrome.send("Page.captureScreenshot", { format: "jpeg", quality: 92 })).data, "base64"));
      res.battle = { shot, probes: {
        "battle field": await chrome.eval(RECT("body", [0.45, 0.35, 0.6, 0.45])),
        "battle panel": await chrome.eval(RECT(".pcb.port .tl, .pcb.port .log ul, .pcb.port .plate", [0.2, 0.3, 0.8, 0.7])),
      } };
    }
  } finally { await chrome.close(); }
  fs.writeFileSync(path.join(out, "probes.json"), JSON.stringify(res, null, 1));
  console.log("done", Object.keys(res).join(","));
})().catch((e) => { console.error(e); process.exit(1); });
