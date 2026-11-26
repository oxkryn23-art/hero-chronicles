/**
 * walk.cjs - walk the onboarding tutorial end to end with a brand-new guest,
 * in a real headless Chrome, the way a player clicks it.
 *
 *   node tools/tutorial_walk/walk.cjs --stack
 *   node tools/tutorial_walk/walk.cjs --base http://127.0.0.1:5391
 *   node tools/tutorial_walk/walk.cjs --stack --browsers 3 --click-delay 0 --jitter 400 --reload-at pick-team
 *
 * The one tutorial walker. It reads the tutorial from the server the
 * way the client does (`/api/account`'s `tutorial`), so a new or reordered
 * step needs nothing here. For each step it clicks whatever the step puts on
 * screen: a dialogue line, the info card's Continue, the coach's ring, or - for
 * a step that marks enemies instead of ringing one - a `.targetable` unit.
 *
 * OPTIONS
 *   --base URL          a running web client to walk (its own API behind it).
 *   --stack             start a throwaway stack instead: the API with its own
 *                       temp DATA_DIR and DEV_TOOLS, and Vite (strict port)
 *                       pointed at it; both stopped and the data deleted at
 *                       the end.
 *   --api-port N        the stack's ports. Left out, they are picked free: the
 *   --vite-port N       API starts on port 0 and the OS gives it one; Vite gets
 *                       a port checked free on every local address. Either
 *                       way the walk believes a port only when the server's
 *                       OWN output names it - a probe of the port answers just
 *                       as well when someone else's server holds it. A port
 *                       given here is checked free first, and refused if not.
 *   --browsers N        walk N new guests at once, each in its own Chrome.
 *                       Default 1.
 *   --cdp-port N        first Chrome debugging port (N, N+1, ...), checked
 *                       free. Left out, each Chrome picks a free one itself
 *                       and names it in its own profile (cdp.cjs).
 *   --click-delay MS    wait this long after a step's target appears before
 *                       clicking it. Default 300. 0 clicks at once - the
 *                       fastest a player can be, which is how the victory
 *                       screen's Continue race was found (ee9ee5c).
 *   --jitter MS         add 0..MS at random to every delay.
 *   --reload-at ID      reload the page the first time step ID comes up
 *                       (repeatable): a player who refreshes mid-tutorial.
 *   --step-timeout S    give up on a step after S seconds. Default 120.
 *   --cpu-throttle R    run every page's CPU R times slower (CDP
 *                       Emulation.setCPUThrottlingRate): a slow phone, or a
 *                       busy machine on demand. Default 1, no throttling.
 *   --net slow          a slow mobile connection on every page (CDP
 *                       Network.emulateNetworkConditions: 400 ms latency,
 *                       1.5 Mbit/s down, 750 kbit/s up) - how the tutorial's
 *                       chest once went silent. Walk
 *                       it against a RELEASE build (--base on a server serving
 *                       web/dist): the dev Vite fetches every module on its
 *                       own and makes a slow line far worse than it is. Give
 *                       it a long --step-timeout (300).
 *   --out DIR           where a stalled walk's screenshot goes. Default the OS
 *                       temp dir.
 *   --headful           show the browsers.
 *   --phone WxH         walk as a phone held sideways: a WxH mobile viewport in
 *                       landscape, touch on, and every press a TAP (CDP touch
 *                       events), not a mouse click. The walk checks the page
 *                       took the phone's landscape stage (html.ls-stage) and
 *                       not the PC layout (html.pc). Without it the window is
 *                       1920x1080 and the walk checks html.pc instead.
 *   --window WxH        walk the PC layout in a WxH desktop window instead of
 *                       1920x1080 (at least 1280x680, the PC layout's least -
 *                       pcLayout.ts); the walk still checks html.pc. Not with
 *                       --phone.
 *   --shots DIR         save a screenshot of every step as it first shows,
 *                       and again each time its pointer moves to another
 *                       control, named <n>-<browser>-<step id>[-<target>].png
 *                       - the walk to look at.
 *   --idle-at ID        on step ID, press nothing and wait for it to end on
 *                       its own (repeatable): a `look` step must (TutorialStep.
 *                       look, 5 s). The walk prints how long it took.
 *   --typing FILE       measure how smoothly the conversation types its lines
 *                       (typing.cjs) and write the numbers to FILE as JSON.
 *                       The walk then waits for each line to finish typing
 *                       before it taps on.
 *   --dim-check         on every pointer, check on the page that the coach's
 *                       dim is painted around the ring (dimcheck.cjs: the
 *                       frame captured with the dim and without it, compared
 *                       point by point) and name what covers it where it is
 *                       not. The walk fails when a pointer is dimmed on less
 *                       than 90 % of the screen.
 *   --intro FILE        measure how smoothly the tutorial fight's opening
 *                       title flies in (intro.cjs): a Chrome trace from the
 *                       press on "Start Battle" to the title's end, the frames
 *                       the compositor presented and dropped during the
 *                       fly-in and the long tasks under it, written to FILE
 *                       as JSON.
 *   --perf FILE         record how smoothly every step runs (perf.cjs): late
 *                       frames, long tasks, requests and bytes per step, URLs
 *                       fetched twice; the start is cold (the cache cleared
 *                       before the name entry loads); after the tutorial the
 *                       finished player reloads the page twice, warm and
 *                       with the cache cleared. Written to FILE as JSON, a
 *                       table printed.
 *   --profile FILE      with --perf: a CPU profile of the tutorial's document
 *                       (CDP Profiler, 1 ms samples), written to FILE
 *                       (.cpuprofile - Chrome DevTools opens it), for the
 *                       long tasks the table names.
 *
 * Past the clicking, it checks what the walk must have DONE (`pathProblems`),
 * and a walk that reached the end without it fails: on the first step after
 * the battle it asks the server for a PvP fight, which must be refused
 * (PVP_LOCKED - the Arena opens when the tutorial is finished, 2026-10-17);
 * at the end the team that fought must stand at the 2nd spell's level, and a
 * hero must really have unlocked its 2nd spell through the Heroes screen.
 *
 * It NEVER walks the developer's own servers: a --base on :5173 or :8787 is
 * refused, because every walk makes a new guest account in that server's
 * data. Exit code 0 when every walk finished the tutorial, 1 otherwise.
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const { RECORDER, summarize } = require("./typing.cjs");
const { dimCheck, dimLine } = require("./dimcheck.cjs");
const intro = require("./intro.cjs");
const perf = require("./perf.cjs");

const REPO = path.resolve(__dirname, "..", "..");
const OPERATOR_PORTS = [5173, 8787];

/** `--net`'s connections, as CDP Network.emulateNetworkConditions takes them (bytes per second). */
const NET_PROFILES = {
  slow: { offline: false, latency: 400, downloadThroughput: (1.5 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
};

/** The options, from argv. Throws on a bad one. Exported for the test. */
function parseArgs(argv) {
  const o = {
    base: null, stack: false, apiPort: null, vitePort: null, browsers: 1, cdpPort: null,
    clickDelay: 300, jitter: 0, reloadAt: [], stepTimeout: 120, cpuThrottle: 1, out: os.tmpdir(), headful: false,
    phone: null, window: null, shots: null, idleAt: [], typing: null, dimCheck: false, intro: null, perf: null, profile: null,
    net: null,
  };
  const num = (name, v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${name} needs a number, got ${v}`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === "--base") o.base = next().replace(/\/$/, "");
    else if (a === "--stack") o.stack = true;
    else if (a === "--api-port") o.apiPort = num(a, next());
    else if (a === "--vite-port") o.vitePort = num(a, next());
    else if (a === "--browsers") o.browsers = Math.max(1, Math.floor(num(a, next())));
    else if (a === "--cdp-port") o.cdpPort = num(a, next());
    else if (a === "--click-delay") o.clickDelay = num(a, next());
    else if (a === "--jitter") o.jitter = num(a, next());
    else if (a === "--reload-at") o.reloadAt.push(next());
    else if (a === "--step-timeout") o.stepTimeout = num(a, next());
    else if (a === "--cpu-throttle") o.cpuThrottle = Math.max(1, num(a, next()));
    else if (a === "--out") o.out = next();
    else if (a === "--net") {
      const v = next();
      if (!(v in NET_PROFILES)) throw new Error(`--net needs one of ${Object.keys(NET_PROFILES).join(", ")}, got ${v}`);
      o.net = v;
    }
    else if (a === "--headful") o.headful = true;
    else if (a === "--perf") o.perf = next();
    else if (a === "--profile") o.profile = next();
    else if (a === "--phone") {
      const m = /^(\d+)x(\d+)$/.exec(next());
      if (!m || Number(m[1]) <= Number(m[2])) throw new Error("--phone needs WxH held sideways, wider than tall (e.g. 844x390)");
      o.phone = { width: Number(m[1]), height: Number(m[2]) };
    }
    else if (a === "--window") {
      const m = /^(\d+)x(\d+)$/.exec(next());
      if (!m || Number(m[1]) < 1280 || Number(m[2]) < 680) throw new Error("--window needs WxH of at least 1280x680, the PC layout's least (e.g. 1366x768)");
      o.window = { width: Number(m[1]), height: Number(m[2]) };
    }
    else if (a === "--shots") o.shots = next();
    else if (a === "--idle-at") o.idleAt.push(next());
    else if (a === "--typing") o.typing = next();
    else if (a === "--dim-check") o.dimCheck = true;
    else if (a === "--intro") o.intro = next();
    else throw new Error(`unknown option ${a}`);
  }
  if (o.phone && o.window) throw new Error("give --phone or --window, not both");
  if (o.stack === !!o.base) throw new Error("give exactly one of --base URL or --stack");
  const ports = o.stack ? [o.apiPort, o.vitePort].filter((p) => p != null) : [Number(new URL(o.base).port || 80)];
  const bad = ports.filter((p) => OPERATOR_PORTS.includes(p));
  if (bad.length) throw new Error(`refusing :${bad.join(", :")} - the developer's own servers; a walk adds a guest to their data`);
  return o;
}

/** Every local address a server can hold a port on. */
const LOCAL_HOSTS = ["127.0.0.1", "0.0.0.0", "::1", "::"];

/** Can `port` be listened on at `host`? An address this machine lacks counts as free. */
const canListen = (port, host) => new Promise((ok) => {
  const s = net.createServer();
  s.once("error", (e) => ok(e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT"));
  s.once("listening", () => s.close(() => ok(true)));
  s.listen({ port, host, exclusive: true });
});

/**
 * Is `port` free on EVERY local address? A server can hold 127.0.0.1 alone,
 * ::1 alone or all of them; a check of 127.0.0.1 alone calls a port held on
 * ::1 free, and Vite on "localhost" can sit on ::1.
 */
async function portFree(port) {
  for (const h of LOCAL_HOSTS) if (!(await canListen(port, h))) return false;
  return true;
}

/** A port the OS hands out as free, checked free everywhere, not the developer's and not in `avoid`. */
async function pickFreePort(avoid = []) {
  for (let i = 0; i < 20; i++) {
    const port = await new Promise((ok, bad) => {
      const s = net.createServer().once("error", bad);
      s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); });
    });
    if (!OPERATOR_PORTS.includes(port) && !avoid.includes(port) && await portFree(port)) return port;
  }
  throw new Error("found no free port in 20 tries");
}

const killTree = (p) => {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
  else p.kill();
};

/**
 * The lines of a stack server's output worth a walk's log: Vite rebuilding
 * its deps or reloading the pages, and any error. A page that loses a module
 * says only "Failed to fetch dynamically imported module"; the server is the
 * one that knows why. Exported for the test.
 */
function serverNews(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => /optimiz|reload|error|fail|outdated/i.test(l));
}

/**
 * Start a server and wait until ITS OWN output names the port it listens on
 * (`re`'s first group). Not a probe of the port: that answers just as well
 * when someone else's server got there first. Its output keeps being read
 * (and dropped) after, so a full pipe never stalls it. Kills it on failure.
 */
function startOwned(name, cmd, args, opts, re, ms) {
  return new Promise((ok, bad) => {
    // npx is a .cmd on Windows and needs the shell, which takes one command
    // line (args beside shell:true are deprecated, DEP0190)
    const proc = process.platform === "win32"
      ? spawn([cmd, ...args].join(" "), { ...opts, shell: true, stdio: ["ignore", "pipe", "pipe"] })
      : spawn(cmd, args, { ...opts, stdio: ["ignore", "pipe", "pipe"] });
    let tail = "", done = false;
    const fail = (why) => { if (done) return; done = true; clearTimeout(timer); killTree(proc); bad(new Error(`${name} ${why}${tail ? `:\n${tail.slice(-800)}` : ""}`)); };
    const timer = setTimeout(() => fail(`named no port in ${ms / 1000} s`), ms);
    const read = (chunk) => {
      const text = chunk.toString().replace(/\x1b\[[0-9;]*m/g, "");
      if (done) {
        for (const line of serverNews(text)) console.log(`${name}: ${line}`);
        return;
      }
      tail = (tail + text).slice(-4000);
      const m = re.exec(tail);
      if (m) { done = true; clearTimeout(timer); ok({ proc, port: Number(m[1]) }); }
    };
    proc.stdout.on("data", read);
    proc.stderr.on("data", read);
    proc.once("exit", (code) => fail(`exited (code ${code}) before it named its port`));
  });
}

async function waitHttp(url, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if ((await fetch(url)).status < 500) return; } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error(`${url} did not answer in ${ms / 1000} s`);
}

/**
 * The stack's Vite environment. VITE_CACHE_DIR puts its pre-bundled deps in
 * the stack's own temp dir (web/viteCacheDir.ts): a stack sharing them with
 * other dev servers had them rebuilt under its pages, and all three walk
 * browsers stopped on `summon-ok`. Exported for the test.
 */
function stackViteEnv(env, vitePort, apiPort, data) {
  return { ...env, VITE_DEV_PORT: String(vitePort), VITE_API_TARGET: `http://127.0.0.1:${apiPort}`, VITE_CACHE_DIR: path.join(data, "vite") };
}

/** A throwaway API + Vite on free ports. Returns { stop, apiPort, vitePort }. */
async function startStack(o) {
  for (const p of [o.apiPort, o.vitePort]) {
    if (p != null && !(await portFree(p))) throw new Error(`port ${p} is in use - someone else's server; leave --api-port / --vite-port out to get a free one`);
  }
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "tutorial-walk-"));
  const procs = [];
  const stop = async () => {
    for (const p of procs.reverse()) killTree(p);
    await sleep(1500);
    try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still locked */ }
  };
  try {
    // the API on port 0 is handed a free one by the OS and prints it
    const api = await startOwned("the API", "npx", ["tsx", "src/server/index.ts"], {
      cwd: REPO,
      env: { ...process.env, PORT: String(o.apiPort ?? 0), DATA_DIR: path.join(data, "data"), BACKUP_DIR: path.join(data, "back"), DEV_TOOLS: "1" },
    }, /Server listening on http:\/\/localhost:(\d+)/, 90000);
    procs.push(api.proc);
    if (o.apiPort != null && api.port !== o.apiPort) throw new Error(`the API opened :${api.port}, not :${o.apiPort}`);
    // Vite takes 0 as "no port" and falls back to 5173, so it gets a port
    // checked free; --strictPort makes it fail rather than move if another
    // server takes that port first, and then a picked port is picked again
    let vite = null;
    for (let attempt = 0; !vite; attempt++) {
      const want = o.vitePort ?? await pickFreePort([api.port]);
      try {
        vite = await startOwned("Vite", "npx", ["vite", "--strictPort"], {
          cwd: path.join(REPO, "web"),
          env: stackViteEnv(process.env, want, api.port, data),
        }, /Local:\s+https?:\/\/[^\s/]+:(\d+)/, 90000);
      } catch (e) {
        if (o.vitePort != null || attempt >= 2) throw e;
        continue;
      }
      procs.push(vite.proc);
      if (vite.port !== want) throw new Error(`Vite opened :${vite.port}, not :${want}`);
    }
    await waitHttp(`http://127.0.0.1:${vite.port}/`, 90000);
    /**
     * The API stopped and started again on the same port and data, with or
     * without DEV_TOOLS - how a walk plays against a server set up like the
     * public one (tools/dungeon_walk --prod). `between(dataDir)` runs while it
     * is down, as scripts/scenes/import-scenes.ts needs. A forced stop saves nothing: wait
     * out the 3 s flush before calling this.
     */
    const restartApi = async ({ devTools, between }) => {
      const old = procs.indexOf(api.proc);
      killTree(api.proc);
      const end = Date.now() + 30000;
      while (!(await portFree(api.port))) {
        if (Date.now() > end) throw new Error(`the API's port ${api.port} never came free`);
        await sleep(500);
      }
      if (between) await between(path.join(data, "data"));
      const env = { ...process.env, PORT: String(api.port), DATA_DIR: path.join(data, "data"), BACKUP_DIR: path.join(data, "back") };
      if (devTools) env.DEV_TOOLS = "1"; else delete env.DEV_TOOLS;
      const again = await startOwned("the API", "npx", ["tsx", "src/server/index.ts"], { cwd: REPO, env },
        /Server listening on http:\/\/localhost:(\d+)/, 90000);
      api.proc = again.proc;
      procs[old] = again.proc;
      if (again.port !== api.port) throw new Error(`the API came back on :${again.port}, not :${api.port}`);
    };
    return { stop, restartApi, apiPort: api.port, vitePort: vite.port };
  } catch (e) { await stop(); throw e; }
}

/** The step after the tutorial's battle, where the Arena is asked for a fight it must refuse. */
const ARENA_PROBE_AT = "back-in-village";
/** The steps the tutorial's new stretch is made of: a walk that never met one did not walk it. */
const REQUIRED_STEPS = ["back-in-village", "skills-intro", "unlock-skill"];

/**
 * What a finished walk must have done, as a list of what it did not (empty:
 * all of it). `arena` is the codes the PvP routes answered mid-tutorial;
 * `account` the account view at the end. Exported for the test.
 */
function pathProblems({ steps, arena, account }) {
  const out = [];
  for (const id of REQUIRED_STEPS) if (!steps.includes(id)) out.push(`never met the step ${id}`);
  if (!arena || arena.length === 0) out.push("never asked the Arena for a fight mid-tutorial");
  else for (const a of arena) if (a.code !== "PVP_LOCKED") out.push(`${a.path} answered ${a.code ?? a.status} mid-tutorial, not PVP_LOCKED`);
  const level = account?.spellTiers?.[0]?.requiredLevel;
  const team = (account?.activeTeam ?? []).map((id) => (account.heroes ?? []).find((h) => h.instanceId === id));
  if (!level) out.push("the account view names no spell tier");
  else if (team.length === 0 || team.some((h) => !h || h.level < level)) {
    out.push(`the team is not at level ${level}: ${team.map((h) => (h ? h.level : "?")).join(", ")}`);
  }
  if (!(account?.heroes ?? []).some((h) => h.unlockedSpells > 1)) out.push("no hero unlocked its 2nd spell");
  return out;
}

/** A console call's arguments as one line (CDP RemoteObjects; an Error has only a description). Exported for the test. */
function consoleText(args = []) {
  return args.map((a) => (a.value !== undefined ? String(a.value) : a.description ?? a.type)).join(" ");
}

/** One new guest through the whole tutorial. Resolves { ok, steps, stuckAt?, shot?, typing, idle, dims }. */
async function walkOne(o, n) {
  const tag = o.browsers > 1 ? `[${n + 1}] ` : "";
  const delay = () => sleep(o.clickDelay + Math.random() * o.jitter);
  // browsers started a few seconds apart: a fresh Vite compiles on the first
  // request, and N pages asking at once kept one of them waiting past the limit
  await sleep(n * 4000);
  let chrome = null;
  const steps = [];
  /** `window.__typing` of every document this walk loaded (--typing). */
  const typing = [];
  /** How long each --idle-at step took to end on its own, in seconds. */
  const idle = {};
  /** --dim-check: every pointer's verdict, { at: "<step>|<target>", ...judge() }. */
  const dims = [];
  /** --intro: the title's verdict (intro.cjs summarize), once measured. */
  let introResult = null;
  /** Tracing.tracingComplete's params, handed to whoever waits for them. */
  let traceComplete = null;
  /** --perf: each document's record (perf.cjs collect), in the order they were left. */
  const perfDocs = [];
  try {
    const want = o.cdpPort == null ? 0 : o.cdpPort + n;
    if (want && !(await portFree(want))) throw new Error(`debugging port ${want} is in use; leave --cdp-port out to get a free one`);
    chrome = await launch({ port: want, headless: !o.headful, ...(o.phone ?? o.window ?? {}) });
    if (o.phone) {
      await chrome.send("Emulation.setDeviceMetricsOverride",
        { ...o.phone, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: "landscapePrimary", angle: 90 } });
      await chrome.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    }
    console.log(`${tag}Chrome on :${chrome.port}`);
  } catch (e) {
    console.log(`${tag}STOPPED: ${e.message}`);
    return { ok: false, steps, stuckAt: null, typing, idle, dims, intro: introResult, perfDocs };
  }
  const { send, events } = chrome;
  const keepTyping = async () => {
    if (!o.typing) return;
    const rec = await chrome.eval(`window.__typing ? JSON.stringify(window.__typing) : null`).catch(() => null);
    if (rec) typing.push(JSON.parse(rec));
  };
  // the page's own errors and the world map's lines, printed as they come: a
  // stall is usually explained by something the page said a minute before it
  const t0 = Date.now();
  const say = (line) => console.log(`${tag}  page ${((Date.now() - t0) / 1000).toFixed(1)}s: ${line.slice(0, 600)}`);
  // a dialog (confirm/alert) would block the page: accept it, as a player would
  const dialogs = setInterval(() => {
    while (events.length) {
      const ev = events.shift();
      if (ev.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
      else if (ev.method === "Tracing.tracingComplete") traceComplete?.(ev.params);
      else if (ev.method === "Runtime.consoleAPICalled") {
        const text = consoleText(ev.params.args);
        if (ev.params.type === "error" || /\[worldmap\]|NOT LOADED/.test(text)) say(`console.${ev.params.type}: ${text}`);
      } else if (ev.method === "Runtime.exceptionThrown") {
        const d = ev.params.exceptionDetails;
        say(`uncaught: ${d.exception?.description ?? d.text}`);
      }
    }
  }, 200);
  const click = async (x, y) => {
    if (o.phone) {
      // a finger, not a mouse: the touch events a phone's browser gets
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await sleep(60);
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      return;
    }
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await sleep(40);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 }); await sleep(60);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
  };
  const centre = (js) => chrome.eval(`(()=>{const e=(${js}); if(!e) return null; const b=e.getBoundingClientRect(); if(!b.width) return null; return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)};})()`);
  try {
    if (o.cpuThrottle > 1) await send("Emulation.setCPUThrottlingRate", { rate: o.cpuThrottle });
    if (o.net) { await send("Network.enable", {}); await send("Network.emulateNetworkConditions", NET_PROFILES[o.net]); }
    if (o.typing) await send("Page.addScriptToEvaluateOnNewDocument", { source: RECORDER });
    if (o.intro) await send("Page.addScriptToEvaluateOnNewDocument", { source: intro.RECORDER });
    if (o.perf) await send("Page.addScriptToEvaluateOnNewDocument", { source: perf.RECORDER });
    await chrome.goto(o.base + "/", 2000);
    await chrome.eval(`localStorage.clear(); fetch("/api/auth/guest",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>localStorage.setItem("hc_session",j.token))`);
    // --perf: the new player's start is cold - nothing of the first visit's in the cache
    if (o.perf) await send("Network.clearBrowserCache", {});
    if (o.profile) { await send("Profiler.enable", {}); await send("Profiler.setSamplingInterval", { interval: 1000 }); await send("Profiler.start", {}); }
    await chrome.goto(o.base + "/", 1000);
    // one reload if the name entry is slow to come: a page that loaded while
    // Vite was still optimising its dependencies never finishes loading
    if (!(await chrome.waitFor(`document.querySelector("input")`, 60000))) {
      console.log(`${tag}  the name entry is late - reloading once`);
      await send("Page.reload", {});
      if (!(await chrome.waitFor(`document.querySelector("input")`, 60000))) throw new Error("the name entry never appeared");
    }
    // index.html's boot splash stays over the page until the landing's picture is drawn, and then fades
    // (lib/boot/bootSplash.ts): the first press waits for it to be gone, as a player's eye does
    if (!(await chrome.waitFor(`!document.getElementById("boot-splash")`, 30000))) throw new Error("the boot splash never went");
    await sleep(800);
    await chrome.eval(`(()=>{const i=document.querySelector(".name input"); i.focus(); i.select();})()`);
    await send("Input.insertText", { text: "Walk" + Math.floor(Math.random() * 90000 + 10000) });
    const enter = await centre(`[...document.querySelectorAll("button")].find(b=>/enter the game/i.test(b.textContent))`);
    if (!enter) throw new Error("no 'Enter the game' button");
    await click(enter.x, enter.y);
    await sleep(5000);
    const layout = await chrome.eval(`({ pc: document.documentElement.classList.contains("pc"), ls: document.documentElement.classList.contains("ls-stage") })`);
    const wantLayout = o.phone ? { pc: false, ls: true } : { pc: true, ls: false };
    if (wantLayout && (layout.pc !== wantLayout.pc || layout.ls !== wantLayout.ls)) {
      throw new Error(`the wrong layout for this window: html.pc ${layout.pc}, html.ls-stage ${layout.ls}`);
    }
    console.log(`${tag}  layout: ${o.phone ? `phone ${o.phone.width}x${o.phone.height} landscape (ls-stage)` : `PC (html.pc) ${o.window ? `${o.window.width}x${o.window.height}` : "1920x1080"}`}`);
    if (o.shots) fs.mkdirSync(o.shots, { recursive: true });
    const reloaded = new Set();
    let arena = null;
    let shotAt = "";
    let dimAt = "";
    /** --intro: tracing since this time (ms), until the title has come and gone. */
    let tracingSince = 0, introSeen = false;
    let last = null, since = Date.now();
    for (;;) {
      const s = await chrome.eval(`(async()=>{const a=await fetch("/api/account",{headers:{"x-session":localStorage.getItem("hc_session")}}).then(r=>r.json());
        return {active:a.tutorial.active, step:a.tutorial.step, total:a.tutorial.totalSteps, id:a.tutorial.current&&a.tutorial.current.id,
          dlg:!!document.querySelector(".dlg .text"), ring:!!document.querySelector(".coach .ring"),
          at:(document.querySelector(".coach")||{dataset:{}}).dataset.target||"",
          cont:!!document.querySelector(".infowrap .cont"), tgt:!!document.querySelector(".targetable"),
          intro:!!document.querySelector(".locintro")};})()`);
      if (tracingSince) {
        introSeen ||= s.intro;
        if ((introSeen && !s.intro) || Date.now() - tracingSince > 60000) {
          tracingSince = 0;
          const events = await intro.stopTrace(send, () => new Promise((ok) => { traceComplete = ok; }));
          introResult = intro.summarize(events);
          console.log(`${tag}  ${intro.introLine(introResult)}`);
        }
      }
      if (!s.active) {
        const account = await chrome.eval(`fetch("/api/account",{headers:{"x-session":localStorage.getItem("hc_session")}}).then(r=>r.json())`);
        const problems = pathProblems({ steps, arena, account });
        if (problems.length) {
          console.log(`${tag}WRONG PATH after ${steps.length} steps: ${problems.join("; ")}`);
          return { ok: false, steps, stuckAt: null, typing, idle, dims, intro: introResult, perfDocs };
        }
        if (o.perf) {
          perfDocs.push(await perf.collect(chrome, "tutorial"));
          if (o.profile) fs.writeFileSync(o.profile, JSON.stringify((await send("Profiler.stop", {})).profile));
          // the finished player comes back: the page reloaded with the cache warm, then cold
          for (const [label, clear] of [["warm-reload", false], ["cold-reload", true]]) {
            if (clear) await send("Network.clearBrowserCache", {});
            await send("Page.reload", {});
            await sleep(500);
            await chrome.waitFor(`window.__perf && window.__perf.ready !== null && !document.querySelector(".loading")`, 60000);
            await sleep(4000); // what runs after the cover: the music, the map's background boot
            perfDocs.push(await perf.collect(chrome, label));
          }
        }
        console.log(`${tag}DONE: ${steps.length} steps; the Arena refused mid-tutorial, the team reached level ${account.spellTiers[0].requiredLevel}, a 2nd spell was unlocked`);
        return { ok: true, steps, typing, idle, dims, intro: introResult, perfDocs };
      }
      if (s.id !== last) {
        if (o.idleAt.includes(last)) {
          idle[last] = (Date.now() - since) / 1000;
          console.log(`${tag}  ${last} ended on its own after ${idle[last].toFixed(1)} s`);
        }
        steps.push(s.id); last = s.id; since = Date.now();
        if (o.perf) await perf.mark(chrome, `step:${s.id}`);
        console.log(`${tag}${s.step + 1}/${s.total} ${s.id}`);
        if (o.shots) {
          // once the step has drawn: its ring, its line, or its card
          await chrome.waitFor(`document.querySelector(".coach .ring, .dlg .text, .infowrap .cont, .targetable")`, 8000);
          await sleep(700);
          await chrome.screenshot(path.join(o.shots, `${String(steps.length).padStart(2, "0")}-${n + 1}-${s.id}.png`)).catch(() => {});
        }
        if (s.id === ARENA_PROBE_AT && !arena) {
          // the requests a way into the Arena would make, as this player
          arena = await chrome.eval(`(async()=>{const h={"x-session":localStorage.getItem("hc_session"),"content-type":"application/json"};
            const out=[]; for (const [path,body] of [["/api/pvp/casual/start",{difficulty:"easy"}],["/api/pvp/ranked/queue",{}]]) {
              const r=await fetch(path,{method:"POST",headers:h,body:JSON.stringify(body)}); const j=await r.json().catch(()=>({}));
              out.push({path,status:r.status,code:j.code}); } return out;})()`);
          console.log(`${tag}  the Arena mid-tutorial: ${arena.map((a) => `${a.path} ${a.code ?? a.status}`).join(", ")}`);
        }
        if (o.reloadAt.includes(s.id) && !reloaded.has(s.id)) {
          reloaded.add(s.id);
          console.log(`${tag}  reload at ${s.id}`);
          await keepTyping();
          if (o.perf) perfDocs.push(await perf.collect(chrome, `before-reload-${s.id}`));
          await send("Page.reload", {}); await sleep(6000);
          continue;
        }
      }
      if (Date.now() - since > o.stepTimeout * 1000) {
        const shot = path.join(o.out, `tutorial-walk-stuck-${s.id}-${Date.now()}-${n + 1}.png`);
        await chrome.screenshot(shot);
        console.log(`${tag}STUCK at ${s.id} after ${o.stepTimeout} s: ${JSON.stringify(s)} - ${shot}`);
        return { ok: false, steps, stuckAt: s.id, shot, typing, idle, dims, intro: introResult, perfDocs };
      }
      if (o.shots && s.ring && s.at && `${s.id}|${s.at}` !== shotAt) {
        shotAt = `${s.id}|${s.at}`;
        await sleep(400);
        await chrome.screenshot(path.join(o.shots, `${String(steps.length).padStart(2, "0")}-${n + 1}-${s.id}-${s.at}.png`)).catch(() => {});
      }
      if (o.dimCheck && s.ring && s.at && `${s.id}|${s.at}` !== dimAt) {
        dimAt = `${s.id}|${s.at}`;
        await sleep(400);
        const v = await dimCheck(chrome).catch((e) => ({ error: e.message }));
        if (v) {
          dims.push({ at: dimAt, ...v });
          console.log(`${tag}  ${dimAt}: ${v.error ? `dim check failed: ${v.error}` : dimLine(v)}`);
        }
      }
      const target = s.cont ? `document.querySelector(".infowrap .cont")`
        : s.dlg ? `document.querySelector(".dlg .text")`
        : s.ring ? `document.querySelector(".coach .ring")`
        : s.tgt ? `document.querySelector(".targetable")` : null;
      if (!target) { await sleep(500); continue; }
      // a step that must end without a press: touch nothing
      if (o.idleAt.includes(s.id) && !s.dlg && !s.cont) { await sleep(250); continue; }
      // the line typed out in full before the tap that moves on (a tap mid-line finishes it at once)
      if (o.typing && s.dlg) await chrome.waitFor(`document.querySelector(".dlg .caret:not(.pending)") || !document.querySelector(".dlg .text")`, 20000);
      await delay();
      if (o.intro && !tracingSince && !introResult && s.id === "pick-team" && s.at === "prep-start") {
        await intro.startTrace(send);
        tracingSince = Date.now();
        introSeen = false;
      }
      const at = await centre(target);
      if (at) await click(at.x, at.y);
      await sleep(s.id === "first-summon" ? 3000 : 700);
    }
  } catch (e) {
    console.log(`${tag}STOPPED: ${e.message}`);
    return { ok: false, steps, stuckAt: steps[steps.length - 1] ?? null, typing, idle, dims, intro: introResult, perfDocs };
  } finally {
    clearInterval(dialogs);
    await keepTyping();
    await chrome.close();
  }
}

async function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`walk.cjs: ${e.message}`); process.exit(2); }
  let stop = null;
  if (o.stack) {
    console.log("starting a throwaway stack");
    const stack = await startStack(o);
    stop = stack.stop;
    console.log(`stack up: API :${stack.apiPort}, Vite :${stack.vitePort}`);
    o.base = `http://127.0.0.1:${stack.vitePort}`;
  }
  let results;
  try {
    results = await Promise.all(Array.from({ length: o.browsers }, (_, n) => walkOne(o, n)));
  } finally {
    if (stop) await stop();
  }
  if (o.typing) {
    const out = { options: { cpuThrottle: o.cpuThrottle, phone: o.phone, browsers: o.browsers },
      all: summarize(results.flatMap((r) => r.typing)), browsers: results.map((r) => summarize(r.typing)),
      // what the pages recorded, to judge again with another summary
      raw: results.map((r) => r.typing) };
    fs.writeFileSync(o.typing, JSON.stringify(out, null, 2));
    const a = out.all;
    console.log(`typing: ${a.lines} lines; lag median ${a.lagMedian} ms (x${a.lagRatioMedian}), max ${a.lagMax} ms; `
      + `stall median ${a.stallMedian} / p90 ${a.stallP90} / max ${a.stallMax} ms; burst max ${a.burstMax}; `
      + `box jumps ${a.jumps} on ${a.linesThatJumped} lines; longest frame ${a.frameMax} ms; long tasks ${a.longtasks} (${a.longtaskMs} ms) - ${o.typing}`);
  }
  if (o.intro) {
    fs.writeFileSync(o.intro, JSON.stringify({ options: { cpuThrottle: o.cpuThrottle, phone: o.phone, window: o.window },
      browsers: results.map((r) => r.intro) }, null, 2));
    console.log(`intro: ${o.intro}`);
  }
  if (o.perf) {
    const sums = results.map((r) => perf.summarize(r.perfDocs || []));
    fs.writeFileSync(o.perf, JSON.stringify({ options: { cpuThrottle: o.cpuThrottle, phone: o.phone, window: o.window },
      browsers: sums, raw: results.map((r) => r.perfDocs) }, null, 1));
    for (const sum of sums) console.log(perf.table(sum));
    console.log(`perf: ${o.perf}`);
  }
  const okCount = results.filter((r) => r.ok).length;
  console.log(`${okCount}/${results.length} walks finished the tutorial`);
  const undimmed = o.dimCheck ? results.flatMap((r) => r.dims).filter((d) => d.error || !d.ok) : [];
  if (o.dimCheck) {
    const checked = results.reduce((n, r) => n + r.dims.length, 0);
    console.log(`dim check: ${checked - undimmed.length}/${checked} pointers dimmed${undimmed.length ? ` - not: ${undimmed.map((d) => d.at).join(", ")}` : ""}`);
  }
  process.exit(okCount === results.length && undimmed.length === 0 ? 0 : 1);
}

if (require.main === module) main().catch((e) => { console.error(`walk.cjs: ${e.message}`); process.exit(1); });

module.exports = { NET_PROFILES, parseArgs, consoleText, OPERATOR_PORTS, portFree, pickFreePort, startStack, stackViteEnv, serverNews, pathProblems, REQUIRED_STEPS };
