/**
 * Friends: request → accept/decline/remove, symmetric on both accounts, with the
 * mutual-request auto-accept shortcut and the self/dup/unknown guards.
 */

import { describe, it, expect } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";
import { FriendService } from "../../src/game/friend";
import { InMemoryAccountRepository } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { NotificationStore } from "../../src/game/notify";
import { RunError } from "../../src/game/types";

const NOW = 1;

function setup() {
  const accounts = new InMemoryAccountRepository();
  // A real bell: the service requires one, because a request that reaches
  // nobody unless they open the Friends screen is the defect it closes.
  const notify = new NotificationStore(DEFAULT_CONFIG.notify.max);
  const svc = new FriendService({ presence: NO_PRESENCE, accounts, clock: fixedClock(NOW), config: DEFAULT_CONFIG, notify });
  const add = (id: string, name: string, runs = 1) => {
    const a = createAccount(id, NOW, DEFAULT_CONFIG, undefined, name);
    a.runCounter = runs; // sending a request has the social gate (minRunsForSocial)
    accounts.save(a);
  };
  return { accounts, svc, add, notify };
}

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(RunError);
    expect((err as RunError).code).toBe(code);
    return;
  }
  throw new Error(`expected RunError ${code}, but nothing was thrown`);
}

describe("FriendService", () => {
  it("sends a request (pending on both sides) and lists it", () => {
    const { svc, add } = setup();
    add("p1", "Alice");
    add("p2", "Bob");
    expect(svc.sendRequest({ accountId: "p1", toId: "p2" }).status).toBe("requested");
    expect(svc.list("p1").outgoing.map((r) => r.id)).toEqual(["p2"]);
    expect(svc.list("p2").incoming.map((r) => r.id)).toEqual(["p1"]);
  });

  it("rejects self / unknown / duplicate requests", () => {
    const { svc, add } = setup();
    add("p1", "Alice");
    add("p2", "Bob");
    expectCode(() => svc.sendRequest({ accountId: "p1", toId: "p1" }), "FRIEND_SELF");
    expectCode(() => svc.sendRequest({ accountId: "p1", toId: "ghost" }), "FRIEND_NOT_FOUND");
    svc.sendRequest({ accountId: "p1", toId: "p2" });
    expectCode(() => svc.sendRequest({ accountId: "p1", toId: "p2" }), "FRIEND_REQUEST_EXISTS");
  });

  it("auto-accepts when the request is mutual", () => {
    const { svc, add } = setup();
    add("p1", "Alice");
    add("p2", "Bob");
    svc.sendRequest({ accountId: "p1", toId: "p2" });
    expect(svc.sendRequest({ accountId: "p2", toId: "p1" }).status).toBe("friends");
    expect(svc.list("p1").friends.map((r) => r.id)).toEqual(["p2"]);
    expect(svc.list("p2").friends.map((r) => r.id)).toEqual(["p1"]);
    expect(svc.list("p1").outgoing).toEqual([]);
    expect(svc.list("p2").incoming).toEqual([]);
  });

  it("accepts, removes, and declines", () => {
    const { svc, add } = setup();
    add("p1", "Alice");
    add("p2", "Bob");
    svc.sendRequest({ accountId: "p1", toId: "p2" });
    svc.accept({ accountId: "p2", fromId: "p1" });
    expect(svc.list("p2").friends.map((r) => r.id)).toEqual(["p1"]);
    expect(svc.list("p2").incoming).toEqual([]);

    svc.remove({ accountId: "p1", friendId: "p2" });
    expect(svc.list("p1").friends).toEqual([]);
    expect(svc.list("p2").friends).toEqual([]);

    svc.sendRequest({ accountId: "p1", toId: "p2" });
    svc.decline({ accountId: "p2", fromId: "p1" });
    expect(svc.list("p2").incoming).toEqual([]);
    expect(svc.list("p1").outgoing).toEqual([]);
  });

  it("guards already-friends / missing-request / not-friends", () => {
    const { svc, add } = setup();
    add("p1", "Alice");
    add("p2", "Bob");
    svc.sendRequest({ accountId: "p1", toId: "p2" });
    svc.accept({ accountId: "p2", fromId: "p1" });
    expectCode(() => svc.sendRequest({ accountId: "p1", toId: "p2" }), "ALREADY_FRIENDS");
    expectCode(() => svc.accept({ accountId: "p1", fromId: "p2" }), "FRIEND_REQUEST_NOT_FOUND");
    expectCode(() => svc.remove({ accountId: "p1", friendId: "ghost" }), "NOT_FRIENDS");
  });

  it("resolves a request by display name", () => {
    const { svc, add } = setup();
    add("p1", "Alice");
    add("p2", "Bob");
    expect(svc.sendRequestByName({ accountId: "p1", name: "bob" }).status).toBe("requested");
    expect(svc.list("p2").incoming.map((r) => r.name)).toEqual(["Alice"]);
    expectCode(() => svc.sendRequestByName({ accountId: "p1", name: "nobody" }), "FRIEND_NOT_FOUND");
  });
});

// outgoing requests were capped, incoming ones were not, and
// sending needed nothing - so a crowd of free guest accounts could pile any
// number of requests onto one player, and each one grew that player's saved
// account.
describe("friend requests cannot be used to flood a player", () => {
  it("an account that has never finished a run cannot send one", () => {
    const { svc, add, accounts } = setup();
    add("fresh", "Fresh", 0);
    add("target", "Target");
    expectCode(() => svc.sendRequest({ accountId: "fresh", toId: "target" }), "SOCIAL_LOCKED");
    expect(accounts.get("target")!.friendRequestsIn).toEqual([]);
  });

  it("a player's incoming requests stop at maxPendingIn (50)", () => {
    const { svc, add, accounts } = setup();
    expect(DEFAULT_CONFIG.friends.maxPendingIn).toBe(50);
    add("target", "Target");
    for (let i = 0; i < 50; i++) {
      add(`s${i}`, `Sender${i}`);
      svc.sendRequest({ accountId: `s${i}`, toId: "target" });
    }
    add("late", "Late");
    // Its own code since requests expire: a full inbox is somebody else's
    // 50 LIVE requests, not a refusal by that player and not the sender's own
    // outgoing limit (FRIEND_LIMIT).
    expectCode(() => svc.sendRequest({ accountId: "late", toId: "target" }), "FRIEND_REQUEST_INBOX_FULL");
    expect(accounts.get("target")!.friendRequestsIn).toHaveLength(50);
    expect(accounts.get("late")!.friendRequestsOut).toEqual([]);
  });
});
