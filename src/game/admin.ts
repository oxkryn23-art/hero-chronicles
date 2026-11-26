/**
 * Admin grants — operator-only tooling for testing bugs and balancing. NOT a
 * player-reachable path: the only HTTP surface (src/server/admin.ts) is mounted
 * only when ADMIN_SECRET is set, and the primary entry point is the CLI
 * (scripts/admin.ts). Keep it that way — granting resources must never be wired
 * into the game client.
 *
 * Grants are additive (a negative value removes, clamped at 0). XP grants run
 * through the normal progression so level-ups + their rewards apply exactly as
 * in real play. Energy may be pushed past the cap (like quest rewards) — handy
 * for testing long farm sessions.
 */

import type { Clock } from "./clock";
import { regenerate } from "./energy";
import { grantHeroXp, reconcilePlayerLevel } from "./progression";
import { looksLikePublicCode } from "./publicCode";
import type { AccountRepository, BanStore, SessionStore } from "./repository";
import type {
  Account,
  GameConfig,
  HeroInstance,
  HeroLevelUp,
  PlayerLevelUp,
} from "./types";
import { RunError } from "./types";

/** What an operator can grant. All fields optional; additive (negatives remove). */
export interface AdminGrant {
  gold?: number;
  /** May push energy above the cap (intentional, for testing). */
  energy?: number;
  scrolls?: number;
  premiumScrolls?: number;
  /** Item id -> delta. */
  items?: Record<string, number>;
  /** Player XP (then level-ups + rewards reconcile as usual). */
  playerXp?: number;
  /** Participation-style XP to one owned hero. */
  heroXp?: { instanceId: string; amount: number };
  /** Add a fresh hero instance from a template id (level defaults to 1). */
  addHero?: { heroId: string; level?: number };
}

/** Audit summary of an applied grant. */
export interface AdminGrantResult {
  accountId: string;
  applied: AdminGrant;
  playerLevelUps: PlayerLevelUp[];
  heroLevelUps: HeroLevelUp[];
  addedHero?: HeroInstance;
  balances: {
    gold: number;
    energy: number;
    scrolls: number;
    premiumScrolls: number;
    playerLevel: number;
    playerXp: number;
  };
}

const clamp0 = (n: number) => (n < 0 ? 0 : n);

/** Unique, readable instance id for an admin-spawned hero (no collisions). */
function nextInstanceId(account: Account, heroId: string): string {
  const taken = new Set(account.heroes.map((h) => h.instanceId));
  let k = 1;
  let id = `admin-${heroId}-${k}`;
  while (taken.has(id)) id = `admin-${heroId}-${++k}`;
  return id;
}

/**
 * Apply an admin grant to an account. Pure domain (mutates the passed account;
 * time is injected). Throws on a bad hero id / unknown hero instance so the CLI
 * gives a clear message instead of silently doing nothing.
 */
export function adminGrant(
  account: Account,
  grant: AdminGrant,
  now: number,
  config: GameConfig,
): AdminGrantResult {

  // Reconcile energy first so a grant lands on top of the true current value.
  regenerate(account, now, config);

  if (grant.gold) account.gold = clamp0(account.gold + grant.gold);
  if (grant.energy) account.energy = clamp0(account.energy + grant.energy); // cap-free on purpose
  if (grant.scrolls) account.inventory.scrolls = clamp0(account.inventory.scrolls + grant.scrolls);
  if (grant.premiumScrolls) {
    account.inventory.premiumScrolls = clamp0(account.inventory.premiumScrolls + grant.premiumScrolls);
  }
  if (grant.items) {
    for (const [id, qty] of Object.entries(grant.items)) {
      account.inventory.items[id] = clamp0((account.inventory.items[id] ?? 0) + qty);
    }
  }

  let playerLevelUps: PlayerLevelUp[] = [];
  if (grant.playerXp) {
    account.playerXp = clamp0(account.playerXp + grant.playerXp);
    playerLevelUps = reconcilePlayerLevel(account, config);
  }

  let heroLevelUps: HeroLevelUp[] = [];
  if (grant.heroXp) {
    const { instanceId, amount } = grant.heroXp;
    const hero = account.heroes.find((h) => h.instanceId === instanceId);
    if (!hero) throw new RunError("UNOWNED_HERO", `unknown hero instance ${instanceId}`);
    heroLevelUps = grantHeroXp(account, [instanceId], amount, config);
  }

  let addedHero: HeroInstance | undefined;
  if (grant.addHero) {
    const { heroId, level: reqLevel } = grant.addHero;
    const template = config.heroes[heroId];
    if (!template) throw new RunError("UNOWNED_HERO", `unknown hero template ${heroId}`);
    const level = Math.min(config.heroLevel.maxLevel, Math.max(1, reqLevel ?? 1));
    addedHero = {
      instanceId: nextInstanceId(account, heroId),
      heroId,
      level,
      xp: 0,
      unlockedSpells: 1, // same as summons; unlocking 2/3 is the Gold sink
    };
    account.heroes.push(addedHero);
  }

  return {
    accountId: account.id,
    applied: grant,
    playerLevelUps,
    heroLevelUps,
    ...(addedHero ? { addedHero } : {}), // omit when nothing added (exactOptionalPropertyTypes)
    balances: {
      gold: account.gold,
      energy: account.energy,
      scrolls: account.inventory.scrolls,
      premiumScrolls: account.inventory.premiumScrolls,
      playerLevel: account.playerLevel,
      playerXp: account.playerXp,
    },
  };
}

/**
 * Orchestration seam for admin grants (mirrors GameService): load -> grant ->
 * save. No idempotency — this is a manual operator action, not a retry path.
 */
export interface AccountLookupResult {
  /** Which key matched — so an operator can tell a code hit from a name hit. */
  matchedBy: "code" | "name";
  accountId: string;
  publicCode: string | null;
  name: string;
  playerLevel: number;
  guildId: string | null;
  banned: boolean;
}

export class AdminService {
  constructor(
    private readonly deps: {
      accounts: AccountRepository;
      bans: BanStore;
      clock: Clock;
      config: GameConfig;
      /** Drops a banned account's live sessions. */
      sessions?: SessionStore;
    },
  ) {}

  grant(accountId: string, grant: AdminGrant): AdminGrantResult {
    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);
    const result = adminGrant(account, grant, this.deps.clock.now(), this.deps.config);
    this.deps.accounts.save(account);
    return result;
  }

  /**
   * Ban / unban ONE account by id.
   *
   * Unknown ids are rejected rather than recorded: banning a typo would report
   * success, ban nobody, and leave a plausible-looking audit line behind.
   */
  setAccountBan(
    accountId: string,
    banned: boolean,
  ): {
    accountId: string;
    accountName: string;
    banned: boolean;
    sessionsDropped: number;
  } {
    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);

    if (banned) this.deps.bans.banAccount(account.id);
    else this.deps.bans.unbanAccount(account.id);

    // A ban that leaves the offender playing until their next request is not a
    // ban. The /api/* middleware already drops a banned session at the door,
    // but only when one arrives — this closes the window explicitly.
    const sessionsDropped = banned ? (this.deps.sessions?.dropByAccount(account.id) ?? 0) : 0;

    return {
      accountId: account.id,
      accountName: account.name,
      banned,
      sessionsDropped,
    };
  }

  /**
   * Find an account by the code a player quoted, or by an exact name.
   *
   * Both keys, because they answer different questions. The code is what the
   * PLAYER can give you from their own profile screen. The name is what a
   * THIRD PARTY gives you when they report someone — and that person does not
   * have the code. Closing "cannot find an account by name" therefore needs
   * both, not just the new identifier.
   *
   * Read-only by construction: it returns enough to act on and nothing that
   * is not already visible elsewhere (a public profile shows name, level and
   * guild; the ban flag is the operator's own business).
   */
  lookup(query: string): AccountLookupResult | null {
    const q = query.trim();
    if (!q) return null;

    // Try the code first: it is unambiguous, and a name that happens to look
    // like a code is far less likely than the reverse.
    const byCode = looksLikePublicCode(q) ? this.deps.accounts.findByPublicCode(q) : undefined;
    const found = byCode ?? this.deps.accounts.findByName(q);
    if (!found) return null;

    return {
      matchedBy: byCode ? "code" : "name",
      accountId: found.id,
      publicCode: found.publicCode ?? null,
      name: found.name,
      playerLevel: found.playerLevel,
      guildId: found.guildId ?? null,
      banned: this.deps.bans.isAccountBanned(found.id),
    };
  }

  /** List current bans (operator inspection). */
  listBans(): { accounts: string[] } {
    return this.deps.bans.list();
  }

  /**
   * Read-only lookup for the clear-avatar admin action: reports which file
   * (if any) an account currently has set — WITHOUT mutating it. Nulling the
   * account's own pointer is `GameService.setAvatarFile({accountId, file:
   * null})` (the same method the player's own self-service "remove my
   * photo" path already uses); deleting the file itself from disk is the
   * route's job (I/O stays out of this layer, same reasoning as
   * GameService.setAvatarFile's own doc comment). `previousFile: null` for
   * an account with no avatar is a normal, non-error result — the route
   * treats it as a no-op, not a failure.
   */
  clearAvatarFile(accountId: string): { accountId: string; previousFile: string | null } {
    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);
    return { accountId, previousFile: account.avatarFile ?? null };
  }

  /** Whether an account of this id exists - for routes that act on an id held elsewhere (the chat mute). */
  accountExists(accountId: string): boolean {
    return this.deps.accounts.get(accountId) !== undefined;
  }

  /**
   * Take an account's name away (a moderation action, beside the chat mute):
   * the name is replaced AT ONCE by a neutral one built from the account's
   * public code (`Player7K2M9QXA`), so it leaves every list and leaderboard
   * now, and the web asks the player for a new name on their next load, as on
   * first entry, with no rename cooldown (`nameForced`). The name taken is
   * remembered on the account and `setName` refuses it, so the player cannot
   * simply type it back. Another account may still choose it - force that one
   * too. Chat messages already sent keep the old name (`rmchat` removes them).
   */
  forceRename(accountId: string): { accountId: string; previousName: string; name: string } {
    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);
    const code = (account.publicCode ?? accountId.replace(/[^A-Za-z0-9]/g, "").slice(-8)).replace(/-/g, "");
    let name = `Player${code}`;
    for (let k = 1; this.deps.accounts.findByName(name) && this.deps.accounts.findByName(name)!.id !== accountId; k++) {
      name = `Player${code.slice(0, 7)}${k}`;
    }
    const previousName = account.name;
    const refused = new Set(account.refusedNames ?? []);
    if (previousName.toLowerCase() !== name.toLowerCase()) refused.add(previousName.toLowerCase());
    account.name = name;
    account.nameForced = true;
    account.refusedNames = [...refused];
    this.deps.accounts.save(account);
    return { accountId, previousName, name };
  }
}
