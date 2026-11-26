/**
 * The guild's rank routes (role, transfer, description, disband) have a
 * per-account limit of their own: each rank change pushes a notification to
 * the member, whose feed keeps only config.notify.max entries. Without one, a
 * leader flipping a member between officer and member pushed everything else
 * out of that member's feed in a second.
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
  dataDir = mkdtempSync(join(tmpdir(), "guild-rank-limit-"));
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
  server.app.request("/api/guilds/role", {
    method: "POST",
    headers: { "x-session": token, "content-type": "application/json" },
    body: JSON.stringify({ memberId, role: r }),
  });

describe("POST /api/guilds/role is limited per account", () => {
  it("a leader flipping a member's rank is refused before the member's feed is flooded", async () => {
    const leader = player("Lead");
    const member = player("Mem");
    const guild = world.guilds.create({ accountId: leader.id, name: `Limit ${serial}`, tag: "LM" });
    world.guilds.join({ accountId: member.id, guildId: guild.id });
    const max = world.config.notify.max;

    let answered = 0;
    let refused = 0;
    for (let i = 0; i < max * 3; i++) {
      const res = await role(leader.token, member.id, i % 2 === 0 ? "officer" : "member");
      if (res.status === 429) refused++;
      else {
        expect(res.status, `change ${i + 1}`).toBe(200);
        answered++;
      }
    }
    expect(refused).toBeGreaterThan(0);
    // Whatever the member had before keeps a place in a feed of `max`.
    expect(answered).toBeLessThan(max);
    // and since 2026-10-18 each change replaces the one before (guild-rank-notice.test.ts)
    expect(world.notifications.list(member.id).length).toBe(1);
  });

  it("and the rule is the rank routes' own: another leader is not refused", async () => {
    const leader = player("Lead");
    const member = player("Mem");
    const guild = world.guilds.create({ accountId: leader.id, name: `Other ${serial}`, tag: "OT" });
    world.guilds.join({ accountId: member.id, guildId: guild.id });
    expect((await role(leader.token, member.id, "officer")).status).toBe(200);
  });
});
