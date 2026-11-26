/**
 * stack.cjs - a throwaway dev stack (API with DEV_TOOLS + Vite, tutorial_walk's
 * startStack) that stays up until this process is stopped, for analyze.cjs and
 * the two-client colour comparison (styles.cjs).
 *
 *   node tools/ui_themes/stack.cjs [--also-web DIR] [--info FILE]
 *
 * --also-web DIR  a second Vite from another checkout's web/ (e.g. a worktree at
 *                 main) against the SAME API: main's look beside this one, one
 *                 account, one server.
 * --info FILE     writes {"base": ..., "also": ...} there once both are up.
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { startStack, pickFreePort, stackViteEnv } = require("../tutorial_walk/walk.cjs");

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
(async () => {
  const st = await startStack({});
  const info = { base: `http://127.0.0.1:${st.vitePort}`, api: st.apiPort, also: null };
  const procs = [];
  const also = arg("--also-web");
  if (also) {
    const port = await pickFreePort([st.apiPort, st.vitePort]);
    const p = spawn("npx", ["vite", "--strictPort"], {
      cwd: also, shell: true, stdio: ["ignore", "pipe", "pipe"],
      env: stackViteEnv(process.env, port, st.apiPort, fs.mkdtempSync(path.join(require("node:os").tmpdir(), "ui-themes-also-"))),
    });
    procs.push(p);
    await new Promise((ok, bad) => {
      const t = setTimeout(() => bad(new Error("the second Vite never said its port")), 90000);
      const on = (d) => { const m = /Local:\s+https?:\/\/[^\s/]+:(\d+)/.exec(String(d).replace(/\x1b\[[0-9;]*m/g, "")); if (m) { clearTimeout(t); info.also = `http://127.0.0.1:${m[1]}`; ok(); } };
      p.stdout.on("data", on); p.stderr.on("data", on);
    });
    info.alsoPid = p.pid;
  }
  console.log("STACK", JSON.stringify(info));
  if (arg("--info")) fs.writeFileSync(arg("--info"), JSON.stringify(info));
  const quit = async () => { for (const p of procs) { try { process.kill(p.pid); } catch { /* gone */ } } await st.stop(); process.exit(0); };
  process.on("SIGINT", quit); process.on("SIGTERM", quit);
  setInterval(() => {}, 1 << 30);
})().catch((e) => { console.error(e); process.exit(1); });
