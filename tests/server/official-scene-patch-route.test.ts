/**
 * POST /api/official-scenes/patch (DEV_TOOLS) - the route both authoring tools
 * publish through since round 4: it applies the patch onto the scene the
 * server holds and answers with the result, so a step changes only what it
 * names (src/game/official-scene-patch.ts).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "scenepatch-"));
  process.env.DATA_DIR = dataDir;
  process.env.DEV_TOOLS = "1";
  delete process.env.REQUIRE_SESSION;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
});

afterAll(() => {
  delete process.env.DATA_DIR;
  delete process.env.DEV_TOOLS;
  rmSync(dataDir, { recursive: true, force: true });
});

const post = (path: string, body: unknown) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const fig = (id: string, slot: number, x: number) => ({ id, slot, x, y: -0.4, scaleMult: 1, rotDeg: 0 });
const KEY = "nelychbo-7-1";

describe("POST /api/official-scenes/patch", () => {
  it("Try Spells' sizes, then Sprite Lab's hero: both stay", async () => {
    const scene = {
      bg: "/maps/a.jpg", cam: { zoom: 1, panX: 0, panY: 0 }, ground: { groundTop: 1, groundBottom: -5, scaleFar: 0.8, scaleNear: 1.1 },
      shadow: { opacity: 0.5, size: 1 }, heroes: [fig("mesna", 0, -3), fig("lena", 1, 0)], enemies: [fig("skeleton", 0, -1), fig("gargoyle", 1, 2)], savedAt: 1,
    };
    expect((await post("/api/official-scenes", { key: KEY, scene })).status).toBe(200);
    const sizes = await post("/api/official-scenes/patch", { key: KEY, patch: { sizes: { monster: 1.25 } } });
    expect(sizes.status).toBe(200);
    const hero = await post("/api/official-scenes/patch", { key: KEY, patch: { heroes: { 1: { id: "lena", x: 0.5, y: -3, scaleMult: 1, rotDeg: 0 } } } });
    const body = (await hero.json()) as { ok: boolean; scene: Record<string, any> };
    expect(body.ok).toBe(true);
    const all = (await (await app.request("/api/official-scenes")).json()) as Record<string, any>;
    expect(all[KEY]).toEqual(body.scene);
    expect(all[KEY].sizes).toEqual({ monster: 1.25 });
    expect(all[KEY].enemies).toEqual(scene.enemies);
    expect(all[KEY].heroes).toEqual([fig("mesna", 0, -3), { id: "lena", slot: 1, x: 0.5, y: -3, scaleMult: 1, rotDeg: 0 }]);
  });

  it("refuses a bad patch with 400 and changes nothing", async () => {
    const before = ((await (await app.request("/api/official-scenes")).json()) as Record<string, unknown>)[KEY];
    for (const body of [{ key: KEY }, { patch: {} }, { key: KEY, patch: { heroes: { 0: { id: "x" } } } }, { key: "nelychbo-8-9", patch: { sizes: { hero: 2 } } }]) {
      expect((await post("/api/official-scenes/patch", body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(((await (await app.request("/api/official-scenes")).json()) as Record<string, unknown>)[KEY]).toEqual(before);
  });
});
