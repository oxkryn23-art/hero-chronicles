/**
 * Two builds of the same web/ directory never run at once
 * (tools/web_build/locked_build.mjs, what `npm --prefix web run build` runs).
 *
 * Vite empties web/dist first; two builds side by side delete each other's
 * files and leave :8787 a dist with no index.html. The end-to-end case runs
 * the real script twice at the same moment against a stand-in vite that logs
 * when it starts and ends - with no lock the two runs overlap, which is what
 * this test is there to catch.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error - plain .mjs tool, no types
import { acquireBuildLock } from "../../tools/web_build/locked_build.mjs";

type Release = () => Promise<void>;
const acquire = acquireBuildLock as (dir: string, o?: { waitMs?: number; pollMs?: number; log?: (m: string) => void }) => Promise<Release>;

const REPO = resolve(__dirname, "..", "..");
const SCRIPT = join(REPO, "tools", "web_build", "locked_build.mjs");
const root = mkdtempSync(join(tmpdir(), "hc-build-lock-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let n = 0;
const newDir = () => {
  const d = join(root, `web${n++}`);
  mkdirSync(d);
  return d;
};

describe("web build lock", () => {
  it("a second build of the same directory names the holder and, with no wait, builds nothing", async () => {
    const dir = newDir();
    const release = await acquire(dir);
    await expect(acquire(dir, { waitMs: 0 })).rejects.toThrow(new RegExp(`PID ${process.pid}\\b.*nothing built`));
    await release();
  });

  it("a waiting build gets the lock as soon as the first one lets go", async () => {
    const dir = newDir();
    const release = await acquire(dir);
    const lines: string[] = [];
    let releasedAt = 0;
    setTimeout(() => void release().then(() => (releasedAt = Date.now())), 400);
    const second = await acquire(dir, { waitMs: 10_000, pollMs: 50, log: (m) => lines.push(m) });
    expect(releasedAt).toBeGreaterThan(0);
    expect(lines.join("\n")).toMatch(/waiting for it to finish/);
    await second();
  });

  it("builds of different directories do not wait for each other", async () => {
    const a = await acquire(newDir());
    const b = await acquire(newDir(), { waitMs: 0 });
    await a();
    await b();
  });

  it("a holder that is killed leaves no lock behind", async () => {
    const dir = newDir();
    const holder = spawn(process.execPath, [
      "--input-type=module",
      "-e",
      `const { acquireBuildLock } = await import(${JSON.stringify("file:///" + SCRIPT.replace(/\\/g, "/"))});
       await acquireBuildLock(${JSON.stringify(dir)}); console.log("held"); setInterval(() => {}, 1000);`,
    ]);
    await new Promise<void>((ok) => holder.stdout.on("data", (d) => String(d).includes("held") && ok()));
    await expect(acquire(dir, { waitMs: 0 })).rejects.toThrow(/nothing built/);
    holder.kill("SIGKILL");
    await new Promise((ok) => holder.on("exit", ok));
    const release = await acquire(dir, { waitMs: 5_000, pollMs: 50 });
    await release();
  });

  it("two `npm run build` at once: the second vite starts only after the first has ended", async () => {
    const dir = newDir();
    const log = join(dir, "vite.log");
    mkdirSync(join(dir, "node_modules", "vite", "bin"), { recursive: true });
    writeFileSync(
      join(dir, "node_modules", "vite", "bin", "vite.js"),
      `const { appendFileSync } = require("node:fs");
       appendFileSync(${JSON.stringify(log)}, "start " + process.argv.slice(2).join(" ") + "\\n");
       setTimeout(() => { appendFileSync(${JSON.stringify(log)}, "end\\n"); }, 1500);`,
    );
    const run = () =>
      new Promise<{ code: number | null; out: string }>((ok) => {
        const c = spawn(process.execPath, [SCRIPT, "--mode", "x"], { cwd: dir });
        let out = "";
        c.stdout.on("data", (d) => (out += d));
        c.stderr.on("data", (d) => (out += d));
        c.on("exit", (code) => ok({ code, out }));
      });
    const [a, b] = await Promise.all([run(), run()]);
    expect([a.code, b.code]).toEqual([0, 0]);
    expect(readFileSync(log, "utf8").trim().split(/\r?\n/)).toEqual(["start build --mode x", "end", "start build --mode x", "end"]);
    expect(a.out + b.out).toMatch(/is running \(PID \d+.*waiting for it to finish/);
  }, 30_000);

  it("is what `npm --prefix web run build` runs", () => {
    const web = JSON.parse(readFileSync(join(REPO, "web", "package.json"), "utf8"));
    const [cmd, script] = String(web.scripts.build).split(/\s+/);
    expect(cmd).toBe("node");
    expect(resolve(REPO, "web", script ?? "")).toBe(SCRIPT);
  });
});
