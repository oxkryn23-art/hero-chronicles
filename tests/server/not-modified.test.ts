/**
 * A static file the browser already holds is answered 304 (notModified.ts):
 * before it, every revalidation after the ten-minute max-age sent the whole
 * file again - a returning player's reload cost as much as a first visit.
 *
 * Against the production app, on a probe file this test writes into the
 * folder the app serves (web/dist) under a name no build makes, so the 200
 * and its bytes can only be that file's.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

const DIST = join(process.cwd(), "web", "dist");
const PROBE = `not-modified-probe-${process.pid}-${Date.now()}.txt`;
const BYTES = `probe-${Math.random()}`;
/** The probe's time, whole seconds: what Last-Modified carries. */
const MTIME = new Date("2026-10-01T12:00:00Z");
let madeDist = false;
let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];

beforeAll(async () => {
  if (!existsSync(DIST)) { mkdirSync(DIST, { recursive: true }); madeDist = true; }
  writeFileSync(join(DIST, PROBE), BYTES);
  utimesSync(join(DIST, PROBE), MTIME, MTIME);
  dataDir = mkdtempSync(join(tmpdir(), "notmodified-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
});

afterAll(() => {
  try { unlinkSync(join(DIST, PROBE)); } catch { /* gone */ }
  if (madeDist) rmSync(DIST, { recursive: true, force: true });
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

const get = (headers: Record<string, string> = {}) => app.request(`/${PROBE}`, { headers });

describe("revalidating a static file", () => {
  // (Cache-Control is not asserted: serveStatic's onFound sets it after the response is built, which
  // reaches a real server's answer but not app.request's - index.ts, the live backgrounds' note.)
  it("without a date the file goes out whole, with its time", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(BYTES);
    expect(res.headers.get("last-modified")).toBe(MTIME.toUTCString());
  });

  it("the browser's copy is as new as the file: 304, no body", async () => {
    const res = await get({ "If-Modified-Since": MTIME.toUTCString() });
    expect(res.status).toBe(304);
    expect(await res.text()).toBe("");
    expect(res.headers.get("content-length")).toBeNull();
    expect(res.headers.get("last-modified")).toBe(MTIME.toUTCString());
  });

  it("a newer copy than the file is not modified either", async () => {
    const res = await get({ "If-Modified-Since": new Date(MTIME.getTime() + 3600_000).toUTCString() });
    expect(res.status).toBe(304);
  });

  it("a file changed after the browser's copy goes out whole", async () => {
    const res = await get({ "If-Modified-Since": new Date(MTIME.getTime() - 1000).toUTCString() });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(BYTES);
    expect(statSync(join(DIST, PROBE)).mtime.getTime()).toBe(MTIME.getTime());
  });

  it("a date that is not one is ignored", async () => {
    const res = await get({ "If-Modified-Since": "yesterday" });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(BYTES);
  });

  it("the API is never answered 304", async () => {
    const res = await app.request("/api/health", { headers: { "If-Modified-Since": new Date(Date.now() + 3600_000).toUTCString() } });
    expect(res.status).toBe(200);
  });
});
