/**
 * Guild invitations: the leader invites a player by name, the player accepts
 * or declines. An invite lets that one player past a "request only" policy,
 * but nothing else: every other rule of getting in (the social gate, a full
 * guild, a recent kick, already being in a guild) holds at ACCEPT time too.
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

function setup() {
  let t = NOW;
  const clock: Clock & { advance(ms: number): void } = { now: () => t, advance: (ms) => (t += ms) };
  const accounts = new InMemoryAccountRepository();
  const guilds = new InMemoryGuildStore();
  const notify = new NotificationStore(50);
  const service = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds, clock, config: DEFAULT_CONFIG, notify });
  const add = (id: string, name = id): Account => {
    const a = createAccount(id, NOW, DEFAULT_CONFIG, [], name);
    a.gold = 10_000;
    a.runCounter = DEFAULT_CONFIG.account.minRunsForSocial;
    accounts.save(a);
    return accounts.get(id)!;
  };
  add("leader", "Leader");
  const guild = service.create({ accountId: "leader", name: "Gatekeepers", tag: "GATE" });
  return { accounts, guilds, notify, clock, service, add, guildId: guild.id };
}

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return (err as RunError).code;
  }
};

describe("sending an invite", () => {
  it("finds the player by name, tells them, and the leader sees it waiting", () => {
    const s = setup();
    s.add("p1", "Isolde");
    const view = s.service.invite({ accountId: "leader", name: "  isolde " });
    expect(view.invites?.map((r) => r.name)).toEqual(["Isolde"]);
    expect(s.notify.list("p1").some((n) => /Leader invited you to join Gatekeepers/.test(n.text))).toBe(true);
    expect(s.service.myInvites("p1").map((i) => i.guildName)).toEqual(["Gatekeepers"]);
  });

  it("is the leader's alone, and the invite list is too", () => {
    const s = setup();
    s.add("m1");
    s.add("p1", "Isolde");
    s.service.join({ accountId: "m1", guildId: s.guildId });
    expect(codeOf(() => s.service.invite({ accountId: "m1", name: "Isolde" }))).toBe("GUILD_NO_RIGHT");
    s.service.invite({ accountId: "leader", name: "Isolde" });
    expect(s.service.get(s.guildId, "m1").invites).toBeUndefined();
    expect(s.service.get(s.guildId, "leader").invites).toHaveLength(1);
  });

  it("refuses nobody, yourself, a member, someone in another guild, a twice-invited player", () => {
    const s = setup();
    s.add("m1", "Member");
    s.add("o1", "Other");
    s.add("p1", "Isolde");
    s.service.join({ accountId: "m1", guildId: s.guildId });
    s.service.create({ accountId: "o1", name: "Elsewhere", tag: "ELSE" });
    expect(codeOf(() => s.service.invite({ accountId: "leader", name: "Nobody" }))).toBe("GUILD_INVITE_NOT_FOUND");
    expect(codeOf(() => s.service.invite({ accountId: "leader", name: "Leader" }))).toBe("GUILD_INVITE_SELF");
    expect(codeOf(() => s.service.invite({ accountId: "leader", name: "Member" }))).toBe("ALREADY_IN_GUILD");
    expect(codeOf(() => s.service.invite({ accountId: "leader", name: "Other" }))).toBe("ALREADY_IN_GUILD");
    s.service.invite({ accountId: "leader", name: "Isolde" });
    expect(codeOf(() => s.service.invite({ accountId: "leader", name: "Isolde" }))).toBe("GUILD_ALREADY_INVITED");
  });

  it("refuses a player kicked a moment ago, and one who has never played", () => {
    const s = setup();
    s.add("p1", "Isolde");
    const fresh = s.add("p2", "Fresh");
    fresh.runCounter = 0;
    s.accounts.save(fresh);
    s.service.join({ accountId: "p1", guildId: s.guildId });
    s.service.kick({ accountId: "leader", memberId: "p1" });
    expect(codeOf(() => s.service.invite({ accountId: "leader", name: "Isolde" }))).toBe("GUILD_KICKED");
    expect(codeOf(() => s.service.invite({ accountId: "leader", name: "Fresh" }))).toBe("SOCIAL_LOCKED");
  });

  it("inviting someone who already asked just lets them in", () => {
    const s = setup();
    s.service.setJoinPolicy({ accountId: "leader", policy: "request" });
    s.add("p1", "Isolde");
    s.service.requestJoin({ accountId: "p1", guildId: s.guildId });
    const view = s.service.invite({ accountId: "leader", name: "Isolde" });
    expect(view.members.map((m) => m.id)).toContain("p1");
    expect(view.joinRequests).toEqual([]);
    expect(view.invites).toEqual([]);
  });

  it("is capped per guild", () => {
    const s = setup();
    const cap = DEFAULT_CONFIG.guild.invites.perGuild;
    for (let i = 0; i < cap; i++) {
      s.add(`p${i}`, `Player${i}`);
      s.service.invite({ accountId: "leader", name: `Player${i}` });
    }
    s.add("last", "Last");
    expect(codeOf(() => s.service.invite({ accountId: "leader", name: "Last" }))).toBe("GUILD_INVITES_FULL");
  });
});

describe("answering an invite", () => {
  it("accepting joins even a request-only guild, tells the leader, and clears the player's other invites and requests", () => {
    const s = setup();
    s.service.setJoinPolicy({ accountId: "leader", policy: "request" });
    s.add("l2", "Leader2");
    const other = s.service.create({ accountId: "l2", name: "Second", tag: "TWO" });
    s.service.setJoinPolicy({ accountId: "l2", policy: "request" });
    s.add("l3", "Leader3");
    const third = s.service.create({ accountId: "l3", name: "Third", tag: "THR" });
    s.service.setJoinPolicy({ accountId: "l3", policy: "request" });
    s.add("p1", "Isolde");
    s.service.invite({ accountId: "leader", name: "Isolde" });
    s.service.invite({ accountId: "l2", name: "Isolde" });
    s.service.requestJoin({ accountId: "p1", guildId: third.id });

    const joined = s.service.acceptInvite({ accountId: "p1", guildId: s.guildId });
    expect(joined.members.map((m) => m.id)).toContain("p1");
    expect(s.accounts.get("p1")!.guildId).toBe(s.guildId);
    expect(s.notify.list("leader").some((n) => /Isolde accepted your invitation/.test(n.text))).toBe(true);
    expect(s.service.myInvites("p1")).toEqual([]);
    expect(s.service.get(other.id, "l2").invites).toEqual([]);
    expect(s.service.get(third.id, "l3").joinRequests).toEqual([]);
  });

  it("accept re-checks the rules: a guild that filled up since refuses", () => {
    const s = setup();
    s.add("p1", "Isolde");
    s.service.invite({ accountId: "leader", name: "Isolde" });
    for (let i = 1; i < DEFAULT_CONFIG.guild.memberCap; i++) {
      s.add(`f${i}`);
      s.service.join({ accountId: `f${i}`, guildId: s.guildId });
    }
    expect(codeOf(() => s.service.acceptInvite({ accountId: "p1", guildId: s.guildId }))).toBe("GUILD_FULL");
  });

  it("an uninvited player cannot accept, and a cancelled or expired invite is gone", () => {
    const s = setup();
    s.add("p1", "Isolde");
    s.add("p2", "Wrenna");
    expect(codeOf(() => s.service.acceptInvite({ accountId: "p1", guildId: s.guildId }))).toBe("GUILD_INVITE_NOT_FOUND");
    s.service.invite({ accountId: "leader", name: "Isolde" });
    s.service.cancelInvite({ accountId: "leader", memberId: "p1" });
    expect(codeOf(() => s.service.acceptInvite({ accountId: "p1", guildId: s.guildId }))).toBe("GUILD_INVITE_NOT_FOUND");
    s.service.invite({ accountId: "leader", name: "Wrenna" });
    s.clock.advance(DEFAULT_CONFIG.guild.invites.ttlMs);
    expect(s.service.myInvites("p2")).toEqual([]);
    expect(codeOf(() => s.service.acceptInvite({ accountId: "p2", guildId: s.guildId }))).toBe("GUILD_INVITE_NOT_FOUND");
  });

  it("declining removes it and tells the leader", () => {
    const s = setup();
    s.add("p1", "Isolde");
    s.service.invite({ accountId: "leader", name: "Isolde" });
    expect(s.service.declineInvite({ accountId: "p1", guildId: s.guildId })).toEqual({ guildId: s.guildId, declined: true });
    expect(s.service.myInvites("p1")).toEqual([]);
    expect(s.service.get(s.guildId, "leader").invites).toEqual([]);
    expect(s.notify.list("leader").some((n) => /Isolde declined your invitation/.test(n.text))).toBe(true);
    expect(codeOf(() => s.service.declineInvite({ accountId: "p1", guildId: s.guildId }))).toBe("GUILD_INVITE_NOT_FOUND");
  });

  it("the stored guild is not touched through a returned copy", () => {
    const s = setup();
    s.add("p1", "Isolde");
    s.service.invite({ accountId: "leader", name: "Isolde" });
    s.guilds.get(s.guildId)!.invites!.push({ accountId: "ghost", at: NOW });
    expect(s.guilds.get(s.guildId)!.invites!.map((r) => r.accountId)).toEqual(["p1"]);
  });
});
