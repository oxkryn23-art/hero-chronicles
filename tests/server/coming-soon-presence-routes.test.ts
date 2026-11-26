/**
 * Through the REAL app (index.ts + world.ts): a direct API call cannot get a
 * player into Fenrirs, however far they have got; the friend list's online
 * state and the landing's live count are the session store's; finishing
 * Nelychbo rings the bell.
 *
 * The switch is flipped off and on again inside the test (the server reads
 * the config on every request), so each refusal has a control: the same
 * account, the same request, accepted with the region open.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

let dataDir: string;
/** The switch as shipped, put back after each test that opens it. */
let SHIPPED_SOON: readonly string[] = [];
let app: (typeof import("../../src/server/index"))["app"];
let world: typeof import("../../src/server/world");
let cfg: typeof import("../../src/game/config");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "coming-soon-"));
  process.env.DATA_DIR = dataDir;
  process.env.TRUSTED_PROXY = "1";
  delete process.env.DEV_TOOLS;
  delete process.env.REQUIRE_SESSION;
  vi.resetModules();
  app = (await import("../../src/server/index")).app;
  world = await import("../../src/server/world");
  cfg = await import("../../src/game/config");
  SHIPPED_SOON = [...world.config.progression.comingSoonRegions];
});

afterEach(() => {
  (world.config.progression as { comingSoonRegions: readonly string[] }).comingSoonRegions = SHIPPED_SOON;
});

afterAll(() => {
  delete process.env.DATA_DIR;
  delete process.env.TRUSTED_PROXY;
  rmSync(dataDir, { recursive: true, force: true });
});

const json = { "content-type": "application/json" };
let ipN = 1;

async function guest(): Promise<{ token: string; accountId: string }> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { ...json, "x-forwarded-for": `10.9.0.${ipN++}` } });
  expect(res.status).toBe(200);
  return (await res.json()) as { token: string; accountId: string };
}

const call = (token: string, path: string, body?: unknown) =>
  app.request(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...json, "x-session": token, "x-forwarded-for": "10.9.1.1" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** A guest made into a player who has finished everything, Fenrirs' rows included (an old save). */
async function veteran() {
  const g = await guest();
  const a = world.accountsRepo.get(g.accountId)!;
  const ref = cfg.createAccount("tmp", Date.now(), world.config, cfg.referenceTeam(20));
  a.heroes = ref.heroes;
  a.activeTeam = a.heroes.slice(0, 4).map((h) => h.instanceId);
  a.playerLevel = 30;
  a.energy = 500;
  a.gold = 1_000_000;
  a.tutorialDone = true;
  a.autoplayUnlocked = true;
  a.completedChapters = ["nelychbo"];
  a.stageClears = { nightfallen: { normal: 8, hard: 8 }, hellvorge: { normal: 8, hard: 8 } };
  a.dungeonWins = { ...a.dungeonWins, "nelychbo-1": 50, "nelychbo-boss": 50, "hellvorge-1": 50 };
  world.accountsRepo.save(a);
  return g;
}

const setOpen = (open: boolean) =>
  ((world.config.progression as { comingSoonRegions: readonly string[] }).comingSoonRegions = open ? [] : SHIPPED_SOON);

describe("no API call opens Fenrirs", () => {
  it("unlock-region, a manual battle, an auto run (old id too) and quickplay are refused; open, they pass", async () => {
    const g = await veteran();
    const attempts = [
      ["/api/account/unlock-region", { regionId: "hellvorge" }, "REGION_LOCKED"],
      ["/api/battles", { dungeonId: "hellvorge-1", location: 1 }, "DUNGEON_LOCKED"],
      ["/api/battles", { dungeonId: "hellvorge-1", location: 8, difficulty: "hard" }, "DUNGEON_LOCKED"],
      ["/api/runs", { dungeonId: "hellvorge-1" }, "DUNGEON_LOCKED"],
      ["/api/runs", { dungeonId: "cave-2" }, "DUNGEON_LOCKED"], // the id Fenrirs' dungeon had before the rename
      ["/api/quickplay", { dungeonId: "hellvorge-1" }, "REGION_COMING_SOON"],
      // Windhaven and Verdanthia: a player who finished Nelychbo used to get in here
      ["/api/battles", { dungeonId: "windhaven-1", location: 1 }, "DUNGEON_LOCKED"],
      ["/api/battles", { dungeonId: "verdanthia-1", location: 1 }, "DUNGEON_LOCKED"],
    ] as const;
    for (const [path, body, want] of attempts) {
      const res = await call(g.token, path, body);
      expect(res.status, `${path} ${JSON.stringify(body)}`).toBe(400);
      expect(((await res.json()) as { code: string }).code).toBe(want);
    }
    // Control: the same calls with the switch off are accepted - the refusal was the lock.
    setOpen(true);
    for (const [path, body] of attempts) {
      const res = await call(g.token, path, body);
      expect(res.status, `control ${path} ${JSON.stringify(body)}: ${await res.clone().text()}`).toBe(200);
      if (path === "/api/battles") {
        const { battleId } = (await res.json()) as { battleId: string };
        await call(g.token, `/api/battles/${battleId}/forfeit`, {});
      }
    }
  });

  it("a veteran's account view never lists Fenrirs as unlocked", async () => {
    const g = await veteran();
    await call(g.token, "/api/account/unlock-region", { regionId: "hellvorge" });
    const acc = (await (await call(g.token, "/api/account")).json()) as { unlockedRegions: string[] };
    expect(acc.unlockedRegions).not.toContain("hellvorge");
  });
});

describe("finishing Nelychbo", () => {
  it("rings the bell: the next chapter is coming soon", async () => {
    const g = await veteran();
    const a = world.accountsRepo.get(g.accountId)!;
    a.completedChapters = [];
    world.accountsRepo.save(a);
    world.game.settleManualBattle({
      accountId: g.accountId, dungeonId: "nelychbo-boss", outcome: "win",
      teamHeroInstanceIds: a.activeTeam, lootSeed: "s", energySpent: 0, battleId: "boss-1",
    });
    const res = (await (await call(g.token, "/api/notifications")).json()) as { items: { text: string }[] };
    expect(res.items.map((n) => n.text)).toContain("Nelychbo is cleared. The next chapter is coming soon.");
  });
});

describe("presence and live players are the session store's", () => {
  it("a friend is online after a request and shows the real age once they stop", async () => {
    const me = await guest();
    const friend = await guest();
    const a = world.accountsRepo.get(me.accountId)!;
    const b = world.accountsRepo.get(friend.accountId)!;
    a.friends = [b.id];
    b.friends = [a.id];
    world.accountsRepo.save(a);
    world.accountsRepo.save(b);
    await call(friend.token, "/api/account");
    type F = { friends: { id: string; presence?: { online: boolean; lastSeenAgoMs: number | null } }[] };
    let view = (await (await call(me.token, "/api/friends")).json()) as F;
    expect(view.friends[0]!.presence).toEqual({ online: true, lastSeenAgoMs: 0 });

    // The friend stops: their session's last use moved 7 min 13 s back, the
    // way a restart restores it (serialize -> hydrate keeps each row's age).
    const rows = world.sessions.serialize() as [string, string, number][];
    world.sessions.hydrate(rows.map(([k, id, seen]) => [k, id, id === friend.accountId ? seen - (7 * 60_000 + 13_000) : seen]));
    view = (await (await call(me.token, "/api/friends")).json()) as F;
    expect(view.friends[0]!.presence).toEqual({ online: false, lastSeenAgoMs: 7 * 60_000 });
  });

  it("the landing's live count is people: a second session of the same player adds nobody", async () => {
    const before = ((await (await app.request("/api/stats")).json()) as { live: number }).live;
    const p = await guest();
    const after1 = ((await (await app.request("/api/stats")).json()) as { live: number }).live;
    expect(after1).toBe(before + 1);
    world.sessions.create(p.accountId); // the same player, another browser
    const after2 = ((await (await app.request("/api/stats")).json()) as { live: number }).live;
    expect(after2).toBe(after1);
  });
});
