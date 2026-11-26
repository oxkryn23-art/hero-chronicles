/**
 * The admin side of the report queue: listing cases, reading one, and closing
 * one — plus the two things about it that are easy to break without noticing.
 *
 * `x-open-reports` on EVERY admin response is the closest thing this project
 * has to a notification: nothing here can push, so the operator finds out while
 * doing something else. It rides on a header rather than in the body so no
 * response SHAPE changes — which also means nothing in a response body would
 * fail if it silently stopped being sent.
 *
 * `POST /report-resolve` is a deliberately odd path. The obvious
 * `POST /reports/:id/resolve` would be recorded by `describeRoute` as the bare
 * `reports`, which in the audit log reads identically to somebody merely
 * LISTING the queue. That distinction is the whole reason for the path, and
 * only an audit-log assertion can hold it.
 */
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { Hono } from "hono";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createAdminRouter } from "../../src/server/admin";
import { AdminAuditLog } from "../../src/server/audit";
import { ReportService, ReportStore } from "../../src/game/report";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import type { AdminService } from "../../src/game/admin";

const NOW = 1_700_000_000_000;
const SECRET = "s3cret";
const ORIGINAL = { ADMIN_SECRET: process.env.ADMIN_SECRET, ADMIN_SECRETS: process.env.ADMIN_SECRETS };

let dir: string;

// NOT Object.assign: `process.env.X = undefined` stores the STRING "undefined",
// which would leave a usable secret configured.
const setEnv = (v: Record<string, string | undefined>) => {
  for (const [k, val] of Object.entries(v)) {
    if (val === undefined) delete process.env[k];
    else process.env[k] = val;
  }
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "adminreports-"));
});
afterEach(() => {
  setEnv(ORIGINAL);
  rmSync(dir, { recursive: true, force: true });
});

function setup(opts: { audit?: boolean; secrets?: string } = {}) {
  setEnv({ ADMIN_SECRET: opts.secrets ? undefined : SECRET, ADMIN_SECRETS: opts.secrets });

  const accounts = new InMemoryAccountRepository();
  for (const id of ["a", "b", "target", "other"]) {
    accounts.save(createAccount(id, NOW, DEFAULT_CONFIG, undefined, id));
  }
  const store = new ReportStore(DEFAULT_CONFIG.reports.max);
  const reports = new ReportService({
    accounts,
    bans: new InMemoryBanStore(),
    store,
    // Threshold out of reach: this file is about the QUEUE, and a flag firing
    // mid-test would write to a sink these cases do not have.
    config: { ...DEFAULT_CONFIG, reports: { ...DEFAULT_CONFIG.reports, flagThreshold: 99 } },
    clock: { now: () => NOW },
  });
  // Enough of AdminService for the routes this file touches; the rest of that
  // surface has its own tests and is not what is under examination here.
  const admin = { listBans: () => ({ accounts: [] }) } as unknown as AdminService;
  const log = opts.audit ? new AdminAuditLog({ dir }) : undefined;

  const app = new Hono();
  const router = createAdminRouter(admin, undefined, reports, undefined, undefined, undefined, undefined, log);
  if (router) app.route("/api/admin", router);
  setEnv(ORIGINAL);
  return { app, reports };
}

const get = (app: Hono, path: string, secret = SECRET) =>
  app.request(`http://x${path}`, { headers: { "x-admin-secret": secret } });

const post = (app: Hono, path: string, body: unknown, secret = SECRET) =>
  app.request(`http://x${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify(body),
  });

const auditLines = (): { phase: string; action: string; target: string | null }[] => {
  const p = join(dir, "admin-audit.log");
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { phase: string; action: string; target: string | null });
};

describe("GET /api/admin/reports", () => {
  it("lists open cases and hides resolved ones until asked", async () => {
    const { app, reports } = setup();
    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse" });
    reports.submit({ reporterId: "a", targetId: "other", category: "cheating" });

    const open = (await (await get(app, "/api/admin/reports")).json()) as {
      cases: { id: string; targetId: string }[];
      open: number;
    };
    expect(open.cases).toHaveLength(2);
    expect(open.open).toBe(2);

    const first = open.cases.find((c) => c.targetId === "target")!;
    reports.resolve({ caseId: first.id, by: "op", note: "looked" });

    const after = (await (await get(app, "/api/admin/reports")).json()) as { cases: unknown[] };
    expect(after.cases).toHaveLength(1);
    const all = (await (await get(app, "/api/admin/reports?all=1")).json()) as { cases: unknown[] };
    expect(all.cases).toHaveLength(2);
  });

  it("narrows to one account with ?target=", async () => {
    const { app, reports } = setup();
    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse" });
    reports.submit({ reporterId: "a", targetId: "other", category: "cheating" });
    const body = (await (await get(app, "/api/admin/reports?target=other")).json()) as {
      cases: { targetId: string }[];
    };
    expect(body.cases.map((c) => c.targetId)).toEqual(["other"]);
  });

  it("still needs the secret", async () => {
    const { app } = setup();
    expect((await get(app, "/api/admin/reports", "wrong")).status).toBe(401);
  });
});

describe("GET /api/admin/reports/:id", () => {
  it("returns the case with its evidence", async () => {
    const { app, reports } = setup();
    reports.submit({
      reporterId: "a",
      targetId: "target",
      category: "chat-abuse",
      subject: { kind: "chat", messageId: "c-9", channel: "village", text: "the line", authoredAt: NOW },
    });
    const id = reports.listCases()[0]!.id;
    const body = (await (await get(app, `/api/admin/reports/${id}`)).json()) as {
      targetId: string;
      subjects: { text: string }[];
    };
    expect(body.targetId).toBe("target");
    expect(body.subjects.map((s) => s.text)).toEqual(["the line"]);
  });

  it("404s an unknown case rather than an empty one", async () => {
    const { app } = setup();
    expect((await get(app, "/api/admin/reports/rc-nope")).status).toBe(404);
  });
});

describe("POST /api/admin/report-resolve", () => {
  it("closes the case", async () => {
    const { app, reports } = setup();
    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse" });
    const id = reports.listCases()[0]!.id;

    const res = await post(app, "/api/admin/report-resolve", { caseId: id, note: "warned them" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ open: false });
    expect(reports.listCases()).toHaveLength(0);
  });

  it("refuses without a note — a resolution with no reason is unreadable later", async () => {
    const { app, reports } = setup();
    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse" });
    const id = reports.listCases()[0]!.id;
    expect((await post(app, "/api/admin/report-resolve", { caseId: id })).status).toBe(400);
    expect(reports.listCases()).toHaveLength(1); // still open
  });

  it("reports an unknown case as a 400 with its code, not a silent success", async () => {
    const { app } = setup();
    const res = await post(app, "/api/admin/report-resolve", { caseId: "rc-nope", note: "x" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "UNKNOWN_REPORT_CASE" });
  });

  it("is audited as `report-resolve`, NOT as `reports` — the reason for the odd path", async () => {
    const { app, reports } = setup({ audit: true, secrets: "alice:aaa" });
    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse" });
    const id = reports.listCases()[0]!.id;

    // A LISTING first: it must leave no trace, so the lines below can only
    // belong to the resolve — otherwise `action: reports` could come from
    // either, which is the confusion the separate path exists to prevent.
    expect((await get(app, "/api/admin/reports", "aaa")).status).toBe(200);
    expect(auditLines()).toHaveLength(0);

    expect((await post(app, "/api/admin/report-resolve", { caseId: id, note: "muted" }, "aaa")).status).toBe(200);
    const lines = auditLines();
    expect(lines.map((l) => l.action)).toEqual(["report-resolve", "report-resolve"]);
    expect(lines.map((l) => l.phase)).toEqual(["attempt", "result"]);
    // `caseId` is one of the keys targetOf looks for, so the line names WHICH
    // case was closed rather than only recording that one was.
    expect(lines[0]!.target).toBe(id);
  });
});

describe("x-open-reports", () => {
  it("rides on every admin response, including routes with nothing to do with reports", async () => {
    const { app, reports } = setup();
    expect((await get(app, "/api/admin/bans")).headers.get("x-open-reports")).toBe("0");

    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse" });
    reports.submit({ reporterId: "a", targetId: "other", category: "cheating" });
    expect((await get(app, "/api/admin/bans")).headers.get("x-open-reports")).toBe("2");
  });

  it("goes back down once a case is closed", async () => {
    const { app, reports } = setup();
    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse" });
    const id = reports.listCases()[0]!.id;
    const res = await post(app, "/api/admin/report-resolve", { caseId: id, note: "done" });
    // Set BEFORE the handler runs, so this very response still says 1. It is
    // the NEXT command that reports an empty queue — which is exactly how the
    // CLI uses it: a line printed after whatever you were already doing.
    expect(res.headers.get("x-open-reports")).toBe("1");
    expect((await get(app, "/api/admin/bans")).headers.get("x-open-reports")).toBe("0");
  });

  it("is not sent to an unauthenticated caller — it is a fact about the queue", async () => {
    const { app, reports } = setup();
    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse" });
    const res = await get(app, "/api/admin/bans", "wrong");
    expect(res.status).toBe(401);
    expect(res.headers.get("x-open-reports")).toBeNull();
  });
});
