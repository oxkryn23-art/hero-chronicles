/**
 * Auth — session-scoped accounts for the web.
 *
 *   createGuest()  -> a fresh `guest:<uuid>` account + a session token. The
 *                     account is reachable through that session token; the
 *                     client keeps it so a returning player resumes it.
 *
 * Sessions + accounts are in-memory (persisted by the snapshot).
 */

import { randomUUID } from "node:crypto";
import { createAccount } from "./config";
import type { Clock } from "./clock";
import type { AccountRepository, BanStore, SessionStore } from "./repository";
import type { Account, GameConfig } from "./types";

export interface AuthServiceDeps {
  accounts: AccountRepository;
  sessions: SessionStore;
  bans: BanStore;
  clock: Clock;
  config: GameConfig;
}

export interface AuthResult {
  token: string;
  account: Account;
}

export class AuthService {
  constructor(private readonly deps: AuthServiceDeps) {}

  /** Start a guest account: a fresh account + a session token. */
  createGuest(): AuthResult {
    const uuid = randomUUID();
    const account = createAccount(
      `guest:${uuid}`,
      this.deps.clock.now(),
      this.deps.config,
      undefined,
      `Guest-${uuid.slice(0, 4)}`,
    );
    this.deps.accounts.save(account);
    return { token: this.deps.sessions.create(account.id), account };
  }
}
