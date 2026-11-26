/**
 * The friend-request inbox: it empties itself.
 *
 * The cap (50 incoming) was a wall. Requests had no timestamp, so nothing ever
 * left the inbox except by the player answering it one at a time — and a full
 * inbox refused real requests for ever. Now a request expires on its own after
 * `friends.requestTtlMs`, silently; the sender can take one back; and the whole
 * inbox can be cleared in one go.
 */

import { describe, expect, it } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";
import { FriendService } from "../../src/game/friend";
import { InMemoryAccountRepository } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { NotificationStore } from "../../src/game/notify";
import type { Clock } from "../../src/game/clock";
import { RunError, type Account } from "../../src/game/types";

const NOW = 1_700_000_000_000;
const TTL = DEFAULT_CONFIG.friends.requestTtlMs;
const MAX_IN = DEFAULT_CONFIG.friends.maxPendingIn;

function movableClock(start: number): Clock & { advance(ms: number): void } {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}

function setup() {
  const accounts = new InMemoryAccountRepository();
  const clock = movableClock(NOW);
  const notify = new NotificationStore(DEFAULT_CONFIG.notify.max);
  const svc = new FriendService({ presence: NO_PRESENCE, accounts, clock, config: DEFAULT_CONFIG, notify });
  const add = (id: string, name = id): Account => {
    const a = createAccount(id, NOW, undefined, []);
    a.name = name;
    a.runCounter = DEFAULT_CONFIG.account.minRunsForSocial; // past the social gate
    accounts.save(a);
    return accounts.get(id)!;
  };
  return { accounts, clock, svc, add, notify };
}

const codeOf = (fn: () => unknown): string => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return (err as RunError).code;
  }
};

describe("a request expires on its own", () => {
  it("is gone from both sides once the TTL passes — silently", () => {
    const { svc, clock, add } = setup();
    add("a");
    add("b");
    svc.sendRequest({ accountId: "a", toId: "b" });
    expect(svc.list("b").incoming.map((r) => r.id)).toEqual(["a"]);

    clock.advance(TTL);
    expect(svc.list("b").incoming, "the receiver's inbox").toEqual([]);
    expect(svc.list("a").outgoing, "and the sender's own list").toEqual([]);
    // Nothing was announced — the account carries no notification of any kind
    // here (the service has no notify dependency at all in this commit).
    expect(codeOf(() => svc.accept({ accountId: "b", fromId: "a" }))).toBe("FRIEND_REQUEST_NOT_FOUND");
  });

  it("survives right up to the deadline", () => {
    const { svc, clock, add } = setup();
    add("a");
    add("b");
    svc.sendRequest({ accountId: "a", toId: "b" });
    clock.advance(TTL - 1);
    expect(svc.list("b").incoming.map((r) => r.id)).toEqual(["a"]);
    expect(codeOf(() => svc.accept({ accountId: "b", fromId: "a" }))).toBe("ok");
  });

  it("is actually removed from the stored account, not just hidden from the view", () => {
    // A request filtered out of the view but left in the account would still
    // hold a seat against the cap — which is the whole problem being fixed.
    const { svc, accounts, clock, add } = setup();
    add("a");
    add("b");
    svc.sendRequest({ accountId: "a", toId: "b" });
    clock.advance(TTL);

    svc.list("b");
    expect(accounts.get("b")!.friendRequestsIn, "the side that looked is clean").toEqual([]);
    // The OTHER side is swept when it next does something of its own, not by
    // this read: sweeping every counterpart would mean loading and saving one
    // account per row on every list call. Nothing rests on the delay — a cap
    // is only ever checked against an account that has just been swept.
    expect(accounts.get("a")!.friendRequestsOut, "not yet").toHaveLength(1);
    svc.list("a");
    expect(accounts.get("a")!.friendRequestsOut, "and now it is").toEqual([]);
  });

  it("says how long each one has been waiting", () => {
    // Expiry is silent, so this is how a sender notices their own request has
    // gone stale.
    const { svc, clock, add } = setup();
    add("a");
    add("b");
    svc.sendRequest({ accountId: "a", toId: "b" });
    clock.advance(3 * 24 * 60 * 60 * 1000);
    expect(svc.list("a").outgoing[0]!.waitingMs).toBe(3 * 24 * 60 * 60 * 1000);
    expect(svc.list("b").incoming[0]!.waitingMs).toBe(3 * 24 * 60 * 60 * 1000);
    expect(svc.list("a").friends, "a friend row carries no wait").toEqual([]);
  });
});

describe("a full inbox is 50 LIVE requests", () => {
  it("takes a new one again once the old ones have expired", () => {
    const { svc, clock, add } = setup();
    add("target");
    for (let i = 0; i < MAX_IN; i++) {
      add(`s${i}`);
      svc.sendRequest({ accountId: `s${i}`, toId: "target" });
    }
    add("late");
    expect(codeOf(() => svc.sendRequest({ accountId: "late", toId: "target" })))
      .toBe("FRIEND_REQUEST_INBOX_FULL");

    clock.advance(TTL);
    expect(codeOf(() => svc.sendRequest({ accountId: "late", toId: "target" })), "a month later").toBe("ok");
    expect(svc.list("target").incoming.map((r) => r.id)).toEqual(["late"]);
  });

  it("tells the SENDER, with a code of its own", () => {
    // Not FRIEND_LIMIT: that is the sender's own outgoing cap. This is
    // somebody else's inbox, which the sender can do nothing about.
    const { svc, add, accounts } = setup();
    add("target");
    for (let i = 0; i < MAX_IN; i++) {
      add(`s${i}`);
      svc.sendRequest({ accountId: `s${i}`, toId: "target" });
    }
    add("late");
    expect(codeOf(() => svc.sendRequest({ accountId: "late", toId: "target" })))
      .toBe("FRIEND_REQUEST_INBOX_FULL");
    expect(accounts.get("late")!.friendRequestsOut, "and nothing was left half-sent").toEqual([]);
  });
});

describe("the player can empty it themselves", () => {
  it("clears the whole inbox, and every sender's outgoing list with it", () => {
    const { svc, accounts, add } = setup();
    add("target");
    for (const id of ["a", "b", "c"]) {
      add(id);
      svc.sendRequest({ accountId: id, toId: "target" });
    }
    expect(svc.clearIncoming({ accountId: "target" })).toEqual({ cleared: 3 });
    expect(svc.list("target").incoming).toEqual([]);
    for (const id of ["a", "b", "c"]) {
      expect(accounts.get(id)!.friendRequestsOut, `${id} sees it is gone`).toEqual([]);
    }
  });

  it("clearing an empty inbox is a no-op, not an error", () => {
    const { svc, add } = setup();
    add("target");
    expect(svc.clearIncoming({ accountId: "target" })).toEqual({ cleared: 0 });
  });
});

describe("the sender can take a request back", () => {
  it("removes it from both sides", () => {
    const { svc, accounts, add } = setup();
    add("a");
    add("b");
    svc.sendRequest({ accountId: "a", toId: "b" });
    expect(svc.cancel({ accountId: "a", toId: "b" })).toEqual({ status: "cancelled" });
    expect(accounts.get("a")!.friendRequestsOut).toEqual([]);
    expect(accounts.get("b")!.friendRequestsIn, "it leaves their inbox too").toEqual([]);
  });

  it("only their own — you cannot cancel a request somebody sent YOU", () => {
    const { svc, add } = setup();
    add("a");
    add("b");
    svc.sendRequest({ accountId: "a", toId: "b" });
    // b declines; b does not "cancel". Cancelling reads the OUTgoing list, so
    // asking it to drop an incoming one finds nothing.
    expect(codeOf(() => svc.cancel({ accountId: "b", toId: "a" }))).toBe("FRIEND_REQUEST_NOT_FOUND");
    expect(svc.list("b").incoming.map((r) => r.id)).toEqual(["a"]);
  });

  it("frees the sender's own outgoing slot", () => {
    const { svc, add, accounts } = setup();
    add("a");
    for (let i = 0; i < DEFAULT_CONFIG.friends.maxPendingOut; i++) {
      add(`t${i}`);
      svc.sendRequest({ accountId: "a", toId: `t${i}` });
    }
    add("one-more");
    expect(codeOf(() => svc.sendRequest({ accountId: "a", toId: "one-more" }))).toBe("FRIEND_LIMIT");
    svc.cancel({ accountId: "a", toId: "t0" });
    expect(codeOf(() => svc.sendRequest({ accountId: "a", toId: "one-more" }))).toBe("ok");
    expect(accounts.get("a")!.friendRequestsOut).toHaveLength(DEFAULT_CONFIG.friends.maxPendingOut);
  });
});

describe("saves written before requests could expire", () => {
  it("read as sent now, not as sent at the epoch", () => {
    // Reading a bare id as "at 0" would expire every pending request in the
    // game on the deploy that ships this.
    const accounts = new InMemoryAccountRepository();
    const old = createAccount("old", NOW, undefined, []);
    accounts.hydrate([
      { ...old, friendRequestsIn: ["someone"], friendRequestsOut: ["another"] },
    ]);
    const stored = accounts.get("old")!;
    expect(stored.friendRequestsIn).toEqual([{ id: "someone", at: expect.any(Number) }]);
    expect(stored.friendRequestsIn[0]!.at).toBeGreaterThan(NOW);
    expect(stored.friendRequestsOut).toEqual([{ id: "another", at: expect.any(Number) }]);
  });
});

describe("the bell rings when a request arrives", () => {
  it("tells the receiver, by name, and nobody else", () => {
    // Until now a request reached a player only if they happened to open the
    // Friends screen — which is how you miss one for a month and then have it
    // expire.
    const { svc, notify, add } = setup();
    add("a", "Alice");
    add("b", "Bob");
    svc.sendRequest({ accountId: "a", toId: "b" });

    expect(notify.list("b").map((n) => n.text)).toEqual(["Alice sent you a friend request."]);
    expect(notify.list("a"), "the sender is told nothing — they just did it").toEqual([]);
  });

  it("tells whoever asked that they were accepted", () => {
    const { svc, notify, add } = setup();
    add("a", "Alice");
    add("b", "Bob");
    svc.sendRequest({ accountId: "a", toId: "b" });
    svc.accept({ accountId: "b", fromId: "a" });

    expect(notify.list("a").map((n) => n.text)).toEqual(["Bob is now your friend."]);
  });

  it("says nothing when a request is declined, cancelled or left to expire", () => {
    // Silence on purpose, the same call as the expiry: being turned down is
    // not news that needs delivering.
    const { svc, notify, clock, add } = setup();
    add("a", "Alice");
    add("b", "Bob");
    add("c", "Carol");

    svc.sendRequest({ accountId: "a", toId: "b" });
    svc.decline({ accountId: "b", fromId: "a" });
    expect(notify.list("a"), "declined").toEqual([]);

    svc.sendRequest({ accountId: "a", toId: "c" });
    svc.cancel({ accountId: "a", toId: "c" });
    expect(notify.list("c").filter((n) => /friend/.test(n.text)), "cancelled: only the original request")
      .toHaveLength(1);

    svc.sendRequest({ accountId: "a", toId: "b" });
    clock.advance(TTL);
    svc.list("b");
    expect(notify.list("a"), "expired").toEqual([]);
  });

  it("rings both ways when two people request each other", () => {
    // The mutual shortcut IS an accept: B asking A back makes them friends on
    // the spot, so A has to hear about it.
    const { svc, notify, add } = setup();
    add("a", "Alice");
    add("b", "Bob");
    svc.sendRequest({ accountId: "a", toId: "b" });
    expect(svc.sendRequest({ accountId: "b", toId: "a" })).toEqual({ status: "friends" });

    expect(notify.list("b").map((n) => n.text)).toEqual(["Alice sent you a friend request."]);
    expect(notify.list("a").map((n) => n.text)).toEqual(["Bob is now your friend."]);
  });
});
