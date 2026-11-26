/**
 * Admin audit log.
 *
 * The router half is exercised through a REAL Hono app with the real
 * `createAdminRouter`, not a stub: the whole point of the audit is that it is
 * impossible to reach an admin action without passing the middleware, and a
 * fake router would not prove that.

 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminAuditLog,
  AUTH_FAIL_WINDOW_MS,
  parseAdminSecrets,
  resolveActor,
  validateAuditLog,
} from "../../src/server/audit";
import { createAdminRouter } from "../../src/server/admin";
import { SnapshotBackups } from "../../src/server/backup";
import { parseSnapshot } from "../../src/server/persistence";
import type { AdminService } from "../../src/game/admin";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "audit-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function lines(d = dir): Array<Record<string, unknown>> {
  const f = join(d, "admin-audit.log");
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

describe("named admin secrets", () => {
  it("parses name:secret pairs and keeps the legacy single secret as `admin`", () => {
    expect(parseAdminSecrets("alice:aaa,bob:bbb", undefined)).toEqual([
      { name: "alice", secret: "aaa" },
      { name: "bob", secret: "bbb" },
    ]);
    expect(parseAdminSecrets(undefined, "legacy")).toEqual([{ name: "admin", secret: "legacy" }]);
  });

  it("ignores malformed entries instead of turning them into a usable secret", () => {
    expect(parseAdminSecrets("nocolon,:leading,trailing:", undefined)).toEqual([]);
  });

  it("resolves which credential was used, and rejects a wrong or missing one", () => {
    const s = parseAdminSecrets("alice:aaa,bob:bbb", undefined);
    expect(resolveActor("bbb", s)).toBe("bob");
    expect(resolveActor("aaa", s)).toBe("alice");
    expect(resolveActor("nope", s)).toBeNull();
    expect(resolveActor(undefined, s)).toBeNull();
  });

  it("does not leak the secret's length: a wrong secret of a different length is simply rejected", () => {
    const s = parseAdminSecrets("alice:aaa", undefined);
    // sha256 makes both sides 32 bytes, so timingSafeEqual never throws on
    // mismatched input lengths — the guard that used to be needed is gone.
    expect(() => resolveActor("a-much-longer-wrong-secret", s)).not.toThrow();
    expect(resolveActor("a-much-longer-wrong-secret", s)).toBeNull();
  });
});

describe("entries", () => {
  it("writes attempt and result with the SAME rid", () => {
    const log = new AdminAuditLog({ dir, rid: () => "fixed1" });
    const rid = log.nextRid();
    log.attempt(rid, "alice", "grant", "demo", { gold: 10 });
    log.result(rid, "alice", "grant", true, "demo", { applied: { gold: 10 } });

    const l = lines();
    expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({ rid: "fixed1", phase: "attempt", actor: "alice", action: "grant", target: "demo" });
    expect(l[1]).toMatchObject({ rid: "fixed1", phase: "result", ok: true });
    expect(l[0]!.rid).toBe(l[1]!.rid);
  });

  it("caps an oversized detail instead of writing an unreadable line", () => {
    const log = new AdminAuditLog({ dir });
    log.result("r", "alice", "grant", true, "demo", { blob: "x".repeat(50_000) });
    const d = lines()[0]!.detail as { truncated?: boolean; bytes?: number };
    expect(d.truncated).toBe(true);
    expect(d.bytes).toBeGreaterThan(40_000);
    expect(JSON.stringify(lines()[0]).length).toBeLessThan(6000);
  });

  it("attempt THROWS when the log cannot be written (the caller must refuse)", () => {
    // A file where the directory has to go: mkdirSync then appendFileSync fail.
    const blocked = join(dir, "blocked");
    writeFileSync(blocked, "not a directory");
    const log = new AdminAuditLog({ dir: join(blocked, "nested") });
    expect(() => log.attempt("r", "alice", "grant", "demo")).toThrow();
  });

  it("a failed RESULT write is survivable — it is logged, not thrown", () => {
    const blocked = join(dir, "blocked2");
    writeFileSync(blocked, "not a directory");
    const log = new AdminAuditLog({ dir: join(blocked, "nested") });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => log.result("r", "alice", "grant", true, "demo")).not.toThrow();
    expect(spy).toHaveBeenCalled();
  });
});

describe("failed authentication is aggregated", () => {
  it("counts within a window and writes ONE line when it closes", () => {
    let now = 1_000_000;
    const log = new AdminAuditLog({ dir, now: () => now });
    for (let i = 0; i < 25; i++) log.authFailed("1.2.3.4");

    log.sweepAuthFailures();
    expect(lines()).toHaveLength(0); // window still open — nothing yet

    now += AUTH_FAIL_WINDOW_MS + 1;
    log.sweepAuthFailures();
    const l = lines();
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ action: "auth-failed", count: 25, fromHint: "1.2.3.4", actor: "unknown" });
  });

  it("keeps sources apart and starts a fresh window after a flush", () => {
    let now = 2_000_000;
    const log = new AdminAuditLog({ dir, now: () => now });
    log.authFailed("a");
    log.authFailed("a");
    log.authFailed("b");
    now += AUTH_FAIL_WINDOW_MS + 1;
    log.sweepAuthFailures();

    log.authFailed("a");
    now += AUTH_FAIL_WINDOW_MS + 1;
    log.sweepAuthFailures();

    const counts = lines().map((e) => [e.fromHint, e.count]);
    expect(counts).toEqual([
      ["a", 2],
      ["b", 1],
      ["a", 1],
    ]);
  });
});

describe("rotation", () => {
  it("rolls at the size threshold and deletes NOTHING", () => {
    const log = new AdminAuditLog({ dir, rotateBytes: 200 });
    for (let i = 0; i < 12; i++) log.result(`r${i}`, "alice", "grant", true, `t${i}`);

    // Rolls exist...
    expect(existsSync(join(dir, "admin-audit-1.log"))).toBe(true);
    // ...and every entry ever written is still readable across them.
    const all = log.read();
    expect(all).toHaveLength(12);
    expect(all.map((e) => (e as { target: string }).target)).toEqual(
      Array.from({ length: 12 }, (_, i) => `t${i}`),
    );
  });

  it("reads rolls oldest-first, then the live file", () => {
    const log = new AdminAuditLog({ dir, rotateBytes: 150 });
    for (let i = 0; i < 8; i++) log.result(`r${i}`, "alice", "grant", true, `t${i}`);
    const order = log.read().map((e) => (e as { rid: string }).rid);
    expect(order).toEqual(order.slice().sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))));
  });

  it("filters and tails", () => {
    const log = new AdminAuditLog({ dir });
    log.result("r1", "alice", "grant", true, "x");
    log.result("r2", "bob", "ban", true, "y");
    log.result("r3", "alice", "ban", true, "z");
    expect(log.read({ actor: "alice" })).toHaveLength(2);
    expect(log.read({ action: "ban" })).toHaveLength(2);
    expect(log.read({ limit: 1 }).map((e) => (e as { rid: string }).rid)).toEqual(["r3"]);
  });
});

describe("backed up by the same rotation", () => {
  it("copies the JSONL log — which the snapshot validator would have rejected", () => {
    const log = new AdminAuditLog({ dir });
    log.result("r1", "alice", "grant", true, "demo", { applied: { gold: 5 } });
    log.result("r2", "bob", "ban", true, "player1");

    const backupDir = join(dir, "backups");
    const b = new SnapshotBackups({
      sourceFile: log.path,
      dir: backupDir,
      prefix: "admin-audit",
      ext: "jsonl",
      validate: validateAuditLog,
    });
    expect(b.backupNow("manual")).toMatchObject({ ok: true });
    const files = b.list();
    expect(files).toHaveLength(1);
    expect(files[0]!.name).toMatch(/^admin-audit-\d{8}-\d{6}-[0-9a-f]{12}\.jsonl\.gz$/);

    // The copy is the real thing, and the default validator would NOT have
    // accepted it — which is why `validate` had to become an option.
    const back = gunzipSync(readFileSync(join(backupDir, files[0]!.name))).toString("utf8");
    const restored = back.trim().split("\n").map((l) => JSON.parse(l) as { actor: string });
    expect(restored.map((e) => e.actor)).toEqual(["alice", "bob"]);
    // Two lines is not one JSON object — the snapshot validator rejects it,
    // which is exactly why `validate` had to become an option.
    expect(parseSnapshot(back).ok).toBe(false);
  });

  it("a log nothing has been written to yet backs up as an empty log, not as a failure", () => {
    const log = new AdminAuditLog({ dir });
    expect(existsSync(log.path), "a fresh log is no file yet").toBe(false);
    const b = new SnapshotBackups({
      sourceFile: log.path,
      readSource: () => log.readForBackup(),
      dir: join(dir, "backups3"),
      prefix: "admin-audit",
      ext: "jsonl",
      validate: validateAuditLog,
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(b.backupNow("interval")).toMatchObject({ ok: true });
    expect(spy).not.toHaveBeenCalled();
    expect(gunzipSync(readFileSync(join(dir, "backups3", b.list()[0]!.name))).toString("utf8")).toBe("");
    // once written to, the next backup copies the entries
    log.result("r1", "alice", "grant", true, "demo");
    expect(b.backupNow("interval")).toMatchObject({ ok: true });
    expect(b.list()).toHaveLength(2);
  });

  it("any other read error still fails the backup", () => {
    const log = new AdminAuditLog({ dir });
    mkdirSync(log.path); // a directory where the file should be: EISDIR, not ENOENT
    expect(() => log.readForBackup()).toThrow();
    const b = new SnapshotBackups({
      sourceFile: log.path,
      readSource: () => log.readForBackup(),
      dir: join(dir, "backups4"),
      prefix: "admin-audit",
      ext: "jsonl",
      validate: validateAuditLog,
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(b.backupNow("interval")).toMatchObject({ ok: false });
    expect(spy).toHaveBeenCalled();
  });

  it("the server's audit backup reads through readForBackup", () => {
    const world = readFileSync(join(__dirname, "../../src/server/world.ts"), "utf8");
    const wiring = world.slice(world.indexOf("const auditBackups"), world.indexOf("});", world.indexOf("const auditBackups")));
    expect(wiring).toContain("readSource: () => auditLog.readForBackup()");
  });

  it("refuses to copy a damaged log, same as a damaged snapshot", () => {
    const log = new AdminAuditLog({ dir });
    log.result("r1", "alice", "grant", true, "demo");
    writeFileSync(log.path, '{"ok":1}\nthis is not json\n');
    const b = new SnapshotBackups({
      sourceFile: log.path,
      dir: join(dir, "backups2"),
      prefix: "admin-audit",
      ext: "jsonl",
      validate: validateAuditLog,
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(b.backupNow("manual")).toMatchObject({ ok: false });
    expect(b.list()).toHaveLength(0);
    expect(spy).toHaveBeenCalled();
  });
});

describe("backup validator", () => {
  it("accepts JSONL and names the bad line", () => {
    expect(validateAuditLog('{"a":1}\n{"b":2}\n')).toEqual({ ok: true });
    const bad = validateAuditLog('{"a":1}\nnot json\n');
    expect(bad.ok).toBe(false);
    expect((bad as { problem: string }).problem).toContain("line 2");
  });
});

/**
 * The router. `admin` is a stub only so the test does not depend on real game
 * state — the ROUTER is real, so what is being proven is that no admin action
 * can bypass the middleware.
 */
function appWith(log: AdminAuditLog | undefined, secretEnv: Record<string, string | undefined>) {
  const saved = { ADMIN_SECRET: process.env.ADMIN_SECRET, ADMIN_SECRETS: process.env.ADMIN_SECRETS };
  // NOT Object.assign: `process.env.X = undefined` stores the STRING
  // "undefined", which would leave a usable secret configured.
  const setEnv = (v: Record<string, string | undefined>) => {
    for (const [k, val] of Object.entries(v)) {
      if (val === undefined) delete process.env[k];
      else process.env[k] = val;
    }
  };
  setEnv(secretEnv);
  const calls: string[] = [];
  const admin = {
    grant: (accountId: string) => {
      calls.push(accountId);
      return { accountId, applied: { gold: 5 }, balances: { gold: 5 } };
    },
    listBans: () => ({ accounts: [] }),
  } as unknown as AdminService;
  const router = createAdminRouter(admin, undefined, undefined, undefined, undefined, undefined, undefined, log);
  setEnv(saved);
  const app = new Hono();
  if (router) app.route("/api/admin", router);
  return { app, router, calls };
}

const post = (app: Hono, path: string, body: unknown, secret?: string) =>
  app.request(`http://x${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(secret ? { "x-admin-secret": secret } : {}) },
    body: JSON.stringify(body),
  });

describe("admin router", () => {
  it("records attempt + result for a state-changing route, with the credential's name", async () => {
    const log = new AdminAuditLog({ dir });
    const { app, calls } = appWith(log, { ADMIN_SECRET: undefined, ADMIN_SECRETS: "alice:aaa" });

    const res = await post(app, "/api/admin/grant", { accountId: "demo", grant: { gold: 5 } }, "aaa");
    expect(res.status).toBe(200);
    expect(calls).toEqual(["demo"]);

    const l = lines();
    expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({ phase: "attempt", actor: "alice", action: "grant", target: "demo" });
    expect(l[1]).toMatchObject({ phase: "result", actor: "alice", action: "grant", target: "demo", ok: true });
    expect(l[0]!.rid).toBe(l[1]!.rid);
    // The handler still got its body, despite the middleware peeking at it.
    expect((l[1]!.detail as { applied: unknown }).applied).toEqual({ gold: 5 });
  });

  it("REFUSES the action with 503 when the attempt cannot be written", async () => {
    const blocked = join(dir, "blocked3");
    writeFileSync(blocked, "not a directory");
    const log = new AdminAuditLog({ dir: join(blocked, "nested") });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { app, calls } = appWith(log, { ADMIN_SECRET: undefined, ADMIN_SECRETS: "alice:aaa" });

    const res = await post(app, "/api/admin/grant", { accountId: "demo", grant: { gold: 5 } }, "aaa");
    expect(res.status).toBe(503);
    // The whole point: the grant did NOT happen.
    expect(calls).toEqual([]);
    expect(spy).toHaveBeenCalled();
  });

  it("records a FAILED state-changing action too — a rejected grant is someone probing", async () => {
    const log = new AdminAuditLog({ dir });
    const { app } = appWith(log, { ADMIN_SECRET: undefined, ADMIN_SECRETS: "alice:aaa" });
    const res = await post(app, "/api/admin/grant", { nothing: true }, "aaa");
    expect(res.status).toBe(400);
    const l = lines();
    expect(l).toHaveLength(2);
    expect(l[1]).toMatchObject({ phase: "result", ok: false });
  });

  it("does NOT record reads", async () => {
    const log = new AdminAuditLog({ dir });
    const { app } = appWith(log, { ADMIN_SECRET: undefined, ADMIN_SECRETS: "alice:aaa" });
    const res = await app.request("http://x/api/admin/bans", { headers: { "x-admin-secret": "aaa" } });
    expect(res.status).toBe(200);
    expect(lines()).toHaveLength(0);
  });

  it("aggregates a rejected secret rather than writing a line per attempt", async () => {
    const log = new AdminAuditLog({ dir, now: () => 5_000_000 });
    const { app, calls } = appWith(log, { ADMIN_SECRET: undefined, ADMIN_SECRETS: "alice:aaa" });

    for (let i = 0; i < 30; i++) {
      const res = await post(app, "/api/admin/grant", { accountId: "demo", grant: { gold: 5 } }, "wrong");
      // 401 until the address is locked out, 429 after.
      expect([401, 429]).toContain(res.status);
    }
    expect(calls).toEqual([]);
    expect(lines()).toHaveLength(0); // nothing per-attempt

    log.sweepAuthFailures(true);
    const l = lines();
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ action: "auth-failed", count: 30 });
    // The secret itself must never appear anywhere in the log.
    expect(JSON.stringify(l)).not.toContain("wrong");
    expect(JSON.stringify(l)).not.toContain("aaa");
  });

  // a wrong admin secret could be tried without end (only
  // the 20,000/min address ceiling applied), and failures were logged under
  // the raw x-forwarded-for - a header the client sets, so rotating it both
  // hid the source and minted a new entry per value.
  describe("wrong secrets lock the address out", () => {
    const postFrom = (app: Hono, secret: string, xff?: string) =>
      app.request("http://x/api/admin/grant", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-admin-secret": secret,
          ...(xff ? { "x-forwarded-for": xff } : {}),
        },
        body: JSON.stringify({ accountId: "demo", grant: { gold: 5 } }),
      });

    it("after 10 wrong secrets even the right one answers 429, and nothing is granted", async () => {
      const { app, calls } = appWith(new AdminAuditLog({ dir }), { ADMIN_SECRET: undefined, ADMIN_SECRETS: "alice:aaa" });
      for (let i = 0; i < 10; i++) expect((await postFrom(app, "wrong")).status).toBe(401);
      const res = await postFrom(app, "aaa");
      expect(res.status).toBe(429);
      expect(await res.json()).toMatchObject({ code: "ADMIN_LOCKED" });
      expect(calls).toEqual([]);
    });

    it("the lockout ends after its window", async () => {
      vi.useFakeTimers();
      try {
        const { app, calls } = appWith(new AdminAuditLog({ dir }), { ADMIN_SECRET: undefined, ADMIN_SECRETS: "alice:aaa" });
        for (let i = 0; i < 10; i++) await postFrom(app, "wrong");
        expect((await postFrom(app, "aaa")).status).toBe(429);
        vi.advanceTimersByTime(15 * 60 * 1000);
        expect((await postFrom(app, "aaa")).status).toBe(200);
        expect(calls).toEqual(["demo"]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("rotating x-forwarded-for neither escapes the lockout nor names the source in the log", async () => {
      const log = new AdminAuditLog({ dir, now: () => 5_000_000 });
      const { app } = appWith(log, { ADMIN_SECRET: undefined, ADMIN_SECRETS: "alice:aaa" });
      for (let i = 0; i < 10; i++) await postFrom(app, "wrong", `10.0.0.${i}`);
      expect((await postFrom(app, "aaa", "10.9.9.9")).status).toBe(429);
      log.sweepAuthFailures(true);
      const hints = lines().map((l) => (l as { fromHint?: string }).fromHint);
      expect(hints.some((h) => h?.startsWith("10.0.0."))).toBe(false);
    });
  });

  it("still mounts (and audits as `admin`) on the legacy single secret", async () => {
    const log = new AdminAuditLog({ dir });
    const { app } = appWith(log, { ADMIN_SECRET: "legacy", ADMIN_SECRETS: undefined });
    const res = await post(app, "/api/admin/grant", { accountId: "demo", grant: { gold: 5 } }, "legacy");
    expect(res.status).toBe(200);
    expect(lines()[0]).toMatchObject({ actor: "admin" });
  });

  it("is not mounted at all when no secret is configured", () => {
    const { router } = appWith(undefined, { ADMIN_SECRET: undefined, ADMIN_SECRETS: undefined });
    expect(router).toBeNull();
  });
});
