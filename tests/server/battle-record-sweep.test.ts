/**
 * The memory a finished battle leaves behind, and the one rule that makes
 * dropping it safe.
 *
 * A battle is held in three in-memory maps and none of them was ever cleaned
 * up: `ManualBattles.meta`, `BattleSessions.sessions` and the idempotency
 * store's `*-start` / `manual-settle` records. Measured at 6,832 B per battle
 * once shared objects are counted once — `sessions.input` and the `*-start`
 * record are the SAME object, as are `meta.settlement` and the `manual-settle`
 * record — so a server that answered 300 battles held ~2 MB it could never use
 * again, growing without bound.
 *
 * These are the three things that had to be true before any of it could be
 * dropped, each written as the experiment that established it rather than as
 * an argument:
 *
 *   1. dropping a SETTLED battle's records pays nobody twice and breaks no route
 *   2. the idempotency key, not the `settled` flag, is what actually refuses a
 *      second settlement
 *   3. dropping an UNSETTLED battle's records LOSES the reward — which is why
 *      the sweep touches nothing until `settled` is true
 *
 * (3) is the negative that gives the rule its teeth.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { SETTLED_BATTLE_TTL_MS } from "../../src/server/manual";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
// The server import in beforeAll took 9.9 s to transform on a loaded run;
// the same line the other server-importing tests carry.
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let manual: (typeof import("../../src/server/index"))["manual"];
let idem: { get(k: string): unknown };

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "hc-sweep-"));
  process.env.DATA_DIR = dataDir;
  process.env.DEV_TOOLS = "1"; // instakill, to finish a fight cheaply
  const mod = await import("../../src/server/index");
  app = mod.app;
  manual = mod.manual;
  idem = (await import("../../src/server/world")).idempotency;
});
afterAll(() => {
  manual?.stopSweeping();
  rmSync(dataDir, { recursive: true, force: true });
});

const auth = (t: string) => ({ "x-session": t, "content-type": "application/json" });

/**
 * A guest who has walked the tutorial far enough to fight.
 *
 * A fresh account owns NOTHING: no heroes, and since 2026-09-27 no scrolls
 * either — the tutorial's Shop step is what hands the scrolls over
 * (`grant.scrolls`). So signing up is no longer enough to fight. This walks the
 * REAL tutorial route step by step until the step that grants them, then opens
 * them through the REAL x10, which keeps these tests on the same path a person
 * takes. Reading the steps from the config rather than naming them means
 * reordering the script moves this with it.
 */
async function guest(): Promise<string> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  const token = ((await res.json()) as { token: string }).token;
  for (const step of DEFAULT_CONFIG.tutorial.steps) {
    const adv = await app.request("/api/tutorial/advance", {
      method: "POST", headers: auth(token), body: JSON.stringify({ stepId: step.id }),
    });
    if (!adv.ok) throw new Error(`tutorial step ${step.id} failed: ${await adv.text()}`);
    if (step.grant?.scrolls) break;
  }
  const opened = await app.request("/api/summon/x10", { method: "POST", headers: auth(token), body: "{}" });
  if (!opened.ok) throw new Error(`tutorial x10 failed: ${await opened.text()}`);
  return token;
}
async function accountId(t: string): Promise<string> {
  const res = await app.request("/api/account", { headers: auth(t) });
  return ((await res.json()) as { id: string }).id;
}
async function gold(t: string): Promise<number> {
  const res = await app.request("/api/account", { headers: auth(t) });
  return ((await res.json()) as { gold: number }).gold;
}
async function startBattle(t: string): Promise<string> {
  const res = await app.request("/api/battles", {
    method: "POST",
    headers: auth(t),
    body: JSON.stringify({ dungeonId: "nelychbo-1" }),
  });
  const body = (await res.json()) as { battleId?: string };
  if (!body.battleId) throw new Error(`could not start a battle: ${JSON.stringify(body)}`);
  return body.battleId;
}
async function finish(t: string, id: string): Promise<Record<string, unknown>> {
  let last: Record<string, unknown> = {};
  for (let k = 0; k < 12; k++) {
    const res = await app.request(`/api/battles/${id}/instakill`, { method: "POST", headers: auth(t) });
    if (res.status >= 400) break;
    last = (await res.json()) as Record<string, unknown>;
    if (last.status === "finished") break;
  }
  return last;
}

describe("a settled battle's records are dropped once the window passes", () => {
  it("keeps them inside the window and drops all three after it", async () => {
    const t = await guest();
    const acct = await accountId(t);
    const id = await startBattle(t);
    expect((await finish(t, id)).status).toBe("finished");

    const held = manual.count();
    // Inside the window nothing goes, however often the sweep runs.
    expect(manual.sweep(Date.now(), SETTLED_BATTLE_TTL_MS)).toBe(0);
    expect(manual.count()).toBe(held);
    const stillThere = await app.request(`/api/battles/${id}`, { headers: auth(t) });
    expect(stillThere.status).toBe(200);

    // Past it the battle goes, and every one of its records goes with it —
    // dropping only some would free nothing, since two of them are shared.
    const dropped = manual.sweep(Date.now() + SETTLED_BATTLE_TTL_MS + 1, SETTLED_BATTLE_TTL_MS);
    expect(dropped).toBeGreaterThanOrEqual(1);
    expect(manual.count()).toBe(held - dropped);
    expect(idem.get(`${acct}:manual-start:${id}`), "start record survived the sweep").toBeUndefined();
    expect(idem.get(`${acct}:manual-settle:${id}`), "settle record survived the sweep").toBeUndefined();
  }, 60_000);

  it("pays nobody twice once the records are gone, and every route stays sane", async () => {
    const t = await guest();
    const id = await startBattle(t);
    const finished = await finish(t, id);
    expect((finished as { rewards?: unknown }).rewards, "rewards arrive on the finishing response").toBeDefined();
    const after = await gold(t);

    manual.sweep(Date.now() + SETTLED_BATTLE_TTL_MS + 1, SETTLED_BATTLE_TTL_MS);

    const routes: Array<[string, RequestInit]> = [
      [`/api/battles/${id}`, { headers: auth(t) }],
      [`/api/battles/${id}/auto-step`, { method: "POST", headers: auth(t) }],
      [
        `/api/battles/${id}/actions`,
        { method: "POST", headers: auth(t), body: JSON.stringify({ skillId: "basic", targetId: "e0" }) },
      ],
      [`/api/battles/${id}/instakill`, { method: "POST", headers: auth(t) }],
    ];
    for (const [path, init] of routes) {
      const res = await app.request(path, init);
      expect(res.status, path).toBeGreaterThanOrEqual(400);
    }
    expect(await gold(t), "gold moved after the records were dropped").toBe(after);
  }, 60_000);
});

describe("what actually refuses a second settlement", () => {
  it("is the idempotency key, not the settled flag", async () => {
    // The whole sweep rests on this. If `settled` were the only guard, dropping
    // the record that holds it would re-arm the reward. Defeat the flag on
    // purpose and call the settlement again with the same battleId.
    const t = await guest();
    const id = await startBattle(t);
    await finish(t, id);
    const before = await gold(t);

    const priv = manual as unknown as { meta: Map<string, Record<string, unknown>> };
    const m = priv.meta.get(id);
    if (!m) throw new Error("meta went missing before the flag could be defeated");
    m.settled = false;

    const { game } = await import("../../src/server/world");
    game.settleManualBattle({
      accountId: m.accountId as string,
      dungeonId: m.dungeonId as string,
      outcome: "win",
      teamHeroInstanceIds: m.team as string[],
      lootSeed: m.lootSeed as string,
      energySpent: m.energySpent as number,
      battleId: id,
      ...(m.dungeon ? { dungeon: m.dungeon } : {}),
    } as never);

    expect(await gold(t), "a second settlement paid out again").toBe(before);
  }, 60_000);
});

describe("why the sweep never touches an unsettled battle", () => {
  it("a battle swept mid-fight would lose its reward, so sweep() must not take it", async () => {
    // THE NEGATIVE, driven through sweep() itself rather than by deleting the
    // record here — so that removing the `settled` check in sweep() makes THIS
    // test fail, not merely the counting one below. Verified by doing it: with
    // the check deleted the sweep takes the live battle, `finish` then 404s and
    // no gold arrives.
    const t = await guest();
    const id = await startBattle(t);
    const before = await gold(t);

    // A clock far past any window. The battle is unsettled, so it must survive.
    manual.sweep(Date.now() + 365 * 24 * 60 * 60 * 1000, SETTLED_BATTLE_TTL_MS);

    expect((await finish(t, id)).status, "the sweep took a live battle").toBe("finished");
    expect(await gold(t), "the reward never arrived — the battle was swept mid-fight").toBeGreaterThan(before);
  }, 60_000);

  it("and deleting the record by hand shows what that costs", async () => {
    // Why the rule exists at all: maybeSettle reads meta and returns early when
    // there is none, so a battle whose record went early is played to the end
    // and paid nothing. Energy is not lost with it — the `openBattles` claim on
    // the account outlives the process and is refunded at the next boot.
    const t = await guest();
    const id = await startBattle(t);
    const before = await gold(t);

    const priv = manual as unknown as { meta: Map<string, unknown> };
    priv.meta.delete(id);

    await finish(t, id);
    expect(await gold(t), "the reward survived — this test has stopped proving anything").toBe(before);
  }, 60_000);

  it("sweep() leaves an unsettled battle alone however old it is", async () => {
    const FAR = () => Date.now() + 365 * 24 * 60 * 60 * 1000;
    // Clear whatever earlier tests left settled, so the count below is about
    // this battle and nothing else.
    manual.sweep(FAR(), SETTLED_BATTLE_TTL_MS);
    const t = await guest();
    const id = await startBattle(t);
    const held = manual.count();
    // A year past any window: untouched, because it never settled.
    expect(manual.sweep(FAR(), SETTLED_BATTLE_TTL_MS)).toBe(0);
    expect(manual.count()).toBe(held);
    const res = await app.request(`/api/battles/${id}`, { headers: auth(t) });
    expect(res.status, "the battle became unplayable").toBe(200);
  }, 60_000);
});
