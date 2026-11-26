/**
 * The operator's levers on the launch event (src/server/admin.ts, the
 * `/trial*` routes over src/game/trial.ts): read the ladder, start an event,
 * switch it off and on, move its end, take an account off the ladder. Every
 * POST is audited by the router's own middleware; this file holds the routes
 * to their input checks and to what they change.
 */
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { createAdminRouter } from "../../src/server/admin";
import { AdminService } from "../../src/game/admin";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { TrialService, TrialStore } from "../../src/game/trial";

vi.mock("../../src/server/world", () => {
  throw new Error("admin.ts must not import ./world");
});

const SECRET = "trial-admin-test-secret-0123456789";
const DAY = 86_400_000;

function setup(wired = true) {
  process.env.ADMIN_SECRET = SECRET;
  let now = Date.UTC(2026, 10, 1);
  const clock = { now: () => now };
  const accounts = new InMemoryAccountRepository();
  accounts.save(createAccount("p1", now, DEFAULT_CONFIG, [], "Player One"));
  const admin = new AdminService({ accounts, bans: new InMemoryBanStore(), clock, config: DEFAULT_CONFIG });
  const store = new TrialStore();
  const trial = new TrialService({ store, accounts, clock, config: DEFAULT_CONFIG, notify: null, linked: () => false, activity: () => {} });
  const app = new Hono();
  const router = createAdminRouter(admin, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, wired ? trial : undefined);
  app.route("/api/admin", router!);
  const post = (path: string, body: unknown) =>
    app.request(`/api/admin/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-admin-secret": SECRET },
      body: JSON.stringify(body),
    });
  const get = (path: string) => app.request(`/api/admin/${path}`, { headers: { "x-admin-secret": SECRET } });
  return { trial, store, post, get, tick: (ms: number) => (now += ms), now: () => now };
}

describe("the event's admin routes", () => {
  it("start an event, switch it off and on, move its end", async () => {
    const s = setup();
    expect(((await (await s.get("trial")).json()) as { event: unknown }).event).toBeNull();
    const started = await s.post("trial-start", { days: 3 });
    expect(started.status).toBe(200);
    expect(s.trial.phase()).toBe("running");
    expect(s.store.event!.endsAt - s.store.event!.startsAt).toBe(3 * DAY);

    expect((await s.post("trial-switch", { on: false })).status).toBe(200);
    expect(s.trial.phase()).toBe("paused");
    await s.post("trial-switch", { on: true });
    expect(s.trial.phase()).toBe("running");

    const end = new Date(s.now() + 10 * DAY).toISOString();
    expect((await s.post("trial-end", { endsAt: end })).status).toBe(200);
    expect(s.store.event!.endsAt).toBe(Date.parse(end));
  });

  it("take an account off the ladder and put it back, and refuse an unknown one", async () => {
    const s = setup();
    await s.post("trial-start", {});
    expect((await s.post("trial-exclude", { accountId: "p1", excluded: true, note: "farming" })).status).toBe(200);
    expect(s.store.excluded.get("p1")).toMatchObject({ note: "farming" });
    const view = (await (await s.get("trial")).json()) as { excluded: unknown[] };
    expect(view.excluded).toEqual([expect.objectContaining({ accountId: "p1", note: "farming" })]);
    await s.post("trial-exclude", { accountId: "p1", excluded: false });
    expect(s.store.excluded.has("p1")).toBe(false);
    expect((await s.post("trial-exclude", { accountId: "nobody", excluded: true, note: "x" })).status).toBe(404);
  });

  it("check the type of every field they take", async () => {
    const s = setup();
    expect((await s.post("trial-start", { days: "3" })).status).toBe(400);
    expect((await s.post("trial-start", { startsAt: "not a date" })).status).toBe(400);
    await s.post("trial-start", {});
    expect((await s.post("trial-switch", { on: "yes" })).status).toBe(400);
    expect((await s.post("trial-end", { endsAt: {} })).status).toBe(400);
    expect((await s.post("trial-end", { endsAt: 1 })).status).toBe(400); // before the start
    expect((await s.post("trial-exclude", { accountId: 5, excluded: true })).status).toBe(400);
    expect((await s.post("trial-exclude", { accountId: "p1", excluded: true, note: 5 })).status).toBe(400);
  });

  it("refuse to reopen an event that is over and paid", async () => {
    const s = setup();
    await s.post("trial-start", { days: 1 });
    s.tick(2 * DAY);
    s.trial.finalizeIfDue();
    expect((await s.post("trial-end", { endsAt: s.now() + DAY })).status).toBe(400);
  });

  it("answer 503 on a router built without the event", async () => {
    const s = setup(false);
    expect((await s.get("trial")).status).toBe(503);
    expect((await s.post("trial-switch", { on: true })).status).toBe(503);
  });
});
