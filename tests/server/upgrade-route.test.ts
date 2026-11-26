/**
 * The Upgrade building's routes: what the client is told, and what it is NOT
 * trusted with.
 *
 * A request names a piece (and its own request id). Everything else - the
 * chance, the cost, the outcome, the level, the rarity, the numbers - is the
 * server's, so a body that claims a success, a level or a rarity must change
 * nothing. These tests send exactly such bodies against a server whose
 * chances are pinned to 0 or 100, where the forged claim and the server's
 * answer cannot both be true.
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
let world: typeof import("../../src/server/world");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "upgraderoute-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

/** A guest at `level` with Gold, both materials and one common weapon. */
async function player(level: number): Promise<{ token: string; accountId: string; gearId: string }> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  const { token, accountId } = (await res.json()) as { token: string; accountId: string };
  const a = world.accountsRepo.get(accountId)!;
  a.playerLevel = level;
  a.gold = 1_000_000;
  const { iron, rekin } = world.config.gear.upgrade.materials;
  a.inventory.items[iron] = 100;
  a.inventory.items[rekin] = 100;
  const gearId = `g-${a.gearCounter}`;
  a.gear.push({
    id: gearId, slot: "weapon", rarity: "common", class: "hunter", requiredLevel: 1, itemId: "weapon-hunter-1",
    substats: [{ stat: "atk", percent: false, value: 40 }], baseDamage: 37, price: 400,
  });
  a.gearCounter += 1;
  world.accountsRepo.save(a);
  return { token, accountId, gearId };
}

const post = (token: string, path: string, body: unknown) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-session": token },
    body: JSON.stringify(body),
  });

/** Pin every enhance step and rarity row of the RUNNING server to `pct` for `fn`. */
async function withChance<T>(pct: number, fn: () => Promise<T>): Promise<T> {
  const up = world.config.gear.upgrade;
  const steps = up.enhance.steps.map((s) => ({ ...s }));
  const rarity = JSON.parse(JSON.stringify(up.rarity)) as typeof up.rarity;
  for (const s of up.enhance.steps) s.chancePct = pct;
  for (const row of Object.values(up.rarity)) row!.chancePct = pct;
  try {
    return await fn();
  } finally {
    up.enhance.steps.forEach((s, i) => Object.assign(s, steps[i]));
    for (const [k, row] of Object.entries(rarity)) Object.assign(up.rarity[k as keyof typeof up.rarity]!, row);
  }
}

describe("the account view", () => {
  it("names the building's level, and draws every piece at its enhancement level", async () => {
    const { token, accountId, gearId } = await player(10);
    const a = world.accountsRepo.get(accountId)!;
    a.gear.find((g) => g.id === gearId)!.level = 3;
    world.accountsRepo.save(a);
    const view = (await (await app.request("/api/account", { headers: { "x-session": token } })).json()) as {
      upgradeUnlockLevel: number; gear: { id: string; level: number; baseDamage: number; substats: { value: number }[] }[];
    };
    expect(view.upgradeUnlockLevel).toBe(10);
    const g = view.gear.find((x) => x.id === gearId)!;
    // stored 37 and 40; +3 on a weapon adds 30%, rounded up: the server's sums
    expect(g).toMatchObject({ level: 3, baseDamage: 49, substats: [{ value: 52 }] });
    // and the stored piece is still what it rolled
    expect(world.accountsRepo.get(accountId)!.gear.find((x) => x.id === gearId)!.baseDamage).toBe(37);
  });
});

describe("the gate", () => {
  it("refuses a level-9 account on both routes", async () => {
    const { token, gearId } = await player(9);
    for (const path of ["/api/upgrade/enhance", "/api/upgrade/rarity"]) {
      const res = await post(token, path, { gearId });
      expect(res.status, path).toBe(400);
      expect(await res.json(), path).toMatchObject({ code: "UPGRADE_LOCKED" });
    }
  });
});

describe("a forged body changes nothing", () => {
  it("enhance: a claimed level 5 and a claimed failure still give the server's +1", async () => {
    const { token, accountId, gearId } = await player(10);
    const body = await withChance(100, async () =>
      (await post(token, "/api/upgrade/enhance", { gearId, level: 5, success: false, after: { level: 5 }, chancePct: 0 })).json(),
    ) as { success: boolean; after: { level: number } };
    expect(body).toMatchObject({ success: true, after: { level: 1 } });
    expect(world.accountsRepo.get(accountId)!.gear.find((g) => g.id === gearId)!.level).toBe(1);
  });

  it("rarity: a claimed success and a claimed rarity do not save the piece from a failed roll", async () => {
    const { token, accountId, gearId } = await player(10);
    const res = await withChance(0, async () =>
      post(token, "/api/upgrade/rarity", { gearId, success: true, destroyed: false, rarity: "mythical", chancePct: 100 }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: false, destroyed: true, gear: null });
    expect(world.accountsRepo.get(accountId)!.gear.find((g) => g.id === gearId)).toBeUndefined();
  });

  it("a forged stat never reaches the piece: only the gear id is read", async () => {
    const { token, accountId, gearId } = await player(10);
    await withChance(100, async () =>
      post(token, "/api/upgrade/enhance", { gearId, gear: { id: gearId, baseDamage: 9999, substats: [{ stat: "atk", percent: false, value: 9999 }] } }),
    );
    const g = world.accountsRepo.get(accountId)!.gear.find((x) => x.id === gearId)!;
    expect(g.baseDamage).toBe(37);
    expect(g.substats[0]!.value).toBe(40);
  });

  it("the same upgradeId is one roll", async () => {
    const { token, accountId, gearId } = await player(10);
    const gold0 = world.accountsRepo.get(accountId)!.gold;
    const first = await withChance(100, async () => (await post(token, "/api/upgrade/enhance", { gearId, upgradeId: "u-1" })).json());
    const again = await withChance(100, async () => (await post(token, "/api/upgrade/enhance", { gearId, upgradeId: "u-1" })).json());
    expect(again).toEqual(first);
    const a = world.accountsRepo.get(accountId)!;
    expect(a.gear.find((g) => g.id === gearId)!.level).toBe(1);
    expect(gold0 - a.gold).toBe(world.config.gear.upgrade.enhance.steps[0]!.gold);
  });
});

describe("the quote", () => {
  it("is read-only and is the server's own cost and chance", async () => {
    const { token, accountId, gearId } = await player(10);
    const before = JSON.stringify(world.accountsRepo.get(accountId));
    const q = (await (await post(token, "/api/upgrade/quote", { gearId })).json()) as {
      enhance: { chancePct: number; cost: { gold: number } }; rarity: { chancePct: number; onFail: string };
    };
    expect(q.enhance.chancePct).toBe(world.config.gear.upgrade.enhance.steps[0]!.chancePct);
    expect(q.enhance.cost.gold).toBe(world.config.gear.upgrade.enhance.steps[0]!.gold);
    expect(q.rarity).toMatchObject({ chancePct: world.config.gear.upgrade.rarity.common!.chancePct, onFail: "destroyed" });
    expect(JSON.stringify(world.accountsRepo.get(accountId))).toBe(before);
  });
});
