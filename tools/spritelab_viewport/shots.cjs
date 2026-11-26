/**
 * shots.cjs - Sprite Lab's Viewer on a published scene, shot in a real Chrome (2026-11-11).
 *
 *   node tools/spritelab_viewport/shots.cjs --out DIR --label after --scene nelychbo-8-3 \
 *        [--window 1920x1080] [--preview 1920x1080 --preview 1366x768 --preview 1280x680 --preview phone]
 *        [--fresh --load-published]
 *
 * Starts its own throwaway stack (tutorial_walk's startStack, DEV_TOOLS on), logs in as the dev
 * account and opens `/?spritelab=1` with the lab's own saved layout made from the published scene
 * (content/officialScenes.json) - the lab edits this browser's layout, so a scene is shown by
 * putting it there, exactly as figure_scale/measure.cjs does. Then it picks the scene's location
 * and part in the lab's own selects and, for each --preview, the lab's preview size (a build with
 * no preview select gets one shot, `default`). Each shot is a JPEG; `<label>.json` keeps what the
 * lab reported: the figures' world spots (its own snapshot), the frame's rect and its warnings.
 * `--fresh` leaves the lab's layout empty (a browser that never saved this location) and
 * `--load-published` then presses the lab's own Load published, as the developer would.
 * Never touches :5173 or :8787.
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { startStack, pickFreePort } = require("../tutorial_walk/walk.cjs");

const REPO = path.resolve(__dirname, "..", "..");
const args = process.argv.slice(2);
const o = { out: null, label: null, scene: "nelychbo-8-3", window: "1920x1080", previews: [], fresh: false, loadPublished: false };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--out") o.out = args[++i];
  else if (a === "--label") o.label = args[++i];
  else if (a === "--scene") o.scene = args[++i];
  else if (a === "--window") o.window = args[++i];
  else if (a === "--preview") o.previews.push(args[++i]);
  else if (a === "--fresh") o.fresh = true;
  else if (a === "--load-published") o.loadPublished = true;
  else throw new Error(`unknown option ${a}`);
}
if (!o.out || !o.label) throw new Error("--out DIR --label NAME are needed");
fs.mkdirSync(o.out, { recursive: true });

const scenes = JSON.parse(fs.readFileSync(path.join(REPO, "content", "officialScenes.json"), "utf8"));
const scene = scenes[o.scene];
if (!scene) throw new Error(`content/officialScenes.json has no ${o.scene}`);
const [, region, loc, part] = /^(.+)-(\d+)-(\d+)$/.exec(o.scene);

/** Sprite Lab's own saved layout made from a published scene (figure_scale/measure.cjs labLayoutOf). */
function labLayoutOf(key, sc) {
  const fig = (f) => ({ id: f.id, x: f.x, y: f.y, scaleMult: f.scaleMult, rotDeg: f.rotDeg ?? 0 });
  const slots = (list) => { const out = [null, null, null, null]; for (const f of list) out[f.slot] = fig(f); return out; };
  return { heroes: slots(sc.heroes), locations: { [key]: { enemies: slots(sc.enemies), ground: sc.ground, cam: sc.cam, shadow: sc.shadow, bg: sc.bg } } };
}

const pickSelect = (labelStart, value) => `(() => {
  const l = [...document.querySelectorAll(".panel.left label")].find((x) => x.textContent.trim().startsWith(${JSON.stringify(labelStart)}));
  const s = l && l.querySelector("select"); if (!s) return false;
  s.value = ${JSON.stringify(String(value))}; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`;

(async () => {
  const [w, h] = o.window.split("x").map(Number);
  const s = await startStack({ apiPort: null, vitePort: null, stack: true, devTools: true });
  const base = `http://127.0.0.1:${s.vitePort}`;
  const result = { scene: o.scene, window: o.window, shots: {} };
  const c = await launch({ width: w, height: h, port: await pickFreePort() });
  try {
    await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 1, mobile: false });
    await c.goto(base + "/", 800);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});
      ${o.fresh ? "" : `localStorage.setItem("hc_spritelab_layout_v1", ${JSON.stringify(JSON.stringify(labLayoutOf(o.scene, scene)))});`}return 1})()`);
    await c.goto(base + "/?spritelab=1", 1500);
    if (!(await c.waitFor(`!!window.__spritelab && !!document.querySelector(".panel.left select")`, 120000))) throw new Error("Sprite Lab never came up");
    if (region !== "nelychbo") throw new Error("only nelychbo scenes are wired here (the Dungeon select's first entry)");
    if (!(await c.eval(pickSelect("Location", loc)))) throw new Error("no Location select");
    await sleep(2500);
    if (!(await c.eval(pickSelect("Part", part)))) throw new Error("no Part select");
    if (o.loadPublished) {
      if (!(await c.waitFor(`[...document.querySelectorAll(".pubstate button")].some((b) => /Load published/.test(b.textContent))`, 60000))) throw new Error("no Load published button (is the shown layout already the published one?)");
      result.beforeLoad = await c.eval(`(document.querySelector(".pubstate") || {}).textContent || null`);
      await c.eval(`[...document.querySelectorAll(".pubstate button")].find((b) => /Load published/.test(b.textContent)).click()`);
      console.log(`pressed Load published (${result.beforeLoad.trim()})`);
    }
    const want = scene.enemies.length;
    if (!(await c.waitFor(`(() => { const s = window.__spritelab.snapshot(); return s.enemies.filter(Boolean).length >= ${want} && s.heroes.filter(Boolean).length >= ${scene.heroes.length}; })()`, 120000))) throw new Error("the lab never placed every figure");
    await sleep(3000);
    const previews = o.previews.length ? o.previews : ["default"];
    for (const p of previews) {
      if (p !== "default") {
        const ok = await c.eval(`(() => { const s = document.querySelector(".labpreview select"); if (!s) return false;
          s.value = ${JSON.stringify(p)}; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
        if (!ok) throw new Error("this build has no preview select (.labpreview select)");
        await sleep(2500);
      }
      const info = await c.eval(`(() => {
        const st = [...document.querySelectorAll(".stage")].find((e) => !e.classList.contains("hidden"));
        const r = st ? st.getBoundingClientRect() : null;
        const warn = [...document.querySelectorAll(".barwarn li")].map((e) => e.textContent.trim());
        return { stage: r && { l: r.left, t: r.top, w: r.width, h: r.height }, snapshot: window.__spritelab.snapshot(), warnings: warn,
          published: (document.querySelector(".pubstate") || {}).textContent || null };
      })()`);
      const shot = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 90 });
      const file = `${o.label}-lab-${o.scene}-${p}.jpg`;
      fs.writeFileSync(path.join(o.out, file), Buffer.from(shot.data, "base64"));
      result.shots[p] = { file, ...info };
      console.log(`${p}: stage ${info.stage ? `${Math.round(info.stage.w)}x${Math.round(info.stage.h)} at ${Math.round(info.stage.l)},${Math.round(info.stage.t)}` : "?"}, ${info.warnings.length} warning(s) -> ${file}`);
    }
  } finally {
    fs.writeFileSync(path.join(o.out, `${o.label}-lab.json`), JSON.stringify(result, null, 1));
    await c.close?.();
    await s.stop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
