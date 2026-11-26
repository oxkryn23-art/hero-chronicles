/**
 * Online and last seen come from the session store - never from a hash of the
 * id, which is what the friend list and the guild roster showed until
 * 2026-11-12. The times used here are odd on purpose (7 min 13 s, 3 h 2 min):
 * only a value read from the reader could produce them.
 */
import { describe, it, expect } from "vitest";
import { ONLINE_WINDOW_MS, countSeenAccounts, presenceOf, type PresenceReader } from "../../src/game/presence";
import { FriendService } from "../../src/game/friend";
import { GuildService } from "../../src/game/guild";
import { NotificationStore } from "../../src/game/notify";
import { InMemoryAccountRepository, InMemoryGuildStore, InMemorySessionStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG as C, createAccount, referenceTeam } from "../../src/game/config";

const NOW = 50_000_000;
const MIN = 60_000;

const reader = (seen: Record<string, number>): PresenceReader => ({ lastSeenByAccount: () => new Map(Object.entries(seen)) });

describe("presenceOf", () => {
  it("online inside the window, offline past it, unknown without a session", () => {
    expect(ONLINE_WINDOW_MS).toBe(5 * MIN);
    expect(presenceOf(NOW - 30_000, NOW)).toEqual({ online: true, lastSeenAgoMs: 0 });
    expect(presenceOf(NOW - ONLINE_WINDOW_MS, NOW).online).toBe(true);
    expect(presenceOf(NOW - ONLINE_WINDOW_MS - 1, NOW).online).toBe(false);
    // rounded down to the minute
    expect(presenceOf(NOW - (7 * MIN + 13_000), NOW)).toEqual({ online: false, lastSeenAgoMs: 7 * MIN });
    expect(presenceOf(undefined, NOW)).toEqual({ online: false, lastSeenAgoMs: null });
  });
});

describe("the friend list", () => {
  it("carries each friend's presence from the reader, and none on a request", () => {
    const accounts = new InMemoryAccountRepository();
    for (const [id, name] of [["me", "Me"], ["f1", "Ana"], ["f2", "Bo"], ["f3", "Cy"], ["r1", "Req"]] as const) {
      accounts.save(createAccount(id, NOW, C, referenceTeam(), name));
    }
    const me = accounts.get("me")!;
    me.friends = ["f1", "f2", "f3"];
    me.friendRequestsIn = [{ id: "r1", at: NOW - MIN }];
    accounts.save(me);
    const svc = new FriendService({
      accounts, clock: fixedClock(NOW), config: C, notify: new NotificationStore(10),
      presence: reader({ f1: NOW - 20_000, f2: NOW - (3 * 60 * MIN + 2 * MIN + 5_000), r1: NOW }),
    });
    const view = svc.list("me");
    const by = Object.fromEntries(view.friends.map((f) => [f.id, f.presence]));
    expect(by.f1).toEqual({ online: true, lastSeenAgoMs: 0 });
    expect(by.f2).toEqual({ online: false, lastSeenAgoMs: 3 * 60 * MIN + 2 * MIN });
    expect(by.f3).toEqual({ online: false, lastSeenAgoMs: null });
    expect(view.incoming[0]!.presence, "a stranger's request says nothing of when they were online").toBeUndefined();
  });

  it("is read from the session store itself (the wiring world.ts uses)", () => {
    let t = NOW;
    const sessions = new InMemorySessionStore(() => t);
    const accounts = new InMemoryAccountRepository();
    accounts.save(createAccount("me", NOW, C, referenceTeam(), "Me"));
    accounts.save(createAccount("f1", NOW, C, referenceTeam(), "Ana"));
    const me = accounts.get("me")!;
    me.friends = ["f1"];
    accounts.save(me);
    const token = sessions.create("f1");
    t = NOW + 7 * MIN + 13_000;
    const svc = new FriendService({ accounts, clock: fixedClock(t), config: C, notify: new NotificationStore(10), presence: sessions });
    expect(svc.list("me").friends[0]!.presence).toEqual({ online: false, lastSeenAgoMs: 7 * MIN });
    sessions.resolve(token); // f1 makes a request: seen now
    expect(svc.list("me").friends[0]!.presence).toEqual({ online: true, lastSeenAgoMs: 0 });
  });
});

describe("the guild roster", () => {
  it("carries each member's presence from the reader", () => {
    const accounts = new InMemoryAccountRepository();
    for (const [id, name] of [["lead", "Lead"], ["m1", "Mo"]] as const) {
      const a = createAccount(id, NOW, C, referenceTeam(), name);
      a.runCounter = 1;
      a.gold = 100_000;
      accounts.save(a);
    }
    const svc = new GuildService({
      accounts, guilds: new InMemoryGuildStore(), clock: fixedClock(NOW), config: C, linked: () => false,
      presence: reader({ lead: NOW - 61_000, m1: NOW - (26 * 60 * MIN + 41 * MIN) }),
    });
    const g = svc.create({ accountId: "lead", name: "Presence Test", tag: "PRT" });
    svc.join({ accountId: "m1", guildId: g.id });
    const view = svc.get(g.id);
    const by = Object.fromEntries(view.members.map((m) => [m.id, m.presence]));
    expect(by.lead).toEqual({ online: true, lastSeenAgoMs: MIN });
    expect(by.m1).toEqual({ online: false, lastSeenAgoMs: 26 * 60 * MIN + 41 * MIN });
  });
});

describe("live players", () => {
  it("counts people, not sessions, and only the ones `keep` accepts", () => {
    let t = NOW;
    const sessions = new InMemorySessionStore(() => t);
    sessions.create("p1");
    sessions.create("p1"); // the same player in a second browser
    sessions.create("p2");
    sessions.create("infra");
    t = NOW + MIN;
    expect(sessions.countActive(ONLINE_WINDOW_MS), "the old count: sessions").toBe(4);
    expect(countSeenAccounts(sessions, ONLINE_WINDOW_MS, t, (id) => id !== "infra")).toBe(2);
    t = NOW + ONLINE_WINDOW_MS + MIN;
    expect(countSeenAccounts(sessions, ONLINE_WINDOW_MS, t, () => true)).toBe(0);
  });
});
