/**
 * "Request only" guilds: the leader decides who gets in.
 *
 * The rule that matters most here is not the queue — it is that a request is
 * not a way around anything. A kicked player is refused for a day, and the refusal has to hold at ACCEPT time: time passes between
 * asking and being let in, so the guild may have filled up, the asker may have
 * joined elsewhere, and a kick may have happened in between.
 */

import { describe, it, expect } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";
import { GuildService } from "../../src/game/guild";
import { InMemoryAccountRepository, InMemoryGuildStore } from "../../src/game/repository";
import { NotificationStore } from "../../src/game/notify";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import type { Clock } from "../../src/game/clock";
import { RunError, type Account } from "../../src/game/types";

const NOW = 1_000_000;
const LIMITS = DEFAULT_CONFIG.guild.joinRequests;

function movableClock(start: number): Clock & { set(t: number): void; advance(ms: number): void } {
  let t = start;
  return { now: () => t, set: (v) => (t = v), advance: (ms) => (t += ms) };
}

function setup() {
  const accounts = new InMemoryAccountRepository();
  const guilds = new InMemoryGuildStore();
  const notify = new NotificationStore(50);
  const clock = movableClock(NOW);
  const service = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds, clock, config: DEFAULT_CONFIG, notify });

  const add = (id: string, gold = 10_000): Account => {
    const a = createAccount(id, NOW, DEFAULT_CONFIG, [], id);
    a.gold = gold;
    a.runCounter = DEFAULT_CONFIG.account.minRunsForSocial; // past the social gate
    accounts.save(a);
    return accounts.get(id)!;
  };
  return { accounts, guilds, notify, clock, service, add };
}

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return (err as RunError).code;
  }
};

/** A leader with a guild in "request" mode. */
function requestGuild() {
  const s = setup();
  s.add("leader");
  const guild = s.service.create({ accountId: "leader", name: "Gatekeepers", tag: "GATE" });
  s.service.setJoinPolicy({ accountId: "leader", policy: "request" });
  return { ...s, guildId: guild.id };
}

describe("the mode itself", () => {
  it("is open by default, and an old save with no field reads as open", () => {
    const { service, guilds, add } = setup();
    add("leader");
    const created = service.create({ accountId: "leader", name: "Wanderers", tag: "WAN" });
    expect(created.joinPolicy).toBe("open");
    expect(service.list()[0]!.joinPolicy, "the browse row says so too").toBe("open");

    // A guild stored before this existed carries no field at all.
    const stored = guilds.get(created.id)!;
    delete stored.joinPolicy;
    guilds.save(stored);
    expect(service.get(created.id).joinPolicy).toBe("open");
  });

  it("only the leader changes it", () => {
    const { service, add, guildId } = requestGuild();
    add("member");
    // A member cannot: there is no officer role on the server at all, so
    // "leader only" is the whole rule.
    expect(codeOf(() => service.setJoinPolicy({ accountId: "member", policy: "open" }))).toBe("NOT_IN_GUILD");
    service.requestJoin({ accountId: "member", guildId });
    service.acceptJoinRequest({ accountId: "leader", memberId: "member" });
    expect(codeOf(() => service.setJoinPolicy({ accountId: "member", policy: "open" }))).toBe("GUILD_NO_RIGHT");
    expect(codeOf(() => service.setJoinPolicy({ accountId: "leader", policy: "nonsense" as never }))).toBe("GUILD_POLICY_INVALID");
  });

  it("a request guild cannot be walked into, and an open one cannot be asked", () => {
    const { service, add, guildId } = requestGuild();
    add("p1");
    expect(codeOf(() => service.join({ accountId: "p1", guildId }))).toBe("GUILD_NOT_REQUEST_ONLY");

    service.setJoinPolicy({ accountId: "leader", policy: "open" });
    expect(codeOf(() => service.requestJoin({ accountId: "p1", guildId }))).toBe("GUILD_NOT_REQUEST_ONLY");
    expect(codeOf(() => service.join({ accountId: "p1", guildId }))).toBe("ok");
  });

  it("switching to open drops the queue and tells everyone waiting", () => {
    const { service, notify, add, guildId } = requestGuild();
    for (const id of ["a", "b"]) {
      add(id);
      service.requestJoin({ accountId: id, guildId });
    }
    service.setJoinPolicy({ accountId: "leader", policy: "open" });

    expect(service.get(guildId, "leader").joinRequests, "queue cleared, not admitted").toEqual([]);
    expect(service.get(guildId, "leader").memberCount, "nobody was let in behind the leader's back").toBe(1);
    for (const id of ["a", "b"]) {
      expect(notify.list(id).some((n) => /open to everyone/i.test(n.text)), `${id} was told`).toBe(true);
    }
  });
});

describe("the queue", () => {
  it("shows the leader who is waiting — and nobody else", () => {
    const { service, add, guildId } = requestGuild();
    add("asker");
    service.requestJoin({ accountId: "asker", guildId });

    const asLeader = service.get(guildId, "leader");
    expect(asLeader.joinRequests?.map((r) => r.accountId)).toEqual(["asker"]);
    // Any account can fetch any guild's detail, so the queue must not travel
    // with it: who is shopping around is not public.
    expect(service.get(guildId, "asker").joinRequests).toBeUndefined();
    expect(service.get(guildId).joinRequests).toBeUndefined();
  });

  it("holds one request per player, up to the guild's cap", () => {
    const { service, add, guildId } = requestGuild();
    add("asker");
    service.requestJoin({ accountId: "asker", guildId });
    expect(codeOf(() => service.requestJoin({ accountId: "asker", guildId }))).toBe("GUILD_ALREADY_REQUESTED");

    for (let i = 0; i < LIMITS.perGuild - 1; i++) {
      add(`q${i}`);
      expect(codeOf(() => service.requestJoin({ accountId: `q${i}`, guildId })), `q${i}`).toBe("ok");
    }
    add("one-too-many");
    expect(codeOf(() => service.requestJoin({ accountId: "one-too-many", guildId }))).toBe("GUILD_REQUESTS_FULL");
  });

  it("lets a player wait on a few guilds, not all of them", () => {
    const { service, add } = setup();
    const ids: string[] = [];
    for (let i = 0; i <= LIMITS.perAccount; i++) {
      add(`leader${i}`);
      const g = service.create({ accountId: `leader${i}`, name: `Guild ${i}`, tag: `G${i}` });
      service.setJoinPolicy({ accountId: `leader${i}`, policy: "request" });
      ids.push(g.id);
    }
    add("asker");
    for (let i = 0; i < LIMITS.perAccount; i++) {
      expect(codeOf(() => service.requestJoin({ accountId: "asker", guildId: ids[i]! })), `#${i}`).toBe("ok");
    }
    expect(codeOf(() => service.requestJoin({ accountId: "asker", guildId: ids[LIMITS.perAccount]! })))
      .toBe("TOO_MANY_GUILD_REQUESTS");
    expect(service.myJoinRequests("asker")).toHaveLength(LIMITS.perAccount);
  });

  it("forgets a request once it has timed out", () => {
    const { service, clock, add, guildId } = requestGuild();
    add("asker");
    service.requestJoin({ accountId: "asker", guildId });
    clock.advance(LIMITS.ttlMs + 1);

    expect(service.myJoinRequests("asker"), "gone from the asker's side").toEqual([]);
    expect(codeOf(() => service.acceptJoinRequest({ accountId: "leader", memberId: "asker" })))
      .toBe("GUILD_REQUEST_NOT_FOUND");
    expect(service.get(guildId, "leader").joinRequests).toEqual([]);
  });

  it("a player can take their own request back", () => {
    const { service, add, guildId } = requestGuild();
    add("asker");
    service.requestJoin({ accountId: "asker", guildId });
    expect(service.cancelJoinRequest({ accountId: "asker", guildId }).cancelled).toBe(true);
    expect(service.get(guildId, "leader").joinRequests).toEqual([]);
    expect(codeOf(() => service.cancelJoinRequest({ accountId: "asker", guildId }))).toBe("GUILD_REQUEST_NOT_FOUND");
  });

  it("accepting drops the asker's other requests, so nobody sits in two queues", () => {
    const { service, add } = setup();
    const made: string[] = [];
    for (const n of ["one", "two"]) {
      add(`leader-${n}`);
      const g = service.create({ accountId: `leader-${n}`, name: `Guild ${n}`, tag: n.toUpperCase().slice(0, 3) });
      service.setJoinPolicy({ accountId: `leader-${n}`, policy: "request" });
      made.push(g.id);
    }
    add("asker");
    service.requestJoin({ accountId: "asker", guildId: made[0]! });
    service.requestJoin({ accountId: "asker", guildId: made[1]! });

    service.acceptJoinRequest({ accountId: "leader-one", memberId: "asker" });
    expect(service.myJoinRequests("asker")).toEqual([]);
    expect(service.get(made[1]!, "leader-two").joinRequests, "the other leader's queue is clean").toEqual([]);
  });
});

describe("accepting re-checks everything a join would", () => {
  it("refuses a kicked player — a request is not a way around the cooldown", () => {
    // THE point of this file. Kick, then have them ask, then have the leader
    // (who may not remember) accept: the day-long refusal has to hold.
    const { service, clock, add, guildId } = requestGuild();
    add("victim");
    service.requestJoin({ accountId: "victim", guildId });
    service.acceptJoinRequest({ accountId: "leader", memberId: "victim" });
    service.kick({ accountId: "leader", memberId: "victim" });

    // ...they cannot even ask again inside the cooldown,
    expect(codeOf(() => service.requestJoin({ accountId: "victim", guildId }))).toBe("GUILD_KICKED");
    // ...nor walk in if the leader opens the guild,
    service.setJoinPolicy({ accountId: "leader", policy: "open" });
    expect(codeOf(() => service.join({ accountId: "victim", guildId }))).toBe("GUILD_KICKED");
    service.setJoinPolicy({ accountId: "leader", policy: "request" });

    // ...and a request made BEFORE the kick cannot be honoured after it.
    add("victim2");
    service.requestJoin({ accountId: "victim2", guildId });
    service.acceptJoinRequest({ accountId: "leader", memberId: "victim2" });
    service.kick({ accountId: "leader", memberId: "victim2" });
    const guild = service.get(guildId, "leader");
    expect(guild.members.map((m) => m.id)).toEqual(["leader"]);

    // The cooldown ends, and then it is allowed again.
    clock.advance(DEFAULT_CONFIG.guild.kickRejoinCooldownMs);
    expect(codeOf(() => service.requestJoin({ accountId: "victim", guildId }))).toBe("ok");
    expect(codeOf(() => service.acceptJoinRequest({ accountId: "leader", memberId: "victim" }))).toBe("ok");
  });

  it("refuses a request that is somehow pending from someone kicked", () => {
    // Today the two states cannot meet by any route a player can drive: you
    // must be a member to be kicked, a member cannot queue anywhere, and
    // joining clears your queue. That is exactly why the check on accept is
    // worth having — it does not depend on that argument staying true. So the
    // state is built directly, and accept must still refuse it.
    const { service, guilds, add, guildId } = requestGuild();
    add("victim");
    const guild = guilds.get(guildId)!;
    guild.joinRequests = [{ accountId: "victim", at: NOW }];
    guild.kickedAt = { victim: NOW };
    guilds.save(guild);

    expect(codeOf(() => service.acceptJoinRequest({ accountId: "leader", memberId: "victim" }))).toBe("GUILD_KICKED");
    expect(service.get(guildId, "leader").members.map((m) => m.id)).toEqual(["leader"]);
  });

  it("refuses when the guild filled up while the request waited", () => {
    const { service, guilds, add, guildId } = requestGuild();
    add("asker");
    service.requestJoin({ accountId: "asker", guildId });

    const guild = guilds.get(guildId)!;
    guild.memberIds = [guild.leaderId, ...Array.from({ length: DEFAULT_CONFIG.guild.memberCap - 1 }, (_, i) => `filler${i}`)];
    guilds.save(guild);

    expect(codeOf(() => service.acceptJoinRequest({ accountId: "leader", memberId: "asker" }))).toBe("GUILD_FULL");
    // The request stays: the asker did nothing wrong, and a seat may free up.
    expect(service.get(guildId, "leader").joinRequests?.map((r) => r.accountId)).toEqual(["asker"]);
  });

  it("refuses when the asker joined somewhere else in the meantime", () => {
    const { service, add, guildId } = requestGuild();
    add("other-leader");
    const open = service.create({ accountId: "other-leader", name: "Open House", tag: "OPEN" });
    add("asker");
    service.requestJoin({ accountId: "asker", guildId });
    service.join({ accountId: "asker", guildId: open.id });

    expect(codeOf(() => service.acceptJoinRequest({ accountId: "leader", memberId: "asker" })))
      .toBe("GUILD_REQUEST_NOT_FOUND"); // joining cleared it
  });

  it("only the leader accepts or declines", () => {
    const { service, add, guildId } = requestGuild();
    add("asker");
    add("bystander");
    service.requestJoin({ accountId: "asker", guildId });
    expect(codeOf(() => service.acceptJoinRequest({ accountId: "bystander", memberId: "asker" }))).toBe("NOT_IN_GUILD");
    expect(codeOf(() => service.declineJoinRequest({ accountId: "bystander", memberId: "asker" }))).toBe("NOT_IN_GUILD");
  });

  it("declining removes the request and leaves the door open to ask again", () => {
    const { service, notify, add, guildId } = requestGuild();
    add("asker");
    service.requestJoin({ accountId: "asker", guildId });
    service.declineJoinRequest({ accountId: "leader", memberId: "asker" });

    expect(service.get(guildId, "leader").joinRequests).toEqual([]);
    expect(notify.list("asker").some((n) => /turned down/i.test(n.text))).toBe(true);
    // No cooldown, by the designer's call: the caps already bound the noise.
    expect(codeOf(() => service.requestJoin({ accountId: "asker", guildId }))).toBe("ok");
  });
});

describe("the store hands out a copy, not its own guild", () => {
  it("a caller mutating the queue or the kick list in place cannot reach the store", () => {
    // cloneGuild used to copy only `memberIds`, so `kickedAt` and
    // `joinRequests` were the store's own objects. A caller that pushed to one
    // would have written into the store without saving — and a later save
    // would "record" what was already there.
    const { guilds, service, add, guildId } = requestGuild();
    add("asker");
    service.requestJoin({ accountId: "asker", guildId });

    const copy = guilds.get(guildId)!;
    copy.joinRequests!.push({ accountId: "smuggled", at: NOW });
    copy.kickedAt = copy.kickedAt ?? {};
    copy.kickedAt["smuggled"] = NOW;
    copy.memberIds.push("smuggled");

    const stored = guilds.get(guildId)!;
    expect(stored.joinRequests?.map((r) => r.accountId)).toEqual(["asker"]);
    expect(stored.kickedAt?.["smuggled"]).toBeUndefined();
    expect(stored.memberIds).toEqual(["leader"]);
  });
});
