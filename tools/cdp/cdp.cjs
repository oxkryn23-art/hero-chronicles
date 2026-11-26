/**
 * cdp.cjs - drive the installed Chrome over the DevTools Protocol with NOTHING
 * but Node's own built-ins, so a probe can take a real 1920x1080 screenshot
 * without package.json gaining a dependency.
 *
 * Node 24 ships a global WebSocket, which is the whole reason this is possible:
 * CDP is an HTTP endpoint for discovery and a WebSocket for everything else.
 *
 *   const chrome = await launch({ width: 1920, height: 1080 });
 *   await chrome.goto("http://localhost:5173/");
 *   await chrome.eval("localStorage.setItem('hc_session', '...')");
 *   await chrome.screenshot("out.png");
 *   await chrome.close();
 *
 * Not a browser-automation library and not trying to be one: navigate,
 * evaluate, wait, screenshot. Anything more and the honest answer is to use a
 * real one.
 *
 * Every Chrome gets a throwaway profile, `variants-probe-*` in the temp dir.
 * close() deletes it once Chrome has really ended - no process of it left -
 * and so does a launch that fails half way. ALWAYS close(). The first launch
 * in a process also deletes the profiles older than a day that no running
 * Chrome uses - what a run that never reached close() left (since 2026-10-04).
 *
 * SILENT by default (2026-10-08): every Chrome starts with `--mute-audio`, so the
 * tutorial walk's summon, a recorded battle and every Try Spells capture stop
 * playing through the developer's speakers - a headless Chrome is not silent on
 * its own. Muting is Chrome's output only: the page's Web Audio still runs, its
 * nodes still produce samples, and an AnalyserNode still reads them. Set
 * `CDP_AUDIO=1` to hear a run.
 *
 * `.cjs`, not `.js`: the root package.json is `"type": "module"`, so a `.js`
 * file here would be loaded as ESM and `require` would not exist.
 */
const { spawn, spawnSync, execFile } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const CHROME = process.env.CHROME
  || "C:/Program Files/Google/Chrome/Application/chrome.exe";

/**
 * Chrome's command line for one launch. Muted unless `CDP_AUDIO` is "1" or "true" (see the header). Exported for
 * the test, which holds both halves: muted by default, audible with the switch.
 */
function chromeArgs({ width, height, port, userDataDir, headless, env = process.env }) {
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--hide-scrollbars", "--force-device-scale-factor=1",
    "--enable-gpu", "--use-angle=d3d11",
  ];
  const audible = /^(1|true)$/i.test(String(env.CDP_AUDIO ?? "").trim());
  if (!audible) args.push("--mute-audio");
  args.push("about:blank");
  if (headless) args.unshift("--headless=new");
  return args;
}

/** Every throwaway profile is a temp dir named this, plus a random suffix. */
const PROFILE_PREFIX = "variants-probe-";
const DAY_MS = 24 * 3600 * 1000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Resolves true once `proc` has really exited, false after `ms`. */
function exited(proc, ms) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve(true);
  return new Promise((ok) => {
    const t = setTimeout(() => ok(false), ms);
    proc.once("exit", () => { clearTimeout(t); ok(true); });
  });
}

/**
 * Kill `proc` and every process it started (Chrome's GPU, renderer, network,
 * crashpad...) - while it is still alive, since an ended browser no longer
 * leads to its helpers. A Chrome told to quit (Browser.close) instead ended
 * on its own, and under a full test run its profile could still not be
 * deleted 5 s later (2026-10-04).
 */
function killTree(proc) {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
  else try { proc.kill("SIGKILL"); } catch { /* already gone */ }
}

/**
 * Delete a profile dir, trying again `tries` times `pauseMs` apart: Chrome's
 * helper processes can hold its files a moment after the browser process
 * ends. Until 2026-10-04 it was one attempt 300 ms after a kill, a failed
 * launch deleted nothing, and 31 profiles - 1.9 GB - had piled up in the temp
 * dir; which of those paths left each one is not known. True once it is gone.
 * 30 s in all: under a full test run plus a recorded battle a killed Chrome's
 * profile stayed held for more than 10 s (2026-10-04) - and then deleted at the
 * first try. A free profile goes on the first or second attempt.
 */
async function removeProfile(dir, { tries = 120, pauseMs = 250 } = {}) {
  for (let i = 0; i < tries; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still held */ }
    if (!fs.existsSync(dir)) return true;
    if (i + 1 < tries) await sleep(pauseMs);
  }
  return false;
}

/**
 * Every running process of the browser this module launches (chrome.exe, or msedge.exe when CHROME names Edge), as
 * { pid, commandLine }. Throws if it cannot list them. Edge relaunches itself into a new process at start, out of the
 * spawned tree's reach: only this finds it by its profile (2026-11-04, tools/landing/mist_record.cjs --edge).
 */
function chromeProcesses() {
  const image = path.basename(CHROME).replace(/[^\w.-]/g, "");
  const [cmd, args] = process.platform === "win32"
    ? ["powershell", ["-NoProfile", "-NonInteractive", "-Command",
      `Get-CimInstance Win32_Process -Filter "Name='${image}'" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }`]]
    : ["ps", ["-A", "-o", "pid=,args="]];
  return new Promise((ok, bad) => execFile(cmd, args, { timeout: 30000, maxBuffer: 64 << 20, windowsHide: true },
    (err, out) => (err ? bad(err) : ok(out.split(/\r?\n/)
      .map((l) => l.match(/^\s*(\d+) (.*\S.*)$/)).filter(Boolean)
      .map(([, pid, commandLine]) => ({ pid: Number(pid), commandLine }))))));
}

/** The command line of every running Chrome process. Throws if it cannot list them. */
const chromeCommandLines = async () => (await chromeProcesses()).map((p) => p.commandLine);

/**
 * Does `commandLine` run on exactly the profile `userDataDir`? Its LAST
 * --user-data-dir (the one Chrome uses), quoted as the GPU process and the
 * renderers write it or bare as the browser does, must be that very path - a
 * path merely mentioned, or a longer profile name starting with it, is not.
 */
function runsOnProfile(commandLine, userDataDir) {
  const dirs = [...commandLine.matchAll(/--user-data-dir=(?:"([^"]*)"|(\S+))/g)].map((m) => m[1] ?? m[2]);
  if (!dirs.length) return false;
  const last = dirs[dirs.length - 1];
  return process.platform === "win32" ? last.toLowerCase() === userDataDir.toLowerCase() : last === userDataDir;
}

/**
 * Resolves true once no running Chrome process runs on `userDataDir`, killing
 * every one that still does, or false after `timeoutMs`. Killing the browser's
 * tree is not enough: under load its GPU process and renderers stayed listed
 * after the browser had ended, and once a killed browser lived on and started
 * a new GPU process (2026-10-09, 3 closes in 25 during a full test run). Such
 * an orphan is out of the tree's reach, so it is found by its profile instead.
 * Most of the wait is not a kill but an exit: taskkill finds these already
 * ending ("no running instance") and they stay listed until they are torn
 * down - 3 to 32 s under a full test run beside a Blender render on the GPU
 * (2026-10-09, 20 closes), the GPU process longest. Hence 60 s.
 *
 * Only ever a throwaway profile launch() made - anything else throws - and only
 * the processes whose own --user-data-dir is that profile, each killed alone
 * (no /T): your own Chrome and another run's never match.
 */
async function endProfileProcesses(userDataDir, { timeoutMs = 60000, pauseMs = 250 } = {}) {
  if (!path.isAbsolute(userDataDir) || !path.basename(userDataDir).startsWith(PROFILE_PREFIX)) {
    throw new Error(`not a throwaway profile: ${userDataDir}`);
  }
  const t0 = Date.now();
  for (;;) {
    let left = null;
    try { left = (await chromeProcesses()).filter((p) => runsOnProfile(p.commandLine, userDataDir)); } catch { /* could not list; again */ }
    if (left && !left.length) return true;
    if (Date.now() - t0 > timeoutMs) return false;
    for (const { pid } of left ?? []) {
      if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/F"], { stdio: "ignore" });
      else try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
    }
    await sleep(pauseMs);
  }
}

/**
 * Delete the throwaway profiles under `root` older than `maxAgeMs` that no
 * running Chrome names on its command line - what a run that never reached
 * close() (a crash, a kill, Ctrl+C) left behind. `commandLines` lists the
 * running Chromes; if it fails, nothing is deleted. Resolves { removed, kept }.
 */
async function sweepStaleProfiles({ root = os.tmpdir(), maxAgeMs = DAY_MS, now = Date.now(), commandLines }) {
  let names;
  try { names = fs.readdirSync(root, { withFileTypes: true }); } catch { return { removed: [], kept: [] }; }
  const old = names.filter((d) => d.isDirectory() && d.name.startsWith(PROFILE_PREFIX)).map((d) => d.name).filter((n) => {
    try { return now - fs.statSync(path.join(root, n)).mtimeMs > maxAgeMs; } catch { return false; }
  });
  if (!old.length) return { removed: [], kept: [] };
  let lines;
  try { lines = await commandLines(); } catch { return { removed: [], kept: old }; }
  const removed = [], kept = [];
  for (const n of old) {
    if (lines.some((l) => l.includes(n))) kept.push(n);
    else if (await removeProfile(path.join(root, n), { tries: 3 })) removed.push(n);
    else kept.push(n);
  }
  return { removed, kept };
}

/** Once per process, before the first Chrome starts. */
let swept = null;
const sweepOnce = () => (swept ??= sweepStaleProfiles({ commandLines: chromeCommandLines })
  .then(({ removed }) => { if (removed.length) console.error(`cdp: deleted ${removed.length} throwaway Chrome profile(s) older than a day`); })
  .catch(() => { /* a sweep never stops a launch */ }));

/**
 * The debugging port THIS Chrome opened, from the DevToolsActivePort file it
 * writes into its own throwaway profile - which it does for port 0 only, the
 * port it picks free itself. Proof that whatever answers there is this Chrome.
 */
async function activePort(userDataDir, proc, timeoutMs = 20000) {
  const file = path.join(userDataDir, "DevToolsActivePort");
  const t0 = Date.now();
  for (;;) {
    try {
      const n = Number(fs.readFileSync(file, "utf8").split(/\r?\n/)[0]);
      if (n > 0) return n;
    } catch { /* not written yet */ }
    if (proc.exitCode !== null) throw new Error("Chrome exited before it opened a debugging port");
    if (Date.now() - t0 > timeoutMs) throw new Error("Chrome did not open a debugging port");
    await sleep(150);
  }
}

/** Does anything accept a connection on 127.0.0.1:`port`? */
const answers = (port) => new Promise((ok) => {
  const c = net.connect({ port, host: "127.0.0.1" });
  const done = (v) => { c.destroy(); ok(v); };
  c.once("connect", () => done(true));
  c.once("error", () => done(false));
  c.setTimeout(1000, () => done(false));
});

/** Polling /json/version is the way to know the port actually answers. */
async function waitForPort(port, timeoutMs = 20000) {
  const t0 = Date.now();
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return await res.json();
    } catch { /* not listening yet */ }
    if (Date.now() - t0 > timeoutMs) throw new Error("Chrome did not open a debugging port");
    await sleep(150);
  }
}

/**
 * `port: 0` lets Chrome pick a free port; the one it opened is `.port`.
 * A fixed port something already answers on is refused: the new Chrome would
 * fail to open it, and polling the port would then find - and drive -
 * whichever Chrome holds it (e.g. another tool's run still holding
 * the same fixed port).
 */
async function launch({ width = 1920, height = 1080, port = 9333, headless = true } = {}) {
  if (port && await answers(port)) {
    throw new Error(`debugging port ${port} is taken - another Chrome's? port 0 picks a free one`);
  }
  await sweepOnce();
  // A throwaway profile: the point of this probe is a clean browser, and it
  // must never touch the designer's own.
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
  const args = chromeArgs({ width, height, port, userDataDir, headless });
  const proc = spawn(CHROME, args, { stdio: "ignore" });

  /**
   * Chrome's whole process tree killed and really ended - until no process
   * runs on the profile any more - then the profile deleted, trying again while
   * its files are let go of.
   */
  const shutdown = async () => {
    if (!(await exited(proc, 0))) killTree(proc);
    await exited(proc, 5000);
    if (!(await endProfileProcesses(userDataDir))) {
      console.error(`cdp: a Chrome process still runs on ${userDataDir} 60 s after close`);
    }
    if (!(await removeProfile(userDataDir))) {
      console.error(`cdp: could not delete ${userDataDir}; a launch a day from now will`);
    }
  };

  let ws;
  try {
    if (!port) port = await activePort(userDataDir, proc);
    await waitForPort(port);
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = targets.find((t) => t.type === "page");
    if (!page) throw new Error("no page target");
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error("CDP socket failed")); });
  } catch (e) {
    // a launch that fails half way used to leave its Chrome and profile behind
    try { ws?.close(); } catch { /* never opened */ }
    await shutdown();
    throw e;
  }

  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id != null && pending.has(msg.id)) {
      const { ok, bad } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? bad(new Error(msg.error.message)) : ok(msg.result);
    } else if (msg.method) {
      events.push(msg);
    }
  };
  const send = (method, params = {}) => new Promise((ok, bad) => {
    const mid = ++id;
    pending.set(mid, { ok, bad });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  try {
    await send("Page.enable");
    await send("Runtime.enable");
    // The window flag sizes the OS window; this sizes the VIEWPORT, which is
    // what a screenshot is of.
    await send("Emulation.setDeviceMetricsOverride",
      { width, height, deviceScaleFactor: 1, mobile: false });
  } catch (e) {
    try { ws.close(); } catch { /* already gone */ }
    await shutdown();
    throw e;
  }

  const api = {
    port,
    pid: proc.pid,
    userDataDir,
    send,
    events,
    async goto(url, settleMs = 1200) {
      await send("Page.navigate", { url });
      await sleep(settleMs);
    },
    /** Returns the expression's value, awaiting a promise if it is one. */
    async eval(expression) {
      const r = await send("Runtime.evaluate", {
        expression, awaitPromise: true, returnByValue: true,
      });
      if (r.exceptionDetails) {
        throw new Error("page threw: " + (r.exceptionDetails.exception?.description
          || r.exceptionDetails.text));
      }
      return r.result?.value;
    },
    /** Poll an expression until it is truthy. */
    async waitFor(expression, timeoutMs = 30000, everyMs = 250) {
      const t0 = Date.now();
      for (;;) {
        if (await api.eval(`!!(${expression})`)) return true;
        if (Date.now() - t0 > timeoutMs) return false;
        await sleep(everyMs);
      }
    },
    async screenshot(file) {
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(file, Buffer.from(data, "base64"));
      return file;
    },
    /**
     * Kill Chrome's whole process tree, wait until it has really ended, then
     * delete the profile (shutdown above). Nothing in a throwaway profile is
     * worth a graceful quit. Safe to call twice.
     */
    async close() {
      if (closing) return closing;
      closing = (async () => {
        try { ws.close(); } catch { /* already gone */ }
        await shutdown();
      })();
      return closing;
    },
  };
  let closing = null;
  return api;
}

module.exports = {
  launch, sleep, removeProfile, sweepStaleProfiles, chromeProcesses, chromeCommandLines, runsOnProfile, endProfileProcesses,
  chromeArgs, PROFILE_PREFIX, CHROME,
};
