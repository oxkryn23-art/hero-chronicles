/**
 * Auth + sessions: guest accounts and the session store behind them.
 */

import { describe, it, expect } from "vitest";
import { AuthService } from "../../src/game/auth";
import { InMemoryAccountRepository, InMemoryBanStore, InMemorySessionStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG } from "../../src/game/config";

const NOW = 1_000_000;

function setup() {
  const accounts = new InMemoryAccountRepository();
  const sessions = new InMemorySessionStore();
  const clock = fixedClock(NOW);
  const bans = new InMemoryBanStore();
  const auth = new AuthService({ accounts, sessions, bans, clock, config: DEFAULT_CONFIG });
  return { accounts, sessions, clock, bans, auth };
}

describe("InMemorySessionStore", () => {
  it("creates, resolves, and drops tokens", () => {
    const { sessions } = setup();
    const token = sessions.create("acct-1");
    expect(sessions.resolve(token)).toBe("acct-1");
    sessions.drop(token);
    expect(sessions.resolve(token)).toBeUndefined();
    expect(sessions.resolve("nope")).toBeUndefined();
  });
});

describe("AuthService.createGuest", () => {
  it("creates a guest account reachable via its session", () => {
    const { auth, sessions, accounts } = setup();
    const { token, account } = auth.createGuest();
    expect(account.id.startsWith("guest:")).toBe(true);
    expect(account.createdAt).toBe(NOW);
    expect(sessions.resolve(token)).toBe(account.id);
    expect(accounts.get(account.id)).toBeTruthy();
  });

  it("gives every guest its own account and its own session", () => {
    const { auth, sessions } = setup();
    const a = auth.createGuest();
    const b = auth.createGuest();
    expect(a.account.id).not.toBe(b.account.id);
    expect(a.token).not.toBe(b.token);
    expect(sessions.resolve(a.token)).toBe(a.account.id);
    expect(sessions.resolve(b.token)).toBe(b.account.id);
  });
});
