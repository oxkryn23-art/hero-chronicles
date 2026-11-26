/**
 * landing_grid.cjs - does the landing page fit EVERY window, not only the few sizes fit.cjs visits?
 *
 * The designer's report of 2026-11-04: at a 960x830 window the menu (its links and the sound) ran into the
 * title, the PLAY buttons were cut at the bottom edge and the counts and the fine print were gone (the fine print itself left the landing on 2026-11-11). This walks a grid
 * of window sizes - widths 800..2560 and heights 600..1440 in 80 px steps by default, the squat wide and the tall
 * narrow corners included - plus phones (mobile metrics and touch, so the landscape stage switches on), and at
 * each size checks the page's parts:
 *
 *   - every part inside the window: the menu's items, the title, both PLAY buttons, the counts;
 *   - no part over another: the menu over the title or a play, the title over the plays, the plays and the counts
 *     over each other;
 *   - both PLAY buttons there and whole (never cut); the counts may be hidden by design on a short window
 *     (`.stats` display none), never cut or pushed out;
 *   - the page does not scroll;
 *   - the smallest text, in real px (a stage's scale counted).
 *
 *   node tools/screen_fit/landing_grid.cjs BASE OUT_DIR [--widths 800-2560:80] [--heights 600-1440:80]
 *        [--phones 844x390,932x430,667x375,390x844,430x932] [--shots 960x830,1280x600]
 *
 * BASE is a running dev server (its own, never the developer's :5173/:8787). Writes OUT_DIR/landing_grid.json and a
 * screenshot of each size named in --shots, and of every size with a defect (the first 40). Exits 1 on a defect.
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");

function parseArgs(argv) {
  const o = { base: argv[0], out: argv[1], widths: "800-2560:80", heights: "600-1440:80", phones: "844x390,932x430,667x375,390x844,430x932", shots: "" };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--widths") o.widths = argv[++i];
    else if (a === "--heights") o.heights = argv[++i];
    else if (a === "--phones") o.phones = argv[++i];
    else if (a === "--shots") o.shots = argv[++i];
    else throw new Error(`unknown argument ${a}`);
  }
  if (!o.base || !o.out) throw new Error("usage: node tools/screen_fit/landing_grid.cjs BASE OUT_DIR [options]");
  return o;
}

/** "800-2560:80" -> [800, 880, ..., 2560]; the last value is always in, even off the step. */
function range(spec) {
  const m = /^(\d+)-(\d+):(\d+)$/.exec(spec);
  if (!m) return spec.split(",").filter(Boolean).map(Number);
  const [lo, hi, step] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const out = [];
  for (let v = lo; v <= hi; v += step) out.push(v);
  if (out[out.length - 1] !== hi) out.push(hi);
  return out;
}

/** The sizes the run visits: the grid, then the phones. */
function sizes(o) {
  const list = [];
  for (const w of range(o.widths)) for (const h of range(o.heights)) list.push({ kind: "window", w, h });
  for (const p of o.phones.split(",").filter(Boolean)) {
    const [w, h] = p.split("x").map(Number);
    list.push({ kind: "phone", w, h });
  }
  return list;
}

/**
 * The page side: each part's box, and what is wrong with them. Pure on its input so the test can hold it
 * (`judge`); MEASURE only collects.
 */
const MEASURE = `(() => {
  const W = innerWidth, H = innerHeight;
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const shown = (el) => {
    if (!el) return false;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const q = (s) => document.querySelector(s);
  const parts = {};
  const nav = [...document.querySelectorAll(".landing .top nav > *")].filter(shown);
  parts.nav = nav.map(box);
  const title = q(".landing .title img");
  parts.title = shown(title) ? [box(title)] : [];
  parts.plays = [...document.querySelectorAll(".landing .play")].filter(shown).map(box);
  const stats = q(".landing .stats");
  parts.stats = shown(stats) ? [box(stats)] : [];
  parts.statsHidden = !!stats && !shown(stats);
  parts.statsMissing = !stats;
  // the smallest text of the page's own parts, in real px: the stage's scale counts
  let minPx = Infinity;
  for (const el of document.querySelectorAll(".landing .top nav *, .landing .play *, .landing .stats *")) {
    if (!shown(el) || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const stage = el.closest(".landing");
    const scale = stage && stage.offsetWidth ? stage.getBoundingClientRect().width / stage.offsetWidth : 1;
    minPx = Math.min(minPx, parseFloat(getComputedStyle(el).fontSize) * scale);
  }
  const se = document.scrollingElement;
  return { W, H, parts, minPx: Math.round(minPx * 10) / 10, scrolls: se.scrollHeight > H + 1 || se.scrollWidth > W + 1,
    stage: document.documentElement.classList.contains("ls-stage") };
})()`;

const T = 0.5; // px a box may stand past the window's edge (sub-pixel rounding)
const inside = (b, W, H) => b.l >= -T && b.t >= -T && b.r <= W + T && b.b <= H + T;
const overlap = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1;
const union = (list) => list.length ? { l: Math.min(...list.map((b) => b.l)), t: Math.min(...list.map((b) => b.t)), r: Math.max(...list.map((b) => b.r)), b: Math.max(...list.map((b) => b.b)) } : null;

/** What is wrong at one size: a list of short sentences, empty when it fits. */
function judge(m) {
  const bad = [];
  const { W, H, parts } = m;
  if (parts.plays.length !== 2) bad.push(`${parts.plays.length} PLAY buttons shown, not 2`);
  if (!parts.title.length) bad.push("no title");
  if (!parts.nav.length) bad.push("no menu");
  if (parts.statsMissing === false && !parts.stats.length && !parts.statsHidden) bad.push("the counts are not shown and not hidden");
  for (const k of ["nav", "title", "plays", "stats"]) {
    parts[k].forEach((b, i) => { if (!inside(b, W, H)) bad.push(`${k}[${i}] out of the window ${[b.l, b.t, b.r, b.b].map(Math.round).join(",")}`); });
  }
  const groups = { nav: union(parts.nav), title: union(parts.title), plays: union(parts.plays), stats: union(parts.stats) };
  const names = Object.keys(groups);
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = groups[names[i]], b = groups[names[j]];
    if (a && b && overlap(a, b)) bad.push(`${names[i]} over ${names[j]}`);
  }
  // the two plays side by side or one over the other, never over each other
  if (parts.plays.length === 2 && overlap(parts.plays[0], parts.plays[1])) bad.push("the plays over each other");
  if (m.scrolls) bad.push("the page scrolls");
  return bad;
}

async function settle(chrome) {
  // the title's picture decides its height: wait for it, then two frames for the layout
  await chrome.waitFor(`(() => { const i = document.querySelector(".landing .title img"); return i && i.complete && i.naturalWidth > 0; })()`, 15000, 100);
  await chrome.eval(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1))))`);
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  fs.mkdirSync(o.out, { recursive: true });
  const shots = new Set(o.shots.split(",").filter(Boolean));
  const res = [];
  let defects = 0, shotDefects = 0;
  const chrome = await launch({ width: 2560, height: 1440, port: 0 });
  try {
    let lastKind = null;
    for (const s of sizes(o)) {
      if (s.kind !== lastKind) {
        // a phone needs the page loaded under its metrics (the stage is decided at boot)
        lastKind = s.kind;
      }
      await chrome.send("Emulation.setDeviceMetricsOverride", { width: s.w, height: s.h, deviceScaleFactor: 1, mobile: s.kind === "phone",
        ...(s.kind === "phone" ? { screenOrientation: s.w > s.h ? { type: "landscapePrimary", angle: 90 } : { type: "portraitPrimary", angle: 0 } } : {}) });
      await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: s.kind === "phone", maxTouchPoints: s.kind === "phone" ? 5 : 1 });
      if (s.kind === "phone" || res.length === 0) {
        await chrome.goto(o.base + "/", 300);
        await chrome.eval(`(() => { localStorage.clear(); return 1; })()`);
        await chrome.goto(o.base + "/", 1500);
        if (!(await chrome.waitFor(`!!document.querySelector(".landing .play") && !!document.querySelector(".landing .stats")`, 60000))) throw new Error("the landing never came up with its counts");
        // index.html's boot splash covers the landing until it is drawn, then fades (lib/boot/bootSplash.ts)
        if (!(await chrome.waitFor(`!document.getElementById("boot-splash")`, 30000))) throw new Error("the boot splash never went");
      }
      await settle(chrome);
      const m = await chrome.eval(MEASURE);
      const bad = judge(m);
      const key = `${s.kind}-${s.w}x${s.h}`;
      res.push({ key, ...s, bad, minPx: m.minPx, statsHidden: m.parts.statsHidden, stage: m.stage });
      if (bad.length) defects++;
      const want = shots.has(`${s.w}x${s.h}`) || (bad.length && shotDefects++ < 40);
      if (want) {
        const { data } = await chrome.send("Page.captureScreenshot", { format: "jpeg", quality: 82 });
        fs.writeFileSync(path.join(o.out, `${key}.jpg`), Buffer.from(data, "base64"));
      }
      if (bad.length) console.log(key.padEnd(18), bad.join("; "));
    }
  } finally {
    await chrome.close();
  }
  fs.writeFileSync(path.join(o.out, "landing_grid.json"), JSON.stringify(res, null, 1));
  const hidden = res.filter((r) => r.statsHidden).map((r) => r.key);
  const minPx = Math.min(...res.map((r) => r.minPx));
  console.log(`${res.length} sizes, ${defects} with a defect; counts hidden at ${hidden.length} (${hidden.slice(0, 6).join(", ")}${hidden.length > 6 ? ", ..." : ""}); smallest text ${minPx} px`);
  process.exit(defects ? 1 : 0);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(2); });
module.exports = { parseArgs, range, sizes, judge };
