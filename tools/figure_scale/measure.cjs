/**
 * measure.cjs - how tall every figure of a published scene stands, in screen
 * px and against its map, in Sprite Lab's Test Live and in the real battle,
 * in the same window (2026-10-16).
 *
 *   node tools/figure_scale/measure.cjs --scenes officialScenes.json --out DIR
 *   node tools/figure_scale/measure.cjs --scenes F --out DIR --scene nelychbo-1-1 --size 1366x768 --size 2560x1440
 *   node tools/figure_scale/measure.cjs --scenes F --out DIR --size 844x390 --phone
 *
 * Written because "in Sprite Lab I set the figures' size and publish, and in
 * the game they are tiny" (the designer, 2026-10-16) is a claim about two
 * renderers, and only the renderers can answer it. Each side is read off its
 * own engine, never off a formula rebuilt here:
 *  - Sprite Lab (Three, ortho): a figure's standing body is its plane's drawn
 *    height times charFrac (heroAnims' own function, imported from the page's
 *    Vite modules, for the view the Lab shows), in canvas px through the
 *    camera's own frustum; the map is its plane's height the same way.
 *  - The battle (Phaser): BattleSpriteScene's own `_slot(id).bodyH` (displayed
 *    height times charFrac, in field px) through the field's drawn size; the
 *    map is the `.ortho-map` picture's own rect - the box the figures stand on
 *    wherever the map covers the view already (16:9 at zoom 1).
 * `body/map` is the number that must agree between the two. Each side writes a
 * screenshot, `lab-WxH.png` and `battle-WxH.png`.
 *
 * It starts its own throwaway stack (tools/tutorial_walk's startStack) and its
 * own Chrome, publishes the scenes there, and never touches :5173 or :8787.
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack } = require("../tutorial_walk/walk.cjs");

function parseArgs(argv) {
  const o = { sizes: [], scene: "nelychbo-1-1", phone: false, out: null, scenes: null, headful: false, only: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === "--out") o.out = next();
    else if (a === "--scenes") o.scenes = next();
    else if (a === "--scene") o.scene = next();
    else if (a === "--phone") o.phone = true;
    else if (a === "--headful") o.headful = true;
    else if (a === "--only") o.only = next(); // "lab" | "battle"
    else if (a === "--size") {
      const m = /^(\d+)x(\d+)$/.exec(next() || "");
      if (!m) throw new Error("--size needs WIDTHxHEIGHT");
      o.sizes.push({ w: Number(m[1]), h: Number(m[2]) });
    } else throw new Error(`unknown argument ${a}`);
  }
  if (!o.out || !o.scenes) throw new Error("--out DIR and --scenes FILE are required");
  if (!o.sizes.length) o.sizes.push({ w: 1920, h: 1080 });
  return o;
}

async function api(chrome, method, url, body) {
  return chrome.eval(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { "content-type": "application/json",
    "x-session": localStorage.getItem("hc_session") || "" }, body: ${body ? JSON.stringify(JSON.stringify(body)) : "undefined"} }).then((r) => r.json())`);
}

/** Sprite Lab's own saved layout, made from a published scene: its heroes, its location's enemies, camera, ground, shadow and map. */
function labLayoutOf(key, scene) {
  const fig = (f) => ({ id: f.id, x: f.x, y: f.y, scaleMult: f.scaleMult, rotDeg: f.rotDeg ?? 0 });
  const slots = (list) => { const out = [null, null, null, null]; for (const f of list) out[f.slot] = fig(f); return out; };
  return {
    heroes: slots(scene.heroes),
    locations: { [key]: { enemies: slots(scene.enemies), ground: scene.ground, cam: scene.cam, shadow: scene.shadow, bg: scene.bg } },
  };
}

const step = (s) => console.log(`  .. ${s}`);

async function measureLab(chrome, base, key, scene, size, out) {
  step("Sprite Lab");
  await chrome.goto(base + "/", 500);
  await chrome.eval(`localStorage.setItem("hc_spritelab_layout_v1", ${JSON.stringify(JSON.stringify(labLayoutOf(key, scene)))})`);
  await chrome.goto(base + "/?spritelab=1", 1500);
  if (!(await chrome.waitFor(`[...document.querySelectorAll("button")].some((b) => /Test Live/.test(b.textContent))`, 90000))) throw new Error("Sprite Lab never showed Test Live");
  await chrome.eval(`[...document.querySelectorAll("button")].find((b) => /Test Live/.test(b.textContent)).click()`);
  step("Test Live");
  const want = scene.heroes.length + scene.enemies.length;
  if (!(await chrome.waitFor(`window.__spriteOfficial && window.__spriteOfficial.figures().length >= ${want}`, 120000))) throw new Error("Test Live never placed every figure");
  await sleep(2500);
  // the panel covers the left of the canvas: minimise it for the picture
  await chrome.eval(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "–" || x.textContent.trim() === "-"); if (b) b.click(); })()`);
  await sleep(500);
  const raw = await chrome.eval(`(async () => {
    const H = await import("/src/lib/heroAnims.ts");
    const L = window.__spriteOfficial;
    const r = L.renderer.domElement.getBoundingClientRect();
    const cam = L.camera;
    // ortho camera: canvas px per world unit, read off the camera's own frustum
    const pxPerWorld = r.height / ((cam.top - cam.bottom) / cam.zoom);
    let map = 0;
    L.scene.traverse((o) => { if (!o.isMesh || !o.material || !o.material.map || !o.geometry || !o.geometry.parameters) return;
      const h = o.geometry.parameters.height * o.scale.y; if (h >= 9.99 && h > map) map = h; });
    const figs = L.figures().map((f) => {
      let pivot = null;
      L.scene.traverse((o) => { if (!pivot && o.isGroup && Math.abs(o.position.x - f.x) < 0.006 && Math.abs(o.position.y - f.y) < 0.006 && o.children.some((c) => c.isMesh)) pivot = o; });
      const mesh = pivot && pivot.children.find((c) => c.isMesh && c.material && c.material.map);
      const planeH = mesh ? mesh.geometry.parameters.height * mesh.scale.y * pivot.scale.y : NaN;
      const hero = f.y < -2;
      // the view Sprite Lab shows (loadAnimatedSprite): a directional figure its ne/se, else back/front
      const view = H.isDirectional(f.id) ? (hero ? "ne" : "se") : (hero ? "back" : "front");
      const cf = H.charFracOf(f.id, view) || 1;
      return { id: f.id, side: hero ? "hero" : "enemy", view, scale: f.scale, bodyPx: planeH * cf * pxPerWorld };
    });
    return { canvasPx: { w: r.width, h: r.height }, mapPx: map * pxPerWorld, figs };
  })()`);
  await chrome.screenshot(path.join(out, `lab-${size.w}x${size.h}.png`));
  return raw;
}

async function measureBattle(chrome, base, key, scenes, size, out) {
  step("battle");
  const [region, loc] = key.split("-");
  // the scenes as the client holds them once Adventure has warmed them (App's warmOfficialScenes): a
  // battle started straight from the page reads the mirror
  await chrome.goto(base + "/", 500);
  await chrome.eval(`localStorage.setItem("hc_official_scenes_v1", ${JSON.stringify(JSON.stringify(scenes))})`);
  await chrome.goto(base + "/", 500);
  if (!(await chrome.waitFor(`window.__app && window.__app.phase() === "home"`, 90000))) throw new Error("the app never reached home");
  await chrome.eval(`window.__app.startBattle(${JSON.stringify(`${region}-1`)}, ${JSON.stringify({ region, location: Number(loc) })})`);
  if (!(await chrome.waitFor(`window.__app.phase() === "battle" && window.__battleSprites && window.__battleSprites.scene() && window.__battleSprites.scene().sprites.size >= 2`, 120000))) throw new Error("the battle never drew a figure");
  await sleep(4000); // the arrival walk-in
  const raw = await chrome.eval(`(() => {
    const sc = window.__battleSprites.scene();
    const fr = document.querySelector(".field").getBoundingClientRect();
    const k = fr.height / 1080;
    const br = document.querySelector(".ortho-map").getBoundingClientRect();
    const figs = [...sc.sprites.keys()].map((id) => { const s = sc._slot(id); const u = sc._unitOf(id);
      return { id, char: sc.sprites.get(id).getData("char"), side: u && u.side, bodyPx: s.bodyH * k }; });
    return { fieldPx: { w: fr.width, h: fr.height }, mapPx: br.height, positioned: document.querySelector(".ortho-map").classList.contains("positioned"), figs };
  })()`);
  await chrome.screenshot(path.join(out, `battle-${size.w}x${size.h}${size.phone ? "-phone" : ""}.png`));
  return raw;
}

function report(row) {
  console.log(`\n== ${row.size}`);
  const f = (v) => (v == null || Number.isNaN(v) ? "-" : v.toFixed(1));
  if (row.lab) {
    const l = row.lab;
    console.log(`Sprite Lab: canvas ${f(l.canvasPx.w)}x${f(l.canvasPx.h)}, map ${f(l.mapPx)} px tall`);
    for (const g of l.figs) console.log(`  ${g.side.padEnd(5)} ${String(g.id).padEnd(12)} scale ${g.scale.toFixed(3)}  body ${f(g.bodyPx)} px  body/map ${(g.bodyPx / l.mapPx).toFixed(4)}`);
  }
  if (row.battle) {
    const b = row.battle;
    console.log(`battle: field ${f(b.fieldPx.w)}x${f(b.fieldPx.h)}, map ${f(b.mapPx)} px tall, scene applied: ${b.positioned ? "yes" : "NO"}`);
    for (const g of b.figs) console.log(`  ${String(g.side).padEnd(5)} ${String(g.char).padEnd(12)} body ${f(g.bodyPx)} px  body/map ${(g.bodyPx / b.mapPx).toFixed(4)}`);
  }
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  fs.mkdirSync(o.out, { recursive: true });
  const scenes = JSON.parse(fs.readFileSync(o.scenes, "utf8"));
  const scene = scenes[o.scene];
  if (!scene) throw new Error(`${o.scenes} has no scene ${o.scene}`);
  const stack = await startStack({ apiPort: null, vitePort: null });
  const base = `http://127.0.0.1:${stack.vitePort}`;
  console.log(`stack up: API :${stack.apiPort}, Vite :${stack.vitePort}`);
  const results = [];
  try {
    for (const size of o.sizes) {
      size.phone = o.phone;
      step(`Chrome ${size.w}x${size.h}`);
      // a headless window bigger than this machine's screen stalled its page (2560x1440 on a 1920x1080
      // desktop, 2026-10-16): a big size is emulated in a window that fits
      const big = size.w > 1920 || size.h > 1080;
      const chrome = await launch({ port: 0, width: big ? 1920 : size.w, height: big ? 1080 : size.h, headless: !o.headful });
      try {
        if (big && !o.phone) await chrome.send("Emulation.setDeviceMetricsOverride", { width: size.w, height: size.h, deviceScaleFactor: Math.min(1, 1920 / size.w), mobile: false });
        if (o.phone) {
          await chrome.send("Emulation.setDeviceMetricsOverride", { width: size.w, height: size.h, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: "landscapePrimary", angle: 90 } });
          await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
        }
        await chrome.goto(base + "/", 2000);
        const login = await chrome.eval(`fetch("/api/dev/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.json())`);
        if (!login.token) throw new Error(`dev login failed: ${JSON.stringify(login)}`);
        await chrome.eval(`localStorage.clear(); localStorage.setItem("hc_session", ${JSON.stringify(login.token)})`);
        for (const [key, sc] of Object.entries(scenes)) {
          const r = await api(chrome, "POST", "/api/official-scenes", { key, scene: sc });
          if (!r.ok) throw new Error(`publishing ${key} failed: ${JSON.stringify(r)}`);
        }
        const row = { size: `${size.w}x${size.h}${o.phone ? " phone" : ""}` };
        if (o.only !== "battle") row.lab = await measureLab(chrome, base, o.scene, scene, size, o.out);
        if (o.only !== "lab") row.battle = await measureBattle(chrome, base, o.scene, scenes, size, o.out);
        results.push(row);
        report(row);
      } finally { await chrome.close(); }
    }
  } finally {
    fs.writeFileSync(path.join(o.out, "measure.json"), JSON.stringify(results, null, 1));
    await stack.stop();
  }
}

if (require.main === module) main().catch((e) => { console.error(`measure.cjs: ${e.stack || e.message}`); process.exit(1); });
