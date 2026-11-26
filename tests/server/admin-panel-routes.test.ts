/**
 * The admin panel's routes (src/server/adminInspect.ts through admin.ts) and
 * the activity log they read (src/game/activity.ts), through the REAL app
 * (index.ts + world.ts): the middleware that records what a player does, the
 * manual battle's settlement reaching it, the admin actions recorded on the
 * account they were aimed at, the secret on every new route, the request
 * limit, and the account deletion forgetting it all.
 *
 * Values are this file's own so they could only have come from the request
 * that made them: the name chosen, the message written, the dungeon fought.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createAccount, referenceTeam } from "../../src/game/config";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

const SECRET = "panel-test-secret-0123456789abcdef0123";
let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let world: typeof import("../../src/server/world");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "admin-panel-"));
  process.env.DATA_DIR = dataDir;
  process.env.TRUSTED_PROXY = "1";
  process.env.ADMIN_SECRETS = `nightowl:${SECRET}`;
  delete process.env.DEV_TOOLS;
  delete process.env.REQUIRE_SESSION;
  vi.resetModules();
  app = (await import("../../src/server/index")).app;
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  delete process.env.TRUSTED_PROXY;
  delete process.env.ADMIN_SECRETS;
  rmSync(dataDir, { recursive: true, force: true });
});

const json = { "content-type": "application/json" };
const IP = "198.51.100.77";

async function guest(): Promise<{ token: string; accountId: string }> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { ...json, "x-forwarded-for": IP } });
  expect(res.status).toBe(200);
  return (await res.json()) as { token: string; accountId: string };
}
const call = (path: string, token: string, init: RequestInit = {}) =>
  app.request(path, { ...init, headers: { ...json, "x-session": token, "x-forwarded-for": IP, ...(init.headers as Record<string, string>) } });
const admin = (path: string, init: RequestInit = {}, ip = "198.18.0.9") =>
  app.request(`/api/admin${path}`, { ...init, headers: { ...json, "x-admin-secret": SECRET, "x-forwarded-for": ip, ...(init.headers as Record<string, string>) } });

/** A guest made a player that can fight: heroes, past the tutorial and the social gate. */
async function fighter() {
  const g = await guest();
  const was = world.accountsRepo.get(g.accountId)!;
  const a = createAccount(g.accountId, Date.now(), world.config, referenceTeam(), g.accountId);
  world.accountsRepo.save({ ...a, publicCode: was.publicCode!, kind: was.kind!, tutorialDone: true, runCounter: 3 });
  return g;
}

type Row = { at: number; kind: string; what: string; ok: boolean; detail: Record<string, unknown> };

const NEW_ROUTES = ["/whoami", "/search?q=x", "/recent", "/player/x", "/player/x/chat", "/player/x/activity", "/player/x/signals"];

describe("the admin panel's routes", () => {
  it("answer 401 without the secret and with a wrong one, and say nothing", async () => {
    for (const path of NEW_ROUTES) {
      const none = await app.request(`/api/admin${path}`, { headers: { "x-forwarded-for": "198.18.1.1" } });
      expect(none.status, path).toBe(401);
      const wrong = await app.request(`/api/admin${path}`, { headers: { "x-admin-secret": `${SECRET}x`, "x-forwarded-for": "198.18.1.2" } });
      expect(wrong.status, path).toBe(401);
      expect(await wrong.json()).toEqual({ error: "forbidden" });
    }
  });

  it("whoami names the credential the audit records actions under", async () => {
    expect(await (await admin("/whoami")).json()).toEqual({ actor: "nightowl" });
  });

  it("records what a player does, and the panel reads it back: a name, a fought battle, a chat line", async () => {
    const g = await fighter();
    expect((await call("/api/account/name", g.token, { method: "POST", body: JSON.stringify({ name: "Quillfeather" }) })).status).toBe(200);

    const team = world.accountsRepo.get(g.accountId)!.activeTeam;
    const started = await call("/api/battles", g.token, { method: "POST", body: JSON.stringify({ dungeonId: "nelychbo-1", team }) });
    expect(started.status).toBe(200);
    const { battleId } = (await started.json()) as { battleId: string };
    expect((await call(`/api/battles/${battleId}/forfeit`, g.token, { method: "POST" })).status).toBe(200);
    // a second quit on a settled fight is refused, and records no second battle
    await call(`/api/battles/${battleId}/forfeit`, g.token, { method: "POST" });

    expect((await call("/api/chat", g.token, { method: "POST", body: JSON.stringify({ text: "marmalade at dawn" }) })).status).toBe(200);

    const { rows } = (await (await admin(`/player/${encodeURIComponent(g.accountId)}/activity`)).json()) as { rows: Row[] };
    const named = rows.find((r) => r.kind === "name" && r.what === "Name set");
    expect(named?.detail.name).toBe("Quillfeather");
    expect(named?.ok).toBe(true);
    const battles = rows.filter((r) => r.kind === "battle");
    expect(battles).toHaveLength(1);
    expect(battles[0]!.what).toBe("Manual battle (quit)");
    expect(battles[0]!.detail).toMatchObject({ dungeonId: "nelychbo-1", outcome: "lose" });

    const chat = (await (await admin(`/player/${encodeURIComponent(g.accountId)}/chat`)).json()) as { messages: Array<{ text: string; channel: string }> };
    expect(chat.messages.map((m) => m.text)).toEqual(["marmalade at dawn"]);

    const profile = (await (await admin(`/player/${encodeURIComponent(g.accountId)}`)).json()) as Record<string, unknown> & { heroes: unknown[]; currencies: { energyCap: number } };
    expect(profile.name).toBe("Quillfeather");
    expect(profile.heroes.length).toBe(referenceTeam().length);
    expect(profile.currencies.energyCap).toBeGreaterThan(0);

    const signals = (await (await admin(`/player/${encodeURIComponent(g.accountId)}/signals`)).json()) as { signals: Array<{ id: string; data?: { last24h?: number } }> };
    expect(signals.signals.map((s) => s.id)).toEqual(["battle-rate", "action-rhythm", "minigame", "shared"]);
    expect(signals.signals[0]!.data?.last24h).toBe(1);
  });

  it("each accepted battle action's time is kept for the rhythm signal, a refused one's is not", async () => {
    const g = await fighter();
    const team = world.accountsRepo.get(g.accountId)!.activeTeam;
    const started = await call("/api/battles", g.token, { method: "POST", body: JSON.stringify({ dungeonId: "nelychbo-1", team }) });
    const { battleId } = (await started.json()) as { battleId: string };
    type S = { status: string; actorId: string; availableSkills: Array<{ id: string; targetType: string }>; allies: Array<{ id: string; alive: boolean }>; enemies: Array<{ id: string; alive: boolean }> };
    let accepted = 0;
    for (let i = 0; i < 4; i++) {
      const s = (await (await call(`/api/battles/${battleId}`, g.token)).json()) as S;
      if (s.status !== "awaiting") break;
      const skill = s.availableSkills.at(-1)!;
      const targetId = skill.targetType === "self" ? s.actorId : (skill.targetType.startsWith("ally") ? s.allies : s.enemies).find((u) => u.alive)!.id;
      const r = await call(`/api/battles/${battleId}/actions`, g.token, { method: "POST", body: JSON.stringify({ skillId: skill.id, targetId }) });
      if (r.status === 200) accepted++;
    }
    expect(accepted).toBeGreaterThan(0);
    const refused = await call(`/api/battles/${battleId}/actions`, g.token, { method: "POST", body: JSON.stringify({ skillId: "no-such-skill", targetId: "nobody" }) });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(world.activity.actionTimes(g.accountId)).toHaveLength(accepted);
  });

  it("a refused purchase is recorded as refused", async () => {
    const g = await fighter();
    const res = await call("/api/shop/daily/buy", g.token, { method: "POST", body: JSON.stringify({ offerId: "no-such-offer-77", requestId: "r-1" }) });
    expect(res.status).toBeGreaterThanOrEqual(400);
    const { rows } = (await (await admin(`/player/${encodeURIComponent(g.accountId)}/activity`)).json()) as { rows: Row[] };
    const buy = rows.find((r) => r.what === "Daily Shop buy");
    expect(buy).toMatchObject({ kind: "purchase", ok: false, detail: { offerId: "no-such-offer-77", status: res.status } });
    expect(buy?.detail).not.toHaveProperty("requestId"); // not on the whitelist
  });

  it("search finds an account by part of its name, its code, its id; recent lists it", async () => {
    const g = await fighter();
    await call("/api/account/name", g.token, { method: "POST", body: JSON.stringify({ name: "Zephyrwick" }) });
    const code = world.accountsRepo.get(g.accountId)!.publicCode!;
    for (const q of ["phyrw", code, g.accountId]) {
      const { rows } = (await (await admin(`/search?q=${encodeURIComponent(q)}`)).json()) as { rows: Array<{ accountId: string }> };
      expect(rows[0]?.accountId, q).toBe(g.accountId);
    }
    expect((await admin("/search?q=")).status).toBe(400);
    const recent = (await (await admin("/recent?limit=200")).json()) as { rows: Array<{ accountId: string; lastSeen: number }> };
    expect(recent.rows.map((r) => r.accountId)).toContain(g.accountId);
  });

  it("an admin action lands on the account's activity, with the credential's name", async () => {
    const g = await fighter();
    expect((await admin("/chatban", { method: "POST", body: JSON.stringify({ accountId: g.accountId, muted: true }) })).status).toBe(200);
    const { rows } = (await (await admin(`/player/${encodeURIComponent(g.accountId)}/activity`)).json()) as { rows: Row[] };
    expect(rows.find((r) => r.kind === "moderation")).toMatchObject({ what: "Chat mute changed", detail: { by: "nightowl", muted: true } });
    const profile = (await (await admin(`/player/${encodeURIComponent(g.accountId)}`)).json()) as { chatMuted: boolean };
    expect(profile.chatMuted).toBe(true);
  });

  it("an unknown account is a 404, not an empty profile", async () => {
    expect((await admin("/player/nobody-here")).status).toBe(404);
    expect((await admin("/player/nobody-here/signals")).status).toBe(404);
  });

  it("limits requests WITH the right secret per address", async () => {
    const ip = "198.18.5.5";
    const codes: number[] = [];
    for (let i = 0; i < 305; i++) codes.push((await admin("/whoami", {}, ip)).status);
    expect(codes.slice(0, 300).every((s) => s === 200)).toBe(true);
    expect(codes.at(-1)).toBe(429);
    // another address is not affected
    expect((await admin("/whoami", {}, "198.18.5.6")).status).toBe(200);
  });

  it("the activity is in the snapshot, and deleting the account forgets it", async () => {
    expect(world.SNAPSHOT_STORES.activity).toBe(world.activity);
    const g = await fighter();
    await call("/api/account/name", g.token, { method: "POST", body: JSON.stringify({ name: "Gonebytea" }) });
    expect(world.activity.list(g.accountId).length).toBeGreaterThan(0);
    const del = await admin("/delete-account", { method: "POST", body: JSON.stringify({ accountId: g.accountId, reason: "test" }) });
    expect(del.status).toBe(200);
    expect(((await del.json()) as { activityCleared: number }).activityCleared).toBeGreaterThan(0);
    expect(world.activity.list(g.accountId)).toEqual([]);
    expect(JSON.stringify(world.activity.serialize())).not.toContain("Gonebytea");
  });
});
