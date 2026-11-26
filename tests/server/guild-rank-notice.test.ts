/**
 * A rank change REPLACES the member's previous rank notice from that guild
 * instead of adding one.
 *
 * The feed keeps config.notify.max notifications. The rank routes' own limit
 * (15 a minute, guild-rank-rate-limit.test.ts) only slowed the flood: two
 * minutes of a leader flipping a member between officer and member still
 * pushed everything else out of the member's feed.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 60_000, testTimeout: 30_000 });

let server: typeof import("../../src/server/index");
let world: typeof import("../../src/server/world");
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "guild-rank-notice-"));
  process.env.DATA_DIR = dataDir;
  delete process.env.DEV_TOOLS;
  vi.resetModules();
  server = await import("../../src/server/index");
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

let serial = 0;
function player(label: string) {
  const { token, account } = world.auth.createGuest();
  const a = world.accountsRepo.get(account.id)!;
  a.runCounter = 5;
  a.gold = 1_000_000;
  a.name = `${label}${++serial}`;
  world.accountsRepo.save(a);
  return { id: a.id, token };
}

const role = (token: string, memberId: string, r: string) =>
  Promise.resolve(
    server.app.request("/api/guilds/role", {
      method: "POST",
      headers: { "x-session": token, "content-type": "application/json" },
      body: JSON.stringify({ memberId, role: r }),
    }),
  );

describe("a guild rank change replaces the notice before it", () => {
  it("fourteen flips leave the member's other notifications and ONE rank notice, the latest", async () => {
    const leader = player("Lead");
    const member = player("Mem");
    const guild = world.guilds.create({ accountId: leader.id, name: `Notice ${serial}`, tag: "NT" });
    world.guilds.join({ accountId: member.id, guildId: guild.id });
    const now = Date.now();
    for (let i = 0; i < 5; i++) world.notifications.push(member.id, "war-result", `older ${i}`, now);
    world.notifications.markRead(member.id);

    for (let i = 0; i < 14; i++) {
      const res = await role(leader.token, member.id, i % 2 === 0 ? "officer" : "member");
      expect(res.status, `change ${i + 1}`).toBe(200);
    }
    const feed = world.notifications.list(member.id);
    const rank = feed.filter((n) => n.text.startsWith("You are now"));
    expect(rank).toHaveLength(1);
    expect(rank[0]!.text).toBe(`You are now a Member of ${guild.name}.`);
    expect(rank[0]!.read).toBe(false);
    expect(feed.filter((n) => n.text.startsWith("older"))).toHaveLength(5);
    expect(world.notifications.unreadCount(member.id)).toBe(1);
  });

  it("a rank notice from another guild is a different thing: it is not replaced", async () => {
    const leaderA = player("LeadA");
    const leaderB = player("LeadB");
    const member = player("Mem");
    const a = world.guilds.create({ accountId: leaderA.id, name: `GA ${serial}`, tag: "GA" });
    const b = world.guilds.create({ accountId: leaderB.id, name: `GB ${serial}`, tag: "GB" });
    world.guilds.join({ accountId: member.id, guildId: a.id });
    expect((await role(leaderA.token, member.id, "officer")).status).toBe(200);
    // the member moves to the other guild and is made an officer there
    world.guilds.leave({ accountId: member.id });
    world.guilds.join({ accountId: member.id, guildId: b.id });
    expect((await role(leaderB.token, member.id, "officer")).status).toBe(200);
    const rank = world.notifications.list(member.id).filter((n) => n.text.startsWith("You are now"));
    expect(rank.map((n) => n.text)).toEqual([`You are now a Officer of ${b.name}.`, `You are now a Officer of ${a.name}.`]);
  });
});
