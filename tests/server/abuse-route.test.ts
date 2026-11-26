/**
 * The anti-abuse review and the new limits, through the REAL app (index.ts +
 * world.ts), so the wiring is what is under test: the session middleware
 * feeding abuse.seen, guest creation feeding abuse.signedUp, the chat's
 * temporary mute and the PvP observer reaching the review, the admin routes,
 * and the per-address and per-account limits.
 *
 * Under `app.request()` there is no socket, so with TRUSTED_PROXY=1 the
 * address is the x-forwarded-for value (rateLimiter.ts) - which is how these
 * tests stand in for many players on many addresses, or many on one.
 *
 * Both sides of every limit: the attack meets a 429, and a crowd of normal
 * players behind ONE address, playing as the measured client does, meets none.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

const SECRET = "abuse-test-secret-0123456789abcdef0123";
let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let world: typeof import("../../src/server/world");
let index: typeof import("../../src/server/index");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "abuse-route-"));
  process.env.DATA_DIR = dataDir;
  process.env.TRUSTED_PROXY = "1";
  process.env.ADMIN_SECRETS = `op:${SECRET}`;
  delete process.env.DEV_TOOLS;
  delete process.env.REQUIRE_SESSION;
  vi.resetModules();
  index = await import("../../src/server/index");
  app = index.app;
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  delete process.env.TRUSTED_PROXY;
  delete process.env.ADMIN_SECRETS;
  vi.useRealTimers();
  rmSync(dataDir, { recursive: true, force: true });
});

const json = { "content-type": "application/json" };

async function guest(ip: string, device?: string): Promise<{ token: string; accountId: string; status: number }> {
  const res = await app.request("/api/auth/guest", {
    method: "POST",
    headers: { ...json, "x-forwarded-for": ip, ...(device ? { "x-device": device } : {}) },
  });
  if (res.status !== 200) return { token: "", accountId: "", status: res.status };
  return { ...((await res.json()) as { token: string; accountId: string }), status: 200 };
}

const call = (path: string, token: string, ip: string, init: RequestInit = {}) =>
  app.request(path, {
    ...init,
    headers: { ...json, "x-session": token, "x-forwarded-for": ip, ...(init.headers as Record<string, string>) },
  });

const adminGet = async (path: string, secret = SECRET) =>
  app.request(`/api/admin${path}`, { headers: { "x-admin-secret": secret, "x-forwarded-for": "198.18.0.1" } });

type Flagged = { accountId: string; reasons: Array<{ reason: string; related: string[] }>; linked: Array<{ accountId: string; via: string[] }>; reviewed: unknown };

describe("the review sees what the app does", () => {
  it("guests made in a burst from one address are marked, linked to each other, and listed for the admin", async () => {
    const ip = "203.0.113.9";
    const made: string[] = [];
    for (let i = 0; i < 6; i++) made.push((await guest(ip)).accountId);

    const res = await adminGet("/abuse");
    expect(res.status).toBe(200);
    const { flagged } = (await res.json()) as { flagged: Flagged[] };
    const mine = flagged.filter((f) => made.includes(f.accountId));
    expect(mine).toHaveLength(6);
    for (const f of mine) {
      expect(f.reasons.map((r) => r.reason).sort()).toEqual(["shared-address", "signup-burst"]);
      expect(f.linked.map((l) => l.accountId).sort()).toEqual(made.filter((id) => id !== f.accountId).sort());
    }
  });

  it("the review log names accounts and reasons, never the address", async () => {
    const log = join(dataDir, "abuse-flags.log");
    expect(existsSync(log)).toBe(true);
    const text = readFileSync(log, "utf8");
    expect(text).toContain("signup-burst");
    expect(text).not.toContain("203.0.113.9");
    // Nor in the snapshot the store writes.
    expect(JSON.stringify(world.SNAPSHOT_STORES.abuse.serialize())).not.toContain("203.0.113.9");
  });

  it("one device id on three accounts, each from its own address, is marked as one device", async () => {
    const dev = "abcdef0123456789abcdef0123456789";
    const ids = [];
    for (const ip of ["198.51.100.101", "198.51.100.102", "198.51.100.103"]) {
      // Made WITHOUT the device: only the later, signed-in request carries it,
      // so this is the session middleware's seen(), not the sign-up's.
      const g = await guest(ip);
      expect((await call("/api/account", g.token, ip, { headers: { "x-device": dev } })).status).toBe(200);
      ids.push(g.accountId);
    }
    const one = (await (await adminGet(`/abuse/${encodeURIComponent(ids[0]!)}`)).json()) as Flagged;
    expect(one.reasons.map((r) => r.reason)).toEqual(["shared-device"]);
    expect(one.linked.map((l) => [l.accountId, l.via])).toEqual([
      [ids[1], ["device"]],
      [ids[2], ["device"]],
    ]);
  });

  it("a chat spammer is muted for a while by the chat, and that reaches the review", async () => {
    const ip = "198.51.100.120";
    const g = await guest(ip);
    const acc = world.accountsRepo.get(g.accountId)!;
    world.accountsRepo.save({ ...acc, runCounter: 1 }); // past the social gate
    const codes: string[] = [];
    for (let i = 0; i < 8; i++) {
      const res = await call("/api/chat", g.token, ip, { method: "POST", body: JSON.stringify({ text: "spam spam" }) });
      codes.push(res.status === 200 ? "ok" : (((await res.json()) as { code: string }).code));
    }
    expect(codes[0]).toBe("ok");
    expect(codes).toContain("CHAT_MUTED");
    expect(codes.at(-1)).toBe("CHAT_MUTED");
    const one = (await (await adminGet(`/abuse/${encodeURIComponent(g.accountId)}`)).json()) as Flagged;
    expect(one.reasons.map((r) => r.reason)).toContain("chat-spam");
  });

  it("a settled live match reaches the review through the PvP observer world.ts registers", async () => {
    const ip = "198.51.100.130";
    const main = await guest(ip);
    const alt = await guest(ip);
    const observer = (world.livePvp as unknown as { resultObserver: ((r: unknown) => void) | null }).resultObserver;
    expect(observer).toBeTypeOf("function");
    // Linked accounts (one address): a short one-sided run is enough to be marked.
    for (let i = 0; i < world.config.abuse.pvpLinkedMinMatches; i++) {
      observer!({ kind: "ranked", a: main.accountId, b: alt.accountId, winner: main.accountId });
    }
    const one = (await (await adminGet(`/abuse/${encodeURIComponent(alt.accountId)}`)).json()) as Flagged;
    expect(one.reasons.map((r) => r.reason)).toContain("pvp-one-sided");
  });

  it("the Arena minigame's review mark reaches both the admin audit log and the review, through the sink both Arena modes hold", async () => {
    const ip = "198.51.100.135";
    const g = await guest(ip);
    // the sink world.ts hands both Arena modes is the one under test
    const sinkOf = (svc: unknown) => (svc as { deps: { minigameReview: unknown } }).deps.minigameReview;
    expect(sinkOf(world.casualPvp)).toBe(world.minigameReview);
    expect(sinkOf(world.livePvp)).toBe(world.minigameReview);
    const before = (await (await adminGet(`/abuse/${encodeURIComponent(g.accountId)}`)).json()) as Flagged;
    expect(before.reasons).toEqual([]);
    world.minigameReview({
      accountId: g.accountId, mode: "casual", matchId: "mg-route", n: 1, kind: "math", ms: 200, floorMs: 450,
      pattern: { type: "under-floor", under: 3, of: 10 }, count: 1, at: Date.now(),
    });
    // the audit log's line
    expect(world.auditLog.read({ action: "minigame-review" }).filter((l) => "target" in l && l.target === g.accountId)).toHaveLength(1);
    // and the review: the minigame is this account's ONLY reason, and the list carries it
    const { flagged } = (await (await adminGet("/abuse")).json()) as { flagged: Flagged[] };
    const mine = flagged.find((v) => v.accountId === g.accountId);
    expect(mine?.reasons.map((r) => r.reason)).toEqual(["minigame-inhuman"]);
    expect(readFileSync(join(dataDir, "abuse-flags.log"), "utf8")).toContain(`"reason":"minigame-inhuman","accounts":["${g.accountId}"]`);
  });

  it("deleting an account forgets its traces (the purge is wired to the review)", async () => {
    const ip = "198.51.100.140";
    const g = await guest(ip);
    const other = await guest(ip);
    const res = await call("/api/account/delete", g.token, ip, { method: "GET" });
    const { confirmPhrase } = (await res.json()) as { confirmPhrase: string };
    const del = await call("/api/account/delete", g.token, ip, { method: "POST", body: JSON.stringify({ confirm: confirmPhrase }) });
    expect(del.status).toBe(200);
    expect(((await del.json()) as { abuseRecordsCleared: number }).abuseRecordsCleared).toBeGreaterThan(0);
    const view = (await (await adminGet(`/abuse/${encodeURIComponent(other.accountId)}`)).json()) as Flagged;
    expect(view.linked.map((l) => l.accountId)).not.toContain(g.accountId);
  });
});

describe("the admin routes", () => {
  it("refuse without the secret", async () => {
    expect((await adminGet("/abuse", "wrong-secret-wrong-secret-wrong-secret")).status).toBe(401);
  });

  it("record a review, show it, and leave reviewed accounts out of ?open=1", async () => {
    const before = (await (await adminGet("/abuse?open=1")).json()) as { flagged: Flagged[] };
    const target = before.flagged[0]!.accountId;
    const res = await app.request("/api/admin/abuse-reviewed", {
      method: "POST",
      headers: { ...json, "x-admin-secret": SECRET, "x-forwarded-for": "198.18.0.1" },
      body: JSON.stringify({ accountId: target, note: "a school network" }),
    });
    expect(res.status).toBe(200);
    const all = (await (await adminGet("/abuse")).json()) as { flagged: Flagged[] };
    expect(all.flagged.find((f) => f.accountId === target)!.reviewed).toMatchObject({ by: "op", note: "a school network" });
    const open = (await (await adminGet("/abuse?open=1")).json()) as { flagged: Flagged[] };
    expect(open.flagged.map((f) => f.accountId)).not.toContain(target);
  });
});

describe("limits: the attack is refused", () => {
  it("a login flood from one address meets 429 at 61 a minute; another address is unaffected", async () => {
    const send = (ip: string) =>
      app.request("/api/auth/login/nonce", { method: "POST", headers: { ...json, "x-forwarded-for": ip }, body: "{}" });
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push((await send("192.0.2.66")).status);
    expect(statuses.slice(0, 60).every((s) => s !== 429)).toBe(true);
    expect(statuses[60]).toBe(429);
    expect((await send("192.0.2.67")).status).not.toBe(429);
  });

  it(`guest creation: ${30} a minute, and ${120} an hour even when every minute stays under 30`, async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const ip = "192.0.2.77";
      for (let minute = 0; minute < 4; minute++) {
        for (let i = 0; i < 30; i++) expect((await guest(ip)).status, `minute ${minute} #${i}`).toBe(200);
        expect((await guest(ip)).status).toBe(429);
        vi.setSystemTime(Date.now() + 61_000);
      }
      expect((await guest(ip)).status).toBe(429); // the hour's 120 are used
      vi.setSystemTime(Date.now() + 60 * 60_000);
      expect((await guest(ip)).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a per-account POST rule (friend requests, 30 a minute) does not touch the GET beside it", async () => {
    const ip = "192.0.2.88";
    const g = await guest(ip);
    const posts: number[] = [];
    for (let i = 0; i < 31; i++) {
      posts.push((await call("/api/friends/requests", g.token, ip, { method: "POST", body: JSON.stringify({ code: "NOPE" }) })).status);
    }
    expect(posts.slice(0, 30)).not.toContain(429);
    expect(posts[30]).toBe(429);
    for (let i = 0; i < 40; i++) expect((await call("/api/friends", g.token, ip)).status).not.toBe(429);
  });

  it("a flood of chat from many accounts on one address meets the address limit", async () => {
    const ip = "192.0.2.99";
    const tokens = [];
    for (let i = 0; i < 25; i++) tokens.push((await guest(ip)).token);
    let refused = 0;
    for (let round = 0; round < 13; round++) {
      for (const t of tokens) {
        const res = await call("/api/chat", t, ip, { method: "POST", body: JSON.stringify({ text: `x${round}` }) });
        if (res.status === 429) refused++;
      }
    }
    // 25 x 13 = 325 posts against 300 a minute: the last 25 are refused at the address.
    expect(refused).toBe(25);
  });
});

describe("limits: the files beside the API", () => {
  it("have a machine limit of their own that a flood meets and the API does not share", async () => {
    const ip = "192.0.2.111";
    const max = index.STATIC_PER_ADDRESS_PER_MINUTE;
    for (let i = 0; i < max; i++) {
      const res = await app.request("/sprites/none.png", { headers: { "x-forwarded-for": ip } });
      if (res.status === 429) throw new Error(`refused at ${i}, under ${max}`);
    }
    expect((await app.request("/sprites/none.png", { headers: { "x-forwarded-for": ip } })).status).toBe(429);
    // The API's own bucket is untouched.
    expect((await app.request("/api/health", { headers: { "x-forwarded-for": ip } })).status).toBe(200);
  });
});

describe("limits: normal play is not refused", () => {
  it("20 players behind ONE address playing a minute as the client does meet no 429", async () => {
    const ip = "198.51.100.200";
    const players = [];
    for (let i = 0; i < 20; i++) {
      const g = await guest(ip, `household-device-${String(i).padStart(4, "0")}`);
      expect(g.status).toBe(200);
      players.push(g.token);
    }
    // Per player and minute, from the measured client (index.ts "RATE LIMITS"):
    // the village poll (account + chat, 15 each), a few chat posts, the
    // notifications, a guild look, a summon, a shop buy attempt, friends.
    const minute: Array<[string, RequestInit?]> = [
      ...Array.from({ length: 15 }, () => ["/api/account"] as [string]),
      ...Array.from({ length: 15 }, () => ["/api/chat?since=0&rev=0"] as [string]),
      ...Array.from({ length: 3 }, () => ["/api/notifications"] as [string]),
      ["/api/guilds/mine"],
      ["/api/friends"],
      ["/api/summon", { method: "POST", body: JSON.stringify({ free: true }) }],
      ["/api/shop/daily"],
      ["/api/shop/goods"],
      ["/api/pvp/ranked/queue", { method: "POST", body: "{}" }],
      ["/api/pvp/ranked/leave", { method: "POST", body: "{}" }],
    ];
    const statuses = new Map<number, number>();
    for (const [path, init] of minute) {
      for (const t of players) {
        const s = (await call(path, t, ip, init)).status;
        statuses.set(s, (statuses.get(s) ?? 0) + 1);
      }
    }
    expect(statuses.get(429) ?? 0).toBe(0);
  });
});
