/**
 * Another website cannot use the API from its visitors' browsers
 *.
 *
 * `cors()` with its defaults answered `Access-Control-Allow-Origin: *` to
 * everyone. The game never needs another origin: the web client and the Vite dev
 * proxy both call the API from the server's own origin.
 *
 * CORS alone does not stop a "simple" request, though - a browser sends
 * POST /api/auth/guest with no body from any page and only hides the answer.
 * So /api/auth/* requires a JSON content type, which makes the browser ask
 * first (a preflight) and, with no CORS allowance, never send it. Every other
 * route already needs x-session or its own header, which does the same.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let app: (typeof import("../../src/server/index"))["app"];
let dataDir: string;
const EVIL = "https://evil.example";

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "cross-origin-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

describe("cross-origin use of the API", () => {
  it("no response allows another origin to read it", async () => {
    const res = await app.request("/api/stats", { headers: { origin: EVIL } });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("a preflight from another origin is not granted", async () => {
    const res = await app.request("/api/auth/guest", {
      method: "OPTIONS",
      headers: { origin: EVIL, "access-control-request-method": "POST", "access-control-request-headers": "content-type" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("creating a guest needs a JSON request - what a page cannot send cross-site without a preflight", async () => {
    const plain = await app.request("/api/auth/guest", { method: "POST" });
    expect(plain.status).toBe(415);
    expect(await plain.json()).toMatchObject({ code: "JSON_REQUIRED" });
    const json = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
    expect(json.status).toBe(200);
  });

  it("refused non-JSON attempts do not use up the address's guest-account allowance", async () => {
    // A page looping plain POSTs from a visitor's browser must not lock that
    // visitor's address out of creating an account: 40 plain attempts, then a
    // real JSON one still succeeds (the guest limit is 30 per minute).
    for (let i = 0; i < 40; i++) {
      expect((await app.request("/api/auth/guest", { method: "POST" })).status).toBe(415);
    }
    const real = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
    expect(real.status).toBe(200);
  });
});
