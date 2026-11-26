/**
 * measure.cjs - what a visitor sees while the game loads, timed: from opening
 * the page to the landing, and from PLAY DEMO to the first screen of the game.
 * A cold Chrome (a fresh profile, the cache off), DevTools' "Fast 4G" and a 4x
 * CPU slowdown by default, through the gzip proxy tools/first_load uses in
 * place of a production reverse proxy.
 *
 *   node tools/loading_v2/measure.cjs --base http://127.0.0.1:8811 --runs 5 --out <reports-dir>/loading-v2/after
 *   node tools/loading_v2/measure.cjs --base http://127.0.0.1:8811 --network none --cpu 1
 *
 *   --base URL     a game server serving a BUILT web/dist, its API behind it
 *                  (PLAY DEMO makes a guest and names it). Never 5173 or 8787.
 *   --runs N       loads, a fresh profile each (default 5); the report is the median.
 *   --network P    fast4g (default: 9 Mbit/s * 0.9 down, 1.5 Mbit/s * 0.9 up,
 *                  165 ms - DevTools' preset), slow4g or none.
 *   --cpu N        CPU slowdown (default 4; 1 is none).
 *   --size WxH     the window (default 1920x1080).
 *   --phone        a phone on its side: 844x390, touch, mobile - the landscape stage.
 *   --no-play      the load only, no PLAY DEMO.
 *   --out DIR      the last run's screencast frames (JPEG, their times in frames.json)
 *                  and every run's numbers (runs.json). tools/loading_v2/gif.py makes the GIF.
 *
 * What each number is, in ms after navigation start (performance.now()):
 *   fcp          first contentful paint - the boot splash's backdrop, which paints with it
 *   plate        the sharp landing picture (the plate) has loaded on the page
 *   cssMist      a CSS mist is on the page (index.html's own, or the landing's CSS fallback)
 *   glMist       the landing's WebGL mist draws its first frame (it then fades in over 1.2 s)
 *   interactive  the first control a visitor can press (PLAY) is
 *                under the pointer - nothing over it
 *   lcp          largest contentful paint
 *   play->name   PLAY DEMO pressed to the name window's field on screen (a new guest's first screen)
 *   name->village  the name sent to the village with no loading screen over it
 */
const http = require("node:http");
const zlib = require("node:zlib");
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");

const NETWORKS = {
  // DevTools' presets (front_end/core/sdk/NetworkManager.ts), as Chrome itself applies them
  fast4g: { offline: false, latency: 60 * 2.75, downloadThroughput: (9 * 1000 * 1000 / 8) * 0.9, uploadThroughput: (1.5 * 1000 * 1000 / 8) * 0.9 },
  slow4g: { offline: false, latency: 150 * 3.75, downloadThroughput: (1.6 * 1000 * 1000 / 8) * 0.9, uploadThroughput: (750 * 1000 / 8) * 0.9 },
  none: null,
};
const OPERATOR_PORTS = ["5173", "8787"];

function parseArgs(argv) {
  const o = { base: null, runs: 5, network: "fast4g", cpu: 4, width: 1920, height: 1080, phone: false, play: true, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") o.base = argv[++i].replace(/\/+$/, "");
    else if (a === "--runs") o.runs = Number(argv[++i]);
    else if (a === "--network") o.network = argv[++i];
    else if (a === "--cpu") o.cpu = Number(argv[++i]);
    else if (a === "--size") { const [w, h] = argv[++i].split("x").map(Number); o.width = w; o.height = h; }
    else if (a === "--phone") { o.phone = true; o.width = 844; o.height = 390; }
    else if (a === "--no-play") o.play = false;
    else if (a === "--out") o.out = argv[++i];
    else throw new Error(`unknown option ${a}`);
  }
  if (!o.base) throw new Error("--base URL is required");
  if (OPERATOR_PORTS.includes(new URL(o.base).port)) throw new Error("not the developer's 5173 / 8787: start a server of your own");
  if (!(o.network in NETWORKS)) throw new Error(`--network: ${Object.keys(NETWORKS).join(", ")}`);
  if (!(o.runs >= 1)) throw new Error("--runs must be 1 or more");
  if (!(o.cpu >= 1)) throw new Error("--cpu must be 1 or more");
  return o;
}

const COMPRESSIBLE = /^(text\/|application\/(javascript|json|xml)|image\/svg)/;
/** A reverse proxy's gzip encoding, roughly (tools/first_load/measure.cjs has the same). */
function startGzipProxy(base) {
  const target = new URL(base);
  const server = http.createServer((req, res) => {
    const headers = { ...req.headers, host: target.host };
    delete headers["accept-encoding"];
    const up = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers }, (r) => {
      const type = String(r.headers["content-type"] || "");
      const wants = /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""));
      const out = { ...r.headers };
      if (wants && COMPRESSIBLE.test(type) && !r.headers["content-encoding"]) {
        delete out["content-length"];
        out["content-encoding"] = "gzip";
        out.vary = "Accept-Encoding";
        res.writeHead(r.statusCode, out);
        r.pipe(zlib.createGzip({ level: 6 })).pipe(res);
      } else {
        res.writeHead(r.statusCode, out);
        r.pipe(res);
      }
    });
    up.on("error", () => { res.writeHead(502); res.end(); });
    req.pipe(up);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

/**
 * In the page from its first byte. Every mark is the first frame it held on. The WebGL mist is caught at its first
 * draw call on a context whose canvas is on the landing or the splash - whichever version of the page this is.
 */
const PAGE_PROBE = `(() => {
  const lv = window.__lv = { t: {}, lcp: null, lcpWhat: null };
  const mark = (k, at) => { if (lv.t[k] == null) lv.t[k] = at ?? performance.now(); };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { lv.lcp = e.startTime; lv.lcpWhat = e.url ? e.url.replace(location.origin, "") : (e.element ? e.element.tagName + "." + e.element.className : "?"); }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch (e) {}
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    const ctx = get.call(this, type, attrs);
    if (ctx && /webgl/.test(type) && !ctx.__lv) {
      ctx.__lv = true;
      const canvas = this;
      const draw = ctx.drawArrays;
      ctx.drawArrays = function () {
        if (lv.t.glMist == null && canvas.isConnected && canvas.closest("#boot-splash, .landing")) mark("glMist");
        return draw.apply(this, arguments);
      };
    }
    return ctx;
  };
  const centreHit = (el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && el.contains(hit);
  };
  const poll = () => {
    if (document.querySelector("#boot-splash .bl-fog, .loading .bl-fog, .landing .fogs .fog")) mark("cssMist");
    const plate = document.querySelector(".landing img.plate, #boot-splash img.bl-plate");
    if (plate && plate.complete && plate.naturalWidth) mark("plate");
    const press = document.querySelector(".landing .play.alt:not(:disabled)");
    if (press && centreHit(press)) mark("interactive");
    if (document.querySelector(".world")) mark("world");
    if (document.querySelector(".world canvas")) mark("worldCanvas");
    // gone once it has been there: the first frames can come before the body is parsed
    if (document.getElementById("boot-splash")) lv.sawSplash = true;
    else if (lv.sawSplash) mark("splashGone");
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
})();`;

async function centreOf(chrome, sel) {
  return chrome.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
    const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
}
async function click(chrome, sel, touch) {
  const at = await centreOf(chrome, sel);
  if (!at) throw new Error(`nothing to press at ${sel}`);
  const [x, y] = at;
  if (touch) {
    // a finger, as walk.cjs presses on the phone's stage (its coordinates are the page's own)
    await chrome.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await sleep(60);
    await chrome.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return;
  }
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await chrome.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1, buttons: type === "mousePressed" ? 1 : 0 });
  }
}

async function loadOnce(o, base, keepFrames) {
  const chrome = await launch({ port: 0, headless: true, width: o.width, height: o.height });
  const { send, events } = chrome;
  const frames = [];
  let stopFrames = false;
  const acker = (async () => {
    // screencast frames must be acknowledged or Chrome stops sending them
    while (!stopFrames) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.method === "Page.screencastFrame") {
          events.splice(i--, 1);
          send("Page.screencastFrameAck", { sessionId: ev.params.sessionId }).catch(() => {});
          if (keepFrames) frames.push({ ts: ev.params.metadata.timestamp, data: ev.params.data });
        }
      }
      await sleep(15);
    }
  })();
  try {
    await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    const net = NETWORKS[o.network];
    if (net) await send("Network.emulateNetworkConditions", net);
    if (o.phone) {
      await send("Emulation.setDeviceMetricsOverride", { width: o.width, height: o.height, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: "landscapePrimary", angle: 90 } });
      await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    }
    await send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_PROBE });
    if (o.cpu > 1) await send("Emulation.setCPUThrottlingRate", { rate: o.cpu });
    await send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: 960, maxHeight: 960, everyNthFrame: 1 });
    const wallStart = Date.now() / 1000;
    const url = base + "/";
    await send("Page.navigate", { url });
    const interactive = await chrome.waitFor(`window.__lv && window.__lv.t.interactive != null`, 120000, 100);
    // the mist's first frame may come after the page can be pressed
    await chrome.waitFor(`window.__lv.t.glMist != null && window.__lv.t.splashGone != null`, 15000, 100);
    const result = { interactiveOk: interactive };
    if (o.play && interactive) {
      await chrome.waitFor(`!!document.querySelector(".landing .play.alt:not(:disabled)")`, 10000, 50);
      await chrome.eval(`window.addEventListener("pointerdown", (e) => { window.__lv.t.play ??= e.timeStamp; }, true)`);
      await click(chrome, ".landing .play.alt", o.phone);
      const named = await chrome.waitFor(`(() => { const i = document.querySelector("#app form input"); if (!i) return false;
        const r = i.getBoundingClientRect(); return r.width > 0 && !i.closest("[inert]") && (window.__lv.t.name ??= performance.now()); })()`, 60000, 50);
      result.nameOk = named;
      if (named) {
        const name = "Lv" + Math.random().toString(16).slice(2, 10);
        await chrome.eval(`document.querySelector("#app form input").focus()`);
        await send("Input.insertText", { text: name });
        await sleep(200);
        await chrome.eval(`window.__lv.t.submit = performance.now()`);
        await click(chrome, "#app form button.go", o.phone);
        result.villageOk = await chrome.waitFor(`(() => !!document.querySelector(".world") && !document.querySelector(".battleload, .loading") && (window.__lv.t.village ??= performance.now()))()`, 120000, 50);
      }
    }
    await sleep(500);
    stopFrames = true;
    await acker;
    const page = await chrome.eval(`(() => {
      const fcp = performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint");
      const nav = performance.getEntriesByType("navigation")[0];
      return { t: window.__lv.t, fcp: fcp ? fcp.startTime : null, lcp: window.__lv.lcp, lcpWhat: window.__lv.lcpWhat,
        dcl: nav ? nav.domContentLoadedEventEnd : null, timeOrigin: performance.timeOrigin,
        indexBytes: nav ? nav.encodedBodySize : null, indexRaw: nav ? nav.decodedBodySize : null };
    })()`);
    const r = (x) => (x == null ? null : Math.round(x));
    const t = page.t;
    Object.assign(result, {
      fcp: r(page.fcp), plate: r(t.plate), cssMist: r(t.cssMist), glMist: r(t.glMist), interactive: r(t.interactive),
      splashGone: r(t.splashGone), lcp: r(page.lcp), lcpWhat: page.lcpWhat, dcl: r(page.dcl),
      playToName: t.play != null && t.name != null ? r(t.name - t.play) : null,
      nameToVillage: t.submit != null && t.village != null ? r(t.village - t.submit) : null,
      indexBytes: page.indexBytes, indexRaw: page.indexRaw,
      marks: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, r(v)])),
    });
    // screencast timestamps are wall-clock seconds; the page's are ms after its time origin
    result.frames = frames.map((f) => ({ ms: Math.round(f.ts * 1000 - page.timeOrigin), data: f.data }));
    result.wallStart = wallStart;
    return result;
  } finally {
    stopFrames = true;
    await chrome.close();
  }
}

const median = (xs) => {
  const v = xs.filter((x) => x != null).sort((a, b) => a - b);
  return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
};
const KEYS = ["fcp", "plate", "cssMist", "glMist", "interactive", "splashGone", "lcp", "playToName", "nameToVillage"];

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const proxy = await startGzipProxy(o.base);
  const runs = [];
  try {
    console.log(`measuring ${o.base} through a gzip proxy: ${o.network}, CPU x${o.cpu}, ${o.width}x${o.height}${o.phone ? " phone" : ""}, ${o.runs} runs`);
    for (let i = 0; i < o.runs; i++) {
      const res = await loadOnce(o, proxy.url, !!o.out && i === o.runs - 1);
      runs.push(res);
      console.log(`  #${i + 1}: ` + KEYS.map((k) => `${k} ${res[k]}`).join(", ") + ` | LCP ${res.lcpWhat} | index.html ${res.indexBytes} B (${res.indexRaw} raw)`);
    }
    const med = Object.fromEntries(KEYS.map((k) => [k, median(runs.map((r) => r[k]))]));
    console.log("  MEDIAN: " + KEYS.map((k) => `${k} ${med[k]}`).join(", "));
    if (o.out) {
      fs.mkdirSync(path.join(o.out, "frames"), { recursive: true });
      const last = runs[runs.length - 1];
      const list = last.frames.map((f, i) => {
        const file = `f${String(i).padStart(4, "0")}.jpg`;
        fs.writeFileSync(path.join(o.out, "frames", file), Buffer.from(f.data, "base64"));
        return { file, ms: f.ms };
      });
      fs.writeFileSync(path.join(o.out, "frames.json"), JSON.stringify({ marks: last.marks, frames: list }, null, 1));
      fs.writeFileSync(path.join(o.out, "runs.json"), JSON.stringify({ options: o, median: med, runs: runs.map(({ frames, ...r }) => r) }, null, 1));
    }
  } finally {
    proxy.server.close();
  }
}

if (require.main === module) main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
module.exports = { parseArgs, NETWORKS, PAGE_PROBE };
