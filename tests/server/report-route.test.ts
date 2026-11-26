/**
 * `POST /api/reports` tells the reporter nothing beyond "filed".
 *
 * WHY. `ReportService.submit` returns the distinct-reporter count and whether
 * this report crossed the flag threshold, and the route used to return that
 * object verbatim. Both are facts about OTHER PEOPLE's reports: handing them
 * back turns the endpoint into a brigading dashboard — file one report, read
 * off how many others already did, and see the moment the target is flagged.
 *
 * Rejections are a different thing and stay explicit: they describe the
 * reporter's own action (already reported, too many today, banned), not the
 * target's state.
 *
 * The second half of this file is the OTHER direction: reporting a chat
 * message. There the client is told nothing AND trusted with nothing — it
 * sends a message id, and the server reads the author and the text out of its
 * own copy. Given the text, a client could invent what was said; given the
 * author, it could pin someone else's words on a third party. Nothing held
 * that until these tests.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
// The server import in beforeAll took 9.9 s to transform on a loaded run;
// the same line the other server-importing tests carry.
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
// The SAME instances the app is running on: importing world.ts after index.ts
// has already pulled it in returns the cached module, not a second world.
let chat: (typeof import("../../src/server/world"))["chat"];
let reports: (typeof import("../../src/server/world"))["reports"];

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "reportroute-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  ({ chat, reports } = await import("../../src/server/world"));
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

async function guest(): Promise<string> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  return ((await res.json()) as { token: string }).token;
}

const report = (token: string, targetAccountId: string) =>
  app.request("/api/reports", {
    method: "POST",
    headers: { "content-type": "application/json", "x-session": token },
    body: JSON.stringify({ targetAccountId, category: "inappropriate-profile" }),
  });

describe("POST /api/reports response body", () => {
  it("is exactly { ok: true } — no count, no flag", async () => {
    const reporter = await guest();
    const res = await report(reporter, "bot:aria");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true });
    // Named explicitly: these are the two that used to leak, so a regression
    // that reintroduces either one fails HERE and not just on a deep-equal.
    expect(body).not.toHaveProperty("reports");
    expect(body).not.toHaveProperty("flagged");
  });

  it("stays { ok: true } as the count climbs — the Nth reporter learns no more than the first", async () => {
    // The actual leak: watching this number tells an organiser it is working.
    for (const target of ["bot:borin"]) {
      for (let i = 0; i < 3; i++) {
        const res = await report(await guest(), target);
        expect(await res.json(), `reporter ${i}`).toEqual({ ok: true });
      }
    }
  });

  it("still rejects explicitly — a refusal is about the reporter, not the target", async () => {
    const reporter = await guest();
    expect((await report(reporter, "bot:dax")).status).toBe(200);
    const dup = await report(reporter, "bot:dax");
    expect(dup.status).toBe(400);
    expect(await dup.json()).toMatchObject({ code: "REPORT_DUPLICATE" });
  });
});

/**
 * Posted by a seeded BOT, not a guest: chat is gated on having played a run
 * (AccountConfig.minRunsForSocial) and a bot's runCounter is its level, so this
 * goes through the real ChatService — real gate, real id, real stored text.
 */
const say = (author: string, text: string) => chat.post(author, text);

const reportMessage = (token: string, body: Record<string, unknown>) =>
  app.request("/api/reports", {
    method: "POST",
    headers: { "content-type": "application/json", "x-session": token },
    body: JSON.stringify(body),
  });

/** Every open case currently filed against this account. */
const casesAgainst = (targetId: string) => reports.listCases({ targetId });

describe("POST /api/reports with a messageId", () => {
  it("files it against the message's AUTHOR, ignoring the targetAccountId the client sent", async () => {
    // The attack this blocks: report a real message, name somebody else as the
    // author, and the queue accuses a third party of what a stranger said.
    const msg = say("bot:aria", "something aria actually said");
    const res = await reportMessage(await guest(), {
      messageId: msg.id,
      category: "chat-abuse",
      targetAccountId: "bot:cleo", // a lie, and the only thing the client controls
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const framed = casesAgainst("bot:cleo").filter((c) => c.category === "chat-abuse");
    expect(framed, "the named-but-innocent account must have no case").toHaveLength(0);
    const real = casesAgainst("bot:aria").filter((c) => c.category === "chat-abuse");
    expect(real).toHaveLength(1);
  });

  it("stores the SERVER's copy of the text and channel, not anything the client sends", async () => {
    // Proved with a message the server rewrites: `post` censors, so a client
    // echoing back what it displayed could not produce this string even if the
    // route did read a `text` field.
    const msg = say("bot:borin", "you shit player");
    expect(msg.text).toBe("you **** player"); // censored on the way in

    const res = await reportMessage(await guest(), {
      messageId: msg.id,
      category: "chat-abuse",
      text: "something borin never wrote",
      channel: "guild:invented",
    });
    expect(res.status).toBe(200);

    const [c] = casesAgainst("bot:borin").filter((k) => k.category === "chat-abuse");
    expect(c!.subjects).toHaveLength(1);
    expect(c!.subjects[0]!.text).toBe("you **** player");
    expect(c!.subjects[0]!.channel).toBe("village");
    expect(c!.subjects[0]!.messageId).toBe(msg.id);
  });

  it("refuses a message the buffer no longer holds, instead of filing an empty report", async () => {
    const res = await reportMessage(await guest(), {
      messageId: "c-does-not-exist",
      category: "chat-abuse",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "REPORT_SUBJECT_GONE" });
  });

  it("still refuses self-reporting — the derived author is what the guards see", async () => {
    // Not a separate check in the route: the server-derived target is what
    // reaches ReportService, so its existing REPORT_SELF guard covers this for
    // free. Held here because that is only true while the derivation stays.
    const guestRes = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
    const { token, accountId } = (await guestRes.json()) as { token: string; accountId: string };
    const account = (await import("../../src/server/world")).accountsRepo.get(accountId)!;
    account.runCounter = 1; // clear the social gate so it can speak at all
    (await import("../../src/server/world")).accountsRepo.save(account);

    const mine = say(accountId, "my own message");
    const res = await reportMessage(token, { messageId: mine.id, category: "chat-abuse" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "REPORT_SELF" });
  });

  it("still requires a category, and something to report", async () => {
    const token = await guest();
    expect((await reportMessage(token, { messageId: "c-1" })).status).toBe(400);
    expect((await reportMessage(token, { category: "chat-abuse" })).status).toBe(400);
  });
});
