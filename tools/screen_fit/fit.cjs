/**
 * fit.cjs - does every screen still fit a smaller window? For each size and each
 * screen: the visible controls (buttons, links, inputs, the battle HUD's hotzones,
 * figures) that stick out of the window, and the ones that overlap another
 * control. A control clipped by a scrolling ancestor is not "out"; one inside
 * an `inert` element (the village drawn as scenery under a window) is not a
 * control at all. Written for
 * the small-window pass (2026-10-13): run it at 1920x1080 first - what overlaps
 * there is the design (the Heroes tabs overlap 4 px, a shop card's price sits on
 * the card), and only what a smaller size ADDS is a defect.
 *
 *   node tools/screen_fit/fit.cjs BASE OUT_DIR window:1366x650,phone:844x390 home,character,shop:arena,dungeons:arenamodes
 *
 * BASE is a running dev server with DEV_TOOLS (its own, never the developer's
 * :5173/:8787): the page-side hooks are App's dev-only window.__app (nav,
 * screen, closeScreen). `phone` emulates a phone on its side - mobile metrics
 * and touch, so the landscape stage switches on - at a device scale of 1: at 3
 * headless Chrome stopped producing screenshots of the village. A screen is
 * `tab` or `tab:option` (shop:arena, dungeons:arenamodes). Writes OUT_DIR/fit.json
 * and one screenshot per screen and size. `battle` plays into a fight, and
 * `battle:result` after it forfeits that fight to its result panel, `prep` opens the team select through the map's
 * real plaque and the location's pin (PC layout), `region` stops at the region menu, `region:drop` its Drop Info, `gate:ranked` (`casual`) the Arena's
 * gate, `summon:x10` a basic x10's result window, `pick` the ranked pick against the dev bot, `trial` the event's preview against the
 * Agent (both left again, a loss). Every page call has a time limit:
 * a capture of a heavy WebGL scene (the world map at 1920) can stall, and it
 * is skipped rather than stopping the run - put such screens last.
 *
 * The text of the window on top is measured too (fit.json `text`): the smallest
 * size in real px, text over text and text cut by its own box - at rest and with
 * every list scrolled to its end.
 */
const fs = require("node:fs");
const path = require("node:path");
const [, , base, out, runsArg, screensArg] = process.argv;
if (!screensArg) { console.error("usage: node tools/screen_fit/fit.cjs BASE OUT_DIR RUNS SCREENS"); process.exit(2); }
const { launch, sleep } = require("../cdp/cdp.cjs");
fs.mkdirSync(out, { recursive: true });
const MEASURE = `(() => {
  const W = innerWidth, H = innerHeight;
  const SEL = 'button, a[href], [role="button"], input, select, textarea, .hotzone, .fighter, .hit';
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    // scenery under an open window (the village's own HUD, chat and tracker,
    // dimmed and inert since 2026-10-19) is not a control anyone can press
    if (el.closest("[inert]")) return false;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
    }
    return true;
  };
  // the rect a control is drawn in: a fighter by its figure and its bar, not its empty 204px box
  const rectOf = (el) => {
    if (el.classList.contains("fighter")) {
      const parts = [...el.querySelectorAll(".spritewrap, .hpbar, .bars, [class*=hp]")].map((p) => p.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1);
      if (parts.length) return { left: Math.min(...parts.map((r) => r.left)), top: Math.min(...parts.map((r) => r.top)), right: Math.max(...parts.map((r) => r.right)), bottom: Math.max(...parts.map((r) => r.bottom)) };
    }
    const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  const clipper = (el) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const o = getComputedStyle(e); if (/(auto|scroll|hidden)/.test(o.overflow + o.overflowX + o.overflowY)) return e;
    }
    return null;
  };
  const name = (el) => (el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".") : "") + (el.textContent ? "[" + el.textContent.trim().slice(0, 18) + "]" : "")).replace(/\\s+/g, " ");
  const all = [...document.querySelectorAll(SEL)].filter(vis);
  // only outermost controls: a button inside a button-like wrapper counts once
  const ctrls = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  const out = [], over = [], figOver = [];
  const items = ctrls.map((el) => ({ el, r: rectOf(el), clip: clipper(el) }));
  for (const it of items) {
    const { r } = it;
    const T = 2;
    if (r.left < -T || r.top < -T || r.right > W + T || r.bottom > H + T) {
      // clipped by a scrolling/clipping ancestor that is itself inside the window: scrolled, not out
      const c = it.clip && it.clip.getBoundingClientRect();
      const insideClip = c && c.left >= -T && c.top >= -T && c.right <= W + T && c.bottom <= H + T;
      if (!insideClip) out.push(name(it.el) + " " + [r.left, r.top, r.right, r.bottom].map(Math.round).join(","));
    }
  }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i].r, b = items[j].r;
    const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ix > 3 && iy > 3) {
      // two figures on the field may stand close: count only a figure against a control, and controls against each other
      const fig = (e) => e.classList.contains("fighter") || e.classList.contains("hit");
      const fa = fig(items[i].el), fb = fig(items[j].el);
      if (fa && fb) { if (items[i].el.classList.contains("fighter") && items[j].el.classList.contains("fighter")) figOver.push(name(items[i].el) + " x " + name(items[j].el) + " " + Math.round(ix) + "x" + Math.round(iy)); continue; }
      // different scroll containers (a list scrolled under a header) are not an overlap
      if (items[i].clip !== items[j].clip && (items[i].clip || items[j].clip) && !(fa || fb)) continue;
      over.push(name(items[i].el) + " x " + name(items[j].el) + " " + Math.round(ix) + "x" + Math.round(iy));
    }
  }
  return { W, H, controls: items.length, out, over, figOver };
})()`;
// the text on the window on top, in real px: a stage's scale counts, and the page's own zoom on a phone does not matter here
const TEXT = `(() => {
  const roots = [...document.querySelectorAll(".pc-win, .swrap.pc, .ui-layer:not(.ui-pass) > .ui-stage")];
  // a dialog over a window is the window on top, wherever it lies in the page
  const root = document.querySelector(".tp-layer .pc-win, .rp-layer .pc-win, .dk-layer .pc-win, .ah.pc .panel, .regionmenu") || roots.find((r) => r.matches(".pc-win, .swrap.pc")) || roots[roots.length - 1];
  if (!root) return null;
  const leaves = [];
  // a window that sizes itself (Modal autoSize) keeps its content beside its frame
  for (const top of [root, ...document.querySelectorAll(".ui-modal-content")]) {
  const walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    if (el.closest("[inert], .lock-tip") || el.tagName === "STYLE" || el.tagName === "SCRIPT") continue;
    let hidden = false;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) { hidden = true; break; }
    }
    if (hidden) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const stage = el.closest(".ui-stage");
    const scale = stage && stage.offsetWidth ? stage.getBoundingClientRect().width / stage.offsetWidth : 1;
    let clip = null, scroll = false;
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const o = getComputedStyle(e);
      if (/(auto|scroll|hidden)/.test(o.overflow + o.overflowX + o.overflowY)) { clip = e; scroll = /(auto|scroll)/.test(o.overflow + o.overflowX + o.overflowY); break; }
    }
    leaves.push({ el, text: n.textContent.trim().slice(0, 24), r, px: parseFloat(getComputedStyle(el).fontSize) * scale, clip, scroll });
  }
  }
  const textOver = [], textCut = [];
  const vis = (l) => {
    if (!l.clip) return l.r;
    const c = l.clip.getBoundingClientRect();
    return { left: Math.max(l.r.left, c.left), top: Math.max(l.r.top, c.top), right: Math.min(l.r.right, c.right), bottom: Math.min(l.r.bottom, c.bottom) };
  };
  for (const l of leaves) {
    if (!l.clip || l.scroll) continue;
    const c = l.clip.getBoundingClientRect();
    if (l.r.right > c.right + 2 || l.r.left < c.left - 2 || l.r.bottom > c.bottom + 3 || l.r.top < c.top - 3) textCut.push(l.text);
  }
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    if (leaves[i].el === leaves[j].el) continue;
    const a = vis(leaves[i]), b = vis(leaves[j]);
    const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ix > 2 && iy > 4) textOver.push(leaves[i].text + " x " + leaves[j].text);
  }
  const px = leaves.map((l) => l.px);
  const low = Math.min(...px);
  return { texts: leaves.length, minPx: Math.round(low * 10) / 10, smallest: leaves.filter((l) => l.px < low + 0.05).slice(0, 4).map((l) => l.text), textOver, textCut };
})()`;
const SCROLL_ALL = (end) => `(() => { let n = 0; for (const e of document.querySelectorAll(".pc-win *, .swrap.pc *, .ui-stage *, .regionmenu *")) { const o = getComputedStyle(e); if (/(auto|scroll)/.test(o.overflowY) && e.scrollHeight > e.clientHeight + 2) { e.scrollTop = ${end ? "e.scrollHeight" : "0"}; n++; } } return n; })()`;
const SCREENS = screensArg.split(",");
// a call that does not come back in `ms` is given up (headless capture stalls on heavy WebGL scenes)
const within = (p, ms, what) => Promise.race([p, new Promise((_, bad) => setTimeout(() => bad(new Error(`${what} timed out`)), ms))]);
(async () => {
  const res = {};
  for (const run of runsArg.split(",")) {
    const [kind, size] = run.split(":"); const [w, h] = size.split("x").map(Number);
    const chrome = await launch({ width: w, height: h, port: 0 });
    try {
      if (kind === "phone") {
        await chrome.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: "landscapePrimary", angle: 90 } });
        await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      }
      await chrome.goto(base + "/", 2000);
      const tok = await chrome.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
      // FIT_GEAR=1 gives the dev account two pieces per slot, so Heroes' bag and Upgrade show item tiles
      if (process.env.FIT_GEAR) await chrome.eval(`fetch("/api/dev/grant-gear",{method:"POST",headers:{"content-type":"application/json","x-session":${JSON.stringify(tok)}},body:JSON.stringify({perSlot:2})}).then(r=>r.status)`);
      await chrome.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
      await chrome.goto(base + "/", 2000);
      if (!(await chrome.waitFor(`window.__app && window.__app.phase()==="home" && window.__app.nav`, 90000))) throw new Error("no home");
      // index.html's boot splash goes with the village's own loading cover (lib/boot/bootSplash.ts)
      if (!(await chrome.waitFor(`!document.getElementById("boot-splash")`, 30000))) throw new Error("the boot splash never went");
      await sleep(3000);
      for (const sc of SCREENS) {
        const [t, opt] = sc.split(":");
        if (t === "battle" && !opt) {
          await within(chrome.eval(`(() => { void window.__app.startBattle("nelychbo-1", { region: "nelychbo", location: 1 }); return 1; })()`), 15000, "start");
          await within(chrome.waitFor(`window.__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro")`, 90000), 95000, "the fight");
          await sleep(2000);
        } else if (t === "battle") {
          await within(chrome.eval(`(() => { void window.__app.forfeitPve(); return 1; })()`), 15000, "forfeit");
          await within(chrome.waitFor(`!!document.querySelector(".chestreward .pbtn")`, 30000), 35000, "the result");
          await sleep(1000);
        } else if (t === "region") {
          await within(chrome.eval(`(() => { void window.__app.nav("dungeons"); return 1; })()`), 15000, "nav");
          await within(chrome.waitFor(`window.__worldmap?.scene?.plaques?.nelychbo && !document.querySelector(".maploading")`, 60000), 65000, "the map");
          await sleep(1800);
          const [px, py] = await chrome.eval(`(() => { const s = window.__worldmap.scene, cam = s.cameras.main, r = s.plaques.nelychbo.hit.getBounds(), b = s.game.canvas.getBoundingClientRect(); return [b.left + (r.centerX - cam.worldView.x) * cam.zoom, b.top + (r.centerY - cam.worldView.y) * cam.zoom]; })()`);
          for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await chrome.send("Input.dispatchMouseEvent", { type, x: px, y: py, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: type === "mouseMoved" ? 0 : 1 });
          await within(chrome.waitFor(`!!document.querySelector(".regionmenu")`, 15000), 20000, "the menu");
          await sleep(1500);
          if (opt === "drop") { await chrome.eval(`(() => { document.querySelector(".rmdropinfo")?.click(); return 1; })()`); await sleep(1000); }
        } else if (t === "prep") {
          await within(chrome.eval(`(() => { void window.__app.nav("dungeons"); return 1; })()`), 15000, "nav");
          await within(chrome.waitFor(`window.__worldmap?.scene?.plaques?.nelychbo && !document.querySelector(".maploading")`, 60000), 65000, "the map");
          await sleep(1800);
          const [px, py] = await chrome.eval(`(() => { const s = window.__worldmap.scene, cam = s.cameras.main, r = s.plaques.nelychbo.hit.getBounds(), b = s.game.canvas.getBoundingClientRect(); return [b.left + (r.centerX - cam.worldView.x) * cam.zoom, b.top + (r.centerY - cam.worldView.y) * cam.zoom]; })()`);
          for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await chrome.send("Input.dispatchMouseEvent", { type, x: px, y: py, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: type === "mouseMoved" ? 0 : 1 });
          const ROW = `document.querySelector(".pin:not(.lock), .rmrowclone:not(.locked) button")`;
          await within(chrome.waitFor(`!!${ROW}`, 15000), 20000, "the location");
          await sleep(1300);
          await chrome.eval(`(() => { ${ROW}.click(); return 1; })()`);
          await within(chrome.waitFor(`!!document.querySelector(".startbtn, .pstart")`, 10000), 15000, "the team select");
          await sleep(1800);
        } else if (t === "gate") {
          await within(chrome.eval(`(() => { void window.__app.nav("dungeons", { adventureView: "arenamodes" }); return 1; })()`), 15000, "nav");
          await within(chrome.waitFor(`!!document.querySelector(".ah .gate")`, 30000), 35000, "the Arena");
          await sleep(1500);
          await chrome.eval(`(() => { [...document.querySelectorAll(".ah .gate")].find((g) => g.textContent.toLowerCase().includes(${JSON.stringify(opt)}))?.click(); return 1; })()`);
          await sleep(2500);
        } else if (t === "pick") {
          await within(chrome.eval(`(() => { void window.__app.nav("dungeons", { adventureView: "arenamodes" }); return 1; })()`), 15000, "nav");
          await sleep(2500);
          await chrome.eval(`(() => { void window.__app.rankedJoin(); return 1; })()`);
          await within(chrome.waitFor(`!!document.querySelector(".rp-layer")`, 40000), 45000, "the pick");
          await sleep(1800);
        } else if (t === "summon" && opt === "x10") {
          // the x10's result window: a basic x10 through its real button, the ritual played (or tapped through) to the grid
          await within(chrome.eval(`(() => { void window.__app.nav("summon"); return 1; })()`), 15000, "nav");
          await sleep(3500);
          await chrome.eval(`(() => { [...document.querySelectorAll("button")].find((b) => /SUMMON ×10/.test(b.textContent) && !b.disabled)?.click(); return 1; })()`);
          await within(chrome.waitFor(`!!document.querySelector(".reveal.gridwrap")`, 60000), 65000, "the x10's result");
          await sleep(3000);
        } else if (t === "trial") {
          await within(chrome.eval(`(() => { void window.__app.nav("event"); return 1; })()`), 15000, "nav");
          await sleep(3500);
          await chrome.eval(`(() => { document.querySelector('[aria-label^="Challenge the Agent: apprentice"]')?.click(); return 1; })()`);
          await within(chrome.waitFor(`!!document.querySelector(".tp-layer")`, 40000), 45000, "the preview");
          await sleep(1800);
        } else if (t !== "home") {
          const opts = opt ? (opt === "arenamodes" ? { adventureView: "arenamodes" } : { shopTab: opt }) : undefined;
          await within(chrome.eval(`(() => { void window.__app.nav(${JSON.stringify(t)}, ${JSON.stringify(opts ?? null) === "null" ? "undefined" : JSON.stringify(opts)}); return 1; })()`), 15000, "nav").catch((e) => console.log(sc, e.message));
          await sleep(3500);
        }
        const key = `${sc}-${kind}-${size}`;
        try {
          res[key] = await within(chrome.eval(MEASURE), 20000, "measure");
          res[key].screen = await within(chrome.eval(`window.__app.screen()`), 10000, "screen");
          res[key].text = await within(chrome.eval(TEXT), 20000, "text");
          if (t !== "battle" && t !== "home" && await within(chrome.eval(SCROLL_ALL(true)), 5000, "scroll")) {
            await sleep(300);
            const m = await within(chrome.eval(MEASURE), 20000, "measure");
            const x = await within(chrome.eval(TEXT), 20000, "text");
            res[key].scrolled = { over: m.over, out: m.out, textOver: x && x.textOver, textCut: x && x.textCut };
            await within(chrome.eval(SCROLL_ALL(false)), 5000, "scroll");
            await sleep(150);
          }
        } catch (e) { console.log(key, "SKIPPED:", e.message); continue; }
        // a big PNG of a live WebGL page never comes back, and holds the page's every later call with it: JPEG in a fight
        // and over the PC world map (the Arena, the region, the team select stand on it)
        const shotFile = path.join(out, `${sc.replace(":", "_")}-${kind}-${size}`);
        try {
          if (t === "battle" || w > 1920 || ["dungeons", "region", "prep", "gate", "pick", "trial"].includes(t)) fs.writeFileSync(`${shotFile}.jpg`, Buffer.from((await within(chrome.send("Page.captureScreenshot", { format: "jpeg", quality: 85 }), 25000, "screenshot")).data, "base64"));
          else await within(chrome.screenshot(`${shotFile}.png`), 25000, "screenshot");
        }
        catch (e) { console.log(key, "no screenshot:", e.message); }
        console.log(key.padEnd(36), "controls", String(res[key].controls).padStart(3), "out", String(res[key].out.length).padStart(2), "overlap", String(res[key].over.length).padStart(2), "min", res[key].text ? res[key].text.minPx : "-", "txt/cut", res[key].text ? res[key].text.textOver.length + "/" + res[key].text.textCut.length : "-", "scrolled", res[key].scrolled ? res[key].scrolled.over.length + "/" + (res[key].scrolled.textOver || []).length : "-", "open:", res[key].screen);
        if (t === "battle" && opt) { await within(chrome.eval(`(() => { [...document.querySelectorAll(".chestreward .pbtn")].find((b) => /Continue/i.test(b.textContent))?.click(); return 1; })()`), 15000, "continue"); await within(chrome.waitFor(`window.__app.phase() === "home"`, 15000), 20000, "home"); await sleep(1200); }
        else if (t === "pick" || t === "trial") { await chrome.eval(`(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); return 1; })()`); await sleep(300); await chrome.eval(`(() => { document.querySelector('.ui-layer[data-modal] [aria-label="LEAVE"]')?.click(); return 1; })()`); await sleep(2500); await chrome.eval(`(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); window.__app.closeScreen(); return 1; })()`); await sleep(1500); }
        // a fight left open is come back to on the next load (App resumeFight, 2026-11-10): end it, or the next size opens in it
        // ...and the knight's word after a first lost fight would then stand over the next size's presses: said seen
        else if (t === "summon" && opt === "x10") { await chrome.eval(`(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); window.__app.closeScreen(); return 1; })()`); await sleep(1500); }
        else if (t === "battle") { await within(chrome.eval(`(async () => { await window.__app.forfeitPve(); await fetch("/api/account/loss-tip-seen", { method: "POST", headers: { "x-session": localStorage.getItem("hc_session") } }); return 1; })()`), 15000, "forfeit").catch((e) => console.log(sc, e.message)); await sleep(1500); }
        else if (t !== "home") { await within(chrome.eval(`(() => { window.__app.closeScreen(); return 1; })()`), 15000, "close").catch((e) => console.log(sc, e.message)); await sleep(1200); }
      }
    } catch (e) { console.log("FAIL", run, e.message); }
    finally { await chrome.close(); }
  }
  fs.writeFileSync(path.join(out, "fit.json"), JSON.stringify(res, null, 1));
})();
