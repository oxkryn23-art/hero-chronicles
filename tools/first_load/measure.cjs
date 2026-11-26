/**
 * measure.cjs - what a first visit costs: requests, bytes and time to the
 * first paint, in a cold Chrome, on a throttled network, through a gzip
 * proxy that stands in for a production reverse proxy.
 *
 *   node tools/first_load/measure.cjs --base http://127.0.0.1:8795
 *   node tools/first_load/measure.cjs --base http://127.0.0.1:8795 --runs 7 --network none
 *
 *   --base URL      a running game server serving a BUILT web/dist (the API
 *                   behind it - the "new player" scenario makes a guest).
 *   --runs N        loads per scenario, a fresh Chrome profile each (default 5);
 *                   the report is the median.
 *   --network P     slow4g (default: 1.6 Mbit/s down, 750 kbit/s up, 150 ms
 *                   RTT - Lighthouse's mobile profile), fast (40 Mbit/s,
 *                   20 ms) or none. Applies to every request, other origins
 *                   included.
 *   --no-gzip       measure what the server sends as it is. By default a
 *                   local proxy gzips text answers the way a production reverse
 *                   proxy would, so the bytes and
 *                   times are the ones a player gets, not the dev server's.
 *   --json FILE     also write every run's numbers.
 *
 * Scenarios:
 *   landing    a visitor with no session: the landing page.
 *   new-guest  a fresh guest session (made through /api/auth/guest before the
 *              load): the name entry, the first screen a new player plays.
 *
 * Per load: requests (all, and to other origins), bytes over the wire
 * (encodedDataLength, headers included), first-contentful-paint, the moment
 * the boot splash is gone (since 2026-11-05 that is the app's first screen
 * DRAWN, not mounted - lib/boot/bootSplash.ts), and when the
 * scenario's own screen is on the page, and largest-contentful-paint (the
 * landing's backdrop, as a rule). Reading: the median of --runs.
 */
const http = require("node:http");
const zlib = require("node:zlib");
const fs = require("node:fs");
const { launch, sleep } = require("../cdp/cdp.cjs");

const NETWORKS = {
  slow4g: { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
  fast: { offline: false, latency: 20, downloadThroughput: (40 * 1024 * 1024) / 8, uploadThroughput: (10 * 1024 * 1024) / 8 },
  none: null,
};

function parseArgs(argv) {
  const o = { base: null, runs: 5, network: "slow4g", gzip: true, json: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") o.base = argv[++i].replace(/\/+$/, "");
    else if (a === "--runs") o.runs = Number(argv[++i]);
    else if (a === "--network") o.network = argv[++i];
    else if (a === "--no-gzip") o.gzip = false;
    else if (a === "--json") o.json = argv[++i];
    else throw new Error(`unknown option ${a}`);
  }
  if (!o.base) throw new Error("--base URL is required");
  if (!(o.network in NETWORKS)) throw new Error(`--network: ${Object.keys(NETWORKS).join(", ")}`);
  if (!(o.runs >= 1)) throw new Error("--runs must be 1 or more");
  return o;
}

const COMPRESSIBLE = /^(text\/|application\/(javascript|json|xml)|image\/svg)/;

/** A reverse proxy's gzip encoding, roughly: text answers gzipped when the browser asks. */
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

/** In the page from its first byte: when the boot splash goes, i.e. the app's first screen is drawn. */
const PAGE_PROBE = `(() => {
  window.__fl = { splashGone: null, lcp: null, lcpWhat: null };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        window.__fl.lcp = e.startTime;
        window.__fl.lcpWhat = e.url || (e.element ? e.element.tagName + "." + e.element.className : "?");
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch (e) { /* no LCP in this browser */ }
  new MutationObserver((_, obs) => {
    if (document.readyState !== "loading" && !document.getElementById("boot-splash")) {
      window.__fl.splashGone = performance.now(); obs.disconnect();
    }
  }).observe(document, { childList: true, subtree: true });
})();`;

const SCREEN_READY = {
  landing: `!!document.getElementById("app")?.children.length && !document.getElementById("boot-splash")`,
  "new-guest": `!!document.querySelector("#app input")`,
};

async function loadOnce(o, base, scenario) {
  const chrome = await launch({ port: 0, headless: true, width: 1920, height: 1080 });
  const { send, events } = chrome;
  try {
    await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    const net = NETWORKS[o.network];
    if (net) await send("Network.emulateNetworkConditions", net);
    if (scenario === "new-guest") {
      // The session is made before the measured load, as the landing's PLAY does.
      await chrome.goto("about:blank", 100);
      const r = await fetch(base + "/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const { token } = await r.json();
      await chrome.goto(base + "/__measure.txt", 300); // same origin, a plain 404: only to set storage
      await chrome.eval(`localStorage.clear(); localStorage.setItem("hc_session", ${JSON.stringify(token)})`);
    }
    await send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_PROBE });
    events.length = 0;
    const url = base + "/";
    const t0 = Date.now();
    await send("Page.navigate", { url });
    // Wait for the scenario's screen, then for the network to stay quiet 2 s.
    const ready = await chrome.waitFor(SCREEN_READY[scenario], 90000, 100);
    // An upper bound: the poll that saw the screen ran up to 100 ms after it.
    const screenAt = ready ? await chrome.eval(`performance.now()`) : null;
    const requests = new Map();
    let navStart = null;
    let lastActivity = Date.now();
    const drain = () => {
      while (events.length) {
        const ev = events.shift();
        const p = ev.params || {};
        if (ev.method === "Network.requestWillBeSent") {
          requests.set(p.requestId, { url: p.request.url, bytes: 0, done: false, start: p.timestamp, end: null });
          if (navStart == null) navStart = p.timestamp;
          lastActivity = Date.now();
        } else if (ev.method === "Network.loadingFinished" || ev.method === "Network.loadingFailed") {
          const r = requests.get(p.requestId);
          if (r) { r.bytes = p.encodedDataLength || 0; r.done = true; r.failed = ev.method === "Network.loadingFailed"; r.end = p.timestamp; }
          lastActivity = Date.now();
        }
      }
    };
    for (;;) {
      drain();
      const open = [...requests.values()].some((r) => !r.done);
      if (!open && Date.now() - lastActivity > 2000) break;
      if (Date.now() - t0 > 120000) break;
      await sleep(100);
    }
    const page = await chrome.eval(`(() => {
      const fcp = performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint");
      const nav = performance.getEntriesByType("navigation")[0];
      return { fcp: fcp ? fcp.startTime : null, splashGone: window.__fl ? window.__fl.splashGone : null,
               lcp: window.__fl ? window.__fl.lcp : null, lcpWhat: window.__fl ? window.__fl.lcpWhat : null,
               dcl: nav ? nav.domContentLoadedEventEnd : null };
    })()`);
    const origin = new URL(base).origin;
    const list = [...requests.values()].filter((r) => /^https?:/.test(r.url));
    const thirdParty = list.filter((r) => new URL(r.url).origin !== origin);
    return {
      scenario, ready,
      requests: list.length,
      thirdPartyRequests: thirdParty.length,
      thirdPartyHosts: [...new Set(thirdParty.map((r) => new URL(r.url).host))],
      kb: Math.round(list.reduce((s, r) => s + r.bytes, 0) / 1024),
      fcpMs: page.fcp == null ? null : Math.round(page.fcp),
      lcpMs: page.lcp == null ? null : Math.round(page.lcp),
      lcpWhat: page.lcpWhat,
      splashGoneMs: page.splashGone == null ? null : Math.round(page.splashGone),
      dclMs: page.dcl == null ? null : Math.round(page.dcl),
      screenMs: screenAt == null ? null : Math.round(screenAt),
      // bytes, then when it started and ended (ms after the page's first request)
      urls: list.map((r) => `${r.bytes}\t${Math.round((r.start - navStart) * 1000)}-${r.end == null ? "?" : Math.round((r.end - navStart) * 1000)} ms\t${r.url.replace(origin, "")}`),
    };
  } finally {
    await chrome.close();
  }
}

const median = (xs) => {
  const v = xs.filter((x) => x != null).sort((a, b) => a - b);
  return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
};

async function main() {
  const o = parseArgs(process.argv.slice(2));
  let proxy = null;
  let base = o.base;
  if (o.gzip) { proxy = await startGzipProxy(o.base); base = proxy.url; }
  const all = [];
  try {
    console.log(`measuring ${o.base}${o.gzip ? " through a gzip proxy" : ""}, network ${o.network}, ${o.runs} runs`);
    for (const scenario of ["landing", "new-guest"]) {
      const runs = [];
      for (let i = 0; i < o.runs; i++) {
        const r = await loadOnce(o, base, scenario);
        runs.push(r);
        console.log(`  ${scenario} #${i + 1}: ${r.requests} req (${r.thirdPartyRequests} 3rd), ${r.kb} KB, FCP ${r.fcpMs} ms, LCP ${r.lcpMs} ms, app ${r.splashGoneMs} ms, screen ${r.screenMs} ms${r.ready ? "" : " NOT READY"}`);
      }
      all.push(...runs);
      const m = (k) => median(runs.map((r) => r[k]));
      console.log(`  ${scenario} MEDIAN: ${m("requests")} requests (${m("thirdPartyRequests")} to ${[...new Set(runs.flatMap((r) => r.thirdPartyHosts))].join(", ") || "no other origin"}), ${m("kb")} KB, FCP ${m("fcpMs")} ms, LCP ${m("lcpMs")} ms, splash gone ${m("splashGoneMs")} ms, screen ${m("screenMs")} ms`);
      console.log(`  largest contentful paint of the last run: ${runs[runs.length - 1].lcpWhat}`);
      console.log(`  requests of the last ${scenario} run (bytes, start-end, url):`);
      for (const line of runs[runs.length - 1].urls) console.log(`      ${line}`);
    }
    if (o.json) fs.writeFileSync(o.json, JSON.stringify({ options: o, runs: all }, null, 2));
  } finally {
    if (proxy) proxy.server.close();
  }
}

if (require.main === module) {
  main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
}

module.exports = { parseArgs, NETWORKS };
