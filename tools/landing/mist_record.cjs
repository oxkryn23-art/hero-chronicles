/**
 * mist_record.cjs - does the landing's mist visibly move, in a real browser with its GPU?
 *
 * The designer's report of 2026-11-04: "the mist does not move" in Chrome and Edge on Windows. A headless check
 * cannot answer that, so this opens a HEADED browser (Chrome, or Edge with `--edge`), the landing with `?mist=debug`,
 * and records frames: first the mist left alone, then the pointer drawn across the lake, then a press. Each frame is
 * a JPEG with its time and the debug label's text (mode, reason, fps) beside it in frames.json.
 *
 *   node tools/landing/mist_record.cjs BASE OUT_DIR [--edge] [--motion reduce|no-preference|system] [--size 1366x768]
 *        [--seconds 6] [--fps 8]
 *
 * `--motion` emulates prefers-reduced-motion (`system` leaves the machine's own answer - Windows reports "reduce"
 * when its animation effects are off). BASE is a running dev server, never the developer's. `tools/landing/
 * mist_motion.py OUT_DIR` turns the frames into a GIF and says how much the mist moved between frames 2.5 s apart.
 */
const fs = require("node:fs");
const path = require("node:path");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

function parseArgs(argv) {
  const o = { base: argv[0], out: argv[1], edge: false, motion: "no-preference", size: "1366x768", seconds: 6, fps: 8 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--edge") o.edge = true;
    else if (a === "--motion") o.motion = argv[++i];
    else if (a === "--size") o.size = argv[++i];
    else if (a === "--seconds") o.seconds = Number(argv[++i]);
    else if (a === "--fps") o.fps = Number(argv[++i]);
    else throw new Error(`unknown argument ${a}`);
  }
  if (!o.base || !o.out) throw new Error("usage: node tools/landing/mist_record.cjs BASE OUT_DIR [options]");
  if (!["reduce", "no-preference", "system"].includes(o.motion)) throw new Error(`--motion ${o.motion}?`);
  return o;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  // cdp.cjs reads the browser's path when it is loaded
  if (o.edge) process.env.CHROME = EDGE;
  const { launch, sleep } = require("../cdp/cdp.cjs");
  const [w, h] = o.size.split("x").map(Number);
  fs.mkdirSync(o.out, { recursive: true });
  // Edge handed port 0 exits before it names one (156, 2026-11-04): a fixed port for it
  const chrome = await launch({ width: w, height: h + 140, port: o.edge ? 9557 : 0, headless: false });
  const frames = [];
  try {
    await chrome.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    if (o.motion !== "system") await chrome.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: o.motion }] });
    await chrome.goto(o.base + "/", 500);
    await chrome.eval(`(() => { localStorage.setItem("hc_age_confirmed", "v1:18"); return 1; })()`);
    await chrome.goto(o.base + "/?mist=debug", 1500);
    // Edge opens its own start tab in front of the one driven here: a tab behind is a hidden tab, and the mist stops
    await chrome.send("Page.bringToFront");
    // a build from before ?mist=debug (an old one to compare against) has no label: its mist element is enough
    await sleep(1500);
    if (!(await chrome.waitFor(`document.querySelector(".mistdebug") ? /mist: (webgl|css)/.test(document.querySelector(".mistdebug").textContent) : !!document.querySelector("canvas.mist, .fogs")`, 30000))) throw new Error("the mist never started: " + JSON.stringify(await chrome.eval(`[location.href, document.title, document.querySelector(".mistdebug")?.textContent]`)));
    await sleep(2500); // the fade-in is over
    await chrome.send("Page.bringToFront");
    if (!(await chrome.waitFor(`document.visibilityState === "visible"`, 5000))) throw new Error("the tab stayed hidden");
    const env = await chrome.eval(`({ ua: navigator.userAgent, reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      gpu: (() => { const c = document.createElement("canvas").getContext("webgl"); const d = c && c.getExtension("WEBGL_debug_renderer_info"); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?"; })() })`);
    const t0 = Date.now();
    const total = o.seconds * 1000, every = 1000 / o.fps;
    // the pointer: from 45 % of the run, a sweep across the lake for 1.2 s; a press at 75 %
    const sweepAt = total * 0.45, pressAt = total * 0.75;
    let swept = false, pressed = false;
    const sweep = (async () => {
      while (Date.now() - t0 < sweepAt) await sleep(10);
      const s0 = Date.now();
      for (let t = 0; t <= 1200; t = Date.now() - s0) {
        const k = t / 1200;
        await chrome.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(w * (0.25 + 0.5 * k)), y: Math.round(h * (0.55 + 0.06 * Math.sin(k * 6.28))) });
        await sleep(16);
      }
      swept = true;
      while (Date.now() - t0 < pressAt) await sleep(10);
      for (const type of ["mousePressed", "mouseReleased"]) await chrome.send("Input.dispatchMouseEvent", { type, x: Math.round(w * 0.6), y: Math.round(h * 0.58), button: "left", clickCount: 1, buttons: type === "mousePressed" ? 1 : 0 });
      pressed = true;
    })();
    for (let i = 0; Date.now() - t0 < total; i++) {
      const at = Date.now() - t0;
      const { data } = await chrome.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
      const file = `f${String(i).padStart(3, "0")}.jpg`;
      fs.writeFileSync(path.join(o.out, file), Buffer.from(data, "base64"));
      const label = await chrome.eval(`document.querySelector(".mistdebug")?.textContent || ""`);
      frames.push({ file, ms: at, label, pointer: at >= sweepAt && !swept ? "sweep" : at >= pressAt && pressed ? "after-press" : "" });
      const next = (i + 1) * every - (Date.now() - t0);
      if (next > 0) await sleep(next);
    }
    await sweep;
    fs.writeFileSync(path.join(o.out, "frames.json"), JSON.stringify({ browser: o.edge ? "edge" : "chrome", motion: o.motion, size: o.size, sweepAt, pressAt, env, frames }, null, 1));
    console.log(`${frames.length} frames; ${env.ua.match(/(Edg|Chrome)\/[\d.]+/g)?.join(" ")}; GPU ${env.gpu}; reduced ${env.reduced}; label "${frames[frames.length - 1].label}"`);
  } finally {
    await chrome.close();
  }
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { parseArgs };
