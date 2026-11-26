/**
 * cdp_selftest.cjs - does the dependency-free CDP path actually work here?
 * Proves the three things a strip needs: a real 1920x1080 viewport, evaluate,
 * and a PNG that is not blank.
 *
 *   node tools/cdp/cdp_selftest.cjs
 */
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("./cdp.cjs");

const OUT = path.join(__dirname, "out");
const BASE = process.env.BASE || "http://localhost:5173/";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = await launch({ width: 1920, height: 1080 });
  try {
    const login = await fetch(BASE + "api/dev/login", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    }).then((r) => r.json());
    await chrome.goto(BASE);
    await chrome.eval(`localStorage.setItem('hc_session', ${JSON.stringify(login.token)})`);
    await chrome.goto(BASE, 2000);
    const gotWorld = await chrome.waitFor("document.querySelector('.world')", 60000);
    await sleep(6000);
    const size = await chrome.eval("innerWidth + 'x' + innerHeight + ' dpr ' + devicePixelRatio");
    const file = await chrome.screenshot(path.join(OUT, "cdp-selftest.png"));
    const bytes = fs.statSync(file).size;
    console.log("viewport        : " + size);
    console.log("village mounted : " + gotWorld);
    console.log("screenshot      : " + path.relative(process.cwd(), file) + "  " + bytes + " bytes");
    console.log(bytes > 50000 && size.startsWith("1920x1080") ? "PASS" : "FAIL");
  } finally {
    await chrome.close();
  }
})().catch((e) => { console.error("STOPPED: " + e.message); process.exit(1); });
