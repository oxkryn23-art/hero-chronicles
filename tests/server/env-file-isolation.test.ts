/**
 * A developer's own `.env` must not be able to change what a test measures —
 * proven on a real server boot, not on the loader alone.
 *
 * WHY THIS EXISTS. `world.ts` calls `loadEnvFile()` at module scope, and every
 * test that boots the server runs that line — including the gate tests, which
 * boot it repeatedly (`delete process.env.DEV_TOOLS`, `vi.resetModules()`,
 * re-import) precisely to see the server WITHOUT the dev tools. A `.env`
 * holding `DEV_TOOLS=1` put the variable straight back on every one of those
 * re-imports, so `tests/server/env-gates.test.ts` and
 * `tests/server/session-required.test.ts` failed 6 assertions on the developer's
 * machine and passed everywhere else. `.env` is gitignored and the flag is in
 * it on purpose (the tutorial's dev replay button, 0a3a7b9), so the loader is
 * what gives way: `SKIP_DOTENV=1` turns it off (env.ts), and vitest.config.ts
 * sets it for the whole run (039953a).
 *
 * WHAT env.test.ts DOES NOT SEE. It calls `loadEnvFile()` directly. What
 * actually broke was a `.env` sitting in the server's working directory at
 * BOOT, reached through `world.ts`. This test cannot write one there — the
 * working directory is the repo, and the developer's `.env` lives there. So it
 * boots the REAL server in a CHILD PROCESS whose working directory is a
 * throwaway one containing a `DEV_TOOLS=1` .env (`boot-dev-tools.probe.ts`),
 * and runs that child TWICE, the two runs differing in nothing but the switch:
 *
 *   with `SKIP_DOTENV=1`     -> the flag must be OFF
 *   without it               -> the flag comes out ON
 *
 * The second run is the inverse verification, inside the test: it is the proof
 * that the .env was readable and reachable the whole time and the switch is the
 * only thing standing between it and the flag. Delete the `SKIP_DOTENV` check
 * from `env.ts` and the first run reports `true`; delete the line from
 * vitest.config.ts and the first case below fails.
 */
import { describe, it, expect, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Booting the whole server twice, each time paying tsx's startup. ~6 s measured
// quiet; generous here so a loaded machine does not fail it (same reasoning as
// env-gates.test.ts).
vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

const PROBE = fileURLToPath(new URL("./boot-dev-tools.probe.ts", import.meta.url));
// A worktree's node_modules may be a junction or absent (node then resolves up
// to the main checkout's), so the path to tsx is resolved, never assembled.
const TSX_CLI = createRequire(import.meta.url).resolve("tsx/cli");

/**
 * Boot the server in a throwaway directory that holds a `DEV_TOOLS=1` .env and
 * report the flag it resolved. `skipDotenv` decides whether the child gets the
 * switch that makes the loader stand down.
 */
function bootInDirWithDevToolsEnv(opts: { skipDotenv: boolean }): boolean {
  const cwd = mkdtempSync(join(tmpdir(), "envfile-iso-"));
  try {
    writeFileSync(join(cwd, ".env"), "DEV_TOOLS=1\n");
    const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: join(cwd, "data") };
    // The child inherits this run's SKIP_DOTENV=1, so it is cleared and set
    // again only for the marked run. Every production signal has to be absent
    // too, or the un-marked child refuses to boot at all (devTools.ts) and the
    // inverse case would "pass" for the wrong reason. VITEST is left out of
    // BOTH runs, so the switch is the only thing the two differ in.
    for (const key of ["SKIP_DOTENV", "DEV_TOOLS", "REQUIRE_SESSION", "NODE_ENV", "VITEST"]) {
      delete env[key];
    }
    if (opts.skipDotenv) env.SKIP_DOTENV = "1";

    const run = spawnSync(process.execPath, [TSX_CLI, PROBE], { cwd, env, encoding: "utf8" });
    const out = `${run.stdout ?? ""}${run.stderr ?? ""}`;
    expect(run.status, `probe exited ${run.status}\n${out}`).toBe(0);
    const line = /^PROBE DEV_TOOLS=(true|false)$/m.exec(out);
    expect(line, `probe printed no verdict\n${out}`).not.toBeNull();
    return line![1] === "true";
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe("`.env` cannot reach a test", () => {
  it("the switch the loader depends on is really set in a vitest run", () => {
    // If vitest.config.ts ever lost the line, the loader would quietly read
    // .env again and the gate tests would go back to measuring the
    // developer's machine.
    expect(process.env.SKIP_DOTENV, "vitest.config.ts no longer sets SKIP_DOTENV").toBe("1");
  });

  it("a real server boot in a directory with a `DEV_TOOLS=1` .env has the dev tools OFF", () => {
    expect(bootInDirWithDevToolsEnv({ skipDotenv: true }), "the developer's .env decided a test's outcome").toBe(false);
  });

  it("...and the same boot WITHOUT the switch has them ON — so the case above is not vacuous", () => {
    expect(bootInDirWithDevToolsEnv({ skipDotenv: false }), "the probe's .env never reached the flag at all").toBe(true);
  });
});
