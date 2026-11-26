/**
 * A body of the wrong SHAPE is refused, and a server failure never answers
 * with the server's own message - on the REAL app.
 *
 * Until 2026-10-18 about twenty routes checked a field for truthiness only and
 * handed `{"name":5}`, `{"team":"abc"}` or `{"fodderIds":{}}` to a service
 * that called `.trim()` or `new Set()` on it. The TypeError went through
 * mapRunError, which answered 500 with its message ("req.name.trim is not a
 * function"); a JSON `null` body read outside a route's try got Hono's bare
 * 500, which the crash report never saw.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

type World = typeof import("../../src/server/world");
let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let world: World;
let INTERNAL: (typeof import("../../src/server/internalError"))["INTERNAL_ERROR"];

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "input-shapes-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  world = await import("../../src/server/world");
  ({ INTERNAL_ERROR: INTERNAL } = await import("../../src/server/internalError"));
});

afterEach(() => vi.restoreAllMocks());

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

/** A guest past the social gate (one run), so the gate is not what answers. */
async function player(): Promise<string> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  const { token, accountId } = (await res.json()) as { token: string; accountId: string };
  const a = world.accountsRepo.get(accountId)!;
  a.runCounter = 1;
  world.accountsRepo.save(a);
  return token;
}

const post = (token: string, path: string, raw: string) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json", "x-session": token }, body: raw });

/** What a TypeError's message looks like - none of it may reach a player. */
const LEAK = /is not a function|is not iterable|Cannot read|TypeError|undefined|object Object/;

const WRONG_SHAPES: Array<[string, unknown]> = [
  ["/api/account/name", { name: 5 }],
  ["/api/account/name", { name: { first: "x" } }],
  ["/api/account/avatar", { dataUrl: 5 }],
  ["/api/redeem", { code: 12345 }],
  ["/api/account/delete", { confirm: ["delete"] }],
  ["/api/chat", { text: 5 }],
  ["/api/dm/someone", { text: { x: 1 } }],
  ["/api/friends/requests", { name: [1] }],
  ["/api/guilds", { name: 5, tag: "AB" }],
  ["/api/guilds", { name: "Guild", tag: { t: 1 } }],
  ["/api/battles", { team: "abc" }],
  ["/api/battles", { team: { length: 2 } }],
  ["/api/runs", { team: "ab" }],
  ["/api/team", { instanceIds: 5 }],
  ["/api/team", { instanceIds: "ab" }],
  ["/api/team/defense", { instanceIds: { a: 1 } }],
  ["/api/team/guild-defense", { instanceIds: "a" }],
  ["/api/heroes/sacrifice", { targetId: "x", fodderIds: 5 }],
  ["/api/heroes/sacrifice/quote", { fodderIds: { a: 1 } }],
  ["/api/heroes/sell", { heroIds: 5 }],
  ["/api/heroes/sell/quote", { heroIds: { a: 1 } }],
];

describe("a field of the wrong type", () => {
  it.each(WRONG_SHAPES)("%s %j is refused with 400, not a 500 with the server's message", async (path, body) => {
    const res = await post(await player(), path, JSON.stringify(body));
    const text = await res.text();
    expect(res.status, `${path} ${text}`).toBe(400);
    expect(text).not.toMatch(LEAK);
  });

  it("a difficulty that is not text plays the default instead of failing", async () => {
    const res = await post(await player(), "/api/pvp/casual/start", JSON.stringify({ difficulty: 5 }));
    expect(res.status, await res.clone().text()).not.toBe(500);
    expect(await res.text()).not.toMatch(LEAK);
  });
});

describe("a failure that is not a refusal", () => {
  it("answers the fixed text and an id, never the thrown message", async () => {
    const token = await player();
    vi.spyOn(world.game, "setName").mockImplementation(() => {
      throw new Error("ENOENT C:/srv/data/accounts.json rpc=https://key@example");
    });
    const res = await post(token, "/api/account/name", JSON.stringify({ name: "Valid Name" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ code: INTERNAL.code, error: expect.stringMatching(/^internal error \(ref [0-9a-f]{12}\)$/) });
  });

  // `body.skillId` on a `null` body throws before the route's try.
  it.each(["/api/pvp/casual/m1/act", "/api/pvp/ranked/m1/act", "/api/pvp/ranked/m1/pick", "/api/guilds/war"])(
    "a JSON null body on %s gets the same fixed answer, as JSON",
    async (path) => {
      const res = await post(await player(), path, "null");
      expect(res.status).toBe(500);
      expect(await res.json()).toMatchObject({ code: INTERNAL.code, error: expect.stringMatching(/^internal error \(ref [0-9a-f]{12}\)$/) });
    },
  );
});
