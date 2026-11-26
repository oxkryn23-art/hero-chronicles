/**
 * check.mjs - the web client's release build, run the way the Dockerfile runs it.
 *
 * Why it exists: `vite build --mode release` refuses things a plain `vite build` lets through (web/devOnlyModules.ts
 * refuses console handles in a release), and the local dev server never runs it. This runs the release build on this
 * machine and checks its output.
 *
 * The command is NOT a copy: it is read out of the Dockerfile (the `RUN npm --prefix web run <script>` line) and the
 * script out of web/package.json, so a change to either changes what runs here. No VITE_* variable and no NODE_ENV of
 * the caller's reaches the build.
 *
 * Then the output is checked: web/dist/index.html is there, and no file under 300 bytes is an LFS pointer (a checkout
 * without `git lfs pull` builds "fine" and serves pointer text instead of pictures).
 *
 *   node tools/release_build/check.mjs            build into a temporary folder (this checkout's web/dist untouched),
 *                                                 check, delete it
 *   node tools/release_build/check.mjs --in-place build into web/dist
 *   --keep DIR                                    build into DIR and keep it (to serve it, e.g. for a walk)
 *
 * Exit 0 only when the build and every check passed. Prints `RELEASE BUILD OK` / `RELEASE BUILD FAILED: ...`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const REPO = resolve(import.meta.dirname, "..", "..");

/** The Dockerfile's web build: the npm script it runs with `--prefix web`. Throws when there is not exactly one. */
export function dockerBuildScript(dockerfile) {
  const hits = [...dockerfile.matchAll(/^\s*RUN npm --prefix web run (\S+)\s*$/gm)].map((m) => m[1]);
  if (hits.length !== 1) {
    throw new Error(`Dockerfile: expected one 'RUN npm --prefix web run <script>' line, found ${hits.length} - update tools/release_build/check.mjs`);
  }
  return hits[0];
}

/** The command line web/package.json gives that script; throws when it is missing or does not build in release mode. */
export function packageScript(pkgJson, name) {
  const cmd = JSON.parse(pkgJson).scripts?.[name];
  if (typeof cmd !== "string") throw new Error(`web/package.json has no script "${name}" (the Dockerfile runs it)`);
  if (!/--mode release\b/.test(cmd)) throw new Error(`web/package.json "${name}" is "${cmd}" - not a --mode release build`);
  return cmd;
}

/** The caller's environment as the container build would see it: no VITE_* and no NODE_ENV. */
export function serverLikeEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (k === "NODE_ENV" || /^VITE_/i.test(k)) continue;
    out[k] = v;
  }
  return out;
}

/** The checks on a built folder: the problems found, [] when none. */
export function verifyDist(dist) {
  const problems = [];
  if (!existsSync(join(dist, "index.html"))) problems.push("index.html missing");
  const stubs = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (statSync(p).size < 300 && readFileSync(p, "latin1").startsWith("version https://git-lfs")) stubs.push(p);
    }
  };
  if (existsSync(dist)) walk(dist);
  if (stubs.length) problems.push(`${stubs.length} LFS pointer stub(s), the first: ${stubs[0]}`);
  return problems;
}

function main() {
  const args = process.argv.slice(2);
  const inPlace = args.includes("--in-place");
  const keepAt = args.includes("--keep") ? args[args.indexOf("--keep") + 1] : null;
  if (args.includes("--keep") && !keepAt) throw new Error("--keep needs a folder");
  const fail = (why) => {
    console.error(`RELEASE BUILD FAILED: ${why}`);
    process.exit(1);
  };
  let script, cmd;
  try {
    script = dockerBuildScript(readFileSync(join(REPO, "Dockerfile"), "utf8"));
    cmd = packageScript(readFileSync(join(REPO, "web", "package.json"), "utf8"), script);
  } catch (e) {
    fail(e.message);
  }
  const out = inPlace ? join(REPO, "web", "dist") : keepAt ? resolve(keepAt) : mkdtempSync(join(tmpdir(), "hc-release-"));
  const npmArgs = ["--prefix", "web", "run", script];
  if (!inPlace) npmArgs.push("--", "--outDir", out, "--emptyOutDir");
  console.log(`the Dockerfile runs: npm --prefix web run ${script}  (= ${cmd})`);
  console.log(`here: npm ${npmArgs.join(" ")}`);
  const t0 = Date.now();
  const r = spawnSync("npm", npmArgs, { cwd: REPO, env: serverLikeEnv(process.env), stdio: "inherit", shell: process.platform === "win32" });
  const secs = ((Date.now() - t0) / 1000).toFixed(0);
  const problems = r.status !== 0 ? [`the build exited ${r.status ?? r.signal} after ${secs} s`] : verifyDist(out);
  if (!inPlace && !keepAt) rmSync(out, { recursive: true, force: true });
  if (problems.length) fail(problems.join("; "));
  console.log(`RELEASE BUILD OK in ${secs} s -> ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
