/**
 * A guild saved before ranks existed boots as it was: its founder (whoever
 * `leaderId` names) is the Leader, everyone else a Member, and nothing about
 * the old guild breaks (the designer, 2026-10-17).
 *
 * The snapshot is written to disk in the shape the code before ranks wrote it
 * - no `roles`, no `description` - and the real server boots from it. A test
 * that built the guild through today's service would never see an old one.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 60_000, testTimeout: 30_000 });

const NOW = Date.now();
const ids = { founder: "acc-founder", heir: "acc-heir", old: "acc-old", asker: "acc-asker" };

/** Exactly what `InMemoryGuildStore.serialize()` wrote before ranks existed. */
const OLD_GUILD = {
  id: "guild-old-1",
  name: "Old Banner",
  tag: "OLD",
  leaderId: ids.heir, // the founder left once, and the old rule passed it on
  memberIds: [ids.heir, ids.old],
  createdAt: NOW - 86_400_000,
  elo: 240,
  lastWarAt: 0,
  joinPolicy: "request",
  joinRequests: [{ accountId: ids.asker, at: NOW - 60_000 }],
};

let app: (typeof import("../../src/server/index"))["app"];
let world: typeof import("../../src/server/world");
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "guild-legacy-"));
  const stores = join(dataDir, "state-stores");
  mkdirSync(stores, { recursive: true });
  const accounts = Object.entries(ids).map(([k, id]) => {
    const a = createAccount(id, NOW - 86_400_000, DEFAULT_CONFIG, undefined, `Old${k}`);
    a.runCounter = 5;
    if (id === ids.heir || id === ids.old) a.guildId = OLD_GUILD.id;
    return a;
  });
  writeFileSync(join(stores, "accounts.json"), JSON.stringify(accounts));
  writeFileSync(join(stores, "guilds.json"), JSON.stringify([OLD_GUILD]));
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

const as = (id: string) => ({ "x-session": world.sessions.create(id), "content-type": "application/json" });
const mine = async (id: string) =>
  (await (await app.request("/api/guilds/mine", { headers: as(id) })).json()) as {
    id: string; leaderId: string; description: string; myRole: string; joinRequests?: unknown[];
    members: { id: string; role: string }[];
  };

describe("a guild from a save before ranks", () => {
  it("loads with its leader as Leader and everyone else as Member", async () => {
    const v = await mine(ids.old);
    expect(v.id).toBe(OLD_GUILD.id);
    expect(v.leaderId).toBe(ids.heir);
    expect(Object.fromEntries(v.members.map((m) => [m.id, m.role]))).toEqual({ [ids.heir]: "leader", [ids.old]: "member" });
    expect(v.myRole).toBe("member");
    expect(v.description).toBe("");
  });

  it("keeps working: its queue, its leader's rights, a member's lack of them", async () => {
    // The member: none of the leader's routes.
    const refused = await app.request("/api/guilds/kick", { method: "POST", headers: as(ids.old), body: JSON.stringify({ memberId: ids.heir }) });
    expect(refused.status).toBe(400);
    // The leader: the old queue is there, and accepting from it still works.
    expect((await mine(ids.heir)).joinRequests).toHaveLength(1);
    const ok = await app.request("/api/guilds/requests/accept", { method: "POST", headers: as(ids.heir), body: JSON.stringify({ memberId: ids.asker }) });
    expect(ok.status).toBe(200);
    // And ranks can be given in it from now on.
    const promoted = await app.request("/api/guilds/role", { method: "POST", headers: as(ids.heir), body: JSON.stringify({ memberId: ids.old, role: "deputy" }) });
    expect(promoted.status).toBe(200);
    const v = await mine(ids.old);
    expect(v.myRole).toBe("deputy");
    expect(v.members.find((m) => m.id === ids.asker)!.role).toBe("member");
  });

  it("the founder who left long ago is no rank at all - leadership is leaderId, not who founded it", async () => {
    const founder = world.accountsRepo.get(ids.founder)!;
    expect(founder.guildId).toBeUndefined();
    expect((await mine(ids.heir)).members.map((m) => m.id)).not.toContain(ids.founder);
  });
});
