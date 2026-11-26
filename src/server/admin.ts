/**
 * Admin HTTP surface — deliberately minimal and OFF by default. It is mounted
 * only when `ADMIN_SECRET` is set in the server's environment, so a production
 * deploy that doesn't set it has ZERO admin attack surface (the routes simply
 * don't exist → 404). When mounted, every request must present the secret in
 * the `x-admin-secret` header, compared in constant time.
 *
 * This is the only network path to admin grants; its clients are the console
 * CLI (scripts/admin.ts) and any local admin tool that holds the secret.
 * There is no admin UI in the web client.
 *
 * Every state-changing route here is audited (src/server/audit.ts): an
 * `attempt` line is written BEFORE the handler runs and the request is refused
 * with 503 if that write fails, so an admin action can never happen without a
 * record. Reads are deliberately not audited — they change nothing, and
 * logging them buries the state changes in noise.
 */

import { Hono, type Context } from "hono";
import { unlinkSync } from "node:fs";
import { join } from "node:path";
import type { AdminGrant, AdminService } from "../game/admin";
import type { SnapshotBackups } from "./backup";
import type { ChatService } from "../game/chat";
import type { AbuseService } from "../game/abuse";
import type { ReportService } from "../game/report";
import type { RedeemCodeReward, RedeemService } from "../game/redeem";
import type { GameService } from "../game/service";
import { RunError } from "../game/types";
import { internalError } from "./internalError";
import { deleteAccount, type DeleteDeps } from "../game/account-delete";
import type { AdminAuditLog } from "./audit";
import { RateLimiter, clientKey } from "./rateLimiter";
import { parseAdminSecrets, requireStrongAdminSecrets, resolveActor } from "./audit";
import type { AdminInspector } from "./adminInspect";
import type { ActivityStore } from "../game/activity";
import type { TrialService } from "../game/trial";

/**
 * Route name for the audit log, derived from the path rather than repeated at
 * every handler so the two can't drift apart. `DELETE /redeem-codes/:code`
 * and `POST /redeem-codes` are the same first segment, so the method
 * disambiguates them.
 */
function describeRoute(url: string, method: string): { action: string; pathTarget: string | null } {
  const segs = new URL(url).pathname.split("/").filter(Boolean);
  const idx = segs.lastIndexOf("admin");
  const rest = idx >= 0 ? segs.slice(idx + 1) : segs.slice(-2);
  const first = rest[0] ?? "unknown";
  return {
    action: method === "DELETE" ? `${first}-delete` : first,
    pathTarget: rest[1] ? decodeURIComponent(rest[1]) : null,
  };
}

/** Whom the action was aimed at, from the request body or the URL. */
function targetOf(body: unknown, pathTarget: string | null): string | null {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    for (const key of ["accountId", "address", "code", "caseId"]) {
      const v = b[key];
      if (typeof v === "string" && v) return v;
    }
  }
  return pathTarget;
}

/** The literal confirmation string `POST /remove-seed-bots` requires (seedBots.ts holds the bots themselves). */
export const REMOVE_SEED_BOTS_CONFIRM = "REMOVE-SEED-BOTS";

/** The literal confirmation string `POST /reset-all-accounts` requires. */
export const RESET_CONFIRM = "RESET-ALL-ACCOUNTS";

/**
 * Build the admin router, or `null` if `ADMIN_SECRET` is unset (caller then
 * skips mounting it entirely).
 */
/** Wrong admin secrets one address may send per window before it is locked out. */
const ADMIN_WRONG_SECRETS_PER_WINDOW = 10;
const ADMIN_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
/**
 * Admin requests one address may make per minute WITH the right secret. A
 * profile view takes about five reads and the CLI makes one per command, so
 * this is far above either; it bounds what a leaked secret or a
 * runaway script can make the server do - every read here walks a store.
 */
export const ADMIN_REQUESTS_PER_MINUTE = 300;

/**
 * Admin actions recorded on the account they were aimed at, in its activity
 * log (activity.ts), so the panel's profile shows them beside what the player
 * did. Never `delete-account` (it would leave a record of the account it just
 * deleted) and nothing that is not about one account.
 */
const MODERATION_ACTIONS: Record<string, string> = {
  chatban: "Chat mute changed",
  "force-rename": "Name taken away (force-rename)",
  "clear-avatar": "Profile photo cleared",
  "ban-account": "Account ban changed",
  "report-resolve": "Report case resolved",
  "chat-delete": "Chat message deleted",
  "abuse-reviewed": "Abuse review noted",
  grant: "Admin grant",
  "trial-exclude": "Event exclusion changed",
};

/** The account an admin action was about, from its answer (or its request). */
function moderatedAccount(action: string, body: unknown, res: unknown): string | null {
  const pick = (o: unknown, key: string) => (o && typeof o === "object" && typeof (o as Record<string, unknown>)[key] === "string" ? ((o as Record<string, unknown>)[key] as string) : null);
  if (action === "report-resolve") return pick(res, "targetId");
  return pick(res, "accountId") ?? (action === "ban" ? null : pick(body, "accountId"));
}

/** The few fields of an admin action worth showing on the account's activity. */
function moderationDetail(action: string, body: unknown, res: unknown, actor: string): Record<string, unknown> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const r = (res && typeof res === "object" ? res : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { by: actor };
  for (const k of ["muted", "banned", "note", "address", "previousName", "name", "channel", "text", "caseId", "id"]) {
    const v = k in b ? b[k] : r[k];
    if (v !== undefined) out[k] = v;
  }
  if (action === "report-resolve" && typeof r.categoryLabel === "string") out.category = r.categoryLabel;
  return out;
}

export function createAdminRouter(
  admin: AdminService,
  chat?: ChatService,
  reports?: ReportService,
  redeem?: RedeemService,
  game?: GameService,
  resetAllAccounts?: () => {
    accounts: number;
    guilds: number;
    sessions: number;
    accountBans: number;
  } & Record<string, unknown>,
  backups?: SnapshotBackups,
  audit?: AdminAuditLog,
  /**
   * What the two routes that touch an account's files need: the directory the
   * uploaded avatars live in and the checks `deleteAccount` runs. Passed in by
   * index.ts rather than imported from ./world — that import was a VALUE
   * import, so merely importing this router booted a whole world (every store,
   * the snapshot load) inside each unit test of it. Without it, clear-avatar
   * and delete-account refuse with 500 before changing anything.
   */
  accounts?: { avatarDir: string; deleteDeps: DeleteDeps },
  /** The anti-abuse review (abuse.ts): the marked accounts, for the operator to go through by hand. */
  abuse?: AbuseService,
  /**
   * The admin panel's read side (adminInspect.ts) and the activity log admin
   * actions are recorded into. Without it the panel's routes answer 503 and
   * nothing is recorded; index.ts always passes it.
   */
  panel?: { inspector: AdminInspector; activity: Pick<ActivityStore, "record"> },
  /** The launch event (trial.ts): switch, end, ladder, exclusions. Without it those routes answer 503. */
  trial?: TrialService,
  /**
   * The pre-launch clean-up (world.ts): the reset's dry run, and the seed
   * bots' dry run and removal (seedBots.ts). Without it those routes answer 503.
   */
  launch?: {
    resetPlan: () => unknown;
    seedBotPlan: () => unknown;
    removeSeedBots: () => unknown;
    guildTagDuplicates: () => unknown;
  },
): Hono | null {
  const secrets = parseAdminSecrets(process.env.ADMIN_SECRETS, process.env.ADMIN_SECRET);
  if (secrets.length === 0) return null;
  requireStrongAdminSecrets(secrets);

  const router = new Hono();
  /**
   * Wrong secrets per client address: past the limit the
   * address is refused - the right secret included - until the window ends. A
   * secret could otherwise be tried without end under the 20,000/min address
   * ceiling. The address is `clientKey`, which honours TRUSTED_PROXY; the raw
   * x-forwarded-for used to key the failure log, so rotating that header hid
   * the source and made a new entry per value.
   */
  const lockout = new RateLimiter(ADMIN_WRONG_SECRETS_PER_WINDOW, ADMIN_LOCKOUT_WINDOW_MS);
  /** Requests with the right secret, per address (ADMIN_REQUESTS_PER_MINUTE). */
  const requests = new RateLimiter(ADMIN_REQUESTS_PER_MINUTE, 60_000);

  /**
   * Authenticate, then audit. Both halves are here rather than per-route so a
   * new admin route cannot be added without them.
   */
  router.use("*", async (c, next) => {
    const address = clientKey(c);
    if (lockout.isBlocked(address)) {
      audit?.authFailed(address);
      return c.json({ error: "too many failed attempts - try again later", code: "ADMIN_LOCKED" }, 429);
    }
    const actor = resolveActor(c.req.header("x-admin-secret"), secrets);
    if (!actor) {
      lockout.allow(address);
      // Aggregated, not one line per attempt: otherwise anyone with a socket
      // could grow the audit log without limit.
      audit?.authFailed(address);
      return c.json({ error: "forbidden" }, 401);
    }
    if (!requests.allow(address)) {
      return c.json({ error: "too many admin requests - slow down", code: "ADMIN_RATE_LIMITED" }, 429);
    }

    // Every admin response carries how many report cases are waiting.
    //
    // This is the closest thing to a notification the project can have: nothing
    // here can push (email and webhooks are infrastructure that does not
    // exist), so instead you find out while doing something else. A HEADER
    // rather than a field so no response SHAPE changes, and rather than a
    // second request from the CLI — an extra in-flight socket at exit tripped a
    // libuv assertion on Windows.
    if (reports) c.header("x-open-reports", String(reports.openCount()));

    // Reads change nothing and are deliberately not recorded.
    if (c.req.method === "GET" || !audit) {
      await next();
      return;
    }

    const { action, pathTarget } = describeRoute(c.req.url, c.req.method);
    // clone() so the handler can still read the body itself.
    const peek = await c.req.raw
      .clone()
      .json()
      .catch(() => null);
    const target = targetOf(peek, pathTarget);
    const rid = audit.nextRid();

    try {
      audit.attempt(rid, actor, action, target, peek ?? undefined);
    } catch (err) {
      // The one place the audit is allowed to stop the game: performing an
      // admin action with no record is worse than not performing it.
      console.error(`[admin] refusing ${action} — audit log unwritable: ${(err as Error).message}`);
      return c.json({ error: "audit log unavailable — action refused" }, 503);
    }

    await next();

    let detail: unknown;
    try {
      detail = await c.res.clone().json();
    } catch {
      detail = undefined;
    }
    audit.result(rid, actor, action, c.res.status < 400, target, detail);

    const what = MODERATION_ACTIONS[action];
    if (panel && what && c.res.status < 400) {
      const accountId = moderatedAccount(action, peek, detail);
      if (accountId) {
        try {
          panel.activity.record(accountId, { kind: "moderation", what, ok: true, detail: moderationDetail(action, peek, detail, actor) });
        } catch (err) {
          console.warn(`[admin] ${action} done, not recorded on the account's activity: ${(err as Error).message}`);
        }
      }
    }
  });

  /** Which credential this secret is - the name the audit records the panel's actions under. */
  router.get("/whoami", (c) => c.json({ actor: resolveActor(c.req.header("x-admin-secret"), secrets) }));

  // --- the admin panel's reads (adminInspect.ts) -----------------------------
  // Read-only, so not audited, like every GET here.

  router.get("/search", (c) => {
    if (!panel) return c.json({ error: "admin panel not wired" }, 503);
    const q = c.req.query("q") ?? "";
    if (!q.trim()) return c.json({ error: "q required" }, 400);
    if (q.length > 128) return c.json({ error: "q too long" }, 400);
    return c.json({ rows: panel.inspector.search(q) });
  });

  router.get("/recent", (c) => {
    if (!panel) return c.json({ error: "admin panel not wired" }, 503);
    const limit = Number(c.req.query("limit") ?? 50);
    return c.json({ rows: panel.inspector.recent(Number.isFinite(limit) ? Math.min(Math.max(Math.floor(limit), 1), 200) : 50) });
  });

  router.get("/player/:accountId", (c) => {
    if (!panel) return c.json({ error: "admin panel not wired" }, 503);
    const p = panel.inspector.profile(c.req.param("accountId"));
    return p ? c.json(p) : c.json({ error: "unknown account", code: "UNKNOWN_ACCOUNT" }, 404);
  });

  router.get("/player/:accountId/chat", (c) => {
    if (!panel) return c.json({ error: "admin panel not wired" }, 503);
    return c.json({ messages: panel.inspector.chat(c.req.param("accountId")) });
  });

  router.get("/player/:accountId/activity", (c) => {
    if (!panel) return c.json({ error: "admin panel not wired" }, 503);
    const limit = Number(c.req.query("limit") ?? 300);
    return c.json({ rows: panel.inspector.activity(c.req.param("accountId"), Number.isFinite(limit) ? Math.min(Math.max(Math.floor(limit), 1), 1000) : 300) });
  });

  router.get("/player/:accountId/signals", (c) => {
    if (!panel) return c.json({ error: "admin panel not wired" }, 503);
    const s = panel.inspector.signals(c.req.param("accountId"));
    return s ? c.json(s) : c.json({ error: "unknown account", code: "UNKNOWN_ACCOUNT" }, 404);
  });

  router.post("/grant", async (c) => {
    const body = await c.req
      .json<{ accountId?: string; grant?: AdminGrant }>()
      .catch(() => null);
    if (!body?.accountId || !body.grant) {
      return c.json({ error: "accountId and grant required" }, 400);
    }
    try {
      return c.json(admin.grant(body.accountId, body.grant));
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, 400);
      return internalError(c, err);
    }
  });

  /**
   * Ban / unban ONE account by id.
   */
  router.post("/ban-account", async (c) => {
    const body = await c.req
      .json<{ accountId?: string; banned?: boolean }>()
      .catch(() => null);
    if (!body?.accountId || typeof body.banned !== "boolean") {
      return c.json({ error: "accountId and banned (boolean) required" }, 400);
    }
    try {
      return c.json(admin.setAccountBan(body.accountId, body.banned));
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, 400);
      return internalError(c, err);
    }
  });

  router.get("/bans", (c) => c.json(admin.listBans()));

  /**
   * Backup state. READ-ONLY — the worst it can tell you is how many copies
   * exist, which is why it needs no audit trail. It is also what makes "a
   * failed backup is logged loudly" mean anything: a console line at boot
   * scrolls away, so without something checkable, a backup that quietly
   * stopped working looks exactly like one that works.
   */
  router.get("/backups", (c) =>
    c.json(
      backups
        ? { ...backups.status(), files: backups.list() }
        : { error: "backups not wired" },
      backups ? 200 : 503,
    ),
  );

  /**
   * Find an account by a quoted public code or an exact name.
   *
   * READ-ONLY, so deliberately NOT audited — the same as `/bans`, `/reports`
   * and `/backups`. It changes nothing, and recording every lookup would bury
   * the state changes the audit exists for.
   */
  router.get("/lookup", (c) => {
    const q = c.req.query("q") ?? "";
    if (!q.trim()) return c.json({ error: "q required" }, 400);
    const found = admin.lookup(q);
    if (!found) return c.json({ error: "not found", q }, 404);
    // Mute lives in the chat store, not the ban store — folded in here rather
    // than given to AdminService, which has no reason to depend on chat.
    //
    // openReports rides along for the same reason: whoever is looking an
    // account up is about to decide something about it, and "three people have
    // reported this one and nobody has looked" is the single most useful thing
    // to know at that moment. One extra field beats a second command nobody
    // remembers to run.
    return c.json({
      ...found,
      chatMuted: chat ? chat.isMuted(found.accountId) : false,
      openReports: reports ? reports.openCountFor(found.accountId) : 0,
    });
  });

  /**
   * The review queue: one case per (target, category).
   *
   * `?all=1` includes resolved ones, `?target=<accountId>` narrows to one
   * account's whole history, `?sort=age` puts the oldest first instead of the
   * most-reported. Read-only, so not audited — the same as `/bans` and
   * `/lookup`.
   */
  router.get("/reports", (c) => {
    if (!reports) return c.json({ cases: [] });
    const target = c.req.query("target");
    return c.json({
      cases: reports.listCases({
        all: c.req.query("all") === "1",
        ...(target ? { targetId: target } : {}),
        ...(c.req.query("sort") === "age" ? { sort: "age" as const } : {}),
      }),
      open: reports.openCount(),
    });
  });

  /** One case in full: every outstanding reporter's evidence, and its history. */
  router.get("/reports/:id", (c) => {
    if (!reports) return c.json({ error: "reports not wired" }, 503);
    const found = reports.getCase(c.req.param("id"));
    if (!found) return c.json({ error: "no such case", id: c.req.param("id") }, 404);
    return c.json(found);
  });

  /**
   * Mark a case dealt with, with a note saying why.
   *
   * Its own path segment rather than `POST /reports/:id/resolve` so
   * `describeRoute` records it as `report-resolve`; under `/reports/...` the
   * derived action would be the bare `reports`, which reads identically to a
   * listing in the audit log. `caseId` is one of the keys `targetOf` looks for,
   * so the audit line names the case; the response body it records alongside
   * carries the target account and the note.
   *
   * Performs nothing. Banning, muting and clearing an avatar remain separate
   * commands — see the CLI, which prints them ready to paste.
   */
  router.post("/report-resolve", async (c) => {
    if (!reports) return c.json({ error: "reports not wired" }, 503);
    const body = await c.req.json<{ caseId?: string; note?: string }>().catch(() => null);
    if (!body?.caseId || !body.note) return c.json({ error: "caseId and note required" }, 400);
    try {
      const actor = resolveActor(c.req.header("x-admin-secret"), secrets) ?? "admin";
      return c.json(reports.resolve({ caseId: body.caseId, by: actor, note: body.note }));
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, 400);
      return internalError(c, err);
    }
  });

  /**
   * The anti-abuse review: every account marked by abuse.ts, with its reasons
   * and the accounts it is linked to (same address or device - by hash, the
   * address itself is never stored). `?open=1` leaves out the ones already
   * reviewed. Read-only, not audited. Nothing here was acted on: a mark is a
   * question for a person, and the levers stay the existing commands
   * (`/ban-account`, `/chatban`).
   */
  router.get("/abuse", (c) => {
    if (!abuse) return c.json({ error: "abuse review not wired" }, 503);
    const flagged = abuse.flagged({ unreviewedOnly: c.req.query("open") === "1" });
    return c.json({ flagged, count: flagged.length });
  });

  /** One account, marked or not: its reasons, its links, its review note. */
  router.get("/abuse/:accountId", (c) => {
    if (!abuse) return c.json({ error: "abuse review not wired" }, 503);
    return c.json(abuse.account(c.req.param("accountId")));
  });

  /**
   * Record that an account was looked at, with a note. Changes nothing about
   * the account; the list shows the note and moves it after the open ones.
   * Its own segment (not /abuse/:id/reviewed) so the audit line reads
   * `abuse-reviewed`, and `accountId` in the body names the target.
   */
  router.post("/abuse-reviewed", async (c) => {
    if (!abuse) return c.json({ error: "abuse review not wired" }, 503);
    const body = await c.req.json<{ accountId?: string; note?: string }>().catch(() => null);
    if (!body?.accountId || !body.note) return c.json({ error: "accountId and note required" }, 400);
    const actor = resolveActor(c.req.header("x-admin-secret"), secrets) ?? "admin";
    return c.json({ accountId: body.accountId, review: abuse.review(body.accountId, actor, body.note) });
  });

  // Mute / unmute an account from the global chat.
  router.post("/chatban", async (c) => {
    const body = await c.req.json<{ accountId?: string; muted?: boolean }>().catch(() => null);
    if (typeof body?.accountId !== "string" || !body.accountId || typeof body.muted !== "boolean") {
      return c.json({ error: "accountId and muted (boolean) required" }, 400);
    }
    // Both used to answer 200 having done nothing: a typo in the id muted no
    // one, and a router built without chat muted no one either.
    if (!chat) return c.json({ error: "chat not wired" }, 503);
    if (!admin.accountExists(body.accountId)) return c.json({ error: `unknown account ${body.accountId}`, code: "UNKNOWN_ACCOUNT" }, 404);
    chat.setMute(body.accountId, body.muted);
    return c.json({ accountId: body.accountId, muted: body.muted });
  });

  /**
   * Take an account's name away (`AdminService.forceRename`): a neutral name
   * at once, the old one refused to it from now on, and the web asks the
   * player for a new name on their next load.
   */
  router.post("/force-rename", async (c) => {
    const body = await c.req.json<{ accountId?: unknown }>().catch(() => null);
    if (typeof body?.accountId !== "string" || !body.accountId) return c.json({ error: "accountId required" }, 400);
    try {
      return c.json(admin.forceRename(body.accountId));
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, err.code === "UNKNOWN_ACCOUNT" ? 404 : 400);
      return internalError(c, err);
    }
  });

  /**
   * Recent chat, every channel, with each message's author id. READ-ONLY, so
   * not audited — the same as `/bans`, `/reports` and `/lookup`.
   *
   * This is the missing half of moderation: the id is on every message, but
   * nothing displayed it, so a report about something said in chat could not
   * be turned into an account to act on.
   */
  router.get("/chat", (c) => {
    const limit = Number(c.req.query("limit") ?? 100);
    return c.json({
      messages: chat ? chat.recent(Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 500) : 100) : [],
    });
  });

  /**
   * Delete one chat message.
   *
   * DELETE with the id in the path, so `describeRoute` records it as
   * `chat-delete` with the id as the target with no per-route audit code. The
   * response carries the deleted TEXT as well, because that is the part the
   * audit cannot recover afterwards.
   */
  router.delete("/chat/:id", (c) => {
    if (!chat) return c.json({ error: "chat not wired" }, 503);
    const id = c.req.param("id");
    const removed = chat.remove(id);
    if (!removed) return c.json({ error: "no such message", id }, 404);
    return c.json({
      id,
      channel: removed.channel,
      accountId: removed.message.accountId,
      name: removed.message.name,
      text: removed.message.text,
    });
  });

  /**
   * Clear another account's uploaded avatar (a moderation action, distinct
   * from a full ban). Three steps, in order: (1) look up which file is
   * currently set — read-only, admin.clearAvatarFile never mutates; (2) null
   * the account's own pointer via game.setAvatarFile — the SAME method the
   * player's own self-service "remove my photo" path already uses, not a
   * reimplementation; (3) delete the file from the avatar directory. A file that's
   * already gone on disk does NOT fail the request — it's logged and the
   * response still reports success, since the part that matters (the
   * account no longer points at it, so GET /api/avatars/:file can't serve it
   * regardless) is already done by step 2.
   */
  router.post("/clear-avatar", async (c) => {
    const body = await c.req.json<{ accountId?: string }>().catch(() => null);
    if (!body?.accountId) return c.json({ error: "accountId required" }, 400);
    if (!game) return c.json({ error: "game service unavailable" }, 500);
    if (!accounts) return c.json({ error: "avatar directory unavailable" }, 500);
    try {
      const { accountId, previousFile } = admin.clearAvatarFile(body.accountId);
      game.setAvatarFile({ accountId, file: null });
      let deleted = false;
      if (previousFile) {
        try {
          unlinkSync(join(accounts.avatarDir, previousFile));
          deleted = true;
        } catch (e) {
          console.warn(`[admin] clear-avatar: could not delete ${previousFile} for ${accountId}`, e);
        }
      }
      return c.json({ accountId, previousFile, deleted });
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, 400);
      return internalError(c, err);
    }
  });

  /**
   * Delete an account on the operator's side — the same operation the player's
   * own `POST /api/account/delete` runs, through the same `deleteAccount`, with
   * the SAME refusals. There is no override: the checks exist to stop an
   * account being destroyed under an open report or somebody else's live
   * match, and none of those stop
   * being true because an operator is the one asking. To delete a banned
   * account, unban it first — deliberately a second, separate decision.
   *
   * `confirm` is not asked for here (unlike the player's path, which requires
   * the account's own name typed back): an operator acting on a support ticket
   * does not know it, and this router is already secret-gated and audited by
   * the middleware above. `reason` is required instead, in the operator's own
   * words: a log of bare facts is not an audit.
   */
  router.post("/delete-account", async (c) => {
    const body = await c.req.json<{ accountId?: string; reason?: string }>().catch(() => null);
    if (!body?.accountId) return c.json({ error: "accountId required" }, 400);
    if (!body.reason?.trim()) return c.json({ error: "reason required" }, 400);
    if (!accounts) return c.json({ error: "account deletion unavailable" }, 500);
    try {
      const purged = deleteAccount(accounts.deleteDeps, {
        accountId: body.accountId,
        requirePhrase: false,
      });
      if (purged.avatarFile) {
        try {
          unlinkSync(join(accounts.avatarDir, purged.avatarFile));
        } catch (e) {
          console.warn(`[admin] delete-account: could not remove ${purged.avatarFile}`, e);
        }
      }
      return c.json({ ...purged, reason: body.reason.trim() });
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, 400);
      return internalError(c, err);
    }
  });

  // --- the launch event (trial.ts) ----------------------------------------------
  // The event, its whole ladder and the exclusions; a new event, the switch,
  // the end, and taking an account off the ladder. Every POST is audited.

  router.get("/trial", (c) => (trial ? c.json(trial.adminView()) : c.json({ error: "event not wired" }, 503)));

  router.post("/trial-start", async (c) => {
    if (!trial) return c.json({ error: "event not wired" }, 503);
    const body = await c.req.json<{ days?: unknown; startsAt?: unknown }>().catch(() => null);
    if (body === null || typeof body !== "object") return c.json({ error: "a JSON body is required" }, 400);
    if (body.days !== undefined && typeof body.days !== "number") return c.json({ error: "days must be a number" }, 400);
    const startsAt = typeof body.startsAt === "string" ? Date.parse(body.startsAt) : typeof body.startsAt === "number" ? body.startsAt : undefined;
    if (body.startsAt !== undefined && !Number.isFinite(startsAt)) return c.json({ error: "startsAt must be a time" }, 400);
    try {
      return c.json(trial.adminStart({ ...(startsAt !== undefined ? { startsAt } : {}), ...(typeof body.days === "number" ? { days: body.days } : {}) }));
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, 400);
      return internalError(c, err);
    }
  });

  router.post("/trial-switch", async (c) => {
    if (!trial) return c.json({ error: "event not wired" }, 503);
    const body = await c.req.json<{ on?: unknown }>().catch(() => null);
    if (typeof body?.on !== "boolean") return c.json({ error: "on (boolean) required" }, 400);
    try {
      return c.json(trial.adminSetOn(body.on));
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, 400);
      return internalError(c, err);
    }
  });

  router.post("/trial-end", async (c) => {
    if (!trial) return c.json({ error: "event not wired" }, 503);
    const body = await c.req.json<{ endsAt?: unknown }>().catch(() => null);
    const endsAt = typeof body?.endsAt === "string" ? Date.parse(body.endsAt) : typeof body?.endsAt === "number" ? body.endsAt : NaN;
    if (!Number.isFinite(endsAt)) return c.json({ error: "endsAt (a time) required" }, 400);
    try {
      return c.json(trial.adminSetEnd(endsAt));
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, 400);
      return internalError(c, err);
    }
  });

  router.post("/trial-exclude", async (c) => {
    if (!trial) return c.json({ error: "event not wired" }, 503);
    const body = await c.req.json<{ accountId?: unknown; excluded?: unknown; note?: unknown }>().catch(() => null);
    if (typeof body?.accountId !== "string" || !body.accountId || typeof body.excluded !== "boolean") {
      return c.json({ error: "accountId and excluded (boolean) required" }, 400);
    }
    if (body.note !== undefined && typeof body.note !== "string") return c.json({ error: "note must be text" }, 400);
    try {
      const actor = resolveActor(c.req.header("x-admin-secret"), secrets) ?? "admin";
      return c.json(trial.adminExclude(body.accountId, body.excluded, (body.note as string | undefined) ?? "", actor));
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, err.code === "UNKNOWN_ACCOUNT" ? 404 : 400);
      return internalError(c, err);
    }
  });

  // Redeem-code content management (list / add / remove). The player-facing
  // redemption itself is POST /api/redeem, not gated by this secret.
  router.get("/redeem-codes", (c) => c.json({ codes: redeem?.list() ?? [] }));

  router.post("/redeem-codes", async (c) => {
    const body = await c.req
      .json<{ code?: string; reward?: RedeemCodeReward; maxUses?: number; expiresAt?: number }>()
      .catch(() => null);
    if (!body?.code || !body.reward) {
      return c.json({ error: "code and reward required" }, 400);
    }
    if (!redeem) return c.json({ error: "redeem service unavailable" }, 500);
    try {
      const opts: { maxUses?: number; expiresAt?: number } = {};
      if (body.maxUses !== undefined) opts.maxUses = body.maxUses;
      if (body.expiresAt !== undefined) opts.expiresAt = body.expiresAt;
      return c.json(redeem.addCode(body.code, body.reward, opts));
    } catch (err) {
      if (err instanceof RunError) return c.json({ error: err.message, code: err.code }, 400);
      return internalError(c, err);
    }
  });

  router.delete("/redeem-codes/:code", (c) => {
    if (!redeem) return c.json({ error: "redeem service unavailable" }, 500);
    const removed = redeem.removeCode(c.req.param("code"));
    return c.json({ removed });
  });

  /**
   * Wipe every account — irreversible, pre-launch only. Requires the EXACT
   * confirm string in the body, not a bare boolean flag, so an empty/default
   * request body can never fire it by accident.
   */
  router.post("/reset-all-accounts", async (c) => {
    const body = await c.req.json<{ confirm?: string }>().catch(() => null);
    if (body?.confirm !== RESET_CONFIRM) {
      return c.json({ error: `confirm must be exactly "${RESET_CONFIRM}"` }, 400);
    }
    if (!resetAllAccounts) return c.json({ error: "reset unavailable" }, 500);
    try {
      return c.json(resetAllAccounts());
    } catch (err) {
      // world.ts ResetRefusedError (money in flight, or the backup before it
      // failed): nothing was wiped. Matched by name - this module must not
      // import world.ts (see admin.test.ts).
      if (err instanceof Error && err.name === "ResetRefusedError") {
        return c.json({ error: err.message, code: "RESET_REFUSED", plan: (err as Error & { plan?: unknown }).plan }, 409);
      }
      return internalError(c, err);
    }
  });

  /** The reset's dry run: what it would wipe, keep and refuse over. Read-only, not audited. */
  router.get("/reset-all-accounts/plan", (c) =>
    launch ? c.json(launch.resetPlan()) : c.json({ error: "not wired" }, 503),
  );

  /** The seed bots' dry run (seedBots.ts): who, which guilds, what happens to each. Read-only. */
  router.get("/seed-bots", (c) => (launch ? c.json(launch.seedBotPlan()) : c.json({ error: "not wired" }, 503)));

  /** Guild tags held by more than one guild (from before tags were unique). Read-only: nothing is renamed. */
  router.get("/guild-tags", (c) =>
    launch ? c.json({ duplicates: launch.guildTagDuplicates() }) : c.json({ error: "not wired" }, 503),
  );

  /**
   * Remove the four seed bots and everything that hangs on them from live
   * data. The exact confirm string, like the reset - and audited like every
   * POST here.
   */
  router.post("/remove-seed-bots", async (c) => {
    const body = await c.req.json<{ confirm?: string }>().catch(() => null);
    if (body?.confirm !== REMOVE_SEED_BOTS_CONFIRM) {
      return c.json({ error: `confirm must be exactly "${REMOVE_SEED_BOTS_CONFIRM}"` }, 400);
    }
    if (!launch) return c.json({ error: "not wired" }, 503);
    return c.json(launch.removeSeedBots());
  });

  return router;
}
