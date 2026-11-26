/**
 * The private-message routes (`/api/dm*`) on the REAL app and world.
 *
 * dm.test.ts holds the rules on a service built by hand. This file holds the
 * wiring nothing there can see: the store the app writes to is the one that
 * is persisted and the one an account deletion purges, a stranger cannot tell
 * a real id from a made-up one over HTTP, and a private message can be
 * reported by the one it was sent to and by nobody else.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
// The server import in beforeAll is slow to transform on a loaded run; the
// same line the other server-importing tests carry.
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

type World = typeof import("../../src/server/world");
let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let world: World;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "dmroute-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  // The cached module: the same instances the app is running on.
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

/** A guest who has played a run, so the social gate is not what is tested. */
async function player(): Promise<{ token: string; id: string }> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  const { token, accountId } = (await res.json()) as { token: string; accountId: string };
  const a = world.accountsRepo.get(accountId)!;
  a.runCounter = 1;
  world.accountsRepo.save(a);
  return { token, id: accountId };
}

/** Two players who are friends, through the real friend service. */
async function friendsPair() {
  const x = await player();
  const y = await player();
  world.friends.sendRequest({ accountId: x.id, toId: y.id });
  world.friends.accept({ accountId: y.id, fromId: x.id });
  return { x, y };
}

const call = (token: string, path: string, body?: unknown) =>
  app.request(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-session": token },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

describe("/api/dm between friends", () => {
  it("sends, lists unread, polls and reads", async () => {
    const { x, y } = await friendsPair();
    const sent = await call(x.token, `/api/dm/${encodeURIComponent(y.id)}`, { text: "hello there" });
    expect(sent.status).toBe(200);

    const list = (await (await call(y.token, "/api/dm")).json()) as { conversations: Array<{ id: string; unread: number }>; unread: number };
    expect(list.unread).toBe(1);
    expect(list.conversations).toEqual([expect.objectContaining({ id: x.id, unread: 1 })]);

    const conv = (await (await call(y.token, `/api/dm/${encodeURIComponent(x.id)}?since=0`)).json()) as { messages: Array<{ text: string; accountId: string }> };
    expect(conv.messages).toEqual([expect.objectContaining({ text: "hello there", accountId: x.id })]);

    expect((await call(y.token, `/api/dm/${encodeURIComponent(x.id)}/read`, {})).status).toBe(200);
    expect(((await (await call(y.token, "/api/dm")).json()) as { unread: number }).unread).toBe(0);
  });

  it("answers a stranger and a made-up id identically", async () => {
    const me = await player();
    const stranger = await player();
    const answers = [];
    for (const id of [stranger.id, "guest:does-not-exist"]) {
      const res = await call(me.token, `/api/dm/${encodeURIComponent(id)}`, { text: "hi" });
      answers.push({ status: res.status, body: await res.json() });
    }
    expect(answers[0]).toEqual({ status: 400, body: { error: "you can only message your friends", code: "NOT_FRIENDS" } });
    expect(answers[1]).toEqual(answers[0]);
  });
});

describe("the store behind the routes", () => {
  it("is the one the snapshot persists", async () => {
    const { x, y } = await friendsPair();
    await call(x.token, `/api/dm/${encodeURIComponent(y.id)}`, { text: "written to disk?" });
    // Read back through SNAPSHOT_STORES itself: a store the service writes to
    // and the snapshot does not list would pass every other test and lose
    // every conversation on a restart.
    expect(JSON.stringify(world.SNAPSHOT_STORES.dm.serialize())).toContain("written to disk?");
  });

  it("is the one an account deletion purges", async () => {
    const { pruneAccount } = await import("../../src/game/account-delete");
    const { x, y } = await friendsPair();
    await call(x.token, `/api/dm/${encodeURIComponent(y.id)}`, { text: "gone with me" });
    const res = pruneAccount(world.accountDeleteDeps, x.id);
    expect(res.dmConversationsCleared).toBe(1);
    expect(JSON.stringify(world.SNAPSHOT_STORES.dm.serialize())).not.toContain("gone with me");
  });
});

describe("reporting a private message", () => {
  async function exchange() {
    const { x, y } = await friendsPair();
    const res = await call(x.token, `/api/dm/${encodeURIComponent(y.id)}`, { text: "you shit player" });
    const msg = (await res.json()) as { id: string; text: string };
    return { x, y, msg };
  }
  const report = (token: string, messageId: string) =>
    call(token, "/api/reports", { messageId, category: "chat-abuse", text: "invented", targetAccountId: "bot:aria" });

  it("the recipient can, with the server's copy of the text and its author", async () => {
    const { x, y, msg } = await exchange();
    expect(msg.text).toBe("you **** player"); // censored on the way in: only the server has this string
    const res = await report(y.token, msg.id);
    expect(res.status).toBe(200);
    const [c] = world.reports.listCases({ targetId: x.id }).filter((k) => k.category === "chat-abuse");
    expect(c!.subjects).toEqual([expect.objectContaining({ messageId: msg.id, channel: "dm", text: "you **** player" })]);
    expect(world.reports.listCases({ targetId: "bot:aria" }).filter((k) => k.category === "chat-abuse")).toHaveLength(0);
  });

  it("nobody outside the conversation can, and learns nothing from trying", async () => {
    const { msg } = await exchange();
    const outsider = await player();
    const real = await report(outsider.token, msg.id);
    const madeUp = await report(outsider.token, "d-999999");
    expect(real.status).toBe(400);
    expect({ status: madeUp.status, body: await madeUp.json() }).toEqual({ status: real.status, body: await real.json() });
  });

  it("the sender cannot report their own message", async () => {
    const { x, msg } = await exchange();
    expect((await report(x.token, msg.id)).status).toBe(400);
  });
});
