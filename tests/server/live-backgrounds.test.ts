/**
 * Sprite Lab on a BUILT server (:8787, DEV_TOOLS): "Add maps from folder"
 * writes into web/public/bg/official/, and the server serves web/dist - a copy of
 * web/public from the last build. Without the live route a synced map was
 * listed, drew nothing when picked, and left the list on a refresh.
 *
 * The probe file exists ONLY in web/public (written here, under a name no
 * build has seen, with a space in it as the folder's own names have), so a
 * 200 with its bytes can only have come from the folder - never from a dist.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

const PROBE = `live probe ${process.pid} ${Date.now()}.jpg`;
const PROBE_PATH = join(process.cwd(), "web", "public", "bg", "official", PROBE);
const PROBE_BYTES = `probe-${Math.random()}`;
let dataDir: string;

async function loadApp(devTools: boolean) {
  vi.resetModules();
  if (devTools) process.env.DEV_TOOLS = "1";
  else delete process.env.DEV_TOOLS;
  return (await import("../../src/server/index")).app;
}

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), "livebg-"));
  process.env.DATA_DIR = dataDir;
  writeFileSync(PROBE_PATH, PROBE_BYTES);
});

afterAll(() => {
  try { unlinkSync(PROBE_PATH); } catch { /* already gone */ }
  delete process.env.DATA_DIR;
  delete process.env.DEV_TOOLS;
  rmSync(dataDir, { recursive: true, force: true });
});

describe("/bg/official/ on a built server", () => {
  it("with DEV_TOOLS: a map the sync just wrote is served from the folder, uncached", async () => {
    const app = await loadApp(true);
    const res = await app.request(`/bg/official/${encodeURIComponent(PROBE)}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(PROBE_BYTES);
    expect(res.headers.get("cache-control")).toBe("no-cache");
  });

  it("with DEV_TOOLS: the index Sprite Lab fetches is the folder's, not the build's", async () => {
    const app = await loadApp(true);
    const res = await app.request("/bg/official/index.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toBe(readFileSync(join(process.cwd(), "web", "public", "bg", "official", "index.json"), "utf8"));
  });

  it("without DEV_TOOLS: nothing is served from web/public - the build's files only", async () => {
    const app = await loadApp(false);
    const res = await app.request(`/bg/official/${encodeURIComponent(PROBE)}`);
    expect(await res.text()).not.toBe(PROBE_BYTES);
    expect(res.status).toBe(404);
  });
});
