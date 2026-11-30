/**
 * Hono API.
 *
 *   GET  /api/health
 *   GET  /api/dungeons              list dungeons (for the UI picker)
 *   GET  /api/account              live demo account snapshot (energy regen'd)
 *   POST /api/battles              { dungeonId, team? } -> { battleId, state }   (manual sandbox)
 *   GET  /api/battles/:id          current state
 *   POST /api/battles/:id/actions  { skillId, targetId } -> advanced state
 *   POST /api/runs                 { dungeonId, team?, auto?, runId? } -> RunResult  (real pipeline)
 *   POST /api/autoplay             { enabled } -> { autoplayEnabled }
 *   POST /api/admin/*              ONLY when ADMIN_SECRET is set (see ./admin)
 *
 * The engine/game domain is already tested; this file only orchestrates and
 * maps errors to HTTP. CORS is open in dev (Vite serves the UI on another port).
 */

import { parseScenePatch } from "../game/official-scene-patch";
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { notModified } from "./notModified";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { HTTPException } from "hono/http-exception";
import { randomUUID } from "node:crypto";
import { RunError, accountNeedsName, type DungeonDef, type GearSlot, type GuildRole } from "../game/types";
import { avatarUrlOf, decodeDataUrl, extensionFor, validateAvatar } from "../game/avatar";
import { REPORT_CATEGORIES, REPORT_CATEGORY_LABELS } from "../game/report";
import { deleteAccount, deleteConfirmPhrase } from "../game/account-delete";
import { tutorialFightFree } from "../game/tutorialFight";
import type { MinigameAnswer, MinigameChallenge } from "../game/minigame";
import type { Action } from "../types/io";
import { createAdminRouter } from "./admin";
import { AdminInspector } from "./adminInspect";
import { activityRule, BATTLE_ACTION_PATH, battleFromResponse, MANUAL_SETTLE_PATH, pickFields, RESPONSE_BATTLE_PATHS } from "./activityRoutes";
import { readReleaseId } from "./release";
import { sessionPolicy } from "./sessionPolicy";
import { parseAdminSecrets } from "./audit";
import { DEV_ACCOUNT_ID, seedDevAccount, topUpDevAccount } from "./dev-account";
import { seedSocialFixtures } from "./dev-social";
import { ManualBattles } from "./manual";
import { enhancedGear, applyGear, sellPrice, rollGearPiece, grantGear } from "../game/gear";
import { villageBadges } from "../game/badges";
import { currentDungeonId } from "../game/legacyDungeonIds";
import { DEFAULT_DUNGEON_ID } from "../game/config";
import { energyCap } from "../game/energy";
import { Rng } from "../engine/rng";
import { heroLevelCapFor } from "../game/chapters";
import { applyClassMods, statsAtLevel } from "../game/heroes";
import { laterWaveHeroIds } from "../game/dungeon-warmup";
import { LAST_STAGE, fightBoss } from "../game/regionStages";
import { skillView } from "./skillView";
import { BACKGROUND_SOURCE_DIR, syncBackgrounds } from "./syncBackgrounds";
import type { Stats } from "../types/entities";

/** The full 8-stat block the web shows in unit popups / the Equipment stat bar. */
const statSubset = (s: Stats) => ({
  hp: s.hp, atk: s.atk, def: s.def, spd: s.spd,
  critRate: s.critRate, critDmg: s.critDmg, acc: s.acc, res: s.res,
});
import { SubmitError } from "./sessions";
import { RateLimiter, clientKey } from "./rateLimiter";
import { recordError, recordRequest } from "./crash";
import { internalError } from "./internalError";
import { HeldRequests } from "./heldRequests";
import { TAB_HEADER, TabClaims, fightOfPath, tabIdOf } from "./tabClaims";
import { fallbackFor, isDotPath } from "./staticFallback";
import { abuse, activity, accountDeleteDeps, accountsRepo, DEV_TOOLS, admin, auditLog, auth, AVATAR_DIR, backups, bans, casualPvp, chat, clock, dm, config, dailyShop, defaultTeam, DEMO_ACCOUNT_ID, flushNow, friends, game, guilds, idempotency, seedBot, leaderboard, livePvp, trial, notifications, officialScenes, playerStats, goodsShop, redeem, replays, reportLiveBattleCount, reports, resetAllAccounts, releasedNames, resetPlan, seedBotPlan, removeSeedBots, guildTagDuplicates, sessions } from "./world";

const manual = new ManualBattles(game, { replays, config, idempotency });
// One window plays a fight; another of the same account is sent back to the menu (tabClaims.ts).
const tabClaims = new TabClaims(() => clock.now());
/** A claim is one ACCOUNT's window on a fight: a live match has two players, each with a window of their own. */
function claimKey(c: Context, fight: string): string {
  return `${c.get("accountId")}|${fight}`;
}
/** A press into a queue that answers with the match already running: this window plays it (a rejoin). */
function claimMatched<T extends { status: string; match?: { matchId: string } }>(c: Context, q: T): T {
  if (q.status === "matched" && q.match) tabClaims.take(claimKey(c, `live:${q.match.matchId}`), tabIdOf(c.req.header(TAB_HEADER)));
  return q;
}
function otherTab(c: Context) {
  return c.json({ error: "This fight is being played in another window.", code: "BATTLE_OTHER_TAB" }, 409);
}
// Settled battles are dropped on a timer, never inside a request: scanning
// every held battle in whichever call happened to arrive would bill one
// arbitrary player for everyone else's cleanup. unref()'d, so it cannot keep
// the process alive.
manual.startSweeping();
// So a crash report can say how many battles were in progress. index.ts owns
// the instance; world.ts owns the reporter.
reportLiveBattleCount(() => manual.count());

/**
 * Local dev-tools gate (instakill, etc.). OFF by default → these surfaces don't
 * exist in a normal/live build (404). Turned on only in the local preview via the
 * DEV_TOOLS env flag; parsed, and refused next to a production signal, in
 * devTools.ts (resolved in world.ts, after `.env`).
 */

/**
 * Per-request account identity, resolved from the `x-session` header, and the
 * caller's address as `clientKey` read it (set by the machine limit, first).
 */
type AppEnv = { Variables: { accountId: string; address: string } };
// AVATAR_DIR itself is imported from ./world (single source of truth — see
// its own comment there for why: admin.ts's clear-avatar action deletes a
// file from this exact directory, and a second, independently-derived copy
// here could silently drift from it).

const app = new Hono<AppEnv>();

// A throw no route caught (one outside its try, e.g. a JSON `null` body read
// as an object): the same fixed answer as mapRunError's, and recorded - Hono's
// own default answered a bare 500 the crash report never saw.
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  return internalError(c, err);
});

/**
 * Security headers, on every response.
 *
 * The policy is written from what the page actually loads, and nothing more:
 *  - no third-party script and no inline script;
 *  - no font host: the fonts are the game's own files (web/public/fonts), so
 *    no visitor's address goes to a font CDN;
 *  - `blob:`/`data:` for Phaser's workers, canvases and generated textures;
 *  - `connect-src 'self'`: the client only ever talks to its own server;
 *  - `'unsafe-inline'` for styles: Svelte components ship inline styles.
 * `frame-ancestors 'self'`, which is also what an X-Frame-Options of
 * SAMEORIGIN would say to older browsers.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

app.use("*", async (c, next) => {
  await next();
  c.header("content-security-policy", CONTENT_SECURITY_POLICY);
  c.header("x-content-type-options", "nosniff");
  c.header("referrer-policy", "no-referrer");
  c.header("permissions-policy", "geolocation=(), microphone=(), camera=(), payment=()");
});

// No CORS. The web client and the Vite dev proxy call
// the API from the server's own origin, so no other site ever needs to read an
// answer. `cors()` with its defaults used to allow every origin. See the JSON requirement on /api/auth/* below for the requests a
// browser would send cross-site anyway.

// ── RATE LIMITS (one place — tune here, nowhere else) ──────────────────────
//
// HOW THESE WERE CHOSEN: measured on a real playthrough (PerformanceObserver
// over the live client, 2026-08-30), not guessed. What normal play actually
// produces, per minute:
//   GET  /api/account            15   (village poll, every 4s)
//   GET  /api/chat               15   (same poll)
//   GET  /api/pvp/ranked/poll    75   (ranked queue poll, every 800ms)
//   POST /api/battles/:id/auto-step  400  (autoplay at x3 = one per 150ms)
//   POST /api/battles/:id/actions     60  (measured while clicking ~4x/s,
//                                          which is faster than a human can
//                                          play — the client waits for each
//                                          response, so this is the ceiling)
//   POST /api/battles                ~10  (energy-gated: 2-11 per run)
// Every limit below sits at least 2.3x above the worst legitimate number, and
// that worst case (auto-step) is the maximum SPEED SETTING; a player on x1
// produces 67/min, i.e. 13x of headroom.
//
// READS GET NO RULE OF THEIR OWN. They do not mutate state, and the ranked poll
// in particular drives realtime matchmaking — throttling it would break
// pairing. If one ever needs bounding on its own, that belongs in the queue,
// not here.
//
// They are not unbounded, though, and the wording used to say they were: the
// per-account ceiling below counts them like everything else. And "cost no real
// work" stopped being true of two of them — /api/stats and the player
// leaderboard walk every account. That was 7.3ms and 6.8ms at 8,001 accounts
// until the deep clone came out of them (2026-09-07, now ~1ms); they are still
// O(accounts), so do not put either on a timer.
const RATE_LIMIT_WINDOW_MS = 60_000;

/**
 * Per-ACCOUNT limits for state-changing endpoints, in requests/minute.
 * Keyed on the account (resolved from the session server-side), NOT on a
 * header the client controls.
 *
 * Each rule gets its OWN bucket, so how expensive a call is shows up directly
 * in its own number — an avatar upload decodes and writes a file, which is
 * why it sits at 6/min while a battle action sits at 240. (A per-call `cost` multiplier was tried here and removed:
 * inside a per-rule bucket it only ever divides that rule's own limit, so it
 * silently made these numbers mean something other than what they say.)
 */
export const WRITE_LIMITS: Array<{ match: RegExp; perMinute: number; method?: "POST" }> = [
  // Anti-abuse (2026-10-18): routes that had only the account ceiling. POST
  // only - the GETs beside them are polled. Each sits far above what a player
  // does by hand: buying, a guild's own management, friend requests.
  { match: /^\/api\/shop\/goods\/buy$|^\/api\/shop\/daily\/(buy|refresh)$|^\/api\/pvp\/arena-buy$/, perMinute: 30, method: "POST" },
  { match: /^\/api\/guilds(\/(war|leave|kick|invites(\/cancel)?|requests\/(accept|decline)|[^/]+\/(join|invite\/(accept|decline))))?$/, perMinute: 30, method: "POST" },
  { match: /^\/api\/friends(\/|$)/, perMinute: 30, method: "POST" },
  { match: /^\/api\/account\/name$|^\/api\/reports$/, perMinute: 10, method: "POST" },
  { match: /^\/api\/battles\/[^/]+\/auto-step$/, perMinute: 900 },
  { match: /^\/api\/battles\/[^/]+\/actions$/, perMinute: 240 },
  { match: /^\/api\/battles\/[^/]+\/forfeit$/, perMinute: 60 }, // one per battle started, as POST battles
  { match: /^\/api\/battles$/, perMinute: 60 },
  { match: /^\/api\/runs$/, perMinute: 60 },
  { match: /^\/api\/quickplay$/, perMinute: 60 },
  { match: /^\/api\/tower\/battle$/, perMinute: 60 },
  { match: /^\/api\/pvp\/casual\/start$/, perMinute: 30 },
  { match: /^\/api\/pvp\/ranked\/queue$/, perMinute: 20 },
  { match: /^\/api\/trial\/(queue|agent)$/, perMinute: 20 },
  { match: /^\/api\/summon(\/x10)?$/, perMinute: 40 }, // x10 does 10 pulls in one call
  { match: /^\/api\/gear\//, perMinute: 120 },
  { match: /^\/api\/upgrade\//, perMinute: 120 }, // the Upgrade building: one roll per call
  { match: /^\/api\/heroes\//, perMinute: 60 },
  { match: /^\/api\/account\/avatar$/, perMinute: 6 }, // decodes + writes a file
  // Asking to join is cheap for the asker and noisy for a leader; the queue
  // caps bound the damage, this bounds the rate.
  { match: /^\/api\/guilds\/[^/]+\/request(\/cancel)?$/, perMinute: 10 },
  // Every rank change and leadership transfer pushes a notification to another
  // player, whose feed keeps only config.notify.max: unlimited, a leader could
  // flip a member's rank until nothing else was left in it.
  { match: /^\/api\/guilds\/(role|transfer|description|disband)$/, perMinute: 15 },
];
// Endpoints deliberately NOT listed above because they already carry a real,
// domain-specific limit of their own — a second one here would just be a worse
// duplicate: /api/chat (chat.ts minIntervalMs), /api/dm (dm.ts, DmConfig),
// /api/shop/goods/buy and /api/shop/daily/(buy|refresh) (the Gold balance, the
// daily caps and the day's refreshes; one spend per request id - spend.ts).

const writeLimiters = new Map<string, RateLimiter>();
function writeRule(path: string, method: string) {
  const rule = WRITE_LIMITS.find((r) => r.match.test(path) && (!r.method || r.method === method));
  if (!rule) return null;
  const key = rule.match.source;
  let limiter = writeLimiters.get(key);
  if (!limiter) {
    limiter = new RateLimiter(rule.perMinute, RATE_LIMIT_WINDOW_MS);
    writeLimiters.set(key, limiter);
  }
  return limiter;
}

// ── TWO KINDS OF LIMIT, AND WHY MERGING THEM IS THE BUG ───────────────────
//
// A limit answers one of two different questions, and the answer to one is
// never the answer to the other:
//
//   PER ACCOUNT — "is this PLAYER asking for more than a player needs?"
//   PER ADDRESS — "is this MACHINE producing more than a machine should?"
//
// They were one limit, keyed on the address, and it therefore answered the
// player question with a machine's identity. Behind NAT that identity is
// shared: a phone network, an office, a household. Measured 2026-09-07 with
// the old 1200/min ceiling — an idle player produces ~30/min, so about 40
// idle players behind one address, and as few as TWO if they are playing
// (autoplay at x3 is 400/min on its own). The two numbers even contradicted
// each other: one account was granted 900/min for auto-step alone, i.e. 75%
// of what the whole address was allowed.
//
// So: the per-account ceiling is the player limit, the per-address one is the
// machine limit, and they are sized from different things. DO NOT MERGE THEM
// BACK, and do not size one from the other — a number that is right for one
// question is wrong for the other by construction.
//
// WHAT THE ADDRESS LIMIT STILL UNIQUELY DOES, because it is not redundant:
//   - it is the only limit on requests that have no account yet: guest
//     creation and the sign-in endpoints
//   - it is the only thing bounding ONE MACHINE HOLDING MANY ACCOUNTS. Guest
//     accounts are free, so a per-account limit alone multiplies by however
//     many an attacker made. Guest CREATION is the piece that makes accounts
//     cost anything, and it must stay keyed on the address for ever.
//
// PER-ACCOUNT SIZE: 2200/min, and it is derived, not picked. The
// per-endpoint rules below grant 2001/min in total (1881 until the anti-abuse
// rules of 2026-10-18 added 120, which also raised this from 2000; the 1706
// this comment gave before then was already stale), and every one of them is
// its own bucket, so a client can legitimately draw on all of them at once. A
// ceiling under that would refuse what another rule just granted — the same
// contradiction this change exists to remove. Reads add ~105/min at real play
// rates (measured below). 2001 + headroom = 2200. The realistic worst case is
// far lower: one MODE at its own ceiling plus the village poll, i.e. 930/min
// for a live ranked match on max autoplay speed.
//
// PER-ADDRESS SIZE: 20,000/min. Sized as "the biggest legitimate shared
// connection", not as a multiple of one player: 666 idle players, or 40 at a
// realistic evening mix (~410/min each). The boundary worth knowing is that 40
// players ALL on max-speed autoplay would need 37,200/min and would not fit —
// raise this one constant if that ever happens. It is cheap to raise: 20,000/
// min is 333 req/s, and 260 req/s measured at 4.2% of one core.
/**
 * The two ceilings, exported so a test can hold them against each other rather
 * than against a number somebody typed into it. See the block above: a player
 * ceiling below what the per-endpoint rules already grant is the contradiction
 * this whole split exists to remove, and it is the kind that creeps back in one
 * innocuous edit at a time.
 */
export const PER_ACCOUNT_PER_MINUTE = 2200;
export const PER_ADDRESS_PER_MINUTE = 20_000;
export const GUEST_CREATE_PER_ADDRESS_PER_MINUTE = 30;
/**
 * The same over an hour: 30 a minute is a cafe's worth of new players arriving
 * at once, which a real address does not keep up for an hour. A script making
 * accounts does. Accounts made under it are still marked for review once there
 * are `abuse.signupsPerAddress` of them in a day (abuse.ts).
 */
export const GUEST_CREATE_PER_ADDRESS_PER_HOUR = 120;

/**
 * Per-ADDRESS limits on the routes an attacker would flood from one machine
 * holding many accounts (the per-account rules multiply by however many
 * accounts they made). POST only. Sized as a busy shared connection - 20 or
 * more players behind one address doing the same thing at once - never as one
 * player: a household or a cafe must not meet them in normal play.
 */
export const ADDRESS_LIMITS: Array<{ match: RegExp; perMinute: number }> = [
  // Signing in (no such route today; the rule stays for any sign-in endpoint).
  { match: /^\/api\/auth\/login(\/nonce)?$/, perMinute: 60 },
  // Purchases and summons.
  { match: /^\/api\/shop\/goods\/buy$|^\/api\/shop\/daily\/(buy|refresh)$|^\/api\/pvp\/arena-buy$|^\/api\/summon(\/x10)?$/, perMinute: 600 },
  // Chat and private messages: 10 a minute per player (chat.ts) x 30 players.
  { match: /^\/api\/chat$|^\/api\/dm(\/|$)/, perMinute: 300 },
  // Guild management, friend requests, reports.
  { match: /^\/api\/guilds(\/|$)|^\/api\/friends(\/|$)|^\/api\/reports$/, perMinute: 300 },
  // The PvP queue: 20 a minute per player (WRITE_LIMITS) x 15.
  { match: /^\/api\/pvp\/ranked\/(queue|leave)$/, perMinute: 300 },
];
const addressLimiters = ADDRESS_LIMITS.map((r) => ({ match: r.match, limiter: new RateLimiter(r.perMinute, RATE_LIMIT_WINDOW_MS) }));

const apiLimiter = new RateLimiter(PER_ADDRESS_PER_MINUTE, RATE_LIMIT_WINDOW_MS);
/**
 * The player limit. Applied only once a real session has resolved: a request
 * with no token falls back to the demo account, and bucketing every
 * unauthenticated caller together would be an address limit wearing an
 * account's name.
 */
const accountLimiter = new RateLimiter(PER_ACCOUNT_PER_MINUTE, RATE_LIMIT_WINDOW_MS);
// Anti-Sybil, and the reason a per-account limit is safe at all: it is what
// makes a new account cost something. NEVER move this to a per-account key —
// there is no account yet, and this is the limit an attacker would be voting
// on with the accounts they are trying to create.
const guestLimiter = new RateLimiter(GUEST_CREATE_PER_ADDRESS_PER_MINUTE, RATE_LIMIT_WINDOW_MS); // anti-Sybil
const guestHourLimiter = new RateLimiter(GUEST_CREATE_PER_ADDRESS_PER_HOUR, 60 * RATE_LIMIT_WINDOW_MS);

/**
 * Count what happened, for the crash report. Outermost on purpose: it sees
 * rate-limited requests too, which is exactly the shape a flood has.
 *
 * Only the route SHAPE and the status class are recorded — never a header, a
 * body or a concrete id. `next()` is awaited inside a try so a throw is
 * recorded and then re-thrown unchanged; this middleware decides nothing.
 */
app.use("/api/*", async (c, next) => {
  try {
    await next();
  } catch (err) {
    recordError(c.req.path, null, err);
    throw err;
  } finally {
    recordRequest(c.req.path, c.res?.status ?? 0);
  }
});

/**
 * /api/auth/* only takes JSON. Those routes need no session, and a browser sends
 * a "simple" cross-site request - a POST with no body or a form type - from any
 * page without asking the server first; without CORS it only hides the answer.
 * So another site could make its visitors create guest accounts from their own
 * addresses. A JSON content type makes the browser ask first (a preflight),
 * and with no CORS allowance it never sends the request. Every other route
 * already needs x-session or its own header, which does the same.
 *
 * BEFORE the address limits: a refused cross-site attempt must not use up the
 * visitor's guest-account allowance, or a page could lock them out of making
 * an account without ever creating one.
 */
app.use("/api/auth/*", async (c, next) => {
  if (c.req.method === "POST" && !(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return c.json({ error: "send this request as JSON", code: "JSON_REQUIRED" }, 415);
  }
  await next();
});

// The MACHINE limit + guest anti-Sybil, before anything else — both run ahead
// of session resolution because both exist for callers that may not have one.
app.use("/api/*", async (c, next) => {
  const key = clientKey(c);
  c.set("address", key);
  if (!apiLimiter.allow(key)) return c.json({ error: "slow down", code: "RATE_LIMITED" }, 429);
  if (c.req.path === "/api/auth/guest" && (!guestLimiter.allow(key) || !guestHourLimiter.allow(key))) {
    return c.json({ error: "too many new accounts — slow down", code: "RATE_LIMITED" }, 429);
  }
  if (c.req.method === "POST") {
    for (const rule of addressLimiters) {
      if (rule.match.test(c.req.path) && !rule.limiter.allow(key)) {
        return c.json({ error: "slow down", code: "RATE_LIMITED" }, 429);
      }
    }
  }
  await next();
});

/**
 * Everything that is not the API - the page, the bundles, sprites, maps - gets
 * a machine limit of its own (anti-abuse, 2026-10-18; it had none). Its own
 * bucket so a first visit's few hundred files never eat into the API's, and
 * the same size: one player's first load is ~400 requests, so 20,000/min is
 * 50 players opening the game at the same minute behind one address.
 */
export const STATIC_PER_ADDRESS_PER_MINUTE = 20_000;
const staticLimiter = new RateLimiter(STATIC_PER_ADDRESS_PER_MINUTE, RATE_LIMIT_WINDOW_MS);
app.use("*", async (c, next) => {
  if (c.req.path.startsWith("/api/")) return next();
  if (!staticLimiter.allow(clientKey(c))) return c.text("slow down", 429);
  await next();
});

/**
 * Request body size. Nothing limited how much a route
 * would read: every JSON handler parsed whatever arrived, whole, in memory,
 * before any validation could refuse it. 64 KB covers every ordinary request
 * many times over; the avatar upload needs room for a 512 KB image as base64
 * (~684 KB), and publishing an official scene (DEV_TOOLS) for its figure list.
 * Checked on Content-Length when present, and on the bytes read otherwise.
 */
const BODY_LIMIT_BYTES = 64 * 1024;
const BODY_LIMIT_BY_PATH: Record<string, number> = {
  "/api/account/avatar": 1024 * 1024,
  "/api/official-scenes": 256 * 1024,
  "/api/official-scenes/patch": 256 * 1024,
};
const bodyLimits = new Map<number, ReturnType<typeof bodyLimit>>();
app.use("/api/*", (c, next) => {
  const maxSize = BODY_LIMIT_BY_PATH[c.req.path] ?? BODY_LIMIT_BYTES;
  let limit = bodyLimits.get(maxSize);
  if (!limit) {
    limit = bodyLimit({
      maxSize,
      onError: (ctx) => ctx.json({ error: "request body too large", code: "PAYLOAD_TOO_LARGE" }, 413),
    });
    bodyLimits.set(maxSize, limit);
  }
  return limit(c, next);
});

/**
 * Resolve the account a request belongs to from the `x-session` header.
 * Which routes need one is `sessionPolicy` (sessionPolicy.ts):
 *  - public   -> no account at all
 *  - own-auth -> the admin router resolves it itself
 *  - session  -> header present + valid   -> that session's account
 *                header present + invalid -> 401 SESSION_INVALID
 *                header absent            -> 401 SESSION_REQUIRED, except on a
 *                  DEV_TOOLS server without REQUIRE_SESSION, where it is the
 *                  shared demo account (curl, local tools)
 *
 * Absent used to mean the demo account on EVERY server that did not set
 * REQUIRE_SESSION, which made a forgotten flag a shared account anyone could
 * spend.
 */
app.use("/api/*", async (c, next) => {
  const policy = sessionPolicy(c.req.method, c.req.path);
  if (policy !== "session") return next();
  const token = c.req.header("x-session");
  if (token) {
    const accountId = sessions.resolve(token);
    if (!accountId) return c.json({ error: "session expired", code: "SESSION_INVALID" }, 401);
    // A banned account's live session is rejected + dropped at the door.
    if (bans.isAccountBanned(accountId)) {
      sessions.drop(token);
      return c.json({ error: "account banned", code: "BANNED" }, 403);
    }
    // The PLAYER limit — see the block above `apiLimiter`. Here rather than in
    // the middleware before it, because it needs the resolved account and must
    // not apply to callers that have none.
    if (!accountLimiter.allow(accountId)) {
      return c.json({ error: "slow down", code: "RATE_LIMITED" }, 429);
    }
    // The anti-abuse review's memory of where accounts play from (abuse.ts):
    // hashed, cached, and written at most every ten minutes per sighting.
    abuse.seen(accountId, c.get("address"), c.req.header("x-device"));
    c.set("accountId", accountId);
  } else if (DEV_TOOLS && !process.env.REQUIRE_SESSION) {
    c.set("accountId", DEMO_ACCOUNT_ID); // dev server only: curl and local tools
  } else {
    return c.json({ error: "sign in to play", code: "SESSION_REQUIRED" }, 401);
  }
  await next();
});

/**
 * Per-account limits on state-changing endpoints. Runs AFTER the session
 * middleware (it needs the resolved accountId) and BEFORE any route handler —
 * which is what makes a rejection safe: the handler never runs, so nothing is
 * half-applied. Verified live: a rejected /api/battles/:id/actions left the
 * battle on the same turn with the same actor and the identical action
 * succeeded on retry; a rejected /api/battles did not spend energy.
 */
app.use("/api/*", async (c, next) => {
  // Only routes this middleware can key on an account. The admin router
  // resolves its own caller; public routes have no account to key on.
  const accountId = c.get("accountId");
  if (!accountId) return next();
  const limiter = writeRule(c.req.path, c.req.method);
  if (limiter && !limiter.allow(accountId)) {
    return c.json({ error: "slow down", code: "RATE_LIMITED" }, 429);
  }
  await next();
});

/**
 * One window plays a fight (tabClaims.ts): a request on a fight another
 * window of the account holds is refused before its handler runs, so it
 * moves nothing. The ranked poll names no fight in its path; its route asks.
 */
app.use("/api/*", async (c, next) => {
  if (!c.get("accountId")) return next();
  const fight = fightOfPath(c.req.path);
  if (fight && !tabClaims.check(claimKey(c, fight), tabIdOf(c.req.header(TAB_HEADER)))) return otherTab(c);
  await next();
});

/**
 * The activity log the admin panel reads (src/game/activity.ts): what the
 * account did, recorded AFTER the handler answered so the entry says whether
 * the server accepted it. Which requests, and which of their fields, is the
 * table in activityRoutes.ts; a request not in it costs a regex or two.
 *
 * The account is read after `next()`, so a router that resolves its own
 * account and sets it on the same context is covered too. A failure in here is logged and never
 * changes the answer the player gets.
 */
app.use("/api/*", async (c, next) => {
  const path = c.req.path;
  if (c.req.method !== "POST") return next();
  const matched = activityRule(c.req.method, path);
  const settle = MANUAL_SETTLE_PATH.exec(path);
  const responseBattle = RESPONSE_BATTLE_PATHS[path];
  const isAction = BATTLE_ACTION_PATH.test(path);
  if (!matched && !settle && !responseBattle && !isAction) return next();
  const body = matched?.rule.fields ? await c.req.raw.clone().json().catch(() => null) : null;
  await next();
  try {
    const accountId = c.get("accountId");
    if (!accountId) return;
    const status = c.res.status;
    const ok = status < 400;
    if (isAction && ok) activity.tick(accountId, clock.now());
    if (matched) {
      const { rule, param } = matched;
      activity.record(accountId, {
        kind: rule.kind,
        what: rule.what,
        ok,
        status,
        detail: { ...pickFields(body, rule.fields), ...(rule.param && param ? { [rule.param]: param } : {}) },
      });
    }
    if (settle && ok) {
      const info = manual.settledInfo(settle[1]!, accountId);
      if (info) {
        activity.record(accountId, {
          kind: "battle",
          what: info.tower !== undefined ? "Tower battle" : settle[2] === "forfeit" ? "Manual battle (quit)" : "Manual battle",
          ok: true,
          detail: info,
          ref: `manual:${settle[1]}`,
        });
      }
    }
    if (responseBattle && ok) {
      const detail = battleFromResponse(await c.res.clone().json().catch(() => null));
      if (detail) activity.record(accountId, { kind: "battle", what: responseBattle, ok: true, detail });
    }
  } catch (err) {
    console.warn(`[activity] not recorded for ${path}: ${(err as Error).message}`);
  }
});

/**
 * Map a battle-session failure to an HTTP response.
 *
 * NOT_FOUND is the one worth translating. It means the battle is gone, which in
 * practice means the server restarted while it was being played — the sessions
 * live in memory and do not survive one. The raw error is `battle <uuid> not
 * found`, which the client used to print verbatim onto a frozen board: an
 * unreadable message, a uuid on screen, and no way out but to walk away.
 *
 * `BATTLE_LOST` is its own code so the client can DO something (leave for the
 * village and say what happened) instead of displaying a string, and the
 * message no longer carries the id. The energy that battle cost is refunded at
 * the next boot — see game/open-battles.ts.
 */
function mapSubmitError(c: Context, err: SubmitError) {
  if (err.code === "NOT_FOUND") {
    return c.json(
      {
        error: "That battle ended when the server restarted. The energy it cost has been returned.",
        code: "BATTLE_LOST",
      },
      404,
    );
  }
  return c.json({ error: err.message, code: err.code }, 400);
}

/** Map a domain RunError to an HTTP response (UNKNOWN_* -> 404, else 400). */
function mapRunError(c: Context, err: unknown) {
  if (err instanceof RunError) {
    const status = err.code === "BANNED" ? 403 : err.code.startsWith("UNKNOWN_") ? 404 : 400;
    return c.json({ error: err.message, code: err.code }, status);
  }
  return internalError(c, err); // a 500 nobody saw is the one worth keeping
}

/** A JSON list of ids. A string has a `length` too, and an object can. */
function isStringList(x: unknown): x is string[] {
  return Array.isArray(x) && x.every((v) => typeof v === "string");
}

// `release`: which build is answering (release.ts) - "dev" outside a release
// directory. A deploy script can wait for its own id here.
const RELEASE_ID = readReleaseId();
app.get("/api/health", (c) => c.json({ ok: true, release: RELEASE_ID }));

// --- landing stats + auth (guest accounts) ----------------------------------

app.get("/api/stats", (c) => c.json(playerStats()));

app.post("/api/account/name", async (c) => {
  const body = await c.req.json<{ name?: unknown }>().catch(() => ({}) as { name?: unknown });
  if (typeof body?.name !== "string" || !body.name) return c.json({ error: "name required" }, 400);
  try {
    // A deleted account's name is held for a while (releasedNames.ts) -
    // the same answer as a name another account has.
    if (releasedNames.isHeld(body.name)) throw new RunError("NAME_TAKEN", "that name is already taken");
    return c.json(game.setName({ accountId: c.get("accountId"), name: body.name }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

/**
 * Upload a profile photo. The client sends a `data:` URL it produced by
 * cropping to a square and re-encoding at `config.avatar.size` — the server
 * re-derives the real type and pixel size from the BYTES (see avatar.ts) and
 * rejects anything else, so this can't be used to store arbitrary files.
 * The stored file NAME is server-chosen (`<accountId>-<random>.<ext>`), never
 * anything the client supplied.
 */
app.post("/api/account/avatar", async (c) => {
  const body = await c.req.json<{ dataUrl?: string }>().catch(() => ({}) as { dataUrl?: string });
  const accountId = c.get("accountId");
  // The file this account shows now. Replacing or removing the photo deletes
  // it: it used to stay on disk for ever, so any account could fill the disk
  // a few uploads a minute at a time.
  const previousFile = accountsRepo.get(accountId)?.avatarFile ?? null;

  if (body.dataUrl === null || body.dataUrl === "") {
    const res = game.setAvatarFile({ accountId, file: null });
    removeAvatarFile(previousFile);
    return c.json(res);
  }
  if (typeof body.dataUrl !== "string" || !body.dataUrl) return c.json({ error: "dataUrl required" }, 400);

  const bytes = decodeDataUrl(body.dataUrl);
  if (!bytes) return c.json({ error: "expected a base64 data URL", code: "AVATAR_BAD_FORMAT" }, 400);

  try {
    const info = validateAvatar(bytes, config.avatar);
    const file = `${accountId.replace(/[^A-Za-z0-9_-]/g, "_")}-${randomUUID().slice(0, 8)}.${extensionFor(info.type)}`;
    mkdirSync(AVATAR_DIR, { recursive: true });
    writeFileSync(join(AVATAR_DIR, file), bytes);
    const res = game.setAvatarFile({ accountId, file });
    if (previousFile !== file) removeAvatarFile(previousFile);
    return c.json({ ...res, avatarUrl: `/api/avatars/${file}` });
  } catch (err) {
    return mapRunError(c, err);
  }
});

/** Delete a replaced avatar file. A file already gone is not an error - the account no longer points at it. */
function removeAvatarFile(file: string | null): void {
  if (!file) return;
  try {
    unlinkSync(join(AVATAR_DIR, file));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`[avatar] could not remove ${file}`, err);
  }
}

/**
 * Serve an uploaded avatar. The path segment is matched against a strict
 * whitelist pattern and joined to AVATAR_DIR — no traversal is possible (a
 * "../" can't survive the regex).
 */
app.get("/api/avatars/:file", (c) => {
  const file = c.req.param("file");
  if (!/^[A-Za-z0-9_-]+\.(png|jpg|webp)$/.test(file)) return c.json({ error: "not found" }, 404);
  const full = join(AVATAR_DIR, file);
  if (!existsSync(full)) return c.json({ error: "not found" }, 404);
  const ext = file.split(".").pop();
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  // nosniff: the bytes are a player's; the browser must take the type we checked, not guess another.
  return c.body(readFileSync(full), 200, {
    "content-type": mime,
    "cache-control": "public, max-age=60",
    "x-content-type-options": "nosniff",
  });
});

/** Another player's PUBLIC profile (never their inventory/energy/currencies). */
app.get("/api/players/:id", (c) => {
  const id = c.req.param("id");
  const a = accountsRepo.get(id);
  if (!a) return c.json({ error: "not found" }, 404);
  const guild = a.guildId ? guilds.get(a.guildId) : null;
  return c.json({
    accountId: a.id,
    name: a.name,
    playerLevel: a.playerLevel,
    pvpRating: a.pvpRating,
    guild: guild ? { id: guild.id, name: guild.name, tag: guild.tag } : null,
    avatarUrl: avatarUrlOf(a),
  });
});

/** The report categories the client may offer (one for now). */
app.get("/api/reports/categories", (c) =>
  c.json({ categories: REPORT_CATEGORIES.map((id) => ({ id, label: REPORT_CATEGORY_LABELS[id] })) }));

/**
 * Report ANOTHER player. Never punishes anyone — see game/report.ts.
 *
 * The response is `{ ok: true }` and NOTHING else, deliberately. `submit`
 * returns the distinct-reporter count and whether this report crossed the flag
 * threshold, and both used to be handed straight back here — which told a
 * reporter how many other people had reported the same target and whether their
 * own report was the one that tipped it. That is a brigading feedback loop: it
 * lets somebody organising reports check whether it worked.
 *
 * A reporter learns only that the report was filed. Everything past that point
 * is between the operator and the target.
 */
app.post("/api/reports", async (c) => {
  const body = await c.req
    .json<{ targetAccountId?: string; category?: string; messageId?: string }>()
    .catch(() => ({}) as Record<string, string>);
  if (!body.category) return c.json({ error: "category required" }, 400);
  try {
    // Reporting a MESSAGE: both the evidence and the accused come from the
    // server's own copy of that message. The client sends an id and nothing
    // else — if it supplied the text it could invent what was said, and if it
    // supplied the author it could pin someone else's words on a third party.
    let subject;
    let targetId = body.targetAccountId;
    // A PRIVATE message is reported the same way, from the server's copy -
    // and only by the one it was sent to: anybody else asking about that id
    // learns nothing, not even that it exists.
    const privateMsg = body.messageId ? dm.find(body.messageId) : null;
    if (body.messageId && privateMsg) {
      const reporter = c.get("accountId");
      if (privateMsg.message.accountId === reporter || (privateMsg.a !== reporter && privateMsg.b !== reporter)) {
        return c.json(
          { error: "that message is no longer available", code: "REPORT_SUBJECT_GONE" },
          400,
        );
      }
      targetId = privateMsg.message.accountId;
      subject = {
        kind: "chat" as const,
        messageId: privateMsg.message.id,
        channel: "dm",
        text: privateMsg.message.text,
        authoredAt: privateMsg.message.createdAt,
      };
    } else if (body.messageId) {
      const found = chat.find(body.messageId);
      if (!found) {
        return c.json(
          { error: "that message is no longer available", code: "REPORT_SUBJECT_GONE" },
          400,
        );
      }
      // A deleted author has no id any more (ChatStore.anonymizeAuthor). The
      // message stays readable, but there is nobody left for a case to be
      // about — and inventing one from the client's own targetAccountId is
      // exactly what this branch exists to prevent.
      if (found.message.accountId === null) {
        return c.json(
          { error: "that message's author no longer exists", code: "REPORT_SUBJECT_GONE" },
          400,
        );
      }
      targetId = found.message.accountId;
      subject = {
        kind: "chat" as const,
        messageId: found.message.id,
        channel: found.channel,
        text: found.message.text,
        authoredAt: found.message.createdAt,
      };
    }
    if (!targetId) return c.json({ error: "targetAccountId or messageId required" }, 400);
    reports.submit({
      reporterId: c.get("accountId"),
      targetId,
      category: body.category,
      ...(subject ? { subject } : {}),
    });
    return c.json({ ok: true });
  } catch (err) {
    // Rejections stay explicit (already reported, rate-limited, self, banned):
    // they are about the REPORTER's own action, not about the target.
    return mapRunError(c, err);
  }
});

/** Redeem a promo/giveaway code (operator-defined via the admin CLI). */
/**
 * Wrong redeem codes, counted per account and per client address. The route had no limit of its own and "doesn't exist" answers
 * differently from "expired" or "used", so codes could be guessed as fast as
 * the account ceiling allowed - faster with free guest accounts - and a
 * giveaway's uses spent before its players arrived. Past either limit every
 * attempt answers 429 BEFORE the code is looked at, so the limit reveals
 * nothing about any code. Only REDEEM_NOT_FOUND counts: a player who typed a
 * real code, or mistyped a few, is never slowed down.
 */
const REDEEM_GUESS_WINDOW_MS = 60 * 60 * 1000;
const redeemGuessesPerAccount = new RateLimiter(10, REDEEM_GUESS_WINDOW_MS);
const redeemGuessesPerAddress = new RateLimiter(30, REDEEM_GUESS_WINDOW_MS);

app.post("/api/redeem", async (c) => {
  const body = await c.req.json<{ code?: unknown }>().catch(() => ({}) as { code?: unknown });
  if (typeof body?.code !== "string" || !body.code) return c.json({ error: "code required" }, 400);
  const accountId = c.get("accountId");
  const address = clientKey(c);
  if (redeemGuessesPerAccount.isBlocked(accountId) || redeemGuessesPerAddress.isBlocked(address)) {
    return c.json({ error: "too many wrong codes - try again later", code: "REDEEM_RATE_LIMITED" }, 429);
  }
  try {
    const result = redeem.redeem({ accountId, code: body.code });
    return c.json(result);
  } catch (err) {
    if (err instanceof RunError && err.code === "REDEEM_NOT_FOUND") {
      redeemGuessesPerAccount.allow(accountId);
      redeemGuessesPerAddress.allow(address);
    }
    return mapRunError(c, err);
  }
});

app.post("/api/auth/guest", (c) => {
  const { token, account } = auth.createGuest();
  abuse.signedUp(account.id, c.get("address"), c.req.header("x-device"));
  return c.json({ token, accountId: account.id });
});

/**
 * Sign out: drop the caller's own token.
 *
 * Under `/api/auth/*`, so the session middleware does not resolve it — which
 * is correct rather than a gap. Presenting the token IS the authorisation to
 * drop it, an expired one is already gone, and it must keep working when the
 * session is invalid, since that is exactly when a client wants to clear it.
 * Always 200: "this token is no longer usable" is true either way, and a 404
 * would only tell an attacker which tokens exist.
 */
app.post("/api/auth/logout", (c) => {
  const token = c.req.header("x-session");
  if (token) sessions.drop(token);
  return c.json({ ok: true });
});

/**
 * Delete this account, on the player's own request. Irreversible.
 *
 * NOT under `/api/auth/*` (unlike logout, which has to work when the session
 * is already invalid) — this one needs a resolved account, so it belongs
 * behind the session middleware with the rest of `/api/*`.
 *
 * GET returns the phrase the player has to type back and nothing else, so the
 * client never has to derive it and the two can never disagree about what
 * counts as confirmation.
 *
 * Audited by hand. The `attempt`/`result` wrapper lives in the admin router
 * only, and its `actor` is a credential name — there is no credential here, so
 * the actor is the account itself. Written BEFORE the delete for the same
 * reason the admin path does it: an action must not be able to happen with no
 * record of it.
 */
app.get("/api/account/delete", (c) => {
  const account = accountsRepo.get(c.get("accountId"));
  if (!account) return c.json({ error: "unknown account" }, 404);
  try {
    return c.json({ confirmPhrase: deleteConfirmPhrase(account) });
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/account/delete", async (c) => {
  const body = await c.req.json<{ confirm?: unknown }>().catch(() => ({}) as { confirm?: unknown });
  if (body?.confirm !== undefined && typeof body.confirm !== "string") return c.json({ error: "confirm must be text" }, 400);
  const accountId = c.get("accountId");
  const rid = randomUUID();
  auditLog.attempt(rid, "player", "delete-account", accountId);
  try {
    const purged = deleteAccount(accountDeleteDeps, {
      accountId,
      confirm: typeof body.confirm === "string" ? body.confirm : "",
      requirePhrase: true,
    });
    // The one thing the purge deliberately cannot do: it owns no filesystem.
    // Same shape as POST /admin/clear-avatar — a file already gone on disk is
    // logged, not an error, because the account that pointed at it is gone
    // either way and nothing can serve it any more.
    if (purged.avatarFile) {
      try {
        unlinkSync(join(AVATAR_DIR, purged.avatarFile));
      } catch (e) {
        console.warn(`[delete] could not remove avatar ${purged.avatarFile}`, e);
      }
    }
    auditLog.result(rid, "player", "delete-account", true, accountId, purged);
    return c.json({ ok: true, ...purged });
  } catch (err) {
    auditLog.result(rid, "player", "delete-account", false, accountId, {
      code: err instanceof RunError ? err.code : "ERROR",
      message: (err as Error).message,
    });
    return mapRunError(c, err);
  }
});

function enemyView(e: { heroId: string; level: number }) {
  const t = config.heroes[e.heroId];
  return {
    heroId: e.heroId,
    level: e.level,
    name: t?.name ?? e.heroId,
    element: t?.element ?? null,
    // display-only: a monster has no `class` (that would flip it onto the
    // flat-growth leveling path), so its `role` stands in for the UI
    heroClass: t?.class ?? t?.role ?? null,
    stats: t ? statSubset(statsAtLevel(t, e.level, config.leveling)) : null,
    skills: t ? skillView(t, t.skills.length) : [],
  };
}

app.get("/api/dungeons", (c) =>
  c.json(
    Object.values(config.dungeons).map((d) => ({
      id: d.id,
      name: d.name,
      // Normal price; hard is `hardEnergyCost`, one price for every dungeon.
      energyCost: d.energyCost,
      hardEnergyCost: config.dungeonEnergy.hard,
      // The config fight, for a dungeon started with no location.
      ...fightView(d),
      // Each region-menu row whose fight differs from the config's - a
      // published scene, or a row with a fight of its own (Nelychbo 1-1):
      // what that row shows and what its team select previews, resolved by
      // the battle's own GameService.fightAt. A row missing here plays the
      // fight above.
      rows: Object.fromEntries(
        Array.from({ length: LAST_STAGE }, (_, i) => i + 1)
          .map((row) => [row, game.fightAt(d.id, row)] as const)
          .filter((r): r is readonly [number, DungeonDef] => r[1] !== undefined)
          .map(([row, f]) => [row, fightView(f)]),
      ),
    })),
  ),
);

/**
 * What the region menu and the team select show of a fight: its first wave
 * (enriched for the stat popup), the later waves' ids (sprite warm-up) and
 * the chapter's boss, if this is a chapter's boss fight (fightBoss).
 */
function fightView(f: DungeonDef) {
  const boss = fightBoss(f, config.progression.chapters);
  return {
    enemies: f.enemies.map(enemyView),
    laterWaveHeroIds: laterWaveHeroIds(f),
    boss: boss ? enemyView(boss) : null,
  };
}

app.get("/api/account", (c) => {
  // The unlimited dev account's currency top-up — the ONE place it happens
  // (see dev-account.ts's own header for why it tops up instead of skipping
  // the deduction). Only ever reachable for the `dev` account on a server
  // started with DEV_TOOLS, so a production build never runs a line of it.
  if (DEV_TOOLS && c.get("accountId") === DEV_ACCOUNT_ID) {
    const acc = accountsRepo.get(DEV_ACCOUNT_ID);
    if (acc && topUpDevAccount(acc)) accountsRepo.save(acc);
  }
  const a = game.snapshotAccount(c.get("accountId"));
  const freeRollInMs = Math.max(
    0,
    config.summon.freeRollCooldownMs - (clock.now() - a.lastFreeRollAt),
  );
  const maxSpells = config.spellUnlock.tiers.length + 1;
  const g = guilds.mine(a.id);
  const tSteps = config.tutorial.steps;
  const tActive = !a.tutorialDone && a.tutorialStep < tSteps.length;
  return c.json({
    id: a.id,
    name: a.name,
    // the web prompts for a unique name on first entry, and again once the
    // operator has taken a name away (AdminService.forceRename)
    needsName: accountNeedsName(a),
    avatarUrl: avatarUrlOf(a),
    devTools: DEV_TOOLS, // client shows the instakill button only when the server enables dev tools
    gold: a.gold,
    energy: a.energy,
    // Base cap plus the slots this level has earned (energy.ts energyCap).
    energyCap: energyCap(a, config),
    scrolls: a.inventory.scrolls,
    premiumScrolls: a.inventory.premiumScrolls,
    playerLevel: a.playerLevel,
    guild: g ? { id: g.id, name: g.name, tag: g.tag } : null,
    pvpRating: a.pvpRating,
    pvpWins: a.pvpWins,
    pvpLosses: a.pvpLosses,
    defenseTeam: a.defenseTeam,
    guildDefenseTeam: a.guildDefenseTeam,
    arena: { points: a.arenaPoints },
    tutorial: {
      active: tActive,
      step: a.tutorialStep,
      totalSteps: tSteps.length,
      current: tActive ? tSteps[a.tutorialStep] : null,
      // The tutorial's own fight starts free now (tutorialFight.ts): the client shows its price as 0.
      fightFree: tutorialFightFree(a, config),
    },
    playerXp: a.playerXp,
    playerXpPerLevel: config.player.xpPerLevel,
    // The Sacrifice Hall's own gate. Exposed rather than hardcoded in the
    // client so the level lives in ONE place (config.fuse.unlockLevel) and the
    // village building can never disagree with the server's own refusal.
    sacrificeUnlockLevel: config.fuse.unlockLevel,
    // The Upgrade building's gate, the same way (config.gear.upgrade.unlockLevel;
    // the server's own refusal is upgrade.ts requireUpgradeUnlocked).
    upgradeUnlockLevel: config.gear.upgrade.unlockLevel,
    playerMaxLevel: config.player.maxLevel,
    autoplayUnlocked: a.autoplayUnlocked,
    autoplayUnlockCost: config.autoplay.unlockCost,
    pity: a.pity,
    pityThreshold: config.summon.pityThreshold,
    freeRollReady: freeRollInMs === 0,
    freeRollInMs,
    spellTiers: config.spellUnlock.tiers,
    activeTeam: a.activeTeam,
    // The support identifier. Safe to show: it grants nothing on its own (see
    // the audit of every route in game/publicCode.ts) and, unlike accountId,
    // it enters no RNG seed.
    publicCode: a.publicCode ?? null,
    dungeonWins: a.dungeonWins,
    unlockedRegions: a.unlockedRegions,
    // Chapters finished. The client needs them to check the SAME region rules
    // the server enforces (regions.ts) and to show the right hero cap; only
    // the server ever writes them (settleRun).
    completedChapters: a.completedChapters ?? [],
    // Region-menu progress the server recorded (stageGate.ts): the client
    // shows which rows are open and whether hard is; the server re-checks
    // every start against the same record.
    stageClears: a.stageClears ?? {},
    // The Arena opens on this (regions.ts, arenaGate.ts).
    tutorialDone: a.tutorialDone,
    // The knight's word after the first lost PvE fight is waiting to be shown
    // (Account.lossTip); the client says so once it has (loss-tip-seen).
    lossTipDue: a.lossTip === "due",
    quickPlayUnlockWins: config.quickPlay.unlockWins,
    items: a.inventory.items,
    tower: { floor: a.towerFloor, next: a.towerFloor + 1 },
    gear: a.gear.map((g) => ({
      // Every number AT the piece's enhancement level (gear.ts enhancedGear):
      // what the hero gets in battle, so the client draws the server's numbers
      // and its own stat preview (simulateStats) adds up the same.
      ...enhancedGear(g, config.gear),
      level: g.level ?? 0,
      // The Gold price selling this piece would return (see gear.ts's own
      // sellPrice/sellGear) — deterministic per piece, so the web can show it
      // on the SELL button without a separate round-trip.
      sellPrice: sellPrice(g, a, config),
    })),
    notifications: {
      unread: notifications.unreadCount(a.id),
      items: notifications.list(a.id),
    },
    // What waits behind the village's side icons: their notification badges.
    // The guild's: the waiting requests for a role that may answer them (the
    // view hands the queue to no one else), or a guildless player's invitations.
    badges: villageBadges(a, clock.now(), config, g ? (g.joinRequests?.length ?? 0) : guilds.myInvites(a.id).length, trial.badgeKey()),
    // The village's notice of the launch event while it runs (trial.ts), null otherwise.
    event: trial.notice(),
    // Titles the event's final ladder gave (trial.ts).
    eventTitles: a.eventTitles ?? [],
    heroes: a.heroes.map((h) => {
      const t = config.heroes[h.heroId];
      return {
        instanceId: h.instanceId,
        heroId: h.heroId,
        // Display-only favourite flag. Normalised to a real boolean here so
        // the client never has to know the field is optional on old saves.
        favorite: h.favorite === true,
        name: t?.name ?? h.heroId,
        rarity: t?.rarity ?? "common",
        element: t?.element ?? null,
        class: t?.class ?? null,
        level: h.level,
        maxLevel: heroLevelCapFor(a, config),
        unlockedSpells: h.unlockedSpells,
        maxSpells: t ? Math.min(t.skills.length, maxSpells) : h.unlockedSpells,
        equipped: h.equipped ?? {},
        // Class mods (intrinsic) then gear (equipped) — same order as buildPlayerTeam.
        stats: t ? statSubset(applyGear(applyClassMods(statsAtLevel(t, h.level, config.leveling), t.class), h, a, config.gear)) : null,
        // The SAME pipeline, minus applyGear — the hero's pre-gear stat block.
        // The Equipment screen's gear selector uses this to simulate (client-
        // side, exact math) what a CANDIDATE item would do to the hero's full
        // stat block before the player commits to equipping it.
        baseStats: t ? statSubset(applyClassMods(statsAtLevel(t, h.level, config.leveling), t.class)) : null,
        skills: t ? skillView(t, h.unlockedSpells) : [],
      };
    }),
  });
});

// --- manual battle (interactive; energy spent at start, loot at finish) -----

app.post("/api/battles", async (c) => {
  const body = await c.req
    .json<{ dungeonId?: string; team?: string[]; location?: number; difficulty?: string }>()
    .catch(() => ({}) as { dungeonId?: string; team?: string[]; location?: number; difficulty?: string });
  if (body.team !== undefined && !isStringList(body.team)) return c.json({ error: "team must be a list of hero ids" }, 400);
  const dungeonId = currentDungeonId(body.dungeonId ?? DEFAULT_DUNGEON_ID);
  const team = body.team?.length ? body.team : defaultTeam(c.get("accountId"));
  // `location` is the numbered region-stage the client is on (Adventure's own
  // region-menu row) — opaque here, only interpreted server-side by
  // sceneDungeon (never trusted with anything beyond "which of THIS
  // dungeon's own scenes to try"). Only a plain number is honored.
  const location = typeof body.location === "number" ? body.location : undefined;
  // Anything but the literal "hard" plays normal: an unknown value never
  // reaches the stage gate as a third difficulty.
  const difficulty = body.difficulty === "hard" ? "hard" : "normal";
  try {
    const { battleId, state } = manual.start(c.get("accountId"), dungeonId, team, location, difficulty);
    return c.json({ battleId, state });
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.get("/api/battles/:id", (c) => {
  try {
    return c.json(manual.state(c.req.param("id"), c.get("accountId")));
  } catch (err) {
    if (err instanceof SubmitError) return mapSubmitError(c, err);
    return internalError(c, err);
  }
});

app.post("/api/battles/:id/actions", async (c) => {
  const body = await c.req.json<{ skillId?: unknown; targetId?: unknown }>().catch(() => null);
  // Only the intent is taken from the body - see BattleSessions.submit.
  if (typeof body?.skillId !== "string" || typeof body?.targetId !== "string" || !body.skillId || !body.targetId) {
    return c.json({ error: "skillId and targetId required" }, 400);
  }
  const action: Action = { skillId: body.skillId, targetId: body.targetId };
  try {
    return c.json(manual.submit(c.req.param("id"), c.get("accountId"), action));
  } catch (err) {
    if (err instanceof SubmitError) return mapSubmitError(c, err);
    return mapRunError(c, err); // settlement could surface a RunError
  }
});

// Tower climb — starts a manual battle on the next floor (a generated dungeon).
app.post("/api/tower/battle", (c) => {
  try {
    const { battleId, floor, state } = manual.startTower(c.get("accountId"));
    return c.json({ battleId, floor, state });
  } catch (err) {
    return mapRunError(c, err);
  }
});

// Dev-only instakill: wipe the current enemy wave of your OWN battle (advances to
// the next stage, or wins on the last). Mounted ONLY when DEV_TOOLS is set, so a
// normal/live build has no such route (404). Self-scoped in ManualBattles.instakill.
if (DEV_TOOLS) {
  console.log("⚠  DEV tools ENABLED (DEV_TOOLS is set) — instakill route mounted. Do NOT ship live.");
  app.post("/api/battles/:id/instakill", (c) => {
    try {
      return c.json(manual.instakill(c.req.param("id"), c.get("accountId")));
    } catch (err) {
      if (err instanceof SubmitError) return mapSubmitError(c, err);
      return mapRunError(c, err);
    }
  });
  // Dev-only: end your OWN PvP match now as a win or a loss, to see its end
  // screen (the designer, 2026-10-12) - the HUD's KILL and LOSE in a casual or
  // ranked match (pvp-live.ts devEnd).
  const devOutcome = async (c: { req: { json: <T>() => Promise<T> } }) => {
    const body = await c.req.json<{ outcome?: string }>().catch(() => ({}) as { outcome?: string });
    return body.outcome === "lose" ? "lose" : "win";
  };
  app.post("/api/pvp/casual/:id/dev-end", async (c) => {
    try {
      return c.json(casualPvp.devEnd(c.req.param("id"), c.get("accountId"), await devOutcome(c)));
    } catch (err) {
      return mapRunError(c, err);
    }
  });
  app.post("/api/pvp/ranked/:id/dev-end", async (c) => {
    try {
      return c.json(livePvp.devEnd(c.req.param("id"), c.get("accountId"), await devOutcome(c)));
    } catch (err) {
      return mapRunError(c, err);
    }
  });
  // Dev-only: set every living enemy in your OWN battle to 1 HP, so the next
  // real hit kills — for testing the death animation/kill-zoom without a
  // grind. Same self-scoping + gating as instakill above.
  app.post("/api/battles/:id/dev-sethp1", (c) => {
    try {
      return c.json(manual.setOneHp(c.req.param("id"), c.get("accountId")));
    } catch (err) {
      if (err instanceof SubmitError) return mapSubmitError(c, err);
      return mapRunError(c, err);
    }
  });
  // Dev-only: arm a one-shot "next attack is a guaranteed crit" flag on your
  // OWN battle. Takes effect on the player's next real, normally-validated
  // action (see BattleSessions.armForceCrit) — damage is still computed
  // entirely server-side, this only forces the crit roll.
  app.post("/api/battles/:id/dev-forcecrit", (c) => {
    try {
      return c.json(manual.armForceCrit(c.req.param("id"), c.get("accountId")));
    } catch (err) {
      if (err instanceof SubmitError) return mapSubmitError(c, err);
      return mapRunError(c, err);
    }
  });
  // Dev-only "free test currency": credit 1,000,000 gold
  // + 500 summon scrolls to the CALLER's own account (scrolls so the basic summon is
  // actually testable — the pull spends a scroll/free-roll, not gold yet). Reuses the
  // operator grant path; gated by DEV_TOOLS so a live build has no such route (404).
  app.post("/api/dev/grant", (c) => {
    try {
      const r = admin.grant(c.get("accountId"), {
        gold: 1_000_000,
        scrolls: 500,
        premiumScrolls: 500,
        // The Upgrade building's two materials, so it can be tried without
        // farming the dungeons that drop them.
        items: { [config.gear.upgrade.materials.iron]: 500, [config.gear.upgrade.materials.rekin]: 500 },
      });
      return c.json({
        gold: r.balances.gold,
        scrolls: r.balances.scrolls,
        premiumScrolls: r.balances.premiumScrolls,
      });
    } catch (err) {
      return mapRunError(c, err);
    }
  });

  // Dev-only: create (or repair) the unlimited dev test account and mint a
  // session for it. Body `{ heroIds?: string[] }` — the caller passes the
  // sprite-covered roster, since the sprite registry lives in web/ and this
  // is server code; omitted, it falls back to every registered HeroTemplate.
  //
  // This is the ONLY way into that account: its id is `dev`, which no login
  // path can produce (guests get `guest:<uuid>`) — so without DEV_TOOLS this route 404s and the
  // account is unreachable even if its row exists in a persisted snapshot.
  app.post("/api/dev/login", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { heroIds?: string[] };
    const heroIds = Array.isArray(body.heroIds) && body.heroIds.length
      ? body.heroIds
      : Object.keys(config.heroes);
    try {
      const seeded = seedDevAccount({ accounts: accountsRepo, admin, game, config, now: clock.now() }, heroIds);
      return c.json({ ...seeded, token: sessions.create(DEV_ACCOUNT_ID) });
    } catch (err) {
      return mapRunError(c, err);
    }
  });

  // Dev-only: social test data for the CALLER's own account - friend requests
  // from fake players, test guilds, invitations and the caller's guild side,
  // and the test redeem code (dev-social.ts says what each part does).
  // DEV_TOOLS-gated, zero live surface.
  app.post("/api/dev/social-fixtures", (c) => {
    try {
      return c.json(seedSocialFixtures(
        { accounts: accountsRepo, guilds, friends, dm, redeem, seedBot },
        c.get("accountId"),
      ));
    } catch (err) {
      return mapRunError(c, err);
    }
  });

  // Dev-only: clear the caller's world-map region unlocks (re-lock everything) so
  // the reveal animations can be re-tested without a fresh account. Never used by
  // real gameplay — DEV_TOOLS-gated, zero live surface.
  app.post("/api/dev/reset-regions", (c) => {
    try {
      return c.json(game.resetRegions({ accountId: c.get("accountId") }));
    } catch (err) {
      return mapRunError(c, err);
    }
  });

  // Dev-only: put the caller back on the tutorial's first step, so the whole
  // 18-step walk can be replayed without creating a new account (it is
  // otherwise a one-shot per account). Replaying grants its ring and pays its
  // reward again — a dev aid that hands things out, like every route around
  // it. Never used by real gameplay — DEV_TOOLS-gated, zero live surface.
  app.post("/api/dev/reset-tutorial", (c) => {
    try {
      return c.json(game.resetTutorial({ accountId: c.get("accountId") }));
    } catch (err) {
      return mapRunError(c, err);
    }
  });

  // Dev-only: grant a batch (default 24, random slots) of REAL, server-rolled
  // gear (the exact rollGearPiece mechanic real dungeon drops use — no
  // fabricated data) so the Equipment screen's equip/sell mechanic is
  // testable without waiting on real drops. Optional body `{perSlot}` instead
  // grants exactly that many of EVERY slot type (guaranteed coverage — see
  // GameService.grantTestGear's own doc comment). Never used by real
  // gameplay — DEV_TOOLS-gated, zero live surface.
  app.post("/api/dev/grant-gear", async (c) => {
    const body = await c.req.json<{ perSlot?: number }>().catch(() => ({}) as { perSlot?: number });
    try {
      game.grantTestGear({ accountId: c.get("accountId"), ...(body.perSlot != null ? { perSlot: body.perSlot } : {}) });
      return c.json({ ok: true });
    } catch (err) {
      return mapRunError(c, err);
    }
  });

  // Sprite Lab's "Add maps from folder": mirror the designer's map folder (assets/Combat/maps/UpscaleOff)
  // into web/public/bg/official/ and rebuild index.json from it - added, renamed and deleted files all show
  // (src/server/syncBackgrounds.ts). A map a published scene uses keeps its file when it leaves the folder.
  // DEV_TOOLS-gated (designer's authoring tool), zero live surface.
  app.post("/api/dev/sync-backgrounds", (c) => {
    const keepFiles = new Set<string>();
    for (const scene of Object.values(officialScenes.all())) {
      const bg = (scene as { bg?: unknown } | null)?.bg;
      if (typeof bg !== "string") continue;
      keepFiles.add(bg); // a scene may hold its url raw or encoded
      try { keepFiles.add(decodeURI(bg)); } catch { /* not encoded */ }
    }
    return c.json(syncBackgrounds({
      src: join(process.cwd(), BACKGROUND_SOURCE_DIR),
      dest: join(process.cwd(), "web", "public", "bg", "official"),
      keepFiles,
    }));
  });

  // ...and what that sync wrote, served from the folder it wrote it to. A built server (:8787) serves
  // web/dist, a copy of web/public taken at the last build: there the index Sprite Lab fetches was the
  // build's and the new maps were not there at all - a picked map drew nothing, and a refresh lost it
  // from the list (2026-10-12). Registered before the dist's static serve, so it wins; a file not in
  // the folder falls through to the dist. `no-cache`: these files change while the page is open.
  // DEV_TOOLS only - without it /bg/official/ is the build's, as for every other static file.
  // The header goes on the response serveStatic hands back (only a file it found gets one): its onFound
  // runs after that response is built, and a header set there did not reach it under app.request.
  const liveBackgrounds = serveStatic({ root: "./web/public" });
  app.get("/bg/official/*", async (c, next) => {
    const res = await liveBackgrounds(c, next);
    if (res instanceof Response) res.headers.set("Cache-Control", "no-cache");
    return res;
  });
}

// In-battle autoplay: the server takes the AI's turn (requires autoplay unlocked).
app.post("/api/battles/:id/auto-step", (c) => {
  try {
    return c.json(manual.autoStep(c.req.param("id"), c.get("accountId")));
  } catch (err) {
    if (err instanceof SubmitError) return mapSubmitError(c, err);
    return mapRunError(c, err);
  }
});

// A PvE fight given up (QUIT): settled as a loss, the defeat screen's rewards.
app.post("/api/battles/:id/forfeit", (c) => {
  try {
    return c.json(manual.forfeit(c.req.param("id"), c.get("accountId")));
  } catch (err) {
    if (err instanceof SubmitError) return mapSubmitError(c, err);
    return mapRunError(c, err);
  }
});

// --- real run pipeline (energy + rewards) -----------------------------------

// This is the AUTOPLAY endpoint: it always runs as an auto resolve, so it is
// always level-gated AND charges the Gold fee. (Never honor a client `auto:false`
// here — that would be a free, ungated instant-resolve, bypassing the sink.)
app.post("/api/runs", async (c) => {
  const body = await c.req
    .json<{ dungeonId?: string; team?: string[]; runId?: string; location?: number }>()
    .catch(() => ({}) as { dungeonId?: string; team?: string[]; runId?: string; location?: number });
  if (body.team !== undefined && !isStringList(body.team)) return c.json({ error: "team must be a list of hero ids" }, 400);
  const dungeonId = currentDungeonId(body.dungeonId ?? DEFAULT_DUNGEON_ID);
  const team = body.team?.length ? body.team : defaultTeam(c.get("accountId"));
  // The region-menu row, as /api/battles takes it: its fight and its
  // published scene (GameService.fightAt), and the row the gate checks.
  const location = typeof body.location === "number" ? body.location : undefined;
  try {
    const result = game.runDungeon({
      accountId: c.get("accountId"),
      dungeonId,
      teamHeroInstanceIds: team,
      runId: body.runId ?? randomUUID(),
      auto: true,
      ...(location !== undefined ? { location } : {}),
    });
    return c.json(result);
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/autoplay/unlock", (c) => {
  try {
    return c.json(game.unlockAutoplay({ accountId: c.get("accountId") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/team", async (c) => {
  const body = await c.req
    .json<{ instanceIds?: string[] }>()
    .catch(() => ({}) as { instanceIds?: string[] });
  if (body.instanceIds !== undefined && !isStringList(body.instanceIds)) return c.json({ error: "instanceIds must be a list of hero ids" }, 400);
  try {
    return c.json(game.setActiveTeam({ accountId: c.get("accountId"), instanceIds: body.instanceIds ?? [] }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/heroes/favorite", async (c) => {
  const body = await c.req
    .json<{ instanceId?: string; favorite?: boolean }>()
    .catch(() => ({}) as { instanceId?: string; favorite?: boolean });
  if (!body.instanceId) return c.json({ error: "instanceId required" }, 400);
  try {
    return c.json(
      game.setHeroFavorite({
        accountId: c.get("accountId"),
        instanceId: body.instanceId,
        favorite: body.favorite === true,
      }),
    );
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/team/defense", async (c) => {
  const body = await c.req
    .json<{ instanceIds?: string[] }>()
    .catch(() => ({}) as { instanceIds?: string[] });
  if (body.instanceIds !== undefined && !isStringList(body.instanceIds)) return c.json({ error: "instanceIds must be a list of hero ids" }, 400);
  try {
    return c.json(game.setDefenseTeam({ accountId: c.get("accountId"), instanceIds: body.instanceIds ?? [] }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/team/guild-defense", async (c) => {
  const body = await c.req
    .json<{ instanceIds?: string[] }>()
    .catch(() => ({}) as { instanceIds?: string[] });
  if (body.instanceIds !== undefined && !isStringList(body.instanceIds)) return c.json({ error: "instanceIds must be a list of hero ids" }, 400);
  try {
    return c.json(game.setGuildDefenseTeam({ accountId: c.get("accountId"), instanceIds: body.instanceIds ?? [] }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/account/unlock-region", async (c) => {
  const body = await c.req.json<{ regionId?: string }>().catch(() => ({}) as { regionId?: string });
  if (!body.regionId) return c.json({ error: "regionId required" }, 400);
  try {
    return c.json(game.unlockRegion({ accountId: c.get("accountId"), regionId: body.regionId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- gear / runes -----------------------------------------------------------

app.post("/api/gear/equip", async (c) => {
  const body = await c.req
    .json<{ instanceId?: string; gearId?: string }>()
    .catch(() => ({}) as { instanceId?: string; gearId?: string });
  if (!body.instanceId || !body.gearId) return c.json({ error: "instanceId and gearId required" }, 400);
  try {
    game.equipGear({ accountId: c.get("accountId"), instanceId: body.instanceId, gearId: body.gearId });
    return c.json({ ok: true });
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/gear/unequip", async (c) => {
  const body = await c.req
    .json<{ instanceId?: string; slot?: string }>()
    .catch(() => ({}) as { instanceId?: string; slot?: string });
  if (!body.instanceId || !body.slot) return c.json({ error: "instanceId and slot required" }, 400);
  try {
    game.unequipGear({ accountId: c.get("accountId"), instanceId: body.instanceId, slot: body.slot as GearSlot });
    return c.json({ ok: true });
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- the Upgrade building (game/upgrade.ts) -----------------------------------
//
// A request names the piece and its own request id - nothing else is read from
// the body. The chance, the cost, the roll and the resulting numbers are the
// server's; a client that sends `success`, `level` or `rarity` sends words
// nobody reads (tests/server/upgrade-route.test.ts). The id makes a retry
// safe (GameService.applyOnce); without one the server mints a fresh one, as
// the summon route does.
const upgradeBody = async (c: Context) =>
  (await c.req.json<{ gearId?: unknown; upgradeId?: unknown }>().catch(() => ({}))) as { gearId?: unknown; upgradeId?: unknown };

for (const [path, run] of [
  ["/api/upgrade/enhance", (r: { accountId: string; gearId: string; upgradeId: string }) => game.enhanceGear(r)],
  ["/api/upgrade/rarity", (r: { accountId: string; gearId: string; upgradeId: string }) => game.upgradeRarity(r)],
] as const) {
  app.post(path, async (c) => {
    const body = await upgradeBody(c);
    if (typeof body.gearId !== "string" || !body.gearId) return c.json({ error: "gearId required" }, 400);
    const upgradeId = typeof body.upgradeId === "string" && body.upgradeId ? body.upgradeId : randomUUID();
    try {
      return c.json(run({ accountId: c.get("accountId"), gearId: body.gearId, upgradeId }));
    } catch (err) {
      return mapRunError(c, err);
    }
  });
}

/** Read-only: what both tabs would do to a piece (the window shows only this). */
app.post("/api/upgrade/quote", async (c) => {
  const body = await upgradeBody(c);
  if (typeof body.gearId !== "string" || !body.gearId) return c.json({ error: "gearId required" }, 400);
  try {
    return c.json(game.quoteUpgrade({ accountId: c.get("accountId"), gearId: body.gearId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/gear/sell", async (c) => {
  const body = await c.req.json<{ gearId?: string }>().catch(() => ({}) as { gearId?: string });
  if (!body.gearId) return c.json({ error: "gearId required" }, 400);
  try {
    const { price } = game.sellGear({ accountId: c.get("accountId"), gearId: body.gearId });
    return c.json({ ok: true, price });
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- hero sacrifice + sell (the roster's outflow) ----------------------------

/**
 * Fuse/sacrifice: dupes -> levels. The screen calls the mechanic "Sacrifice",
 * so the route carries that name.
 *
 * There used to be a second route, POST /api/heroes/fuse, described as "an
 * alias — deliberately the SAME handler, not a second implementation". It was
 * not an alias in any routing sense: it was a byte-for-byte duplicated handler
 * body sitting above this one, so "one set of guards" held only because both
 * copies happened to call the same `game.fuseHeroes`. Deleted 2026-09-03 along
 * with its only client caller, which had none of its own. Nothing about the
 * mechanic changed — `game.fuseHeroes` is untouched and every fusion test
 * exercises it directly.
 */
app.post("/api/heroes/sacrifice", async (c) => {
  const body = await c.req
    .json<{ targetId?: string; fodderIds?: string[] }>()
    .catch(() => ({}) as { targetId?: string; fodderIds?: string[] });
  if (body.fodderIds !== undefined && !isStringList(body.fodderIds)) return c.json({ error: "fodderIds must be a list of hero ids" }, 400);
  if (!body.targetId) return c.json({ error: "targetId required" }, 400);
  try {
    return c.json(
      game.fuseHeroes({ accountId: c.get("accountId"), targetId: body.targetId, fodderIds: body.fodderIds ?? [] }),
    );
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/heroes/sell", async (c) => {
  const body = await c.req
    .json<{ heroIds?: string[] }>()
    .catch(() => ({}) as { heroIds?: string[] });
  if (body.heroIds !== undefined && !isStringList(body.heroIds)) return c.json({ error: "heroIds must be a list of hero ids" }, 400);
  try {
    return c.json(game.sellHeroes({ accountId: c.get("accountId"), heroIds: body.heroIds ?? [] }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

/** Read-only quote so the screen's total is the server's number, not the client's. */
app.post("/api/heroes/sacrifice/quote", async (c) => {
  const body = await c.req
    .json<{ fodderIds?: string[]; targetId?: string }>()
    .catch(() => ({}) as { fodderIds?: string[]; targetId?: string });
  if (body.fodderIds !== undefined && !isStringList(body.fodderIds)) return c.json({ error: "fodderIds must be a list of hero ids" }, 400);
  try {
    return c.json(game.quoteSacrifice({
      accountId: c.get("accountId"), fodderIds: body.fodderIds ?? [], targetId: body.targetId ?? null,
    }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/heroes/sell/quote", async (c) => {
  const body = await c.req
    .json<{ heroIds?: string[] }>()
    .catch(() => ({}) as { heroIds?: string[] });
  if (body.heroIds !== undefined && !isStringList(body.heroIds)) return c.json({ error: "heroIds must be a list of hero ids" }, 400);
  try {
    return c.json(game.quoteHeroSale({ accountId: c.get("accountId"), heroIds: body.heroIds ?? [] }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- web quickplay (instant, average loot; gated by 5 web wins) --------------

app.post("/api/quickplay", async (c) => {
  const body = await c.req
    .json<{ dungeonId?: string; runId?: string }>()
    .catch(() => ({}) as { dungeonId?: string; runId?: string });
  const dungeonId = currentDungeonId(body.dungeonId ?? DEFAULT_DUNGEON_ID);
  try {
    return c.json(
      game.quickPlay({ accountId: c.get("accountId"), dungeonId, runId: body.runId ?? randomUUID() }),
    );
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- battle replays (capped per account) ------------------------------------

// --- Sprite Lab "official scenes" (server-synced authored battle scenes) -----
// GET returns every authored scene keyed `<dungeon>-<location>-<part>`; the
// real battle reads it so scenes work on ANY port/browser (not per-origin
// localStorage). Publish is DEV_TOOLS-gated (the designer's authoring tool) —
// mounted only when DEV_TOOLS is set, zero live surface otherwise.
app.get("/api/official-scenes", (c) => c.json(officialScenes.all()));
if (DEV_TOOLS) {
  app.post("/api/official-scenes", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { key?: string; scene?: unknown };
    if (!body.key || typeof body.key !== "string" || body.scene == null) return c.json({ error: "key + scene required" }, 400);
    officialScenes.set(body.key, body.scene);
    return c.json({ ok: true });
  });
  // PART of a scene (round 4, the designer: "Make live / Publish must not
  // overwrite anything I did not publish in that step"): what one publish
  // changed, applied onto the scene held here. Both authoring tools publish
  // through this, so neither puts back what the other - or another browser -
  // published since (src/game/official-scene-patch.ts).
  app.post("/api/official-scenes/patch", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { key?: unknown; patch?: unknown };
    if (!body.key || typeof body.key !== "string" || body.patch == null) return c.json({ error: "key + patch required" }, 400);
    const patch = parseScenePatch(body.patch);
    if (typeof patch === "string") return c.json({ error: patch }, 400);
    const scene = officialScenes.patch(body.key, patch, clock.now());
    if (typeof scene === "string") return c.json({ error: scene }, 400);
    return c.json({ ok: true, scene });
  });
  app.delete("/api/official-scenes/:key", (c) => {
    officialScenes.remove(c.req.param("key"));
    return c.json({ ok: true });
  });
}

app.get("/api/replays", (c) => c.json(replays.list(c.get("accountId"))));

app.get("/api/replays/:id", (c) => {
  const rec = replays.get(c.get("accountId"), c.req.param("id"));
  if (!rec) return c.json({ error: "replay not found" }, 404);
  return c.json(rec);
});

// --- in-app notifications ---------------------------------------------------

app.get("/api/notifications", (c) =>
  c.json({ unread: notifications.unreadCount(c.get("accountId")), items: notifications.list(c.get("accountId")) }),
);

app.post("/api/notifications/read", (c) => {
  notifications.markRead(c.get("accountId"));
  return c.json({ ok: true });
});

// --- chat: global village + per-guild channels ------------------------------

/** Resolve a client channel name → an authoritative store key, or null.
 *  "guild" maps to the CALLER'S own guild (never an arbitrary one). */
function chatChannelKey(accountId: string, raw: string | undefined): string | null {
  if (raw === "guild") {
    const acc = accountsRepo.get(accountId);
    return acc?.guildId ? `guild:${acc.guildId}` : null;
  }
  return "village";
}

/**
 * Two shapes, chosen by whether the caller sent a cursor.
 *
 * WITHOUT `since`: the array this has always returned. The whole 80-message
 * buffer is 11.6KB and the web client polls every 4s, which measured out at
 * 873KB/s across 300 players for a channel that mostly does not change — but a
 * build already in somebody's browser cache still expects an array, so the old
 * shape stays the answer to the old question.
 *
 * WITH `since`: only what is new, or the whole buffer when the server cannot
 * prove the caller's position is covered (`ChatStore.delta` lists every reason).
 * `rev` comes back from the previous answer and is what makes a DELETED message
 * disappear from a client that already had it.
 */
app.get("/api/chat", (c) => {
  const key = chatChannelKey(c.get("accountId"), c.req.query("channel"));
  const since = c.req.query("since");
  if (since === undefined) {
    return c.json(key ? chat.list(key) : []); // not in a guild → empty guild channel
  }
  if (!key) return c.json({ full: true, rev: 0, cursor: 0, messages: [] });
  return c.json(chat.delta(key, Number(since), Number(c.req.query("rev") ?? 0)));
});

app.post("/api/chat", async (c) => {
  const body = await c.req.json<{ text?: string; channel?: string }>().catch(() => ({}) as { text?: string; channel?: string });
  if (typeof body?.text !== "string" || !body.text) return c.json({ error: "text required" }, 400);
  const key = chatChannelKey(c.get("accountId"), body.channel);
  if (!key) return c.json({ error: "join a guild first", code: "NO_GUILD" }, 400);
  try {
    return c.json(chat.post(c.get("accountId"), body.text, key));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- private messages between friends (dm.ts) ------------------------------
//
// Every route answers NOT_FRIENDS for anyone who is not the caller's friend,
// whether that id exists or not. The limits are dm.ts's own (DmConfig), like
// chat's, so these are not in WRITE_LIMITS either.

/** The caller's conversations with their friends, newest first, with unread counts. */
app.get("/api/dm", (c) => {
  try {
    return c.json(dm.list(c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

/** One conversation: what is new since `since`, or all of it (`full`). */
app.get("/api/dm/:friendId", (c) => {
  try {
    return c.json(dm.conversation(c.get("accountId"), c.req.param("friendId"), Number(c.req.query("since") ?? 0)));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/dm/:friendId", async (c) => {
  const body = await c.req.json<{ text?: string }>().catch(() => ({}) as { text?: string });
  if (typeof body?.text !== "string" || !body.text) return c.json({ error: "text required" }, 400);
  try {
    return c.json(dm.send(c.get("accountId"), c.req.param("friendId"), body.text));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/dm/:friendId/read", (c) => {
  try {
    return c.json(dm.read(c.get("accountId"), c.req.param("friendId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- the shop's goods, for Gold (goodsShop.ts, spend.ts) ---------------------
// The client names WHAT and a request id, never a price. Each spend is
// synchronous from the account read to its save, so two at once cannot both
// spend the same Gold, and the same request id twice is one spend.

app.get("/api/shop/goods", (c) => c.json(goodsShop.catalog(c.get("accountId"))));
app.post("/api/shop/goods/buy", async (c) => {
  const body = await c.req.json<{ item?: unknown; requestId?: unknown }>().catch(() => ({}) as { item?: unknown; requestId?: unknown });
  try {
    return c.json(goodsShop.buy(c.get("accountId"), body.item, body.requestId));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// The Daily Shop: today's shelf for the caller, the same on every call until a
// refresh or midnight UTC; a refresh is counted on the account and costs Gold,
// and BUY on a card spends it (dailyShop.ts).
app.get("/api/shop/daily", (c) => c.json(dailyShop.shelf(c.get("accountId"))));
app.post("/api/shop/daily/refresh", async (c) => {
  const body = await c.req.json<{ requestId?: unknown }>().catch(() => ({}) as { requestId?: unknown });
  try {
    return c.json(dailyShop.refresh(c.get("accountId"), body.requestId));
  } catch (err) {
    return mapRunError(c, err);
  }
});
app.post("/api/shop/daily/buy", async (c) => {
  const body = await c.req.json<{ offerId?: unknown; requestId?: unknown }>().catch(() => ({}) as { offerId?: unknown; requestId?: unknown });
  try {
    return c.json(dailyShop.buy(c.get("accountId"), body.offerId, body.requestId));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- summon / spell unlock / daily quests -----------------------------------

app.post("/api/summon", async (c) => {
  const body = await c.req
    .json<{ free?: boolean; premium?: boolean; summonId?: string }>()
    .catch(() => ({}) as { free?: boolean; premium?: boolean; summonId?: string });
  try {
    const result = game.summon({
      accountId: c.get("accountId"),
      free: !!body.free,
      premium: !!body.premium,
      summonId: body.summonId ?? randomUUID(),
    });
    const t = config.heroes[result.heroId];
    return c.json({ ...result, name: t?.name ?? result.heroId });
  } catch (err) {
    return mapRunError(c, err);
  }
});

// The "×10" pull — ten sequential summons in one call, returned as a batch (the
// client reveals them one at a time via the existing single-pull reveal card;
// a richer one-swirl-then-carousel UI is a follow-up).
app.post("/api/summon/x10", async (c) => {
  const body = await c.req
    .json<{ premium?: boolean; batchId?: string }>()
    .catch(() => ({}) as { premium?: boolean; batchId?: string });
  try {
    const batchId = body.batchId ?? randomUUID();
    const results = game.summonBatch({
      accountId: c.get("accountId"),
      premium: !!body.premium,
      batchId,
    });
    return c.json({
      batchId,
      pulls: results.map((r) => ({ ...r, name: config.heroes[r.heroId]?.name ?? r.heroId })),
    });
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/spells/unlock", async (c) => {
  const body = await c.req
    .json<{ instanceId?: string; unlockId?: string }>()
    .catch(() => ({}) as { instanceId?: string; unlockId?: string });
  if (!body.instanceId) return c.json({ error: "instanceId required" }, 400);
  try {
    return c.json(
      game.unlockSpell({
        accountId: c.get("accountId"),
        instanceId: body.instanceId,
        unlockId: body.unlockId ?? randomUUID(),
      }),
    );
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.get("/api/quests", (c) => {
  try {
    return c.json(game.listQuests(c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/quests/:id/claim", async (c) => {
  const body = await c.req.json<{ claimId?: string }>().catch(() => ({}) as { claimId?: string });
  try {
    return c.json(
      game.claimQuest({
        accountId: c.get("accountId"),
        questId: c.req.param("id"),
        claimId: body.claimId ?? randomUUID(),
      }),
    );
  } catch (err) {
    return mapRunError(c, err);
  }
});

// A screen opened ("visit" quests). The client's word, on a closed list of
// places - see GameService.recordVisit.
app.post("/api/quests/visit", async (c) => {
  const body = await c.req.json<{ place?: string }>().catch(() => ({}) as { place?: string });
  if (!body.place) return c.json({ error: "place required" }, 400);
  try {
    return c.json(game.recordVisit({ accountId: c.get("accountId"), place: body.place }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- tutorial ---------------------------------------------------------------

app.post("/api/tutorial/advance", async (c) => {
  const body = await c.req.json<{ stepId?: string }>().catch(() => ({}) as { stepId?: string });
  if (!body.stepId) return c.json({ error: "stepId required" }, 400);
  try {
    return c.json(game.advanceTutorial({ accountId: c.get("accountId"), stepId: body.stepId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// The client is in the village on a `battle` step: the fight or its reward
// screens are gone. The server decides whether that battle was won (on past
// the rewards) or lost (back to fight it again) - GameService.tutorialBattleLost.
app.post("/api/tutorial/battle-lost", async (c) => {
  const body = await c.req.json<{ stepId?: string }>().catch(() => ({}) as { stepId?: string });
  if (!body.stepId) return c.json({ error: "stepId required" }, 400);
  try {
    const accountId = c.get("accountId");
    const before = game.getAccount(accountId)?.tutorialStep ?? 0;
    const result = game.tutorialBattleLost({ accountId, stepId: body.stepId });
    // Sent back to fight it again: the fight the reload left can never pay now - drop it, its energy back.
    if (result.step < before) manual.abandonOpen(accountId);
    return c.json(result);
  } catch (err) {
    return mapRunError(c, err);
  }
});

// The knight's word after the first lost PvE fight has been shown
// (Account.lossTip). Only ever moves "due" to "seen", and the step pays the
// word's Basic Scrolls (config.firstLossScrolls) - once: nothing to farm.
app.post("/api/account/loss-tip-seen", (c) => {
  try {
    return c.json(game.lossTipSeen(c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- guilds -----------------------------------------------------------------

app.get("/api/guilds", (c) => c.json(guilds.list()));

app.get("/api/guilds/mine", (c) => c.json(guilds.mine(c.get("accountId"))));

// Join policy + the request queue (the designer's "open / request only").
// Everything here is registered above /api/guilds/:id on purpose - the param
// route would otherwise swallow "policy"/"requests"/"config" and go looking
// for a guild by that name.
app.post("/api/guilds/policy", async (c) => {
  const body = await c.req.json<{ policy?: unknown }>().catch(() => null);
  if (body?.policy !== "open" && body?.policy !== "request") {
    return c.json({ error: "policy must be 'open' or 'request'" }, 400);
  }
  try {
    return c.json(guilds.setJoinPolicy({ accountId: c.get("accountId"), policy: body.policy }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// Ranks (src/game/guildRoles.ts). Every one of these asks the caller's own
// rank in their own guild on the server; nothing the client says about ranks
// is taken.
app.post("/api/guilds/role", async (c) => {
  const body = await c.req.json<{ memberId?: unknown; role?: unknown }>().catch(() => null);
  if (typeof body?.memberId !== "string" || typeof body.role !== "string") {
    return c.json({ error: "memberId and role required" }, 400);
  }
  try {
    return c.json(guilds.setRole({ accountId: c.get("accountId"), memberId: body.memberId, role: body.role as GuildRole }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/transfer", async (c) => {
  const body = await c.req.json<{ memberId?: unknown }>().catch(() => null);
  if (typeof body?.memberId !== "string") return c.json({ error: "memberId required" }, 400);
  try {
    return c.json(guilds.transferLeadership({ accountId: c.get("accountId"), memberId: body.memberId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/disband", (c) => {
  try {
    return c.json(guilds.disband({ accountId: c.get("accountId") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/description", async (c) => {
  const body = await c.req.json<{ text?: unknown }>().catch(() => null);
  if (typeof body?.text !== "string") return c.json({ error: "text required" }, 400);
  try {
    return c.json(guilds.setDescription({ accountId: c.get("accountId"), text: body.text }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// The caller's own pending requests — what the browse list shows as "asked".
app.get("/api/guilds/requests/mine", (c) => c.json(guilds.myJoinRequests(c.get("accountId"))));

app.post("/api/guilds/:id/request", (c) => {
  try {
    return c.json(guilds.requestJoin({ accountId: c.get("accountId"), guildId: c.req.param("id") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/:id/request/cancel", (c) => {
  try {
    return c.json(guilds.cancelJoinRequest({ accountId: c.get("accountId"), guildId: c.req.param("id") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// Leader-only. `memberId` is the waiting account, not a member yet.
app.post("/api/guilds/requests/accept", async (c) => {
  const body = await c.req.json<{ memberId?: unknown }>().catch(() => null);
  if (typeof body?.memberId !== "string" || !body.memberId) {
    return c.json({ error: "memberId required" }, 400);
  }
  try {
    return c.json(guilds.acceptJoinRequest({ accountId: c.get("accountId"), memberId: body.memberId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/requests/decline", async (c) => {
  const body = await c.req.json<{ memberId?: unknown }>().catch(() => null);
  if (typeof body?.memberId !== "string" || !body.memberId) {
    return c.json({ error: "memberId required" }, 400);
  }
  try {
    return c.json(guilds.declineJoinRequest({ accountId: c.get("accountId"), memberId: body.memberId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// Invitations. The leader sends one by name and can take it back; the invited
// player accepts (joining whatever the join policy says) or declines.
app.get("/api/guilds/invites/mine", (c) => c.json(guilds.myInvites(c.get("accountId"))));

app.post("/api/guilds/invites", async (c) => {
  const body = await c.req.json<{ name?: unknown }>().catch(() => null);
  if (typeof body?.name !== "string" || !body.name.trim()) {
    return c.json({ error: "name required" }, 400);
  }
  try {
    return c.json(guilds.invite({ accountId: c.get("accountId"), name: body.name }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/invites/cancel", async (c) => {
  const body = await c.req.json<{ memberId?: unknown }>().catch(() => null);
  if (typeof body?.memberId !== "string" || !body.memberId) {
    return c.json({ error: "memberId required" }, 400);
  }
  try {
    return c.json(guilds.cancelInvite({ accountId: c.get("accountId"), memberId: body.memberId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/:id/invite/accept", (c) => {
  try {
    return c.json(guilds.acceptInvite({ accountId: c.get("accountId"), guildId: c.req.param("id") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/:id/invite/decline", (c) => {
  try {
    return c.json(guilds.declineInvite({ accountId: c.get("accountId"), guildId: c.req.param("id") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// What founding one COSTS, so the player reads it on the button instead of
// finding out from a refusal.
app.get("/api/guilds/config", (c) =>
  c.json({
    createCostGold: config.guild.createCostGold,
    memberCap: config.guild.memberCap,
    descriptionMaxLen: config.guild.descriptionMaxLen,
    minRunsForSocial: config.account.minRunsForSocial,
  }),
);

// A specific guild's full detail (real members incl. name/level/leader — not
// just the browse-row summary) — the Guild Detail screen's "SHOW GUILD" /
// search-result / "MY GUILD" entry points all resolve through this, so any
// guild's real roster is available regardless of whether it's the caller's
// own guild.
app.get("/api/guilds/:id", (c) => {
  try {
    return c.json(guilds.get(c.req.param("id"), c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds", async (c) => {
  const body = await c.req
    .json<{ name?: string; tag?: string }>()
    .catch(() => ({}) as { name?: string; tag?: string });
  if (typeof body?.name !== "string" || typeof body.tag !== "string" || !body.name || !body.tag) return c.json({ error: "name and tag required" }, 400);
  try {
    return c.json(guilds.create({ accountId: c.get("accountId"), name: body.name, tag: body.tag }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/:id/join", (c) => {
  try {
    return c.json(guilds.join({ accountId: c.get("accountId"), guildId: c.req.param("id") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/leave", (c) => {
  try {
    return c.json(guilds.leave({ accountId: c.get("accountId") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/kick", async (c) => {
  const body = await c.req.json<{ memberId?: unknown }>().catch(() => null);
  if (typeof body?.memberId !== "string" || !body.memberId) {
    return c.json({ error: "memberId required" }, 400);
  }
  try {
    return c.json(guilds.kick({ accountId: c.get("accountId"), memberId: body.memberId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/guilds/war", async (c) => {
  const body = await c.req
    .json<{ targetGuildId?: string }>()
    .catch(() => ({}) as { targetGuildId?: string });
  if (!body.targetGuildId) return c.json({ error: "targetGuildId required" }, 400);
  try {
    return c.json(guilds.declareWar({ accountId: c.get("accountId"), targetGuildId: body.targetGuildId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- friends ----------------------------------------------------------------

app.get("/api/friends", (c) => {
  try {
    return c.json(friends.list(c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/friends/requests", async (c) => {
  const body = await c.req.json<{ name?: string }>().catch(() => ({}) as { name?: string });
  if (typeof body?.name !== "string" || !body.name) return c.json({ error: "name required" }, 400);
  try {
    return c.json(friends.sendRequestByName({ accountId: c.get("accountId"), name: body.name }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/friends/requests/:fromId/accept", (c) => {
  try {
    return c.json(friends.accept({ accountId: c.get("accountId"), fromId: c.req.param("fromId") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/friends/requests/:fromId/decline", (c) => {
  try {
    return c.json(friends.decline({ accountId: c.get("accountId"), fromId: c.req.param("fromId") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// Take back a request you sent. Registered above /api/friends/:id/remove so
// the param route cannot read "requests" as a friend's id.
app.post("/api/friends/requests/:toId/cancel", (c) => {
  try {
    return c.json(friends.cancel({ accountId: c.get("accountId"), toId: c.req.param("toId") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// Empty the whole incoming inbox — clearing 50 one at a time is not something
// a player does, which is what made a full inbox a wall.
app.post("/api/friends/requests/clear", (c) => {
  try {
    return c.json(friends.clearIncoming({ accountId: c.get("accountId") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/friends/:id/remove", (c) => {
  try {
    return c.json(friends.remove({ accountId: c.get("accountId"), friendId: c.req.param("id") }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- Arena shop (spends Arena Points earned via casual + ranked PvP) --------
//
// The old async ladder (attack-charges + defense-team challenges) that used
// to also live under /api/pvp/* has been fully removed. This shop is what's
// left: Arena Points are earned by both casual and ranked PvP below, and
// game.buyArenaItem (service.ts) is their sole spend.

app.get("/api/pvp/arena-shop", (c) => c.json(config.pvp.arenaShop));

app.post("/api/pvp/arena-buy", async (c) => {
  const body = await c.req.json<{ item?: string; requestId?: string }>().catch(() => ({}) as { item?: string; requestId?: string });
  if (typeof body.item !== "string" || !body.item) return c.json({ error: "item required" }, 400);
  try {
    return c.json(game.buyArenaItem(c.get("accountId"), body.item, body.requestId as string));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- PvP arena modes: casual (vs NPC, Gold+XP) + ranked (live queue, Gold) ---
//
// Both are turn-by-turn: a move is a skill and its target, nothing the client
// measured. The Arena's minigames (src/game/minigame.ts) are the one place a
// player's own play counts, and there the server draws the challenge, holds
// it until its reveal and times the answer itself.

/** The game's PvP numbers the client shows. */
app.get("/api/pvp/config", (c) =>
  c.json({
    minigame: { enabled: config.pvp.minigame.enabled, resultMs: config.pvp.minigame.resultMs },
    casualEnergyCost: config.pvp.casual.energyCost,
    turnTimeoutMs: config.pvp.live.turnTimeoutMs,
    // The two rules a ranked win is paid by. The client quotes them when a win
    // paid nothing (settlement.unrewarded) instead of showing a silent 200 -> 200.
    minTurnsForReward: config.pvp.live.minTurnsForReward,
    minFightMs: config.pvp.live.minFightMs,
    maxRewardedWinsPerPairPerDay: config.pvp.live.maxRewardedWinsPerPairPerDay,
  }),
);

app.get("/api/pvp/casual/difficulties", (c) => c.json(casualPvp.difficulties()));

app.post("/api/pvp/casual/start", async (c) => {
  const body = await c.req.json<{ difficulty?: string }>().catch(() => ({}) as { difficulty?: string });
  try {
    return c.json(casualPvp.start(c.get("accountId"), typeof body?.difficulty === "string" ? body.difficulty : "medium"));
  } catch (err) {
    return mapRunError(c, err);
  }
});

/**
 * A round trip the server timed itself (minigame.ts LatencyTracker): the
 * client sends back a `serverNow` it got (`echo`) and how long it held it.
 */
function noteEcho(c: { req: { query: (k: string) => string | undefined } }, note: (echo: number, held: number) => void): void {
  const echo = Number(c.req.query("echo"));
  const held = Number(c.req.query("held"));
  if (Number.isFinite(echo) && Number.isFinite(held)) note(echo, held);
}

/**
 * The minigame GETs being held, counted (heldRequests.ts):
 * at most 2 at once per account and match - the oldest is let go when a third
 * comes - and 64 per address over every account, past which a new one is
 * refused. Exported for tests.
 */
export const heldMinigames = new HeldRequests(2, 64);

/**
 * A minigame's challenge, held until its reveal: the service says how long to
 * wait, the route waits (at most a few seconds at a time) and asks again - so
 * the challenge leaves the server at its reveal and not a poll later. The
 * first ask is not held, so a request for a match the caller does not play is
 * refused before it counts.
 */
async function heldChallenge(
  c: Context<AppEnv>,
  mode: "casual" | "ranked",
  ask: () => { waitMs: number } | { challenge: MinigameChallenge | null; serverNow: number },
): Promise<Response> {
  let out = ask();
  if (!("waitMs" in out)) return c.json(out);
  const held = heldMinigames.enter(`${c.get("accountId")}|${mode}|${c.req.param("id")}`, c.get("address"));
  if (!held) return c.json({ error: "slow down", code: "RATE_LIMITED" }, 429);
  try {
    for (let i = 0; i < 20; i++) {
      // let go for a newer request of the same match: answered as if the minigame were gone
      if (await held.sleep(Math.min(out.waitMs, 5000))) break;
      out = ask();
      if (!("waitMs" in out)) return c.json(out);
    }
    return c.json({ challenge: null, serverNow: Date.now() });
  } finally {
    held.release();
  }
}

app.get("/api/pvp/casual/:id/minigame/:n", async (c) => {
  try {
    noteEcho(c, (e, h) => casualPvp.noteLatency(c.get("accountId"), e, h));
    const n = Number(c.req.param("n"));
    return await heldChallenge(c, "casual", () => casualPvp.minigameChallenge(c.req.param("id"), c.get("accountId"), n));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/pvp/casual/:id/minigame/:n", async (c) => {
  const body = await c.req.json<MinigameAnswer>().catch(() => ({}) as MinigameAnswer);
  try {
    return c.json(casualPvp.minigameAnswer(c.req.param("id"), c.get("accountId"), Number(c.req.param("n")), body));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.get("/api/pvp/casual/:id", (c) => {
  try {
    noteEcho(c, (e, h) => casualPvp.noteLatency(c.get("accountId"), e, h));
    return c.json(casualPvp.state(c.req.param("id"), c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/pvp/casual/:id/act", async (c) => {
  const body = await c.req
    .json<{ skillId?: string; targetId?: string }>()
    .catch(() => ({}) as { skillId?: string; targetId?: string });
  if (!body.skillId || !body.targetId) return c.json({ error: "skillId and targetId required" }, 400);
  try {
    return c.json(casualPvp.act(c.req.param("id"), c.get("accountId"), { skillId: body.skillId, targetId: body.targetId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/pvp/casual/:id/forfeit", (c) => {
  try {
    return c.json(casualPvp.forfeit(c.req.param("id"), c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/pvp/ranked/queue", (c) => {
  try {
    return c.json(claimMatched(c, livePvp.joinQueue(c.get("accountId"))));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/pvp/ranked/leave", (c) => c.json(livePvp.leaveQueue(c.get("accountId"))));

// --- the launch event (trial.ts) -----------------------------------------------
// The Event window, and the two ways into an event match. The match itself is
// a live one: the ranked poll, act, minigame and forfeit routes drive it.

app.get("/api/trial", (c) => c.json(trial.view(c.get("accountId"))));

// The Event window was opened while its badge stood for `key` (badges.ts
// `event`): the badge goes until the event's next news. Only the key the
// server itself handed out counts (trial.ts markSeen); nothing else is read.
app.post("/api/trial/seen", async (c) => {
  const body = await c.req.json().catch(() => null);
  const key = body && typeof body.key === "string" && body.key.length <= 200 ? body.key : null;
  if (key === null) return c.json({ error: "key required" }, 400);
  trial.markSeen(c.get("accountId"), key);
  return c.json({ ok: true });
});

app.post("/api/trial/queue", (c) => {
  try {
    return c.json(claimMatched(c, livePvp.joinTrialQueue(c.get("accountId"))));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/trial/agent", async (c) => {
  const body = await c.req.json<{ difficulty?: unknown }>().catch(() => ({}) as { difficulty?: unknown });
  if (body.difficulty !== "apprentice" && body.difficulty !== "veteran" && body.difficulty !== "champion") {
    return c.json({ error: "difficulty must be apprentice, veteran or champion" }, 400);
  }
  try {
    return c.json(claimMatched(c, livePvp.challengeAgent(c.get("accountId"), body.difficulty)));
  } catch (err) {
    return mapRunError(c, err);
  }
});

/** The one endpoint the client polls — it also drives the whole state machine. */
app.get("/api/pvp/ranked/poll", (c) => {
  // The account's own match: refused to a window that is not the one playing it,
  // before the poll counts as the player being here.
  const current = livePvp.matchIdOf(c.get("accountId"));
  if (current && !tabClaims.check(claimKey(c, `live:${current}`), tabIdOf(c.req.header(TAB_HEADER)))) return otherTab(c);
  noteEcho(c, (e, h) => livePvp.noteLatency(c.get("accountId"), e, h));
  return c.json(livePvp.poll(c.get("accountId")));
});

/**
 * The fight this account is in, for a window that does not know it: a reload,
 * a reopened tab, a lost connection, another browser signed in. The newest
 * live match first (its clock runs), then a casual match, then a PvE battle;
 * every one of them the server's own state - board, turn, cooldowns, HP, the
 * turn clock, a minigame running - and claimed for THIS window (tabClaims.ts):
 * the window that had it is sent back to the menu on its next request.
 *
 * Settled fights are not offered: their result is the player's already, paid
 * once by the fight itself. The tutorial's fight is not resumed either - a
 * reload sends the tutorial back to fight it again (tutorialBattleLost),
 * which drops it and gives its energy back (/api/tutorial/battle-lost).
 */
app.get("/api/resume", (c) => {
  const accountId = c.get("accountId");
  const tab = tabIdOf(c.req.header(TAB_HEADER));
  try {
    const live = livePvp.openFor(accountId);
    if (live) {
      tabClaims.take(claimKey(c, `live:${live.matchId}`), tab);
      return c.json({ kind: "live", match: live });
    }
    const casual = casualPvp.openFor(accountId);
    if (casual) {
      tabClaims.take(claimKey(c, `casual:${casual.matchId}`), tab);
      return c.json({ kind: "casual", match: casual });
    }
    const account = game.getAccount(accountId);
    const inTutorial = !!account && !account.tutorialDone && account.tutorialStep < config.tutorial.steps.length;
    const pve = inTutorial ? null : manual.openFor(accountId);
    if (pve) {
      tabClaims.take(claimKey(c, `pve:${pve.battleId}`), tab);
      return c.json({ kind: "pve", ...pve });
    }
    return c.json({ kind: null });
  } catch (err) {
    return mapRunError(c, err);
  }
});

// A ranked match's minigame: the challenge, held until its reveal, and the answer.
app.get("/api/pvp/ranked/:id/minigame/:n", async (c) => {
  try {
    noteEcho(c, (e, h) => livePvp.noteLatency(c.get("accountId"), e, h));
    const n = Number(c.req.param("n"));
    return await heldChallenge(c, "ranked", () => livePvp.minigameChallenge(c.req.param("id"), c.get("accountId"), n));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/pvp/ranked/:id/minigame/:n", async (c) => {
  const body = await c.req.json<MinigameAnswer>().catch(() => ({}) as MinigameAnswer);
  try {
    return c.json(livePvp.minigameAnswer(c.req.param("id"), c.get("accountId"), Number(c.req.param("n")), body));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/pvp/ranked/:id/act", async (c) => {
  const body = await c.req
    .json<{ skillId?: string; targetId?: string }>()
    .catch(() => ({}) as { skillId?: string; targetId?: string });
  if (!body.skillId || !body.targetId) return c.json({ error: "skillId and targetId required" }, 400);
  try {
    return c.json(livePvp.act(c.req.param("id"), c.get("accountId"), { skillId: body.skillId, targetId: body.targetId }));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// The pick before a ranked fight: sent as it changes, then once with `lock`.
app.post("/api/pvp/ranked/:id/pick", async (c) => {
  const body = await c.req
    .json<{ heroIds?: unknown; lock?: unknown }>()
    .catch(() => ({}) as { heroIds?: unknown; lock?: unknown });
  if (!Array.isArray(body.heroIds) || !body.heroIds.every((h) => typeof h === "string")) {
    return c.json({ error: "heroIds required" }, 400);
  }
  try {
    return c.json(livePvp.pick(c.req.param("id"), c.get("accountId"), body.heroIds as string[], body.lock === true));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// The end of an event match's preview: this player is ready to fight.
app.post("/api/pvp/ranked/:id/ready", (c) => {
  try {
    return c.json(livePvp.trialReady(c.req.param("id"), c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// The player's screen has built the fight (its loading cover is gone): their
// turns run on the normal clock from now (pvp-live.ts loaded, loadGraceMs).
app.post("/api/pvp/ranked/:id/loaded", (c) => {
  try {
    return c.json(livePvp.loaded(c.req.param("id"), c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

app.post("/api/pvp/ranked/:id/forfeit", (c) => {
  try {
    return c.json(livePvp.forfeit(c.req.param("id"), c.get("accountId")));
  } catch (err) {
    return mapRunError(c, err);
  }
});

// --- leaderboards -----------------------------------------------------------

app.get("/api/leaderboard/players", (c) => {
  const sort = c.req.query("sort") === "level" ? "level" : "elo";
  return c.json(leaderboard.players(sort));
});

app.get("/api/leaderboard/guilds", (c) => c.json(leaderboard.guilds()));

// --- admin (mounted only when ADMIN_SECRET is set) --------------------------

const adminInspector = new AdminInspector({
  accounts: accountsRepo, sessions, bans, chat, reports, abuse, replays, activity, guilds, config, clock,
});
const adminRouter = createAdminRouter(admin, chat, reports, redeem, game, resetAllAccounts, backups, auditLog, {
  avatarDir: AVATAR_DIR,
  deleteDeps: accountDeleteDeps,
}, abuse, { inspector: adminInspector, activity }, trial, {
  resetPlan,
  seedBotPlan,
  removeSeedBots,
  guildTagDuplicates,
});
if (adminRouter) {
  app.route("/api/admin", adminRouter);
  const actors = parseAdminSecrets(process.env.ADMIN_SECRETS, process.env.ADMIN_SECRET).map((a) => a.name);
  console.log(`⚠  admin endpoints ENABLED — credentials: ${actors.join(", ")}`);
  console.log(`   audited to ${auditLog.path} (npm run audit:list)`);
}

// Serve the built web app (production). In dev, use Vite (npm run dev) instead.
// index.html is served read-fresh with `no-cache` (for BOTH "/" and client routes)
// so the browser always re-fetches it and picks up the new content-hashed bundles
// after a rebuild — never a stale UI. The hashed assets themselves stay cacheable.
const sendIndex = (c: Context) => {
  c.header("Cache-Control", "no-cache, no-store, must-revalidate");
  return c.html(readFileSync("./web/dist/index.html", "utf8"));
};
app.get("/", sendIndex); // root → fresh index (no-cache), before the greedy static serve

/**
 * How long a static file may be reused without asking. Measured before this
 * existed: a cold open of the Heroes screen pulled 9.1MB over 101 requests,
 * and NOTHING carried a `Cache-Control` or an `ETag` — so every asset fell to
 * the browser's own heuristics, and a 5.9MB packed sheet could be fetched
 * again for no reason.
 *
 * Two buckets, because the project versions its files in two different ways:
 *
 *  - CONTENT-ADDRESSED (`/sprites/packed/**` and Vite's `/assets/**`): the URL
 *    itself changes when the bytes do — the packer stamps `?v=<manifest
 *    version>` on every sheet URL and rewrites that version on every write,
 *    and Vite hashes its bundle names. A stale URL cannot exist, so a year and
 *    `immutable` are safe by construction.
 *  - EVERYTHING ELSE (`/bg`, `/ui`, `/village`, `/heroes`, `/items`,
 *    `/elements`, …): NOT reliably versioned. `village.jpg?v=5` is a
 *    hand-maintained number, and this project has already shipped stale bytes
 *    exactly that way — an overwritten `public/` image whose `?v=` nobody
 *    bumped. A long max-age would turn that from "hard-refresh fixes it" into
 *    days of a wrong asset. Ten minutes kills every re-fetch inside a play
 *    session, which is the whole cost measured, and still lets a replaced file
 *    appear within a coffee break.
 *
 * No `ETag` on purpose: this serveStatic does not implement conditional
 * requests, so an ETag would be sent and never asked about — a header that
 * looks like a saving and is not. Its `Last-Modified` IS asked about, once
 * the ten minutes are over: `notModified` answers that with a 304.
 */
const IMMUTABLE_PREFIXES = ["/sprites/packed/", "/assets/"];
const STATIC_MAX_AGE_S = 600;

// Dot paths (`/.git/config`, `/.env`, a shipped `.gitkeep`) are a 404 before
// serveStatic looks for them - see staticFallback.ts `isDotPath`.
app.use("/*", async (c, next) => {
  if (!isDotPath(c.req.path)) return next();
  c.header("Cache-Control", "no-store");
  return c.text("Not Found", 404);
});

// The built client's text files (the JS bundles, CSS, JSON, SVG) go out gzipped
// to a browser that accepts it - about a third of the bytes. Pictures and
// audio are compressed already and pass through as they are.
app.use("/*", compress());
app.use("/*", notModified);
app.use("/*", serveStatic({
  root: "./web/dist",
  onFound: (_path, c) => {
    // Static only. The API is registered above and returns before this ever
    // runs, but say it out loud: a cached /api response is a wrong balance on
    // someone's screen.
    if (c.req.path.startsWith("/api/")) return;
    const immutable = IMMUTABLE_PREFIXES.some((p) => c.req.path.startsWith(p));
    c.header("Cache-Control", immutable
      ? "public, max-age=31536000, immutable"
      : `public, max-age=${STATIC_MAX_AGE_S}`);
  },
})); // hashed assets + bg/heroes/dungeons/…

// What serveStatic did not find: a real 404 for anything that is a file, a
// directory the build ships, or the API — index.html only for what could be a
// page. See staticFallback.ts for why a 200 page on a missing file was a bug.
const STATIC_ROOTS: ReadonlySet<string> = (() => {
  try {
    return new Set(readdirSync("./web/dist", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
  } catch {
    return new Set<string>(); // no build yet: the extension and /api checks still apply
  }
})();
app.get("*", (c) => {
  const kind = fallbackFor(c.req.path, STATIC_ROOTS);
  if (kind === "api-404") return c.json({ error: "not found", code: "NOT_FOUND" }, 404);
  if (kind === "file-404") {
    c.header("Cache-Control", "no-store");
    return c.text("Not Found", 404);
  }
  return sendIndex(c);
});

const port = Number(process.env.PORT ?? 8787);
// HOST: the address to listen on. Unset = every interface, as before. A
// deployment behind a reverse proxy sets HOST=127.0.0.1, so the only way in is
// through the proxy (HTTPS, and the x-forwarded-for TRUSTED_PROXY counts on).
const hostname = process.env.HOST?.trim() || undefined;
serve({ fetch: app.fetch, port, ...(hostname ? { hostname } : {}) }, (info) => {
  console.log(`Server listening on http://${hostname ?? "localhost"}:${info.port} (release ${RELEASE_ID})`);
});

// `manual` is exported so the sweep is reachable: its timer has to be stoppable
// (a test that leaves one running holds the runner open) and sweep() itself has
// to be callable with an explicit clock, since waiting five real minutes is not
// a test. Nothing else should touch it.
export { app, manual };
