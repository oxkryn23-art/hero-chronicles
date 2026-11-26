/**
 * styles.cjs - did a change move any colour it should not have? Opens the same
 * screens on two clients against one API (stack.cjs --also-web: this branch and
 * a checkout of main) and compares every colour-bearing computed style of every
 * element of the PC HUD and the open window, element by element in DOM order.
 *
 *   node tools/ui_themes/styles.cjs BRANCH_BASE MAIN_BASE OUT_JSON [WxH]
 *
 * Exits 1 on any difference. Pixels of a live page differ run to run (clocks,
 * animations); computed styles do not.
 */
const fs = require("node:fs");
const { launch, sleep } = require("../cdp/cdp.cjs");
const [, , A, B, outFile, sizeArg] = process.argv;
const [W, H] = (sizeArg || "1920x1080").split("x").map(Number);
const SCREENS = ["home", "character", "shop", "quests", "guild", "summon", "upgrade", "friends", "ranking", "settings"];
const PROPS = ["color", "background-color", "background-image", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
  "box-shadow", "text-shadow", "outline-color", "filter", "backdrop-filter", "opacity", "scrollbar-color", "fill", "stroke"];
const DUMP = `(() => {
  const roots = [...document.querySelectorAll(".pchud, .ui-layer, .pc-win, .chat, .tracker")];
  const seen = new Set(); const out = [];
  for (const r of roots) for (const e of [r, ...r.querySelectorAll("*")]) {
    if (seen.has(e)) continue; seen.add(e);
    for (const pseudo of [null, "::before", "::after"]) {
      const cs = getComputedStyle(e, pseudo);
      if (pseudo && (cs.content === "none" || cs.content === "normal")) continue;
      const cls = typeof e.className === "string" ? e.className.replace(/svelte-[a-z0-9]+/g, "").trim().split(/\\s+/).slice(0, 3).join(".") : "";
      out.push([e.tagName.toLowerCase() + (cls ? "." + cls : "") + (pseudo || ""), ${JSON.stringify(PROPS)}.map((p) => cs.getPropertyValue(p)).join(" | ").split(location.origin).join("ORIGIN")]);
    }
  }
  return out;
})()`;

async function dump(base) {
  const chrome = await launch({ width: W, height: H, port: 0 });
  const res = {};
  try {
    await chrome.goto(base + "/", 2000);
    const tok = await chrome.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await chrome.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await chrome.goto(base + "/", 2000);
    if (!(await chrome.waitFor(`window.__app && window.__app.phase()==="home" && window.__app.nav && !document.getElementById("boot-splash")`, 90000))) throw new Error("no home");
    await sleep(3000);
    for (const sc of SCREENS) {
      if (sc !== "home") { await chrome.eval(`(() => { void window.__app.nav(${JSON.stringify(sc)}); return 1; })()`); await sleep(3000); }
      res[sc] = await chrome.eval(DUMP);
      if (sc !== "home") { await chrome.eval(`(() => { window.__app.closeScreen(); return 1; })()`); await sleep(1200); }
    }
  } finally { await chrome.close(); }
  return res;
}
(async () => {
  const [a, b] = await Promise.all([dump(A), dump(B)]);
  const report = {};
  let diffs = 0, total = 0;
  for (const sc of SCREENS) {
    const x = a[sc] || [], y = b[sc] || [];
    const d = [];
    if (x.length !== y.length) d.push(`element count ${x.length} vs ${y.length}`);
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      total++;
      if (x[i][0] !== y[i][0] || x[i][1] !== y[i][1]) d.push({ i, branch: x[i], main: y[i] });
    }
    report[sc] = { elements: x.length, diffs: d.slice(0, 20), count: d.length };
    diffs += d.length;
    console.log(sc.padEnd(10), "elements", x.length, "/", y.length, "differences", d.length);
  }
  fs.writeFileSync(outFile, JSON.stringify({ size: `${W}x${H}`, compared: total, diffs, report }, null, 1));
  console.log(diffs ? `DIFFERENT: ${diffs}` : `IDENTICAL: ${total} element styles`);
  process.exit(diffs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
