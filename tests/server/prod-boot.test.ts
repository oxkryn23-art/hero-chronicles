/**
 * The real server, started the way the Dockerfile starts it, with a
 * production environment (NODE_ENV=production, a session required).
 *
 * Not through `app.request` and not under vitest's own environment: the
 * refusals in devTools.ts / seed-salt.ts are switched off whenever VITEST is
 * set, so an in-process test cannot see them. This one spawns
 * `node --import tsx src/server/index.ts` - the image's CMD - with an
 * environment that has no VITEST, no test NODE_ENV and no developer .env.
 *
 * What it proves: with the production env the dev tools cannot be switched
 * on (the server refuses to start), and without them the dev routes and the
 * no-session demo fallback do not exist.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO = resolve(__dirname, "..", "..");
/** What a production deployment sets (the Dockerfile's ENV, plus a session requirement and a loopback bind). */
const PRODUCTION_ENV: Record<string, string> = { NODE_ENV: "production", REQUIRE_SESSION: "1", HOST: "127.0.0.1" };

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => ok(port));
    });
  });
}

/** The machine's own environment minus everything test- or dev-flavoured. */
function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (/^VITEST|^TEST$|^NODE_ENV$|^DEV_TOOLS$|^DATA_DIR$|^BACKUP_DIR$/.test(k)) continue;
    env[k] = v;
  }
  return env;
}

function prodEnv(dir: string, port: number, over: Record<string, string> = {}): Record<string, string> {
  return {
    ...baseEnv(),
    ...PRODUCTION_ENV,
    SEED_SALT: "s".repeat(64),
    ADMIN_SECRETS: `operator:${"a".repeat(32)}`,
    DATA_DIR: join(dir, "data"),
    BACKUP_DIR: join(dir, "backups"),
    PORT: String(port),
    // The repo root may hold a developer's own .env (DEV_TOOLS=1 among it).
    SKIP_DOTENV: "1",
    ...over,
  } as Record<string, string>;
}

function start(env: Record<string, string>): { child: ChildProcess; output: () => string; exited: Promise<number | null> } {
  const child = spawn(process.execPath, ["--import", "tsx", "src/server/index.ts"], { cwd: REPO, env });
  let out = "";
  child.stdout?.on("data", (d) => (out += d));
  child.stderr?.on("data", (d) => (out += d));
  const exited = new Promise<number | null>((ok) => child.on("exit", (code) => ok(code)));
  return { child, output: () => out, exited };
}

describe("production env + DEV_TOOLS", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "prod-boot-dev-"));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each(["1", "true"])("DEV_TOOLS=%s: the server refuses to start", async (value) => {
    const port = await freePort();
    const run = start(prodEnv(dir, port, { DEV_TOOLS: value }));
    const timeout = setTimeout(() => run.child.kill(), 90_000);
    const code = await run.exited;
    clearTimeout(timeout);
    expect(code, run.output()).not.toBe(0);
    expect(code, run.output()).not.toBeNull(); // exited on its own, not killed by the timeout
    expect(run.output()).toMatch(/DevToolsInProductionError/);
  }, 120_000);
});

describe("the production server as it runs", () => {
  let dir: string;
  let port: number;
  let run: ReturnType<typeof start>;
  const url = (p: string) => `http://127.0.0.1:${port}${p}`;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "prod-boot-"));
    port = await freePort();
    run = start(prodEnv(dir, port));
    // Up to 90 s: a boot takes ~10 s alone, several times that while the
    // rest of the suite (or a build) loads the machine.
    for (let i = 0; i < 900; i++) {
      try {
        if ((await fetch(url("/api/health"))).ok) return;
      } catch {
        /* not listening yet */
      }
      if (run.child.exitCode !== null) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`server did not come up:\n${run.output()}`);
  }, 120_000);

  afterAll(async () => {
    run.child.kill("SIGTERM");
    await Promise.race([run.exited, new Promise((r) => setTimeout(r, 5000))]);
    rmSync(dir, { recursive: true, force: true });
  });

  it("listens on the HOST it is given, and reports a release", async () => {
    expect(run.output()).toMatch(new RegExp(`listening on http://127\\.0\\.0\\.1:${port}`));
    const body = (await (await fetch(url("/api/health"))).json()) as { ok: boolean; release: string };
    expect(body).toEqual({ ok: true, release: "dev" });
  });

  it("has no dev routes, even for a signed-in player", async () => {
    const guest = await fetch(url("/api/auth/guest"), { method: "POST", headers: { "content-type": "application/json" } });
    const { token } = (await guest.json()) as { token: string };
    expect(token).toBeTruthy();
    for (const path of ["/api/dev/grant", "/api/dev/login", "/api/dev/grant-gear", "/api/dev/reset-tutorial"]) {
      const res = await fetch(url(path), { method: "POST", headers: { "x-session": token, "content-type": "application/json" }, body: "{}" });
      expect(res.status, path).toBe(404);
    }
    const account = (await (await fetch(url("/api/account"), { headers: { "x-session": token } })).json()) as { devTools: boolean };
    expect(account.devTools).toBe(false);
  });

  it("has no shared demo account: no session, no game", async () => {
    const res = await fetch(url("/api/account"));
    expect(res.status).toBe(401);
  });

  it("refuses to publish battle scenes", async () => {
    const res = await fetch(url("/api/official-scenes"), { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect([401, 404]).toContain(res.status);
  });

  it("serves the release's battle scenes on data that never had any (content/officialScenes.json)", async () => {
    const release = JSON.parse(readFileSync(join(REPO, "content/officialScenes.json"), "utf8")) as Record<string, unknown>;
    const guest = await fetch(url("/api/auth/guest"), { method: "POST", headers: { "content-type": "application/json" } });
    const { token } = (await guest.json()) as { token: string };
    const served = (await (await fetch(url("/api/official-scenes"), { headers: { "x-session": token } })).json()) as Record<string, unknown>;
    expect(Object.keys(release).length).toBeGreaterThan(0);
    expect(served).toEqual(release);
  });
});
