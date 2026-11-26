/**
 * team_box.cjs - the team selects of the PC layout in the world map's rectangle (pcLayout.ts pcMapRect), beside
 * the map, the region and the fight in one window: the same rectangle for all of them, the HUD and the folded chat
 * around them, nothing under the bar, the menu or the chat's button, the smallest text, the camera not moved, the
 * Drop Info, a foe's window, Start Battle's lock and its tooltip, the boss window, Hard, the Arena's pick, the
 * event's preview, and the chat back as it was; a shot of each, and with --frames the moves region -> team select
 * -> loading -> fight -> result -> region, and pick -> fight. Exits 1 on a difference.
 *
 *   node tools/battle_viewport/team_box.cjs --size 1366x768 --out DIR [--frames]
 *
 * Shots are JPEG: a PNG capture stalls with the map on screen. The rows the dev account has
 * not won, Hard and the lock are the account's numbers rewritten in the page: nothing here reaches the server.
 */
process.env.TRIAL_STARTS_AT = "2026-01-01T00:00:00Z";
process.env.TRIAL_ENDS_AT = "2099-01-01T00:00:00Z";
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack, pickFreePort } = require("../tutorial_walk/walk.cjs");

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i < 0 ? dflt : process.argv[i + 1]; };
const size = arg("--size", "1920x1080");
const [w, h] = size.split("x").map(Number);
const out = arg("--out", ".");
const wantFrames = process.argv.includes("--frames");
fs.mkdirSync(out, { recursive: true });

const SCENE = `window.__worldmap.scene`;
const box = (s) => `(()=>{const e=document.querySelector(${JSON.stringify(s)});if(!e)return null;const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom}})()`;
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const near = (a, b, px = 0.51) => a && b && ["l", "t", "r", "b"].every((k) => Math.abs(a[k] - b[k]) <= px);
const inside = (a, b, px = 0.51) => a && b && a.l >= b.l - px && a.t >= b.t - px && a.r <= b.r + px && a.b <= b.b + px;
const touch = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
const str = (b) => (b ? [b.l, b.t, b.r, b.b].map((v) => Math.round(v * 10) / 10).join(",") : "none");

/** The account the page reads, with what the probe needs on it. */
const PATCH = `(()=>{const real=window.fetch;window.__energy=null;window.fetch=async(...a)=>{const r=await real(...a);const u=String(a[0]?.url??a[0]);if(!/\\/api\\/account$/.test(u)||!r.ok)return r;const j=await r.clone().json();j.stageClears={...(j.stageClears||{}),nightfallen:{normal:8,hard:0}};if(window.__energy!==null)j.energy=window.__energy;return new Response(JSON.stringify(j),{status:r.status,headers:r.headers});};})()`;
/** Every line of text on the team select and its size on screen. */
const TEXT = (root) => `(()=>{const out={};const root=document.querySelector(${JSON.stringify(root)});if(!root)return out;const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);for(let n=walk.nextNode();n;n=walk.nextNode()){if(!n.textContent.trim())continue;const e=n.parentElement;const st=e.closest(".ui-stage");const k=st&&st.offsetWidth?st.getBoundingClientRect().width/st.offsetWidth:1;out[n.textContent.trim().slice(0,18)]=Math.round(parseFloat(getComputedStyle(e).fontSize)*k*10)/10;}return out})()`;
const FLOOR = 11.9;
/** Every control of the panel, in its box and clear of the HUD's pieces. */
const CONTROLS = (root) => `[...document.querySelectorAll(${JSON.stringify(root + " button")})].map((e)=>{const b=e.getBoundingClientRect();return {n:e.getAttribute("aria-label")||e.title||e.className,l:b.left,t:b.top,r:b.right,b:b.bottom}}).filter((b)=>b.r>b.l&&b.b>b.t)`;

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
  const pressEl = async (sel) => {
    const b = await c.eval(box(sel));
    if (!b) throw new Error(`nothing to press: ${sel}`);
    await press((b.l + b.r) / 2, (b.t + b.b) / 2);
  };
  const knight = async () => { for (let i = 0; i < 12; i++) { if (!(await c.eval(`!!document.querySelector(".dlg")`))) return; await press(w / 2, h / 2); await sleep(350); } };
  const plaque = (id) => c.eval(`(()=>{const s=${SCENE},cam=s.cameras.main,h=s.plaques[${JSON.stringify(id)}].hit;return [Math.round((h.x-cam.scrollX-cam.width/2)*cam.zoom+cam.width/2),Math.round((h.y-cam.scrollY-cam.height/2)*cam.zoom+cam.height/2)]})()`);
  const camera = () => c.eval(`(()=>{const m=${SCENE}.cameras.main;return [m.scrollX,m.scrollY,m.zoom].map((v)=>Math.round(v*1000)/1000).join(",")})()`);
  const api = (m, u, b) => c.eval(`fetch(${JSON.stringify(u)},{method:${JSON.stringify(m)},headers:{"x-session":localStorage.getItem("hc_session"),"content-type":"application/json"},body:${b ? JSON.stringify(JSON.stringify(b)) : "undefined"}}).then(r=>r.json())`);
  const rect = { l: 220, t: 76, r: w, b: h };
  let seen = 0, t0 = 0, kept = 0;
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
  const stay = async (ms) => (wantFrames ? until(ms) : sleep(ms));

  /** What must hold beside any team select: the HUD, the folded chat and a button that takes a press. */
  const around = async (name) => {
    check(await c.eval(`!!document.querySelector(".pcnav") && !!document.querySelector(".pctop")`), `${name}: the top bar and the side menu stand`);
    const chat = await c.eval(box(".chatreopen"));
    check(!!chat && !(await c.eval(`!!document.querySelector(".chatbox")`)), `${name}: the chat is folded to its button`);
    const hit = await c.eval(`(()=>{const b=document.querySelector(".chatreopen")?.getBoundingClientRect();if(!b)return false;const e=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return !!e&&!!e.closest(".chatreopen")})()`);
    check(hit, `${name}: a press on its button reaches it`);
    return { chat, nav: await c.eval(box(".pcnav")), top: await c.eval(box(".pctop")) };
  };

  try {
    await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 1, mobile: false });
    await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await c.send("Page.addScriptToEvaluateOnNewDocument", { source: PATCH });
    await c.goto(base + "/", 800);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await c.goto(base + "/", 800);
    if (!(await c.waitFor(`window.__worldmap?.game && !window.__worldmap.game.loop.running`, 120000, 50))) throw new Error("the map never slept");
    await sleep(1200);
    await knight();
    check(await c.eval(`!!document.querySelector(".chatbox")`), "the chat stands open in the village");
    await c.eval(`void __app.nav("dungeons")`);
    await sleep(1500);
    await knight();
    await c.eval(`(${SCENE}.locked.delete("nelychbo"), ${SCENE}.applyLocked(), 1)`);
    await shot("1-map");

    const [px, py] = await plaque("nelychbo");
    await press(px, py);
    await c.waitFor(`!!document.querySelector(".regionmenu") && ${SCENE}._busy !== true`, 15000, 20);
    await sleep(900);
    await knight();
    check(near(await c.eval(box(".regionwrap")), rect), "the region stands in the rectangle");
    await shot("2-region");
    const camRegion = await camera();

    if (wantFrames) {
      fs.mkdirSync(frames, { recursive: true });
      seen = c.events.length;
      await c.send("Page.startScreencast", { format: "jpeg", quality: 75, maxWidth: 960, everyNthFrame: 1 });
      await until(400);
    }
    // the team select
    await pressEl(".pin:not(.lock):not(.boss)");
    await c.waitFor(`!!document.querySelector(".startbtn")`, 10000, 20);
    await stay(1500);
    const veil = await c.eval(box(".nlveil"));
    check(near(veil, rect), `the team select stands in the rectangle: ${str(veil)} against ${str(rect)}`);
    const art = await c.eval(box(".nlart"));
    check(inside(art, rect), `its panel in the rectangle: ${str(art)}`);
    check(Math.abs((art.l + art.r) / 2 - (rect.l + rect.r) / 2) < 1 && Math.abs((art.t + art.b) / 2 - (rect.t + rect.b) / 2) < 1, "its panel in the rectangle's middle");
    check(Math.abs((art.r - art.l) / (art.b - art.t) - 3328 / 1856) < 0.01, "the panel keeps the art's shape");
    const { chat, nav, top } = await around("team select");
    for (const k of await c.eval(CONTROLS(".nlart"))) {
      if (!inside(k, rect, 1)) check(false, `${k.n} leaves the rectangle: ${str(k)}`);
      if (touch(k, chat)) check(false, `${k.n} stands under the chat's button`);
      if (touch(k, nav) || touch(k, top)) check(false, `${k.n} stands under the HUD`);
    }
    check(!touch(art, chat), `the panel clear of the chat's button: ${str(chat)}`);
    check(await c.eval(`!document.querySelector(".isle.behind") && !document.querySelector(".prepdim") && !document.querySelector(".villagebtn")`), "no blurred picture, no dim, no corner VILLAGE");
    check((await camera()) === camRegion, "the camera has not moved since the region");
    const text = await c.eval(TEXT(".nlveil"));
    console.log("     text", JSON.stringify(text));
    const small = Object.entries(text).filter(([, v]) => v < FLOOR);
    check(!small.length, `no text under ${FLOOR} px: ${JSON.stringify(small)}`);
    await shot("3-team-select");

    // Drop Info and a foe's window, in the box
    await c.eval(`(document.querySelector(".nlart .framebtn").click(),1)`);
    await sleep(500);
    check(inside(await c.eval(box(".veil .panel")), rect), `Drop Info in the rectangle: ${str(await c.eval(box(".veil .panel")))}`);
    await shot("4-dropinfo");
    await c.eval(`(document.querySelector(".veil .ok").click(),1)`);
    await sleep(300);
    await c.eval(`(document.querySelector('.nlart .sq[title^="View"]').click(),1)`);
    await sleep(500);
    check(inside(await c.eval(box(".veil .panel")), rect), `a foe's window in the rectangle: ${str(await c.eval(box(".veil .panel")))}`);
    await shot("5-foe");
    await press(rect.l + 8, rect.t + 8);
    await sleep(300);

    // back, Hard, the boss
    await pressEl(".nlart .close");
    await stay(500);
    check(!!(await c.eval(box(".regionmenu"))) && !(await c.eval(`!!document.querySelector(".nlveil")`)), "X goes back to the region");
    check((await camera()) === camRegion, "the camera still stands");
    check(!(await c.eval(`!!document.querySelector(".chatbox")`)), "the chat stays folded on the region");
    await c.eval(`(document.querySelector('.pin.boss:not(.lock)').click(),1)`);
    await c.waitFor(`!!document.querySelector(".startbtn")`, 10000, 20);
    await sleep(1500);
    check(near(await c.eval(box(".nlveil")), rect) && (await c.eval(`!!document.querySelector(".nlart .sq.boss")`)), "the boss window in the rectangle");
    await shot("6-boss");
    await pressEl(".nlart .close");
    await sleep(400);
    await c.eval(`(document.querySelector(".rmdiff")?.click(),1)`);
    await sleep(300);
    await c.eval(`(document.querySelector(".pin:not(.lock):not(.boss)").click(),1)`);
    await c.waitFor(`!!document.querySelector(".startbtn")`, 10000, 20);
    await sleep(1200);
    console.log("     difficulty", await c.eval(`document.querySelector(".nlart .diff").textContent`));
    await shot("7-hard");
    await pressEl(".nlart .close");
    await sleep(400);
    await c.eval(`(document.querySelector(".rmdiff")?.click(),1)`);
    await sleep(300);

    // Start Battle's lock and its tooltip (the account's energy, in the page), then the fight
    await c.eval(`(window.__energy=0,1)`);
    await c.eval(`void __app.nav("dungeons")`).catch(() => {});
    await c.eval(`(document.querySelector(".pin:not(.lock):not(.boss)").click(),1)`);
    await c.waitFor(`!!document.querySelector(".startbtn")`, 10000, 20);
    await c.waitFor(`document.querySelector(".startbtn").matches('[aria-disabled="true"], .lock-dim, [data-locked]') || !!document.querySelector(".startbtn").style.opacity`, 40000, 200);
    const start = await c.eval(box(".startbtn"));
    await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: (start.l + start.r) / 2, y: (start.t + start.b) / 2, button: "none", buttons: 0 });
    await sleep(500);
    const tip = await c.eval(`(()=>{const e=document.querySelector(".lock-tip");if(!e)return null;const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,text:e.textContent}})()`);
    check(!!tip && inside(tip, rect), `Start Battle's tooltip in the rectangle: ${tip ? `${str(tip)} "${tip.text}"` : "none"}`);
    await shot("8-locked");
    await c.eval(`(window.__energy=null,1)`);
    await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.l + 5, y: rect.t + 5, button: "none", buttons: 0 });
    await c.waitFor(`!document.querySelector(".startbtn").matches('[aria-disabled="true"]')`, 40000, 200);
    await sleep(300);

    await pressEl(".startbtn");
    await c.waitFor(`!!document.querySelector(".battleport")`, 10000, 10);
    check(near(await c.eval(box(".battleport")), rect), "the loading screen in the rectangle");
    await stay(300);
    await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro")`, 60000, 40);
    await stay(1500);
    check(near(await c.eval(box(".battleport")), rect), "the fight stands in the rectangle");
    check(!(await c.eval(`!!document.querySelector(".chatbox")`)), "the chat stays folded in the fight");
    await shot("9-fight");
    await c.eval(`__app.forfeitPve()`);
    await c.waitFor(`!!document.querySelector(".chestreward .pbtn")`, 30000, 40);
    await stay(800);
    check(near(await c.eval(box(".battleport")), rect), "the result stands in the rectangle");
    await shot("10-result");
    await c.eval(`[...document.querySelectorAll(".chestreward .pbtn")].find((b)=>/Continue/i.test(b.textContent))?.click()`);
    await c.waitFor(`!document.querySelector(".battleport") && !!document.querySelector(".regionmenu")`, 8000, 20);
    await stay(800);
    if (wantFrames) { await c.send("Page.stopScreencast"); await drain(); console.log(`${kept} frames in ${frames}`); }
    await knight();
    check(near(await c.eval(box(".regionwrap")), rect), "back on the region, in the rectangle");
    check((await camera()) === camRegion, "the camera where it was");
    check(!(await c.eval(`!!document.querySelector(".chatbox")`)), "the chat still folded there");
    await shot("11-region-again");

    // the Arena's pick
    await c.eval(`(document.querySelector(".backbtn").click(),1)`);
    await c.waitFor(`${SCENE}._busy !== true && !document.querySelector(".regionwrap")`, 8000, 20);
    await sleep(600);
    check(await c.eval(`!!document.querySelector(".chatbox")`), "the chat is back open on the map");
    await c.eval(`__app.closeScreen()`);
    await sleep(1500);
    await shot("11b-village");
    await c.eval(`void __app.nav("dungeons", { adventureView: "arenamodes" })`);
    await sleep(2500);
    await shot("11c-arena");
    await knight();
    await c.eval(`void __app.rankedJoin()`);
    check(await c.waitFor(`!!document.querySelector(".rp-layer")`, 30000), "the pick came");
    await sleep(1500);
    const layer = await c.eval(box(".rp-layer .ui-layer"));
    check(near(layer, rect), `the pick's layer is the rectangle: ${str(layer)}`);
    const stage = await c.eval(box(".rp-layer .ui-stage"));
    check(Math.abs((stage.l + stage.r) / 2 - (rect.l + rect.r) / 2) < 1 && Math.abs((stage.t + stage.b) / 2 - (rect.t + rect.b) / 2) < 1 && inside(stage, rect), `the pick's stage fitted into it: ${str(stage)}`);
    const pa = await around("pick");
    const pw = await c.eval(box(".rp-layer .pc-win, .rp-layer .ui-modal"));
    console.log(`     window ${str(pw)} chat's button ${str(pa.chat)}`);
    check(!touch(pw, pa.chat), "the pick's window clear of the chat's button");
    check(await c.eval(`getComputedStyle(document.querySelector(".advwrap")).visibility === "hidden"`), "the screen it came from is out of sight");
    const pt = await c.eval(TEXT(".rp-layer"));
    console.log("     text", JSON.stringify(pt));
    await shot("12-pick");
    if (wantFrames) { seen = c.events.length; t0 = 0; }
    // pick -> fight: nothing else shows between the two
    const pickFrames = path.join(out, `${size}-frames-pick`);
    if (wantFrames) { fs.mkdirSync(pickFrames, { recursive: true }); await c.send("Page.startScreencast", { format: "jpeg", quality: 75, maxWidth: 960, everyNthFrame: 1 }); }
    await c.eval(`(window.__gap=[],(function f(){window.__gap.push([performance.now()|0,!!document.querySelector(".rp-layer"),!!document.querySelector(".battleport")]);if(window.__gap.length<400)requestAnimationFrame(f)})(),1)`);
    await c.eval(`(document.querySelector('.rp-layer .ui-tile, .rp-layer [aria-label^="Pick "]')?.click(),1)`);
    await sleep(300);
    await c.eval(`([...document.querySelectorAll('.rp-layer [aria-label="Confirm"]')][0]?.click(),1)`);
    await c.waitFor(`!!document.querySelector(".battleport")`, 90000, 40);
    if (wantFrames) { await sleep(600); await c.send("Page.stopScreencast"); }
    const gap = await c.eval(`window.__gap`);
    const hole = gap.findIndex((g, i) => i > 0 && gap[i - 1][1] && !g[1] && !g[2]);
    check(hole < 0, "from the pick to the fight's box no frame stands with neither");
    await sleep(1800);
    await shot("13-loading-after-pick");
    await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload")`, 90000, 100);
    await sleep(1500);
    check(near(await c.eval(box(".battleport")), rect), "the ranked fight stands in the rectangle");
    await shot("14-ranked-fight");
    const q = await api("GET", "/api/pvp/ranked/poll").catch(() => null);
    if (q?.match?.matchId) await api("POST", `/api/pvp/ranked/${q.match.matchId}/forfeit`, {}).catch(() => null);
    await c.waitFor(`!!document.querySelector(".chestreward .pbtn, .pick-result, .pc-win .ok, .battleport [aria-label='Continue']")`, 20000, 100);
    await sleep(800);
    await shot("15-ranked-result");
    await c.goto(base + "/", 800);
    await c.waitFor(`window.__worldmap?.game && !window.__worldmap.game.loop.running`, 120000, 50);
    await sleep(1200);
    await knight();

    // the event's preview
    await c.eval(`void __app.nav("event")`);
    await sleep(2000);
    await knight();
    await c.eval(`(document.querySelector('[aria-label^="Challenge the Agent"]')?.click(),1)`);
    if (await c.waitFor(`!!document.querySelector(".tp-layer")`, 20000)) {
      await sleep(1500);
      const tl = await c.eval(box(".tp-layer .ui-layer"));
      check(near(tl, rect), `the preview's layer is the rectangle: ${str(tl)}`);
      const ts = await c.eval(box(".tp-layer .ui-stage"));
      check(inside(ts, rect) && Math.abs((ts.l + ts.r) / 2 - (rect.l + rect.r) / 2) < 1, `its stage fitted into it: ${str(ts)}`);
      const ta = await around("preview");
      const buttons = await c.eval(CONTROLS(".tp-layer"));
      for (const k of buttons) if (touch(k, ta.chat)) check(false, `${k.n} stands under the chat's button`);
      console.log("     text", JSON.stringify(await c.eval(TEXT(".tp-layer"))), "chat's button", str(ta.chat));
      await shot("16-trial-preview");
      await c.eval(`(document.querySelector('.tp-layer [aria-label="Ready"]')?.click(),1)`);
      await c.waitFor(`!!document.querySelector(".battleport")`, 60000, 40);
      await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload")`, 90000, 100);
      await sleep(1200);
      check(near(await c.eval(box(".battleport")), rect), "the Trial's fight stands in the rectangle");
      await shot("17-trial-fight");
    } else check(false, "the event's preview never came");

    const errs = c.events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
    check(!errs.length, `page errors: ${errs.length ? errs.slice(0, 3).join(" || ").slice(0, 600) : "none"}`);
  } catch (e) { await shot("error"); throw e; } finally { await c.close(); await s.stop(); }
  console.log(fails.length ? `${fails.length} FAILED` : "all held");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
