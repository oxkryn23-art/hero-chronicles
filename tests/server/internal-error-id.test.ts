/**
 * A 500 tells the player "internal error" and an id - never the thrown
 * message - and the id is the one the server recorded the message under.
 *
 * Before 2026-10-18 the routes outside mapRunError still
 * answered with the message: GET /api/battles/:id (404 with whatever its
 * service threw), the admin routes (400).
 * And a 500 carried no id, so a player could not point the admin at the
 * line that explained it.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let world: typeof import("../../src/server/world");
let crash: typeof import("../../src/server/crash");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "internal-error-id-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  world = await import("../../src/server/world");
  crash = await import("../../src/server/crash");
});

afterEach(() => vi.restoreAllMocks());

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

/** A message only this test's throw can have produced. */
const secretMessage = () => `ENOENT C:/srv/data/accounts.json nonce=${Math.random().toString(36).slice(2)}`;

/** The 500 says nothing of the message, and its id finds the message in the ring and on the log line. */
async function expectIdOnly(res: Response, message: string, logged: string[]) {
  expect(res.status).toBe(500);
  const text = await res.text();
  expect(text).not.toContain("ENOENT");
  const body = JSON.parse(text) as { error: string; code: string; errorId: string };
  expect(body.code).toBe("INTERNAL");
  expect(body.errorId).toMatch(/^[0-9a-f]{12}$/);
  expect(body.error).toBe(`internal error (ref ${body.errorId})`);
  const recorded = crash.recentErrors().find((e) => e.id === body.errorId);
  // The ring keeps the message as the log line does: redacted, then cut;
  // this throw's own nonce stays.
  expect(recorded?.message).toBe(crash.redact(message).slice(0, 300));
  expect(recorded?.message).toContain(message.split("nonce=")[1]);
  expect(logged.some((l) => l.startsWith(`[error ${body.errorId}]`) && l.includes("nonce="))).toBe(true);
}

function captureLog(): string[] {
  const lines: string[] = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
  return lines;
}

async function token(): Promise<{ token: string; accountId: string }> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  const out = (await res.json()) as { token: string; accountId: string };
  const a = world.accountsRepo.get(out.accountId)!;
  a.runCounter = 1;
  world.accountsRepo.save(a);
  return out;
}

describe("a 500 answers an id, never the message", () => {
  it("a route through mapRunError", async () => {
    const { token: t } = await token();
    const message = secretMessage();
    const logged = captureLog();
    vi.spyOn(world.game, "setName").mockImplementation(() => {
      throw new Error(message);
    });
    const res = await app.request("/api/account/name", {
      method: "POST",
      headers: { "content-type": "application/json", "x-session": t },
      body: JSON.stringify({ name: "Valid Name" }),
    });
    await expectIdOnly(res, message, logged);
  });

  it("GET /api/battles/:id when its service fails with something that is not a SubmitError", async () => {
    const { token: t } = await token();
    const message = secretMessage();
    const logged = captureLog();
    const server = await import("../../src/server/index");
    vi.spyOn(server.manual, "state").mockImplementation(() => {
      throw new Error(message);
    });
    const res = await app.request("/api/battles/some-battle", { headers: { "x-session": t } });
    await expectIdOnly(res, message, logged);
  });

  it("two failures get two ids", async () => {
    const { token: t } = await token();
    vi.spyOn(world.game, "setName").mockImplementation(() => {
      throw new Error("boom");
    });
    captureLog();
    const ask = () =>
      Promise.resolve(app.request("/api/account/name", {
        method: "POST",
        headers: { "content-type": "application/json", "x-session": t },
        body: JSON.stringify({ name: "Valid Name" }),
      })).then((r) => r.json() as Promise<{ errorId: string }>);
    const [a, b] = [await ask(), await ask()];
    expect(a.errorId).not.toBe(b.errorId);
  });
});

describe("the admin router", () => {
  it("a failure that is not a RunError is a 500 with an id, not a 400 with the message", async () => {
    const prev = process.env.ADMIN_SECRET;
    process.env.ADMIN_SECRET = "right-secret-for-this-test-0123456789";
    try {
      const { createAdminRouter } = await import("../../src/server/admin");
      const message = secretMessage();
      const logged = captureLog();
      const admin = { grant: () => { throw new Error(message); } };
      const router = createAdminRouter(admin as never)!;
      const a = new Hono();
      a.route("/api/admin", router);
      const res = await a.request("/api/admin/grant", {
        method: "POST",
        headers: { "content-type": "application/json", "x-admin-secret": process.env.ADMIN_SECRET },
        body: JSON.stringify({ accountId: "demo", grant: { gold: 1 } }),
      });
      await expectIdOnly(res, message, logged);
    } finally {
      if (prev === undefined) delete process.env.ADMIN_SECRET;
      else process.env.ADMIN_SECRET = prev;
    }
  });
});
