/**
 * Banning ONE account by id: the operator's lever against a player.
 */
import { describe, expect, it } from "vitest";
import { AdminService } from "../../src/game/admin";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import {
  InMemoryAccountRepository,
  InMemoryBanStore,
  InMemorySessionStore,
} from "../../src/game/repository";
import { RunError } from "../../src/game/types";

function setup() {
  const accounts = new InMemoryAccountRepository();
  const bans = new InMemoryBanStore();
  const sessions = new InMemorySessionStore();
  const clock = { now: () => 1_700_000_000_000 };

  accounts.save(createAccount("guest:1", clock.now(), DEFAULT_CONFIG, undefined, "Griefer"));
  accounts.save(createAccount("guest:2", clock.now(), DEFAULT_CONFIG, undefined, "Bystander"));

  const admin = new AdminService({ accounts, bans, clock, config: DEFAULT_CONFIG, sessions });
  return { accounts, bans, sessions, admin, clock };
}

describe("banning an account by id", () => {
  it("bans the named account and reports it by name", () => {
    const { admin, bans } = setup();
    const res = admin.setAccountBan("guest:1", true);
    expect(res.banned).toBe(true);
    expect(res.accountName).toBe("Griefer");
    expect(bans.isAccountBanned("guest:1")).toBe(true);
    expect(bans.isAccountBanned("guest:2")).toBe(false);
  });

  it("kills live sessions, so the ban starts now and not at their next request", () => {
    const { admin, sessions } = setup();
    sessions.create("guest:1");
    sessions.create("guest:1"); // two devices
    sessions.create("guest:2"); // someone else, must survive
    expect(admin.setAccountBan("guest:1", true).sessionsDropped).toBe(2);
    expect(sessions.count()).toBe(1);
  });

  it("unbanning lifts the ban and drops no session", () => {
    const { admin, bans, sessions } = setup();
    admin.setAccountBan("guest:1", true);
    sessions.create("guest:1");
    const res = admin.setAccountBan("guest:1", false);
    expect(res.banned).toBe(false);
    expect(res.sessionsDropped).toBe(0);
    expect(bans.isAccountBanned("guest:1")).toBe(false);
  });

  it("refuses an unknown id instead of recording a ban on nobody", () => {
    const { admin, bans } = setup();
    expect(() => admin.setAccountBan("guest:typo", true)).toThrow(RunError);
    expect(bans.list().accounts).toEqual([]);
  });
});
