/**
 * Redeem codes — a small operator-managed store of promo/giveaway codes that
 * grant a fixed reward once per account. There is no player-facing way to
 * CREATE a code; the operator adds/removes them via the admin CLI (mirroring
 * scripts/admin.ts's `ban`/`chatban` subcommands — see `addcode`/`removecode`),
 * and players redeem one through the Event window's existing "Redeem a Code"
 * box (previously a disclosed no-op; this is the real backend behind it).
 *
 * A code is matched case-insensitively (stored + compared as trimmed/uppercase).
 * Redeeming applies the reward directly to the account (gold/scrolls/
 * premiumScrolls/energy/items — the same currencies an admin grant can give,
 * same clamp-at-0 convention as `admin.ts`), records the code on
 * `account.redeemedCodes` so it can never be reused by that account, and bumps
 * the code's own use counter (for an optional `maxUses` cap — e.g. a
 * first-1000-players giveaway).
 *
 * In-memory + `Persistable`, like every other store here.
 */

import { regenerate } from "./energy";
import type { Clock } from "./clock";
import { TrackedStore } from "./repository";
import type { AccountRepository, Persistable } from "./repository";
import { RunError, type Account, type GameConfig } from "./types";

export interface RedeemCodeReward {
  gold?: number;
  scrolls?: number;
  premiumScrolls?: number;
  /** May push energy above the cap (same as an admin grant — intentional). */
  energy?: number;
  /** Item id -> quantity. */
  items?: Record<string, number>;
}

export interface RedeemCodeDef {
  /** Normalized (trimmed + uppercased) — the only form ever stored/compared. */
  code: string;
  reward: RedeemCodeReward;
  /** Undefined = unlimited total redemptions across all accounts. */
  maxUses?: number;
  uses: number;
  /** Ms epoch; undefined = never expires. */
  expiresAt?: number;
  createdAt: number;
}

const clamp0 = (n: number) => (n < 0 ? 0 : n);

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export class RedeemCodeStore extends TrackedStore implements Persistable {
  private readonly codes = new Map<string, RedeemCodeDef>();

  add(
    code: string,
    reward: RedeemCodeReward,
    opts: { maxUses?: number; expiresAt?: number },
    now: number,
  ): RedeemCodeDef {
    this.touch();
    const norm = normalizeCode(code);
    const def: RedeemCodeDef = {
      code: norm,
      reward,
      uses: 0,
      createdAt: now,
      ...(opts.maxUses !== undefined ? { maxUses: opts.maxUses } : {}),
      ...(opts.expiresAt !== undefined ? { expiresAt: opts.expiresAt } : {}),
    };
    this.codes.set(norm, def);
    return def;
  }

  remove(code: string): boolean {
    this.touch();
    return this.codes.delete(normalizeCode(code));
  }

  get(code: string): RedeemCodeDef | undefined {
    return this.codes.get(normalizeCode(code));
  }

  recordUse(code: string): void {
    this.touch();
    const def = this.codes.get(normalizeCode(code));
    if (def) def.uses += 1;
  }

  /**
   * Every code's use counter back to 0 - for `resetAllAccounts`, which
   * deletes every account that used one (and with it `redeemedCodes`, the
   * per-account half of the record). Left as it was, a capped code would stay
   * "fully claimed" by players who no longer exist.
   */
  resetUses(): void {
    this.touch();
    for (const def of this.codes.values()) def.uses = 0;
  }

  /** Every code, newest first — the operator's own admin-side listing. */
  list(): RedeemCodeDef[] {
    return [...this.codes.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  serialize(): unknown {
    return [...this.codes.values()];
  }
  hydrate(data: unknown): void {
    this.touch();
    this.codes.clear();
    for (const def of (data as RedeemCodeDef[] | undefined) ?? []) this.codes.set(def.code, def);
  }
}

export interface RedeemServiceDeps {
  accounts: AccountRepository;
  store: RedeemCodeStore;
  clock: Clock;
  config: GameConfig;
}

export class RedeemService {
  constructor(private readonly deps: RedeemServiceDeps) {}

  /** Operator-only: define or overwrite a code (the CLI's own entry point). */
  addCode(
    code: string,
    reward: RedeemCodeReward,
    opts: { maxUses?: number; expiresAt?: number } = {},
  ): RedeemCodeDef {
    if (!code.trim()) throw new RunError("REDEEM_INVALID", "code required");
    return this.deps.store.add(code, reward, opts, this.deps.clock.now());
  }

  /** Operator-only: delete a code (existing redemptions are unaffected). */
  removeCode(code: string): boolean {
    return this.deps.store.remove(code);
  }

  list(): RedeemCodeDef[] {
    return this.deps.store.list();
  }

  redeem(input: { accountId: string; code: string }): { reward: RedeemCodeReward; code: string } {
    const { accounts, store, clock, config } = this.deps;
    const account = accounts.get(input.accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${input.accountId}`);

    const raw = (input.code ?? "").trim();
    if (!raw) throw new RunError("REDEEM_INVALID", "enter a code");
    const norm = normalizeCode(raw);

    const def = store.get(norm);
    if (!def) throw new RunError("REDEEM_NOT_FOUND", "that code doesn't exist");

    // The player's own earlier redemption is checked before the code's state:
    // a code they used and that has expired (or run out) since tells them
    // "already used", which is the answer about THEM, not "expired".
    if (account.redeemedCodes.includes(norm)) {
      throw new RunError("REDEEM_ALREADY_USED", "you already redeemed this code");
    }
    const now = clock.now();
    if (def.expiresAt !== undefined && now >= def.expiresAt) {
      throw new RunError("REDEEM_EXPIRED", "that code has expired");
    }
    if (def.maxUses !== undefined && def.uses >= def.maxUses) {
      throw new RunError("REDEEM_EXHAUSTED", "that code has already been fully claimed");
    }

    // Reconcile energy first so an energy reward lands on top of the true
    // current value (same ordering adminGrant uses).
    regenerate(account, now, config);
    applyReward(account, def.reward);
    account.redeemedCodes = [...account.redeemedCodes, norm];
    store.recordUse(norm);
    // accounts.get() returns a CLONE (InMemoryAccountRepository's own
    // contract) — the mutation above is invisible until explicitly saved back,
    // same as every other mutating service in this codebase (e.g. admin.ts).
    accounts.save(account);

    return { reward: def.reward, code: norm };
  }
}

function applyReward(account: Account, reward: RedeemCodeReward): void {
  if (reward.gold) account.gold = clamp0(account.gold + reward.gold);
  if (reward.scrolls) account.inventory.scrolls = clamp0(account.inventory.scrolls + reward.scrolls);
  if (reward.premiumScrolls) {
    account.inventory.premiumScrolls = clamp0(account.inventory.premiumScrolls + reward.premiumScrolls);
  }
  if (reward.energy) account.energy = clamp0(account.energy + reward.energy); // cap-free, like admin grants
  if (reward.items) {
    for (const [id, qty] of Object.entries(reward.items)) {
      account.inventory.items[id] = clamp0((account.inventory.items[id] ?? 0) + qty);
    }
  }
}
