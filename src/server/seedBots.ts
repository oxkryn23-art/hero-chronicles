/**
 * The four seeded bot accounts (Aria, Borin, Cleo, Dax) and their two guilds
 * (Iron Vanguard, Dawn Wardens): who they are, whether a server seeds them,
 * and how an operator takes them out of live data.
 *
 * WHY THEY EXIST: a dev stack and the test suites need someone to friend, to
 * report, to see in a guild list. A public server does not - there they are
 * fake players on the ladder and fake guilds in the browser, so a production
 * server starts without them.
 *
 * SEEDING: `shouldSeedBots` - a server with any production signal
 * (seed-salt.ts `productionSignals`: NODE_ENV=production, REQUIRE_SESSION) seeds none. The same signals that refuse DEV_TOOLS, so
 * there is one notion of "a real deployment", not two that can drift.
 *
 * REMOVAL: `planSeedBotRemoval` (read-only) and `removeSeedBots`. A bot is
 * removed through `pruneAccount` (account-delete.ts) - the same purge an
 * account deletion runs, so every store an account touches (friends, DMs,
 * chat authorship, notifications, replays, activity, abuse traces, the
 * event's ladder, sessions, guild membership) is handled by the one list that
 * is already kept complete. A guild a bot led passes to its highest-ranked
 * remaining member (`GuildService.leaveForDeletion`); a guild left with no
 * members is disbanded. A REAL player in a bot's guild therefore keeps the
 * guild, its name, tag and war-Elo, and becomes its leader if they rank
 * highest.
 *
 * WHAT COUNTS AS A SEED BOT: the id is one of the four below AND the stored
 * account says `kind: "bot"`. Both, so neither a renamed id nor a player who
 * somehow had one of those ids can be taken by this.
 */
import { pruneAccount, type PurgeDeps, type PurgeResult } from "../game/account-delete";
import { kindOf } from "../game/accountKind";
import { GUILD_RANK, roleOf } from "../game/guildRoles";
import type { Guild } from "../game/types";
import { productionSignals } from "./seed-salt";

export interface SeedBotDef {
  id: string;
  name: string;
  level: number;
  rating: number;
}

/** The seeded bots, in seeding order. */
export const SEED_BOTS: readonly SeedBotDef[] = [
  { id: "bot:aria", name: "Aria", level: 12, rating: 320 },
  { id: "bot:borin", name: "Borin", level: 9, rating: 240 },
  { id: "bot:cleo", name: "Cleo", level: 15, rating: 560 },
  { id: "bot:dax", name: "Dax", level: 7, rating: 160 },
];

export const SEED_BOT_IDS: ReadonlySet<string> = new Set(SEED_BOTS.map((b) => b.id));


/**
 * Whether this server seeds the bots on a fresh boot (and on a reset). Off
 * with any production signal; on for a dev stack and under test.
 */
export function shouldSeedBots(env: NodeJS.ProcessEnv = process.env): boolean {
  return productionSignals(env).length === 0;
}

/** What `removeSeedBots` needs: the purge's own dependencies plus the guild store to read. */
export interface SeedBotRemovalDeps extends PurgeDeps {
  guildStore: { list(): Guild[]; save(guild: Guild): void };
  /** Force the snapshot to disk after the removal (world.ts flushNow). */
  flush?: () => void;
}

export interface SeedBotGuildPlan {
  id: string;
  name: string;
  tag: string;
  bots: string[];
  /** Members who are not seed bots - real players, kept. */
  others: string[];
  /** "disband" when nobody else is in it; otherwise it stays, with `newLeader` when a bot led it. */
  outcome: "disband" | "keep";
  newLeader: string | null;
}

export interface SeedBotPlan {
  bots: Array<{ id: string; name: string; guildId: string | null; friends: number; requestsIn: number; requestsOut: number }>;
  guilds: SeedBotGuildPlan[];
  /** Guild join requests / invites naming a bot, on guilds the bots are not in. */
  pendingGuildEntries: number;
  /** Real accounts that have a bot as a friend or a pending request. */
  playersWithBotFriendship: number;
  /** Accounts with a seed bot's id that are NOT kind "bot" - never touched, listed so the operator sees them. */
  skipped: Array<{ id: string; reason: string }>;
}

/** A member's rank, the way leaveForDeletion picks an heir (sort is stable: join order breaks ties). */
function roleRank(guild: Guild, id: string): number {
  return GUILD_RANK[roleOf(guild, id)];
}

/** Read-only: what a removal would do, on today's data. */
export function planSeedBotRemoval(deps: Pick<SeedBotRemovalDeps, "accounts" | "guildStore">): SeedBotPlan {
  const plan: SeedBotPlan = { bots: [], guilds: [], pendingGuildEntries: 0, playersWithBotFriendship: 0, skipped: [] };
  for (const def of SEED_BOTS) {
    const a = deps.accounts.get(def.id);
    if (!a) continue;
    if (kindOf(a) !== "bot") {
      plan.skipped.push({ id: a.id, reason: `kind is "${kindOf(a)}", not "bot"` });
      continue;
    }
    plan.bots.push({
      id: a.id,
      name: a.name,
      guildId: a.guildId ?? null,
      friends: a.friends.length,
      requestsIn: a.friendRequestsIn.length,
      requestsOut: a.friendRequestsOut.length,
    });
  }
  const botIds = new Set(plan.bots.map((b) => b.id));

  for (const g of deps.guildStore.list()) {
    const bots = g.memberIds.filter((id) => botIds.has(id));
    const pending = [...(g.joinRequests ?? []), ...(g.invites ?? [])].filter((r) => botIds.has(r.accountId)).length;
    if (bots.length === 0) {
      plan.pendingGuildEntries += pending;
      continue;
    }
    plan.pendingGuildEntries += pending;
    const others = g.memberIds.filter((id) => !botIds.has(id));
    let newLeader: string | null = null;
    if (others.length > 0 && botIds.has(g.leaderId)) {
      newLeader = [...others].sort((x, y) => roleRank(g, y) - roleRank(g, x))[0] ?? null;
    }
    plan.guilds.push({ id: g.id, name: g.name, tag: g.tag, bots, others, outcome: others.length === 0 ? "disband" : "keep", newLeader });
  }

  for (const a of deps.accounts.list()) {
    if (botIds.has(a.id)) continue;
    if (
      a.friends.some((id) => botIds.has(id)) ||
      a.friendRequestsIn.some((r) => botIds.has(r.id)) ||
      a.friendRequestsOut.some((r) => botIds.has(r.id))
    ) {
      plan.playersWithBotFriendship += 1;
    }
  }
  return plan;
}

export interface SeedBotRemovalResult {
  plan: SeedBotPlan;
  removed: PurgeResult[];
  pendingGuildEntriesCleared: number;
}

/**
 * Remove every seed bot and what hangs on it. Idempotent: a second run finds
 * nothing and changes nothing.
 */
export function removeSeedBots(deps: SeedBotRemovalDeps): SeedBotRemovalResult {
  const plan = planSeedBotRemoval(deps);
  const botIds = new Set(plan.bots.map((b) => b.id));
  const removed = plan.bots.map((b) => pruneAccount(deps, b.id));

  // A bot's join request or invite on a guild it is NOT in is not membership,
  // so the purge does not see it; it would name a deleted account on that
  // guild's screen for its whole TTL.
  let pendingGuildEntriesCleared = 0;
  for (const g of deps.guildStore.list()) {
    const jr = g.joinRequests ?? [];
    const inv = g.invites ?? [];
    const jr2 = jr.filter((r) => !botIds.has(r.accountId));
    const inv2 = inv.filter((r) => !botIds.has(r.accountId));
    const cut = jr.length - jr2.length + (inv.length - inv2.length);
    if (cut > 0) {
      if (g.joinRequests) g.joinRequests = jr2;
      if (g.invites) g.invites = inv2;
      deps.guildStore.save(g);
      pendingGuildEntriesCleared += cut;
    }
  }
  deps.flush?.();
  return { plan, removed, pendingGuildEntriesCleared };
}
