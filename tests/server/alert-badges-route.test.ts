/**
 * The alert badges' sources, through the real account poll (GET /api/account
 * `badges`, src/game/badges.ts) and the Event's seen mark (POST
 * /api/trial/seen): each comes when the player has something to do and goes
 * when it is done - and never stands for something already dealt with (the
 * designer, 2026-11-09).
 *
 * The fixtures are built with the game's own services; only the poll and the
 * seen mark go over HTTP, as the player.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { listAllQuests } from "../../src/game/quest";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 60_000, testTimeout: 30_000 });

type World = typeof import("../../src/server/world");
let app: (typeof import("../../src/server/index"))["app"];
let world: World;
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "alert-badges-"));
  process.env.DATA_DIR = dataDir;
  delete process.env.DEV_TOOLS;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

interface Player { id: string; token: string; name: string }
let serial = 0;
function player(label: string): Player {
  const { token, account } = world.auth.createGuest();
  const a = world.accountsRepo.get(account.id)!;
  a.runCounter = 5; // the social gate (minRunsForSocial)
  a.gold = 1_000_000; // founding costs gold
  a.tutorialDone = true;
  a.name = `${label}${++serial}`;
  world.accountsRepo.save(a);
  return { id: a.id, token, name: a.name };
}

interface Badges { quests: number; friends: number; guild: number; event: string | null }
async function badges(p: Player): Promise<Badges> {
  const res = await app.request("/api/account", { headers: { "x-session": p.token } });
  expect(res.status).toBe(200);
  return ((await res.json()) as { badges: Badges }).badges;
}
async function seen(p: Player, key: unknown): Promise<number> {
  const res = await app.request("/api/trial/seen", {
    method: "POST",
    headers: { "x-session": p.token, "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
  return res.status;
}

describe("the quest badge", () => {
  it("comes with a finished quest and goes once it is claimed", async () => {
    const p = player("Q");
    expect((await badges(p)).quests).toBe(0);
    const q = DEFAULT_CONFIG.quests.daily[0]!;
    const a = world.accountsRepo.get(p.id)!;
    listAllQuests(a, world.clock.now(), DEFAULT_CONFIG); // today's quests, as a player who opened them has
    a.dailyQuests[q.id] = { progress: q.objective.target, claimed: false };
    world.accountsRepo.save(a);
    expect((await badges(p)).quests).toBe(1);
    const claim = await app.request(`/api/quests/${q.id}/claim`, {
      method: "POST", headers: { "x-session": p.token, "content-type": "application/json" }, body: "{}",
    });
    expect(claim.status).toBe(200);
    expect((await badges(p)).quests).toBe(0);
  });
});

describe("the friends badge", () => {
  it("comes with a request and goes when it is answered - or taken back", async () => {
    const me = player("F");
    const them = player("G");
    const other = player("H");
    world.friends.sendRequest({ accountId: them.id, toId: me.id });
    expect((await badges(me)).friends).toBe(1);
    world.friends.decline({ accountId: me.id, fromId: them.id });
    expect((await badges(me)).friends).toBe(0);
    world.friends.sendRequest({ accountId: other.id, toId: me.id });
    expect((await badges(me)).friends).toBe(1);
    world.friends.cancel({ accountId: other.id, toId: me.id });
    expect((await badges(me)).friends).toBe(0);
  });
});

describe("the guild badge", () => {
  function guildWithRanks() {
    const g = world.guilds;
    const leader = player("L"), deputy = player("D"), officer = player("O"), member = player("M");
    const guild = g.create({ accountId: leader.id, name: `Badges ${serial}`, tag: `B${serial}` });
    for (const p of [deputy, officer, member]) g.join({ accountId: p.id, guildId: guild.id });
    g.setRole({ accountId: leader.id, memberId: deputy.id, role: "deputy" });
    g.setRole({ accountId: leader.id, memberId: officer.id, role: "officer" });
    g.setJoinPolicy({ accountId: leader.id, policy: "request" });
    return { guild, leader, deputy, officer, member };
  }

  it("shows a join request to every rank that may answer it, and to nobody else", async () => {
    const fx = guildWithRanks();
    const asker = player("A");
    world.guilds.requestJoin({ accountId: asker.id, guildId: fx.guild.id });
    expect((await badges(fx.leader)).guild).toBe(1);
    expect((await badges(fx.deputy)).guild).toBe(1);
    expect((await badges(fx.officer)).guild).toBe(1);
    expect((await badges(fx.member)).guild).toBe(0);
    // the asker's own request is not something they have to do
    expect((await badges(asker)).guild).toBe(0);
  });

  it("goes for the leader when another officer answers the request", async () => {
    const fx = guildWithRanks();
    const asker = player("A");
    world.guilds.requestJoin({ accountId: asker.id, guildId: fx.guild.id });
    expect((await badges(fx.leader)).guild).toBe(1);
    world.guilds.declineJoinRequest({ accountId: fx.officer.id, memberId: asker.id });
    expect((await badges(fx.leader)).guild).toBe(0);
    expect((await badges(fx.officer)).guild).toBe(0);
  });

  it("goes when the asker takes the request back", async () => {
    const fx = guildWithRanks();
    const asker = player("A");
    world.guilds.requestJoin({ accountId: asker.id, guildId: fx.guild.id });
    world.guilds.cancelJoinRequest({ accountId: asker.id, guildId: fx.guild.id });
    expect((await badges(fx.leader)).guild).toBe(0);
  });

  it("shows an invitation to the guildless player and goes when the guild takes it back", async () => {
    const fx = guildWithRanks();
    const invited = player("I");
    expect((await badges(invited)).guild).toBe(0);
    world.guilds.invite({ accountId: fx.leader.id, name: invited.name });
    expect((await badges(invited)).guild).toBe(1);
    world.guilds.cancelInvite({ accountId: fx.leader.id, memberId: invited.id });
    expect((await badges(invited)).guild).toBe(0);
  });

  it("goes when the invited player declines - and the guild's sent invitation is nothing to do for its leader", async () => {
    const fx = guildWithRanks();
    const invited = player("I");
    world.guilds.invite({ accountId: fx.leader.id, name: invited.name });
    expect((await badges(fx.leader)).guild).toBe(0);
    world.guilds.declineInvite({ accountId: invited.id, guildId: fx.guild.id });
    expect((await badges(invited)).guild).toBe(0);
  });
});

describe("the event badge", () => {
  it("stands for the announced event, goes once seen, and comes back when the event starts", async () => {
    const p = player("E");
    const t = world.trial;
    const now = world.clock.now();
    const e = t.adminStart({ startsAt: now + 60 * 60 * 1000, days: 3 });
    const announced = (await badges(p)).event;
    expect(announced).toBe(`${e.id}:upcoming`);

    expect(await seen(p, announced)).toBe(200);
    expect((await badges(p)).event).toBeNull();
    // a second open changes nothing
    expect(await seen(p, announced)).toBe(200);
    expect((await badges(p)).event).toBeNull();

    // it starts: news again, under its own key
    t.adminStart({ startsAt: now - 1000, days: 3 });
    const started = (await badges(p)).event;
    expect(started).not.toBeNull();
    expect(started!.endsWith(":running")).toBe(true);
    // a stale key (sent from before the start) does not hide the start
    expect(await seen(p, announced)).toBe(200);
    expect((await badges(p)).event).toBe(started);
    expect(await seen(p, started)).toBe(200);
    expect((await badges(p)).event).toBeNull();

    // another player still has it
    expect((await badges(player("F"))).event).toBe(started);
  });

  it("is never shown for a paused or finished event", async () => {
    const p = player("P");
    const t = world.trial;
    t.adminStart({ startsAt: world.clock.now() - 1000, days: 3 });
    expect((await badges(p)).event).not.toBeNull();
    t.adminSetOn(false);
    expect((await badges(p)).event).toBeNull();
    t.adminSetOn(true);
    t.adminSetEnd(world.clock.now() - 1);
    expect((await badges(p)).event).toBeNull();
  });

  it("refuses a seen mark without a string key", async () => {
    const p = player("K");
    expect(await seen(p, 5)).toBe(400);
    expect(await seen(p, "x".repeat(201))).toBe(400);
    const res = await app.request("/api/trial/seen", { method: "POST", headers: { "x-session": p.token } });
    expect(res.status).toBe(400);
  });

  it("wants a session", async () => {
    const res = await app.request("/api/trial/seen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "a" }) });
    expect(res.status).toBe(401);
  });
});
