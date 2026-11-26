/**
 * Guild ranks, through the real routes: every rank against every guild action,
 * allowed or refused (the designer, 2026-10-17).
 *
 * The expected answers are written out HERE, by hand, from the designer's
 * brief - never read from `src/game/guildRoles.ts`. A table computed from the
 * same rules the server uses would agree with the server whatever the rules
 * said.
 *
 * Every refusal is checked twice: the answer (400 and the code), and that
 * nothing moved - the guild as its leader sees it, and every member's
 * `guildId`, are the same before and after.
 *
 * The fixtures are built with the game's own service (founding, joining, ranks,
 * a request, an invitation); only the action under test goes over HTTP, as the
 * player who is trying it.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../../src/game/config";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 60_000, testTimeout: 30_000 });

type World = typeof import("../../src/server/world");
let app: (typeof import("../../src/server/index"))["app"];
let world: World;
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "guild-roles-"));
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

type Rank = "leader" | "deputy" | "officer" | "member";
const RANKS: Rank[] = ["leader", "deputy", "officer", "member"];

/** Who stands in the fixture guild. Two of every rank below the leader, so an
 *  actor always has ANOTHER member of its own rank to try things on. */
type Seat = "leader" | "deputy" | "deputy2" | "officer" | "officer2" | "member" | "member2";
interface Player { id: string; token: string; name: string }
interface Fixture {
  guildId: string;
  /** A second guild, the war target. */
  foeId: string;
  seats: Record<Seat, Player>;
  /** Waiting to join (a request). */
  asker: Player;
  /** Holding an invitation already. */
  invited: Player;
  /** Nobody has invited yet - the name INVITE is tried with. */
  stranger: Player;
}

let serial = 0;
function player(label: string): Player {
  const { token, account } = world.auth.createGuest();
  const a = world.accountsRepo.get(account.id)!;
  a.runCounter = 5; // the social gate (minRunsForSocial)
  a.gold = 1_000_000; // founding costs gold
  a.name = `${label}${++serial}`;
  world.accountsRepo.save(a);
  return { id: a.id, token, name: a.name };
}

function fixture(): Fixture {
  const g = world.guilds;
  const seats = {
    leader: player("Lead"), deputy: player("Dep"), deputy2: player("Depb"),
    officer: player("Off"), officer2: player("Offb"), member: player("Mem"), member2: player("Memb"),
  };
  // Tags are unique since 2026-11-05: one per guild made here
  // (digits after a letter: a base-36 one spelled a word the profanity list refuses).
  const guild = g.create({ accountId: seats.leader.id, name: `Roles ${serial}`, tag: `R${serial}` });
  for (const s of ["deputy", "deputy2", "officer", "officer2", "member", "member2"] as const) {
    g.join({ accountId: seats[s].id, guildId: guild.id });
  }
  for (const s of ["deputy", "deputy2"] as const) g.setRole({ accountId: seats.leader.id, memberId: seats[s].id, role: "deputy" });
  for (const s of ["officer", "officer2"] as const) g.setRole({ accountId: seats.leader.id, memberId: seats[s].id, role: "officer" });
  const invited = player("Inv");
  g.invite({ accountId: seats.leader.id, name: invited.name });
  g.setJoinPolicy({ accountId: seats.leader.id, policy: "request" });
  const asker = player("Ask");
  g.requestJoin({ accountId: asker.id, guildId: guild.id });
  const foeLeader = player("Foe");
  const foe = g.create({ accountId: foeLeader.id, name: `Foes ${serial}`, tag: `F${serial}` });
  return { guildId: guild.id, foeId: foe.id, seats, asker, invited, stranger: player("Str") };
}

/** The actor's seat for a rank: always the FIRST of its kind. */
const seatOf = (r: Rank): Seat => r;

async function post(as: Player, path: string, body?: unknown) {
  const res = await app.request(path, {
    method: "POST",
    headers: { "x-session": as.token, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** Everything a refusal must leave as it was. */
function state(fx: Fixture): string {
  const guild = world.guilds.get(fx.guildId, fx.seats.leader.id);
  const foe = world.guilds.get(fx.foeId);
  const ids = [...Object.values(fx.seats), fx.asker, fx.invited, fx.stranger].map((p) => p.id);
  const homes = ids.map((id) => world.accountsRepo.get(id)?.guildId ?? null);
  return JSON.stringify({ guild, foe: { elo: foe.elo }, homes });
}

const rankIn = (fx: Fixture, id: string) =>
  world.guilds.get(fx.guildId).members.find((m) => m.id === id)?.role ?? null;

/** One action, tried as each rank. `allowed` is the designer's brief, by hand. */
interface Case {
  name: string;
  allowed: Rank[];
  run: (fx: Fixture, actor: Player) => Promise<{ status: number; body: Record<string, unknown> }>;
  /** What an allowed call must have done, as `actor` did it. */
  done: (fx: Fixture, actor: Rank) => void;
}

const target = (fx: Fixture, actor: Rank, rank: Rank): Player => {
  // The other one of the actor's own rank; the first one of any other rank.
  const seat: Seat = rank === "leader" ? "leader" : rank === actor ? (`${rank}2` as Seat) : (rank as Seat);
  return fx.seats[seat];
};

const kick = (rank: Rank, allowed: Rank[]): Case => ({
  name: `kick a ${rank}`,
  allowed,
  run: (fx, actor) => {
    const actorRank = RANKS.find((r) => fx.seats[seatOf(r)].id === actor.id)!;
    return post(actor, "/api/guilds/kick", { memberId: target(fx, actorRank, rank).id });
  },
  done: (fx, actor) => {
    const gone = target(fx, actor, rank).id;
    expect(world.guilds.get(fx.guildId).members.map((m) => m.id)).not.toContain(gone);
    expect(world.accountsRepo.get(gone)!.guildId).toBeUndefined();
  },
});

const roleCase = (from: Rank, to: Rank, allowed: Rank[]): Case => ({
  name: `make a ${from} a ${to}`,
  allowed,
  run: (fx, actor) => {
    const actorRank = RANKS.find((r) => fx.seats[seatOf(r)].id === actor.id)!;
    return post(actor, "/api/guilds/role", { memberId: target(fx, actorRank, from).id, role: to });
  },
  done: (fx, actor) => expect(rankIn(fx, target(fx, actor, from).id)).toBe(to),
});

const CASES: Case[] = [
  {
    name: "disband the guild", allowed: ["leader"],
    run: (_fx, a) => post(a, "/api/guilds/disband"),
    done: (fx) => {
      expect(() => world.guilds.get(fx.guildId)).toThrow();
      for (const p of Object.values(fx.seats)) expect(world.accountsRepo.get(p.id)!.guildId).toBeUndefined();
    },
  },
  {
    name: "hand leadership to a member", allowed: ["leader"],
    run: (fx, a) => post(a, "/api/guilds/transfer", { memberId: fx.seats.member2.id }),
    done: (fx) => {
      expect(world.guilds.get(fx.guildId).leaderId).toBe(fx.seats.member2.id);
      expect(rankIn(fx, fx.seats.leader.id)).toBe("deputy");
    },
  },
  {
    name: "hand leadership to a deputy", allowed: ["leader"],
    run: (fx, a) => post(a, "/api/guilds/transfer", { memberId: fx.seats.deputy2.id }),
    done: (fx) => expect(rankIn(fx, fx.seats.deputy2.id)).toBe("leader"),
  },
  kick("leader", []),
  kick("deputy", ["leader"]),
  kick("officer", ["leader", "deputy"]),
  kick("member", ["leader", "deputy"]),
  roleCase("member", "officer", ["leader", "deputy"]),
  roleCase("member", "deputy", ["leader"]),
  roleCase("officer", "member", ["leader", "deputy"]),
  roleCase("officer", "deputy", ["leader"]),
  roleCase("deputy", "officer", ["leader"]),
  roleCase("deputy", "member", ["leader"]),
  roleCase("leader", "member", []),
  roleCase("leader", "deputy", []),
  {
    name: "change their OWN rank", allowed: [],
    run: (_fx, a) => post(a, "/api/guilds/role", { memberId: a.id, role: "officer" }),
    done: () => {},
  },
  {
    name: "accept a join request", allowed: ["leader", "deputy", "officer"],
    run: (fx, a) => post(a, "/api/guilds/requests/accept", { memberId: fx.asker.id }),
    done: (fx) => expect(world.accountsRepo.get(fx.asker.id)!.guildId).toBe(fx.guildId),
  },
  {
    name: "decline a join request", allowed: ["leader", "deputy", "officer"],
    run: (fx, a) => post(a, "/api/guilds/requests/decline", { memberId: fx.asker.id }),
    done: (fx) => expect(world.guilds.get(fx.guildId, fx.seats.leader.id).joinRequests).toEqual([]),
  },
  {
    name: "write the description", allowed: ["leader", "deputy"],
    run: (_fx, a) => post(a, "/api/guilds/description", { text: "We raid at dusk." }),
    done: (fx) => expect(world.guilds.get(fx.guildId).description).toBe("We raid at dusk."),
  },
  {
    name: "change the join policy", allowed: ["leader", "deputy"],
    run: (_fx, a) => post(a, "/api/guilds/policy", { policy: "open" }),
    done: (fx) => expect(world.guilds.get(fx.guildId).joinPolicy).toBe("open"),
  },
  {
    name: "invite a player", allowed: ["leader", "deputy"],
    run: (fx, a) => post(a, "/api/guilds/invites", { name: fx.stranger.name }),
    done: (fx) => expect(world.guilds.myInvites(fx.stranger.id).map((i) => i.guildId)).toEqual([fx.guildId]),
  },
  {
    name: "take an invitation back", allowed: ["leader", "deputy"],
    run: (fx, a) => post(a, "/api/guilds/invites/cancel", { memberId: fx.invited.id }),
    done: (fx) => expect(world.guilds.myInvites(fx.invited.id)).toEqual([]),
  },
  {
    name: "declare war", allowed: ["leader", "deputy"],
    run: (fx, a) => post(a, "/api/guilds/war", { targetGuildId: fx.foeId }),
    // A second declaration at once is the guild's cooldown - so the first one counted.
    done: (fx) => expect(codeOf(() => world.guilds.declareWar({ accountId: fx.seats.leader.id, targetGuildId: fx.foeId }))).toBe("WAR_COOLDOWN"),
  },
  {
    name: "leave the guild", allowed: ["deputy", "officer", "member"],
    run: (_fx, a) => post(a, "/api/guilds/leave"),
    done: (fx, actor) => expect(world.accountsRepo.get(fx.seats[seatOf(actor)].id)!.guildId).toBeUndefined(),
  },
];

/** The refusals a rank check may answer with - never a 500, never "not found". */
const REFUSALS = ["GUILD_NO_RIGHT", "GUILD_RANK_TOO_LOW", "GUILD_ROLE_SELF", "GUILD_KICK_SELF", "GUILD_LEADER_MUST_TRANSFER"];

function codeOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    return (err as { code?: string }).code ?? null;
  }
}

describe("guild ranks: every rank x every action, over the real routes", () => {
  for (const c of CASES) {
    for (const rank of RANKS) {
      const ok = c.allowed.includes(rank);
      it(`${rank} ${ok ? "may" : "may NOT"} ${c.name}`, async () => {
        const fx = fixture();
        const actor = fx.seats[seatOf(rank)];
        const before = state(fx);
        const res = await c.run(fx, actor);
        if (ok) {
          expect(res.status, JSON.stringify(res.body)).toBe(200);
          c.done(fx, rank);
        } else {
          expect(res.status, JSON.stringify(res.body)).toBe(400);
          expect(REFUSALS).toContain(res.body.code);
          expect(state(fx)).toBe(before);
        }
      });
    }
  }

  // The two the brief names outright, spelled out on their own.
  it("a deputy cannot remove, demote or touch the leader", async () => {
    const fx = fixture();
    const before = state(fx);
    for (const [path, body] of [
      ["/api/guilds/kick", { memberId: fx.seats.leader.id }],
      ["/api/guilds/role", { memberId: fx.seats.leader.id, role: "member" }],
      ["/api/guilds/role", { memberId: fx.seats.leader.id, role: "officer" }],
      ["/api/guilds/transfer", { memberId: fx.seats.deputy.id }],
    ] as const) {
      const res = await post(fx.seats.deputy, path, body);
      expect(res.status).toBe(400);
      expect(REFUSALS).toContain(res.body.code);
    }
    expect(state(fx)).toBe(before);
    expect(world.guilds.get(fx.guildId).leaderId).toBe(fx.seats.leader.id);
  });

  it("a member and an officer calling the leader's routes straight are refused, and nothing moves", async () => {
    const fx = fixture();
    const before = state(fx);
    for (const who of [fx.seats.member, fx.seats.officer]) {
      for (const [path, body] of [
        ["/api/guilds/disband", undefined],
        ["/api/guilds/transfer", { memberId: who.id }],
        ["/api/guilds/transfer", { memberId: fx.seats.member2.id }],
        ["/api/guilds/role", { memberId: fx.seats.member2.id, role: "deputy" }],
        ["/api/guilds/role", { memberId: fx.seats.member2.id, role: "officer" }],
        ["/api/guilds/kick", { memberId: fx.seats.member2.id }],
        ["/api/guilds/description", { text: "taken over" }],
        ["/api/guilds/policy", { policy: "open" }],
        ["/api/guilds/invites", { name: fx.stranger.name }],
        ["/api/guilds/war", { targetGuildId: fx.foeId }],
      ] as const) {
        const res = await post(who, path, body);
        expect(res.status, `${who.name} ${path}`).toBe(400);
        expect(res.body.code, `${who.name} ${path}`).toBe("GUILD_NO_RIGHT");
      }
    }
    expect(state(fx)).toBe(before);
  });

  it("the leader cannot leave while others remain, and is told how", async () => {
    const fx = fixture();
    const res = await post(fx.seats.leader, "/api/guilds/leave");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("GUILD_LEADER_MUST_TRANSFER");
    expect(String(res.body.error)).toMatch(/hand the leadership/);
    expect(world.accountsRepo.get(fx.seats.leader.id)!.guildId).toBe(fx.guildId);
  });
});

describe("what each rank is SHOWN of its own guild", () => {
  const view = async (p: Player) =>
    (await (await app.request("/api/guilds/mine", { headers: { "x-session": p.token } })).json()) as Record<string, unknown>;

  it("every member's rank is on the roster, and each viewer gets their own", async () => {
    const fx = fixture();
    const v = await view(fx.seats.member);
    const roles = Object.fromEntries((v.members as { id: string; role: string }[]).map((m) => [m.id, m.role]));
    expect(roles[fx.seats.leader.id]).toBe("leader");
    expect(roles[fx.seats.deputy.id]).toBe("deputy");
    expect(roles[fx.seats.officer.id]).toBe("officer");
    expect(roles[fx.seats.member.id]).toBe("member");
    for (const r of RANKS) expect((await view(fx.seats[seatOf(r)])).myRole).toBe(r);
  });

  it("the join queue goes to whoever may answer it; the invitations to whoever may invite", async () => {
    const fx = fixture();
    const seen = async (r: Rank) => {
      const v = await view(fx.seats[seatOf(r)]);
      return { requests: "joinRequests" in v, invites: "invites" in v };
    };
    expect(await seen("leader")).toEqual({ requests: true, invites: true });
    expect(await seen("deputy")).toEqual({ requests: true, invites: true });
    expect(await seen("officer")).toEqual({ requests: true, invites: false });
    expect(await seen("member")).toEqual({ requests: false, invites: false });
  });
});

describe("the description", () => {
  it("is plain text: no markup survives, line breaks fold, and it is cut to the limit", async () => {
    const fx = fixture();
    const res = await post(fx.seats.deputy, "/api/guilds/description", {
      text: "  <script>alert(1)</script>\nWe   <b>raid</b>\tat dusk.\u0000  ",
    });
    expect(res.status).toBe(200);
    expect(res.body.description).toBe("scriptalert(1)/script We braid/b at dusk.");
    const long = "x".repeat(DEFAULT_CONFIG.guild.descriptionMaxLen + 50);
    const cut = await post(fx.seats.leader, "/api/guilds/description", { text: long });
    expect((cut.body.description as string).length).toBe(DEFAULT_CONFIG.guild.descriptionMaxLen);
  });

  it("is public: anyone who opens the guild reads it", async () => {
    const fx = fixture();
    await post(fx.seats.leader, "/api/guilds/description", { text: "Open to all." });
    const res = await app.request(`/api/guilds/${fx.guildId}`, { headers: { "x-session": fx.stranger.token } });
    expect(((await res.json()) as { description: string }).description).toBe("Open to all.");
  });

  it("an empty text clears it, and a non-text body is refused", async () => {
    const fx = fixture();
    await post(fx.seats.leader, "/api/guilds/description", { text: "Something." });
    expect((await post(fx.seats.leader, "/api/guilds/description", { text: "   " })).body.description).toBe("");
    expect((await post(fx.seats.leader, "/api/guilds/description", { text: 42 })).status).toBe(400);
  });
});
