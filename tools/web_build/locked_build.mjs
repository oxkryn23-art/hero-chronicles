/**
 * locked_build.mjs - `vite build` for one web/ directory, one at a time.
 *
 * What `npm --prefix web run build` runs (web/package.json "build"). Vite
 * empties web/dist before it writes the new one, and :8787 serves that
 * directory: two builds of the same checkout at once (two terminals, a
 * script and a person) delete each other's files half-way and leave a
 * dist with no index.html (8787 answers 500).
 *
 * The lock is a named pipe (Windows) or an abstract socket (Linux) whose name
 * comes from the web/ directory's full path - so each checkout and worktree
 * has its own, and builds of different checkouts never wait for each other.
 * It belongs to this process: when the process ends, by any means, the lock is
 * gone, and there is no stale lock file to clean up. A second build of the
 * same directory says who holds it and waits; after BUILD_LOCK_WAIT_MIN
 * minutes (default 30) it gives up with exit 1, having built nothing.
 *
 * Arguments are passed on to `vite build` (`--mode release`).
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, unlinkSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** The lock's address for one web/ directory. */
export function lockAddress(webDir) {
  let key = resolve(webDir);
  if (process.platform === "win32") key = key.toLowerCase();
  const name = `hc-web-build-${createHash("sha1").update(key).digest("hex").slice(0, 16)}`;
  if (process.platform === "win32") return `\\\\.\\pipe\\${name}`;
  if (process.platform === "linux") return `\0${name}`;
  return join(tmpdir(), `${name}.sock`);
}

/** Who holds the lock: what the holder answers on it, or null. */
function askHolder(address) {
  return new Promise((ok) => {
    let data = "";
    const s = connect(address);
    const done = (v) => {
      s.destroy();
      ok(v);
    };
    s.setTimeout(2000, () => done(null));
    s.on("data", (d) => (data += d));
    s.on("end", () => {
      try {
        done(JSON.parse(data));
      } catch {
        done(null);
      }
    });
    s.on("error", (e) => done(e.code === "ECONNREFUSED" ? "refused" : null));
  });
}

function tryListen(address, info) {
  return new Promise((ok, fail) => {
    const server = createServer((s) => s.end(JSON.stringify(info)));
    server.once("error", (e) => (e.code === "EADDRINUSE" ? ok(null) : fail(e)));
    server.listen(address, () => ok(server));
  });
}

const describe = (h) =>
  h && typeof h === "object" ? `PID ${h.pid}, started ${new Date(h.startedAt).toLocaleTimeString()}` : "a process that did not say who it is";

/**
 * Take the build lock of `webDir`, waiting up to `waitMs` for the build that
 * holds it. Resolves to a release function; rejects once the wait runs out.
 */
export async function acquireBuildLock(webDir, { waitMs = 30 * 60_000, pollMs = 1000, log = console.log } = {}) {
  const address = lockAddress(webDir);
  const info = { pid: process.pid, startedAt: Date.now() };
  const until = Date.now() + waitMs;
  let said = 0;
  for (;;) {
    const server = await tryListen(address, info);
    if (server) return () => new Promise((ok) => server.close(() => ok()));
    const holder = await askHolder(address);
    // a socket file left by a dead holder (not on Windows or Linux, whose lock leaves no file)
    if (holder === "refused" && !address.startsWith("\\\\") && !address.startsWith("\0") && existsSync(address)) {
      unlinkSync(address);
      continue;
    }
    if (Date.now() >= until) {
      throw new Error(
        `web build lock: another build of ${resolve(webDir)} (${describe(holder)}) is still running` +
          (waitMs > 0 ? ` after ${Math.round(waitMs / 60_000)} min` : "") +
          " - nothing built",
      );
    }
    if (Date.now() - said >= 30_000) {
      log(`web build lock: another build of ${resolve(webDir)} is running (${describe(holder)}) - waiting for it to finish`);
      said = Date.now();
    }
    await new Promise((r) => setTimeout(r, Math.min(pollMs, Math.max(0, until - Date.now()))));
  }
}

async function main() {
  const webDir = process.cwd();
  const vite = join(webDir, "node_modules", "vite", "bin", "vite.js");
  const waitMin = Number(process.env.BUILD_LOCK_WAIT_MIN ?? 30);
  let release;
  try {
    release = await acquireBuildLock(webDir, { waitMs: waitMin * 60_000 });
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  // Ctrl+C reaches vite on its own (same console / process group); this
  // process waits for it, so the lock is held until the build has really ended.
  process.on("SIGINT", () => {});
  const child = spawn(process.execPath, [vite, "build", ...process.argv.slice(2)], { stdio: "inherit", cwd: webDir });
  child.on("error", async (e) => {
    console.error(`web build: could not run ${vite}: ${e.message}`);
    await release();
    process.exit(1);
  });
  child.on("exit", async (code, signal) => {
    await release();
    process.exit(code ?? (signal ? 1 : 0));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
