/**
 * Server-side "world": the in-memory state the API reads and mutates. The human
 * player is one demo account ("Player"); a handful of seeded bot accounts make
 * the social/competitive systems (guilds, friends, PvP) demoable on the web.
 *
 * Both battle paths hit the real energy + reward pipeline: autoplay (/api/runs)
 * in one shot, and interactive manual battles (/api/battles via ManualBattles).
 */

import { DailyShopService } from "../game/dailyShop";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../game/config";
import { AdminService } from "../game/admin";
import { systemClock } from "../game/clock";
import { autoUnlockCountForLevel } from "../game/heroes";
import {
  InMemoryAccountRepository,
  InMemoryBanStore,
  InMemoryGuildStore,
  InMemoryIdempotencyStore,
  InMemorySessionStore,
  SESSION_ACTIVE_WINDOW_MS,
} from "../game/repository";
import { GameService } from "../game/service";
import { AuthService } from "../game/auth";
import { duplicateGuildTags, GuildService } from "../game/guild";
import { FriendService } from "../game/friend";
import { NotificationStore } from "../game/notify";
import { ChatService, ChatStore } from "../game/chat";
import { AbuseService, AbuseStore, type RaisedFlag } from "../game/abuse";
import { DmService, DmStore } from "../game/dm";
import { ReportService, ReportStore, type FlaggedAccount } from "../game/report";
import { RedeemService, RedeemCodeStore } from "../game/redeem";
import { ReleasedNameStore } from "../game/releasedNames";
import { ReplayStore } from "../game/replay";
import { OfficialSceneStore } from "../game/official-scene";
import { adoptReleaseScenes, readReleaseScenes } from "./releaseScenes";
import { CasualPvpService, type CasualSettlement } from "../game/pvp-casual";
import { LivePvpService } from "../game/pvp-live";
import { auditMinigameReview } from "./minigameReview";
import { LeaderboardService } from "../game/leaderboard";
import { GoodsShopService } from "../game/goodsShop";
import type { GameConfig } from "../game/types";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Persistence } from "./persistence";
import { ActivityStore } from "../game/activity";
import { TrialService, TrialStore } from "../game/trial";
import { refundAbandonedBattles } from "../game/open-battles";
import { CrashReporter } from "./crash";
import { isRegisteredPlayer } from "../game/accountKind";
import { ONLINE_WINDOW_MS, countSeenAccounts } from "../game/presence";
import { AdminAuditLog, validateAuditLog } from "./audit";
import { BACKUP_DIR, restoreHint, SnapshotBackups } from "./backup";
import { AccountPruner } from "./prune";
import { resolveSeedSalt } from "./seed-salt";
import { resolveDevTools, resolveShopShowcase } from "./devTools";
import { loadEnvFile } from "./env";
import { removeSeedBots as removeSeedBotsFrom, planSeedBotRemoval, SEED_BOTS, shouldSeedBots, type SeedBotPlan, type SeedBotRemovalResult } from "./seedBots";

// Load a gitignored `.env` (secrets) before anything reads process.env. Real env wins.
loadEnvFile();

/**
 * Whether the dev tools are on (devTools.ts: only "1"/"true", and never next
 * to a production signal). Resolved here, after `.env`, and exported so
 * index.ts reads the same answer instead of parsing the variable again.
 */
export const DEV_TOOLS = resolveDevTools();

/**
 * The server's config. Identical to DEFAULT_CONFIG except for what only a
 * deployment knows, which therefore cannot live in config.ts — that file is
 * imported by the web client: the RNG salt (a server-only secret, ./seed-salt),
 * which refuses to boot without a value when this looks like a real deployment.
 */
export const config: GameConfig = {
  ...DEFAULT_CONFIG,
  seedSalt: resolveSeedSalt(),
};
export const DEMO_ACCOUNT_ID = "demo";

const accounts = new InMemoryAccountRepository();
const guildStore = new InMemoryGuildStore();
const idempotency = new InMemoryIdempotencyStore<unknown>();
const casualMatches = new InMemoryIdempotencyStore<CasualSettlement>();
export const clock = systemClock;

// Capped ring-buffer store of in-app notifications. Persistable. (The battle
// replays are below DATA_DIR: they keep their own files.)
export const notifications = new NotificationStore(config.notify.max);
/**
 * Where this module keeps everything on disk: the snapshot, uploaded avatars,
 * the review log, the admin audit log.
 *
 * Same default persistence.ts uses, with one exception. Importing this module
 * boots it — every test that imports index.ts or this file does — and a test that boots it
 * must not be pointed at the developer's OWN `.data`. It
 * was already loading their 5MB snapshot and flushing over it; since the
 * snapshot became one file per store, the first such boot also MIGRATES that
 * directory, which is not something a unit test gets to do.
 * So under Vitest, with no DATA_DIR of its own, this is a throwaway directory.
 *
 * A test that wants a real directory (reset.test.ts, money-flush.test.ts) sets
 * DATA_DIR before importing, and that still wins.
 */
const DATA_DIR =
  process.env.DATA_DIR ??
  (process.env.VITEST
    ? mkdtempSync(join(tmpdir(), "hc-test-data-"))
    : join(process.cwd(), ".data"));
/**
 * Single source of truth for where uploaded avatars live on disk. Exported
 * (not just derived twice) because two independent places need the EXACT
 * same path: index.ts's own upload/serve routes, and admin.ts's clear-avatar
 * action (which deletes a file here) — if those ever derived it separately
 * and drifted, clear-avatar would silently delete nothing while `GET /api/
 * avatars/:file` kept serving the "removed" photo from the real directory.
 */
export const AVATAR_DIR = join(DATA_DIR, "avatars");
/**
 * Battle replays: one file per account in `<DATA_DIR>/replays/`, written when
 * a battle ends, NOT a snapshot store - as one, every finished battle rewrote
 * all of them on the next 3-second flush (replay.ts says why). The old
 * `state-stores/replays.json` is moved in at boot, after the snapshot's load.
 */
export const replays = new ReplayStore({
  dir: join(DATA_DIR, "replays"),
  maxPerAccount: config.replay.maxPerAccount,
  maxAgeMs: config.replay.maxAgeDays * 24 * 60 * 60 * 1000,
  now: () => clock.now(),
});
const chatStore = new ChatStore(config.chat.max);
// Private messages between friends (dm.ts). Persistable.
const dmStore = new DmStore(config.dm.maxPerConversation);
const reportStore = new ReportStore(config.reports.max);
// Operator-defined promo/giveaway codes (added via the admin CLI, redeemed once
// per account through the Event window's "Redeem a Code" box). Persistable.
const redeemStore = new RedeemCodeStore();
// Names of deleted accounts, held before anyone may take them (releasedNames.ts).
// Written by every account deletion, read by the name route.
export const releasedNames = new ReleasedNameStore(() => clock.now(), config.account.deletedNameHoldMs);
// Sprite Lab authored battle scenes (server-synced so every port/browser sees
// them). Persistable.
export const officialScenes = new OfficialSceneStore();

// A battle reads the published scenes for its waves on every server, not only
// on a DEV_TOOLS one (scene-dungeon.ts). Until 2026-10-18 they were read only
// with DEV_TOOLS, so the live game fielded the config's waves on the scenes'
// maps and slots - and its lich stood alone and never raised anyone.
export const game = new GameService({ accounts, idempotency, clock, config, officialScenes, notify: notifications });
// Exported for ManualBattles' sweep only: a settled battle's records live half
// here and half in that class, as the SAME objects, so only something holding
// both can actually free them. See ManualBattlesOpts.idempotency.
export { idempotency };
// Operator banlist (accounts). Enforced at sign-in + the
// session middleware. In-memory (cleared on restart, like everything).
export const bans = new InMemoryBanStore();
// The account repository, for the routes that read accounts directly.
export const accountsRepo = accounts;
// Web sessions: the x-session header resolves to an account id. Guest sign-up
// mints a session token here. In-memory (cleared on restart, like everything).
export const sessions = new InMemorySessionStore();
export const auth = new AuthService({ accounts, sessions, bans, clock, config });
export const guilds = new GuildService({
  accounts, guilds: guildStore, clock, config, notify: notifications, presence: sessions,
  // `abuse` is made below; a war asks only when it is declared.
  linked: (a, b) => abuse.linkedVia(a, b).length > 0,
});
export const friends = new FriendService({ accounts, clock, config, notify: notifications, presence: sessions });
// Arena PvP modes. The old async ladder (attack a defense snapshot) has been
// fully removed; `casual` is vs an NPC mirror team for Gold+XP, `live` is the
// ranked realtime queue where both players are actually connected.
// Both Arena modes draw their map from the published scenes (arenaMap.ts).
// A minigame answered faster than a person can (minigame.ts humanFloorOf) is
// no pass; a PATTERN of such times, or times too even for a hand
// (minigameReviewPattern), marks the account for review: the admin audit log
// gets a line per such result and the anti-abuse review lists the account
// (server/minigameReview.ts). A person looks; nothing is banned automatically.
// (auditLog and abuse are declared below; the sink only runs once a match is
// under way.)
export const minigameReview = auditMinigameReview(
  { result: (...a) => auditLog.result(...a), nextRid: () => auditLog.nextRid() },
  { minigameInhuman: (flag) => abuse.minigameInhuman(flag) },
);
export const casualPvp = new CasualPvpService({ accounts, idempotency: casualMatches, clock, config, replays, arenaScenes: officialScenes, minigameReview });
// The queue bot, "Training Bot" (pvp-live.ts, QueueBotConfig): a player nobody
// pairs with meets it after config.pvp.live.queueBot.afterMs (20 s) for an
// unranked training match - on every server since 2026-10-28. A DEV_TOOLS server sends it after 6 s, so every live part of ranked can
// be seen alone without the wait.
export const livePvp = new LivePvpService({
  accounts, clock, config, replays, notify: notifications,
  queueBot: DEV_TOOLS ? { ...config.pvp.live.queueBot, afterMs: 6_000 } : config.pvp.live.queueBot,
  arenaScenes: officialScenes,
  minigameReview,
  // `abuse` is made below; the call comes only once a match settles.
  linked: (a, b) => abuse.linkedVia(a, b).length > 0,
});

export const leaderboard = new LeaderboardService({ accounts, guilds: guildStore, config });
/**
 * Anti-abuse review (abuse.ts): hashed addresses and device ids per account,
 * and the patterns it marks. It never acts on anything - a marked account is
 * written to `<DATA_DIR>/abuse-flags.log` (one JSON line, hashes only, never
 * an address) and listed by GET /api/admin/abuse for the operator to look at.
 *
 * The hashing key: ABUSE_SALT when set, otherwise derived from SEED_SALT (the
 * server-only secret every deployment already has - seed-salt.ts refuses a
 * real one without it), so a deployment needs no new secret for this.
 */
const abuseStore = new AbuseStore();
const abuseLog = join(DATA_DIR, "abuse-flags.log");
export const abuse = new AbuseService({
  store: abuseStore,
  clock,
  config,
  accounts,
  salt: process.env.ABUSE_SALT?.trim() || createHmac("sha256", config.seedSalt).update("abuse-address-hash-v1").digest("hex"),
  sink: {
    raised(flag: RaisedFlag) {
      console.warn(`[abuse] marked for review: ${flag.reason} - ${flag.accounts.join(", ")} - ${flag.detail}`);
      try {
        mkdirSync(DATA_DIR, { recursive: true });
        appendFileSync(abuseLog, `${JSON.stringify({ ...flag, at: new Date(flag.at).toISOString() })}\n`, "utf8");
      } catch (e) {
        console.error("[abuse] could not write the review log", e);
      }
    },
  },
});
abuse.startPruning();

/**
 * What each account did, for the admin panel (src/game/activity.ts): its fights,
 * purchases, claimed rewards, renames and the operator's actions on it. Written
 * by one middleware in index.ts; read only by the admin inspector.
 */
export const activity = new ActivityStore();
activity.startPruning();
livePvp.setResultObserver((r) => abuse.pvpResult(r));


/**
 * The launch event (trial.ts): its own store (the event, the ladder, the
 * exclusions), the live match service's trial matches (pvp-live.ts), the
 * anti-abuse link (no reward between accounts on one address or device) and
 * the activity log. TRIAL_STARTS_AT in the env opens an event on boot; the
 * operator can also start one from the admin panel or the CLI.
 */
const trialStore = new TrialStore();
export const trial = new TrialService({
  store: trialStore,
  accounts,
  clock,
  config,
  notify: notifications,
  linked: (a, b) => abuse.linkedVia(a, b).length > 0,
  activity: (accountId, e) => activity.record(accountId, { kind: "battle", ...e }),
});
livePvp.setTrial({
  requireOpen: (id) => trial.requireOpen(id),
  settle: (r) => trial.settle(r),
  linked: (a, b) => abuse.linkedVia(a, b).length > 0,
});
export const chat =new ChatService({ accounts, bans, store: chatStore, clock, config, onTempMute: (id) => abuse.chatMuted(id) });
export const dm = new DmService({ accounts, bans, store: dmStore, chatMutes: chatStore, clock, config });

/**
 * Where a flagged account is written for the operator to review BY HAND: one
 * JSON line appended to `<DATA_DIR>/flagged-accounts.log`, plus a console line
 * so it shows up in the server output too. Nothing automated ever acts on it —
 * that is deliberate (see report.ts's own header).
 */
const flaggedLog = join(DATA_DIR, "flagged-accounts.log");
export const reports = new ReportService({
  accounts, bans, store: reportStore, clock, config,
  sink: {
    flagged(entry: FlaggedAccount) {
      const line = JSON.stringify({ at: new Date(entry.lastAt).toISOString(), ...entry });
      console.warn(`[reports] FLAGGED for manual review: ${entry.name} (${entry.accountId}) — ${entry.reporters} reports`);
      try {
        mkdirSync(DATA_DIR, { recursive: true });
        appendFileSync(flaggedLog, `${line}\n`, "utf8");
      } catch (e) {
        console.error("[reports] could not write the review log", e);
      }
    },
  },
});
export const redeem = new RedeemService({ accounts, store: redeemStore, clock, config });

export const admin = new AdminService({
  accounts,
  bans,
  clock,
  config,
  sessions,
});


// The Daily Shop's shelf: one per account and UTC day, rolled here
// (dailyShop.ts) at the production odds - on a dev server too. The showcase
// spread only with DAILY_SHOP_SHOWCASE=1 on a dev-tools server (devTools.ts).
export const dailyShop = new DailyShopService({ accounts, clock, config, showcase: resolveShopShowcase(DEV_TOOLS) });

// The shop's goods for Gold (goodsShop.ts): the energy refill, the premium
// scroll, the autoplay unlock.
export const goodsShop = new GoodsShopService({ accounts, clock, config });


// --- seeding (runs ONLY on a fresh boot; a persisted snapshot wins otherwise) -

/** Create a bot opponent: a named account at `level`, with leveled heroes + a rating.
 *  Exported for the dev social fixtures (dev-social.ts), which make their fake
 *  players the same way. */
export function seedBot(id: string, name: string, level: number, rating: number): void {
  // Handed a team explicitly. A real account now starts EMPTY and opens ten
  // scrolls (the tutorial) — a bot never runs a tutorial and must be able to
  // fight the moment it is seeded, so it gets the reference quartet, which is
  // exactly what every account used to be created with.
  const bot = createAccount(id, clock.now(), config, referenceTeam(), name);
  bot.kind = "bot"; // recorded here, where a bot is actually made
  bot.nameSet = true; // bots are pre-named (never hit the web name prompt)
  bot.playerLevel = level;
  bot.pvpRating = rating;
  // A seeded bot's level and Elo already assert it has played; runCounter
  // staying 0 was an inconsistency in the seed data, surfaced by the social
  // gate (a bot founds a guild during seeding). Fixed here rather than by
  // exempting bots from the gate — a security gate with a bypass is worse
  // than seed data that tells the truth.
  bot.runCounter = level;
  // Two seeded bots found a guild below, and founding costs gold like it does
  // for anyone (config.guild.createCostGold) - same reasoning as runCounter.
  bot.gold = config.guild.createCostGold;
  const heroLevel = Math.min(level, config.heroLevel.maxLevel);
  for (const hero of bot.heroes) {
    hero.level = heroLevel;
    hero.unlockedSpells = autoUnlockCountForLevel(heroLevel);
  }
  accounts.save(bot);
}

/** Set a guild's war-Elo directly (seed value). */
function setGuildElo(guildId: string, elo: number): void {
  const g = guildStore.get(guildId);
  if (g) {
    g.elo = elo;
    guildStore.save(g);
  }
}

/**
 * Whether this server seeds the demo account, the four bots and their guilds
 * (seedBots.ts `shouldSeedBots`): never with a production signal
 * (NODE_ENV=production, REQUIRE_SESSION). A public
 * server starts EMPTY - the launch's "first boot" - and so does its reset.
 * The demo account goes with them: it is the no-session fallback of a
 * DEV_TOOLS server without REQUIRE_SESSION (index.ts), which a production
 * server can never be.
 */
export const SEEDS_DEV_WORLD = shouldSeedBots();

function seedFreshWorld(): void {
  if (!SEEDS_DEV_WORLD) return;
  // The human player, with a little starting Gold so sinks are usable on the demo.
  // Also handed a team: this is the no-session dev fallback, and it has to be
  // playable on boot rather than parked in front of the tutorial.
  const player = createAccount(DEMO_ACCOUNT_ID, clock.now(), config, referenceTeam(), "Player");
  // Server plumbing (the no-session fallback), not a participant: off the
  // public ladder and out of the registered-player count.
  player.kind = "infra";
  player.gold = 5000;
  player.nameSet = true; // the dev/no-session demo account is pre-named
  accounts.save(player);

  // Bots near the ~200 Elo baseline (Cleo at 560 is outside the ±300 matchmaking).
  for (const b of SEED_BOTS) seedBot(b.id, b.name, b.level, b.rating);

  // Two pre-made guilds (Iron Vanguard, Dawn Wardens) with seeded war-Elo.
  const ironVanguard = guilds.create({ accountId: "bot:cleo", name: "Iron Vanguard", tag: "IRON" });
  guilds.join({ accountId: "bot:aria", guildId: ironVanguard.id });
  setGuildElo(ironVanguard.id, 360);

  const dawnWardens = guilds.create({ accountId: "bot:borin", name: "Dawn Wardens", tag: "DAWN" });
  guilds.join({ accountId: "bot:dax", guildId: dawnWardens.id });
  setGuildElo(dawnWardens.id, 240);

  // A pending friend request waiting for the player (Dax -> Player).
  friends.sendRequest({ accountId: "bot:dax", toId: DEMO_ACCOUNT_ID });
}

/**
 * Everything that goes into the snapshot, named. Exported so a test can check
 * the real set rather than a copy of it — every store here has to carry a dirty
 * flag or the flush silently stops writing it, and a list retyped in a test
 * would keep passing after somebody adds the next store.
 *
 * `idempotency` is deliberately NOT here, the same way `casualMatches` never
 * was. Every key it holds is a UUID minted immediately before the call that
 * uses it and kept nowhere afterwards: `battleId` and `farmId` are generated
 * server-side one line above the call, and the web client builds its `runId` /
 * `summonId` / `claimId` inside the request body and never stores them. So a
 * key cannot reach the server a second time once its request is done, and a
 * key that survives a restart is a key nobody can ever present again.
 * Persisting it stored 2.0MB — 40% of the snapshot — that no restart could
 * use. What the store still does, in memory, is make a DUPLICATE DELIVERY of
 * one request apply once, and that window is the lifetime of the request.
 *
 * This is not a durable double-action guard; every action that must survive
 * a restart dedupes on a key stored on the account itself.
 */
export const SNAPSHOT_STORES = {
  accounts,
  guilds: guildStore,
  sessions,
  bans,
  notifications,
  chat: chatStore,
  dm: dmStore,
  reports: reportStore,
  redeemCodes: redeemStore,
  releasedNames,
  officialScenes,
  abuse: abuseStore,
  activity,
  trial: trialStore,
};

// Load a persisted snapshot; seed only if this is a fresh boot; then auto-flush.
const persistence = new Persistence(SNAPSHOT_STORES, {
  file: join(DATA_DIR, "state.json"),
  restoreHint: restoreHint(BACKUP_DIR),
});
/**
 * Rotating local backups. The boot copy is taken AFTER a successful load and
 * BEFORE persistence.start(), so it captures the last known-good state before
 * this process writes anything — that is what makes it an undo for a bad
 * deploy. A fresh boot has nothing to copy, so it takes none.
 */
export const backups = new SnapshotBackups({
  // The snapshot is one file per store now, so the copy is assembled rather
  // than read: a backup stays the single combined document it has always been,
  // which is what keeps every existing copy restorable.
  sourceFile: persistence.storeDir,
  readSource: () => persistence.diskSnapshotJson(),
  dir: BACKUP_DIR,
});

/**
 * Admin audit log. Its own file, NOT part of the snapshot: restoring a
 * snapshot rolls state back, and rolling an audit log back would erase exactly
 * the records covering whatever made you restore. It gets copied by the same
 * rotation instead, into a subdirectory of BACKUP_DIR — and a restore only
 * ever reads those copies, never writes over the live log.
 */
export const auditLog = new AdminAuditLog({ dir: DATA_DIR });

/**
 * Removes accounts that were created and then never touched (server/prune.ts).
 *
 * Started below alongside the backups, behind the same UNDER_TEST gate — a test
 * that boots this module must not have a timer quietly deleting its fixtures.
 */
const purgeDeps = {
  accounts,
  sessions,
  idempotency,
  replays,
  notifications,
  chat: chatStore,
  dm: dmStore,
  bans,
  guilds,
  abuse,
  activity,
  trial,
  releasedNames,
};

export const accountPruner = new AccountPruner({ ...purgeDeps, clock, reports });

/**
 * Everything `deleteAccount` needs, in one place so the player's own route and
 * the operator's admin route cannot end up wired to different sets of checks.
 */
export const accountDeleteDeps = {
  ...purgeDeps,
  reports,
  livePvp,
};

const auditBackups = new SnapshotBackups({
  sourceFile: auditLog.path,
  // a log no admin action has written yet is an empty log, not a failed backup
  readSource: () => auditLog.readForBackup(),
  dir: join(BACKUP_DIR, "audit"),
  prefix: "admin-audit",
  ext: "jsonl",
  validate: validateAuditLog,
});


/**
 * Not under vitest. Importing this module boots a real world, and every test
 * that imports index.ts or this file does so — without this guard `npm test` would write
 * boot backups for each of them. Their own tests construct SnapshotBackups
 * directly, so nothing about the backup logic goes untested.
 *
 * The admin router's unit tests no longer come through here: admin.ts used to
 * value-import AVATAR_DIR and accountDeleteDeps from this module, and now gets
 * both passed in by index.ts (admin.test.ts fails to load if that import
 * comes back).
 */
const UNDER_TEST = !!process.env.VITEST;

/**
 * Says what the server was doing when it died or stopped answering.
 *
 * It lives HERE rather than in index.ts because the counts it reports come
 * from these stores, and `crash.ts` must not import them — it is installed
 * before anything else and a cycle would be the first thing to break. The
 * probes are passed in as closures instead, and the reporter wraps every one
 * of them: a store that throws while being counted must not cost the report.
 *
 * `flushNow` is handed over as the flush, so a crash finally writes the state
 * it was holding. It did not before: `beforeExit` (where the shutdown flush
 * lives) does NOT fire on an uncaught exception, so every crash silently threw
 * away up to one flush interval.
 */
export const crashReporter = new CrashReporter({
  dir: DATA_DIR,
  counts: () => ({
    battlesInProgress: liveBattleCount?.() ?? 0,
    rankedMatches: livePvp.matchCount(),
    activeSessions: sessions.countActive(SESSION_ACTIVE_WINDOW_MS),
  }),
  flush: () => persistence.flush({ full: true }),
});

/**
 * How many manual battles are in memory. Set by index.ts, which owns the
 * `ManualBattles` instance — a function rather than an import because the
 * dependency runs the other way (index.ts imports this module).
 */
let liveBattleCount: (() => number) | undefined;
export function reportLiveBattleCount(fn: () => number): void {
  liveBattleCount = fn;
}

if (!persistence.load()) {
  seedFreshWorld();
} else if (!UNDER_TEST) {
  backups.backupNow("boot"); // never throws — a failed backup must not stop the server
}
// Replays left the snapshot (2026-10-28): its old store file - a data dir from
// before, or one a restored `state.json` was just migrated into - goes into
// the per-account files and is renamed, never deleted. Backups do not hold
// replays any more (they are copies of the snapshot): docs/RESTORE.md.
replays.migrateLegacy(join(persistence.storeDir, "replays.json"));
// The release's battle scenes (releaseScenes.ts), on every boot after the load
// - a fresh world, a restored backup and a new release alike - and after the
// boot backup, which keeps the data as it was. A release without the file
// does not start.
const sceneAdoption = adoptReleaseScenes(officialScenes, readReleaseScenes());
if (!UNDER_TEST && (sceneAdoption.added.length > 0 || sceneAdoption.replaced.length > 0)) {
  console.log(
    `[boot] battle scenes from the release: added ${sceneAdoption.added.length}, ` +
      `replaced ${sceneAdoption.replaced.length} older, kept ${sceneAdoption.kept.length} the same or newer`,
  );
}
/**
 * Give back the energy for every battle this process cannot possibly hold.
 *
 * Battles live in memory, so anything still claiming to be open after a load
 * belongs to a battle the previous process took with it. Runs BEFORE the server
 * takes traffic, and the result is forced to disk immediately rather than left
 * to the 3s interval: the claims are cleared in the same account write that
 * credits the energy, so a crash before that write lands simply refunds again
 * next time — but a crash AFTER it must not be able to refund twice, and only
 * writing it now closes that window.
 */
const refunded = refundAbandonedBattles(accounts, clock.now(), config);
if (refunded.battles > 0) {
  persistence.flush();
  console.log(
    `[boot] refunded ${refunded.energy} energy across ${refunded.battles} battle(s) ` +
      `lost by the previous process, to ${refunded.accounts} account(s)`,
  );
}

// Guild tags are unique since 2026-11-05 (guild.ts). Older
// duplicates are kept as they are - said here, and listed by
// GET /api/admin/guild-tags, for an admin to decide.
const tagDuplicates = duplicateGuildTags(guildStore.list());
if (tagDuplicates.length > 0 && !UNDER_TEST) {
  console.warn(
    `[boot] guild tags held by more than one guild (kept, nothing renamed): ` +
      tagDuplicates.map((d) => `[${d.tag}] ${d.guilds.map((g) => `${g.name} (${g.id})`).join(" / ")}`).join("; "),
  );
}

/** Guild tags held by more than one guild - read-only, for the operator. */
export function guildTagDuplicates(): ReturnType<typeof duplicateGuildTags> {
  return duplicateGuildTags(guildStore.list());
}

// The launch event (trial.ts): TRIAL_STARTS_AT opens it once; a DEV_TOOLS
// server with none opens one from now, so the Event window has something to
// show on every dev stack. Never under test: a test opens its own.
if (!UNDER_TEST) {
  console.log(`[boot] event: ${trial.openFromEnv(process.env)}`);
  if (DEV_TOOLS && !trialStore.event) {
    const e = trial.adminStart({});
    console.log(`[boot] event: DEV_TOOLS opened ${e.id} (no TRIAL_STARTS_AT)`);
  }
}

persistence.start();
// Installed for tests too: the handlers cost nothing until something throws,
// and a test run is a place where an unhandled rejection currently vanishes.
crashReporter.install();
if (!UNDER_TEST) {
  backups.start();
  accountPruner.start();
  replays.startSweeping(6 * 60 * 60 * 1000);
  // Said at boot because a queue nobody is told about is a queue nobody works.
  // It is not a notification — nothing here can push — but a restart is one
  // more moment the operator finds out without having gone looking.
  const openCases = reports.openCount();
  if (openCases > 0) {
    console.log(`[reports] ${openCases} open case(s) awaiting review — npm run admin -- reports`);
  }
  // A fresh install has no audit log yet — nothing to copy is not a failure,
  // the same as a fresh boot taking no snapshot backup.
  if (existsSync(auditLog.path)) auditBackups.backupNow("boot");
  auditBackups.start();
  auditLog.start();
}

/**
 * Force the snapshot to disk NOW instead of waiting for the 3s interval.
 *
 * For a path whose state must not be lost to the flush interval (a reset,
 * an admin action). Ordinary progress (a battle, a shop purchase, a summon)
 * deliberately does NOT use this.
 *
 * ORDER MATTERS: call it AFTER the state is written and BEFORE the client is
 * answered. Answering first tells the player it is done while a crash can
 * still throw it away.
 *
 * The mechanism is the same one `resetAllAccounts` already uses; flush() is a
 * no-op when nothing changed, so an extra call is cheap.
 */
export function flushNow(): void {
  persistence.flush();
}

/**
 * What `resetAllAccounts` would do on today's data - the dry run. Read-only.
 *
 * `blockers` are the reasons it refuses; `warnings` are what it does not
 * refuse but the operator should know first.
 */
export interface ResetPlan {
  /** Whether the reset re-seeds the dev world (demo + bots + guilds) - never on a production server. */
  seedsDevWorld: boolean;
  wiped: {
    accounts: number;
    players: number;
    bots: number;
    guilds: number;
    sessions: number;
    trialEntries: number;
    trialHistory: number;
    avatarFiles: number;
    /** Stores emptied without a count: chat, DMs, reports, notifications, replays, activity, abuse traces, idempotency. */
    alsoEmptied: string[];
  };
  kept: {
    redeemCodes: number;
    officialScenes: number;
    /** The admin audit log is its own file, never part of the snapshot, and never touched. */
    auditLog: string;
  };
  /** Account-level bans: every account they name is deleted, so they go with it. */
  accountBansDropped: number;
  /** Redeem codes keep existing; their use counters go back to 0 (every redemption belonged to a deleted account). */
  redeemUsesReset: number;
  blockers: string[];
  warnings: string[];
}

function avatarFiles(): string[] {
  try {
    return readdirSync(AVATAR_DIR);
  } catch {
    return [];
  }
}

export function resetPlan(): ResetPlan {
  const all = accounts.list();
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (livePvp.matchCount() > 0) {
    warnings.push(`${livePvp.matchCount()} live ranked match(es) in memory - restart the service right after the reset`);
  }

  return {
    seedsDevWorld: SEEDS_DEV_WORLD,
    wiped: {
      accounts: all.length,
      players: all.filter((a) => isRegisteredPlayer(a)).length,
      bots: all.filter((a) => a.kind === "bot").length,
      guilds: guildStore.list().length,
      sessions: sessions.count(),
      trialEntries: trialStore.entries.size,
      trialHistory: trialStore.history.length,
      avatarFiles: avatarFiles().length,
      alsoEmptied: [
        "chat",
        "dm",
        "reports",
        "notifications",
        "replays",
        "activity",
        "abuse",
        "idempotency",
        "casualMatches",
      ],
    },
    kept: {
      redeemCodes: redeemStore.list().length,
      officialScenes: Object.keys(officialScenes.all()).length,
      auditLog: auditLog.path,
    },
    accountBansDropped: bans.list().accounts.length,
    redeemUsesReset: redeemStore.list().reduce((n, c) => n + c.uses, 0),
    blockers,
    warnings,
  };
}

export class ResetRefusedError extends Error {
  override readonly name = "ResetRefusedError";
  constructor(
    message: string,
    readonly plan: ResetPlan,
  ) {
    super(message);
  }
}

/**
 * Wipe every account (and everything scoped to one) back to a fresh boot —
 * the admin's "throw away all test data" button. Reuses the
 * SAME `hydrate()` every store already has for loading `state.json`: every
 * `hydrate()` clears its own backing Map/Set before repopulating, so calling
 * it with no data IS a reset.
 *
 * In this order, and refusing at the first step that fails:
 *  1. `resetPlan()` - any blocker refuses the reset.
 *  2. The snapshot is flushed and BACKED UP into BACKUP_DIR (the same rotation
 *     as the boot copy). A failed backup refuses the reset: a wipe with no way
 *     back is not one this function performs.
 *  3. The event's ladder and the redeem codes are written to
 *     `<DATA_DIR>/reset-archive/reset-<time>.json`, which outlives the backup
 *     rotation.
 *  4. Every account-scoped store is emptied (the plan lists them), the
 *     uploaded photos are deleted from disk, the event's store is emptied and
 *     re-opened from TRIAL_STARTS_AT as on a first boot.
 *
 * Kept: redeem codes (with their
 * use counters back at 0 - every redemption belonged to a deleted account),
 * the published battle scenes (level design), the admin audit log (its own
 * file, never in the snapshot) and the server's log files.
 *
 * `sessions` IS wiped — mandatory: the request middleware only checks token ->
 * accountId, so a stale session would hit UNKNOWN_ACCOUNT instead of a clean
 * 401 that sends the client back to the landing page.
 *
 * Live state the snapshot does not hold (ranked matches, manual battles in
 * index.ts) still names the old accounts: restart the server right after the
 * reset.
 */
export function resetAllAccounts(): {
  accounts: number;
  guilds: number;
  sessions: number;
  accountBans: number;
  backup: string;
  archive: string;
  plan: ResetPlan;
} {
  const plan = resetPlan();
  if (plan.blockers.length > 0) {
    throw new ResetRefusedError(`reset refused: ${plan.blockers.join("; ")}`, plan);
  }

  persistence.flush({ full: true });
  const backup = backups.backupNow("manual");
  if (!backup.ok) {
    throw new ResetRefusedError(`reset refused: the backup before it failed (${backup.error})`, plan);
  }
  const backupName = "written" in backup ? backup.written : `unchanged since the newest copy in ${BACKUP_DIR}`;

  const at = new Date(clock.now()).toISOString();
  const archiveDir = join(DATA_DIR, "reset-archive");
  mkdirSync(archiveDir, { recursive: true });
  const archive = join(archiveDir, `reset-${at.replace(/[:.]/g, "-")}.json`);
  writeFileSync(
    archive,
    JSON.stringify(
      {
        at,
        why: "resetAllAccounts: the event's ladder and redeem codes as they were before the wipe",
        trial: trialStore.serialize(),
        redeemCodes: redeemStore.serialize(),
      },
      null,
      1,
    ),
    "utf8",
  );

  const counts = {
    accounts: plan.wiped.accounts,
    guilds: plan.wiped.guilds,
    sessions: plan.wiped.sessions,
    accountBans: plan.accountBansDropped,
  };

  accounts.hydrate(undefined);
  guildStore.hydrate(undefined);
  sessions.hydrate(undefined);
  idempotency.hydrate(undefined);
  casualMatches.hydrate(undefined);
  replays.clearAll();
  notifications.hydrate(undefined);
  chatStore.hydrate(undefined);
  dmStore.hydrate(undefined);
  reportStore.hydrate(undefined);
  abuseStore.hydrate(undefined);
  activity.hydrate(undefined);
  trialStore.hydrate(undefined);
  releasedNames.hydrate(undefined);
  redeemStore.resetUses();
  for (const f of avatarFiles()) {
    try {
      unlinkSync(join(AVATAR_DIR, f));
    } catch (e) {
      console.error(`[admin] reset: could not delete the photo ${f}: ${(e as Error).message}`);
    }
  }

  // Account-level bans name deleted accounts only: drop them.
  bans.hydrate({ accounts: [] });

  seedFreshWorld();
  // The event as on a first boot (see the boot block below).
  if (!UNDER_TEST) {
    console.log(`[admin] reset: event: ${trial.openFromEnv(process.env)}`);
    if (DEV_TOOLS && !trialStore.event) trial.adminStart({});
  }
  persistence.flush({ full: true }); // don't wait for the 3s interval — a crash right after would lose the reset

  console.log(
    `[admin] reset-all-accounts: wiped ${counts.accounts} accounts, ${counts.guilds} guilds, ` +
      `${counts.sessions} sessions, ${counts.accountBans} account-level bans, ${plan.wiped.avatarFiles} photos. Backup: ${backupName}. Archive: ${archive}. ` +
      `Kept ${plan.kept.redeemCodes} redeem codes (uses reset), the battle scenes, the audit log. ` +
      (SEEDS_DEV_WORLD ? "Re-seeded the dev world (demo account + bots + guilds)." : "Nothing seeded (production)."),
  );

  return { ...counts, backup: backupName, archive, plan };
}

/** Seed bots (seedBots.ts) as they stand - read-only, for the dry run. */
export function seedBotPlan(): SeedBotPlan {
  return planSeedBotRemoval({ accounts, guildStore });
}

/** Remove the seed bots from live data (seedBots.ts) and flush. */
export function removeSeedBots(): SeedBotRemovalResult {
  return removeSeedBotsFrom({ ...accountDeleteDeps, guildStore, flush: () => persistence.flush({ full: true }) });
}

/** Landing-page counters — REAL: total = registered accounts; live = active sessions. */
export function playerStats(): { total: number; live: number } {
  // Every human-created account, connected or not — a trial is still someone
  // who showed up. The old id test also missed some account id shapes
  // entirely, which quietly undercounted.
  // `project` rather than `list`: this reads one field and counts. The clone
  // `list()` performs was the whole cost of the landing page's own endpoint —
  // 7.3ms at 8,001 accounts against a 0.49ms baseline.
  const total = accounts.project(isRegisteredPlayer).filter(Boolean).length;
  // NOT sessions.count(). A session is valid for a month, so counting them all
  // answers "how many people have signed in lately" while the landing page
  // says "live" — a number that used to only ever grow, because nothing
  // expired and nothing logged out.
  // PEOPLE, not sessions (2026-11-12): one player in two browsers counted
  // twice, and the developers' dev and infra
  // accounts counted as players. Online means what it means on the friend
  // list and the guild roster: seen within ONLINE_WINDOW_MS (presence.ts).
  const live = countSeenAccounts(sessions, ONLINE_WINDOW_MS, clock.now(), (id) => {
    const a = accounts.get(id);
    return !!a && isRegisteredPlayer(a);
  });
  return { total, live };
}

/** Default team = the REQUESTING account's chosen loadout (falls back to its
 * first 4 heroes). Scoped to the caller so a 4-hero account fields four — not the
 * demo account's team. */
export function defaultTeam(accountId: string = DEMO_ACCOUNT_ID): string[] {
  const account = game.getAccount(accountId);
  if (account?.activeTeam.length) return account.activeTeam;
  return (account?.heroes ?? []).slice(0, 4).map((h) => h.instanceId);
}
