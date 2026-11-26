/**
 * The daily cap on friend requests sent: a cancel frees
 * the pending seat at once, so without it one sender could send-cancel-send
 * the same player's notification feed full. Time is the server's clock.
 */
import { describe, expect, it } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";

import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { FriendService } from "../../src/game/friend";
import { NotificationStore } from "../../src/game/notify";
import { InMemoryAccountRepository } from "../../src/game/repository";
import { RunError } from "../../src/game/types";

const DAY = 24 * 60 * 60 * 1000;

function setup() {
  let now = 10 * DAY;
  const accounts = new InMemoryAccountRepository();
  const notify = new NotificationStore(DEFAULT_CONFIG.notify.max);
  const svc = new FriendService({ presence: NO_PRESENCE, accounts, clock: { now: () => now }, config: DEFAULT_CONFIG, notify });
  for (const [id, name] of [["spam", "Spammer"], ["vic", "Victim"]] as const) {
    const a = createAccount(id, now, DEFAULT_CONFIG, undefined, name);
    a.runCounter = 1;
    accounts.save(a);
  }
  return { svc, notify, accounts, advance: (ms: number) => (now += ms) };
}

const cap = DEFAULT_CONFIG.friends.maxRequestsPerDay;

describe("friend requests: the daily cap", () => {
  it("send-cancel-send to one player stops at the per-target cap", () => {
    const { svc, notify } = setup();
    const per = DEFAULT_CONFIG.friends.maxRequestsPerTargetPerDay;
    expect(per).toBeLessThan(DEFAULT_CONFIG.notify.max);
    for (let i = 0; i < per; i++) {
      svc.sendRequest({ accountId: "spam", toId: "vic" });
      svc.cancel({ accountId: "spam", toId: "vic" });
    }
    expect(() => svc.sendRequest({ accountId: "spam", toId: "vic" })).toThrow(/too often today/);
    expect(notify.list("vic").length).toBe(per);
  });

  it("the total cap counts every target", () => {
    const { svc, accounts } = setup();
    for (let i = 0; i < cap; i++) {
      const a = createAccount(`t${i}`, 10 * DAY, DEFAULT_CONFIG, undefined, `Target${i}`);
      accounts.save(a);
      svc.sendRequest({ accountId: "spam", toId: a.id });
      svc.cancel({ accountId: "spam", toId: a.id });
    }
    let code = "";
    try {
      svc.sendRequest({ accountId: "spam", toId: "vic" });
    } catch (e) {
      code = (e as RunError).code;
    }
    expect(code).toBe("FRIEND_DAILY_LIMIT");
  });

  it("gives requests back as they turn 24 hours old", () => {
    const { svc, advance } = setup();
    const per = DEFAULT_CONFIG.friends.maxRequestsPerTargetPerDay;
    for (let i = 0; i < per; i++) {
      svc.sendRequest({ accountId: "spam", toId: "vic" });
      svc.cancel({ accountId: "spam", toId: "vic" });
    }
    expect(() => svc.sendRequest({ accountId: "spam", toId: "vic" })).toThrow(RunError);
    advance(DAY + 1);
    expect(svc.sendRequest({ accountId: "spam", toId: "vic" }).status).toBe("requested");
  });

  it("an auto-accept (they asked first) is not a new request and is not counted", () => {
    const { svc, accounts } = setup();
    svc.sendRequest({ accountId: "vic", toId: "spam" });
    expect(svc.sendRequest({ accountId: "spam", toId: "vic" }).status).toBe("friends");
    expect(accounts.get("spam")!.friendRequestsSent ?? []).toEqual([]);
  });
});
