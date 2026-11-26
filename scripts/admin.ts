/**
 * Admin CLI — the hack-proof way to grant resources for bug-testing / balancing.
 * It talks to the running server's secret-gated admin endpoint (see
 * src/server/admin.ts), which exists only when the server was started with
 * ADMIN_SECRET set. The CLI must be given the same secret via env.
 *
 * Usage:
 *   ADMIN_SECRET=xyz npm run admin -- <accountId> [flags]
 *   ADMIN_SECRET=xyz npm run admin -- banacct <accountId>   (ban an account)
 *   ADMIN_SECRET=xyz npm run admin -- unbanacct <accountId>
 *   ADMIN_SECRET=xyz npm run admin -- chat [limit]         (chat log WITH account ids)
 *   ADMIN_SECRET=xyz npm run admin -- rmchat <messageId>   (delete one message)
 *   ADMIN_SECRET=xyz npm run admin -- reports [--all] [--sort=age] [--target <id>]
 *       The review queue: one case per (reported account, category), open
 *       ones first, most-reported first.
 *   ADMIN_SECRET=xyz npm run admin -- report-show <caseId>
 *       One case in full — every reporter, the chat snapshots, the history,
 *       and the ban / mute / clear-avatar commands ready to paste.
 *   ADMIN_SECRET=xyz npm run admin -- report-resolve <caseId> --note "why"
 *       Close it. Does NOT act on the account; reopens by itself if it
 *       happens again.
 *   ADMIN_SECRET=xyz npm run admin -- clear-avatar <accountId>  (remove an uploaded photo)
 *   ADMIN_SECRET=xyz npm run admin -- chatban <accountId>     (mute them in every chat channel)
 *   ADMIN_SECRET=xyz npm run admin -- unchatban <accountId>
 *   ADMIN_SECRET=xyz npm run admin -- force-rename <accountId>
 *       Takes the name away at once (a neutral "Player<code>" stands in);
 *       the game asks them for a new one on their next load, and the name
 *       taken is refused to them from now on.
 *   ADMIN_SECRET=xyz npm run admin -- abuse [--open]
 *       The anti-abuse review (src/game/abuse.ts): every marked account, its
 *       reasons and the accounts linked to it. Marks only - nothing was done
 *       to any of them. --open leaves out the ones already reviewed.
 *   ADMIN_SECRET=xyz npm run admin -- abuse-show <accountId>
 *   ADMIN_SECRET=xyz npm run admin -- abuse-reviewed <accountId> --note "why"
 *       Record that you looked. Changes nothing about the account.
 *   ADMIN_SECRET=xyz npm run admin -- find <code-or-name>
 *       Look an account up by the code a player quoted from their profile
 *       screen, or by an exact display name. Read-only.
 *   ADMIN_SECRET=xyz npm run admin -- trial
 *       The launch event (src/game/trial.ts): its phase, start and end, the
 *       whole ladder and the excluded accounts.
 *   ADMIN_SECRET=xyz npm run admin -- trial-start [--days 14] [--at 2026-11-01T12:00:00Z]
 *       A new event (the current one is paid out and archived first).
 *   ADMIN_SECRET=xyz npm run admin -- trial-on | trial-off
 *       Switch the event on or off: off, no match starts; nothing is lost.
 *   ADMIN_SECRET=xyz npm run admin -- trial-end <ISO time>
 *       Move the event's end.
 *   ADMIN_SECRET=xyz npm run admin -- trial-exclude <accountId> --note "why"
 *   ADMIN_SECRET=xyz npm run admin -- trial-include <accountId>
 *       Take an account off the ladder and out of new event matches, or back.
 *   ADMIN_SECRET=xyz npm run admin -- addcode CODE --gold 1000 [--max-uses 500] [--expires-in-hours 168]
 *   ADMIN_SECRET=xyz npm run admin -- removecode CODE
 *   ADMIN_SECRET=xyz npm run admin -- listcodes
 *   ADMIN_SECRET=xyz npm run admin -- reset-all-accounts --dry-run
 *   ADMIN_SECRET=xyz npm run admin -- reset-all-accounts --confirm=RESET-ALL-ACCOUNTS
 *       Wipes EVERY account (and everything scoped to one) back to a fresh
 *       boot — irreversible. Prints the dry run first; backs the snapshot up
 *       and archives the event ladder before it wipes. Keeps redeem codes
 *       (uses back to 0), battle scenes and the audit log. A production
 *       server seeds nothing afterwards; a dev one re-seeds demo + bots.
 *   ADMIN_SECRET=xyz npm run admin -- guild-tags
 *       Guild tags held by more than one guild (from before tags were
 *       unique, case-insensitive). Read-only.
 *   ADMIN_SECRET=xyz npm run admin -- remove-seed-bots [--dry-run] [--confirm=REMOVE-SEED-BOTS]
 *       Removes Aria, Borin, Cleo, Dax and everything that hangs on them;
 *       a real player in their guild keeps the guild (src/server/seedBots.ts).
 *
 * Flags (all additive; negatives remove, clamped at 0):
 *   --gold N                 grant gold
 *   --energy N               grant energy (may exceed the cap)
 *   --scrolls N              grant summon scrolls
 *   --xp N                   grant player XP (levels + rewards reconcile)
 *   --hero-xp instanceId:N   grant participation XP to one owned hero
 *   --item itemId:N          grant items (repeatable)
 *   --hero heroId[:level]    add a fresh hero instance (level defaults to 1)
 *   --premium-scrolls N      grant premium summon scrolls
 *
 * Env:
 *   ADMIN_SECRET  (required) — same value the server was launched with
 *   ADMIN_URL     (default http://localhost:8787)
 *
 * Example:
 *   ADMIN_SECRET=dev npm run admin -- demo --gold 5000 --energy 120 --xp 1000 --hero rogue:10
 */

import type { AdminGrant } from "../src/game/admin";
import type { RedeemCodeReward } from "../src/game/redeem";

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

function num(label: string, s: string | undefined): number {
  const n = Number(s);
  if (!Number.isFinite(n)) fail(`${label}: expected a number, got "${s}"`);
  return n;
}

const secret = process.env.ADMIN_SECRET;
const url = process.env.ADMIN_URL ?? "http://localhost:8787";
if (!secret) {
  fail(
    "admin disabled: set ADMIN_SECRET to the same value the server was started with.\n" +
      "  e.g.  ADMIN_SECRET=dev npm run admin -- demo --gold 5000",
  );
}

const args = process.argv.slice(2);

/**
 * The closest thing to a notification this project can have.
 *
 * Nothing here can push — email and webhooks are infrastructure that does not
 * exist — so instead every admin command ends by saying whether anything is
 * waiting. You find out while doing something else, which is the only way you
 * find out at all without going to look.
 *
 * Read off a HEADER the server puts on every admin response, not from a second
 * request: an extra in-flight socket at process.exit() tripped a libuv
 * assertion on Windows, and a courtesy line must never make a command that
 * worked look like it crashed.
 */
async function done(res?: Response): Promise<never> {
  const open = Number(res?.headers.get("x-open-reports") ?? 0);
  // Skipped for the report commands themselves, which say it better.
  if (open > 0 && !args[0]?.startsWith("report")) {
    console.log(`
⚠ ${open} open report case(s) — npm run admin -- reports`);
  }
  process.exit(0);
}

// Account ban:  npm run admin -- banacct <accountId>  |  unbanacct <accountId>
if (args[0] === "banacct" || args[0] === "unbanacct") {
  const banned = args[0] === "banacct";
  const accountId = args[1];
  if (!accountId) {
    fail(`usage: npm run admin -- ${args[0]} <accountId>   (find the id with: npm run admin -- find <code-or-name>)`);
  }
  const res = await fetch(`${url}/api/admin/ban-account`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify({ accountId, banned }),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    accountName?: string;
    sessionsDropped?: number;
  };
  if (!res.ok) fail(`ban-account failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log(`✓ ${banned ? "banned" : "unbanned"} account ${accountId} (${body.accountName}):`);
  console.log(JSON.stringify(body, null, 2));
  await done(res);
}

// Chat log:  npm run admin -- chat [limit]
// Shows each message WITH its author's account id — the step from "someone
// said this" to "chatban/banacct that account".
if (args[0] === "chat") {
  const limit = args[1] ?? "50";
  const res = await fetch(`${url}/api/admin/chat?limit=${encodeURIComponent(limit)}`, {
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    messages?: Array<{ id: string; channel: string; accountId: string; name: string; text: string; createdAt: number }>;
  };
  if (!res.ok) fail(`chat failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  for (const m of (body.messages ?? []).slice().reverse()) {
    console.log(`${new Date(m.createdAt).toISOString()}  ${m.id}  [${m.channel}]  ${m.name} <${m.accountId}>: ${m.text}`);
  }
  console.log(`\n(${body.messages?.length ?? 0} messages — delete one with: npm run admin -- rmchat <id>)`);
  await done(res);
}

// ── Report review queue ───────────────────────────────────────────────────
//
// A case is one (target, category) pair — "their avatar" and "what they say in
// chat" are two decisions, and one command must not clear both.
//
// `reports` triages, `report-show` reads one, `report-resolve` closes it. None
// of them punishes anybody: report-show PRINTS the ban / mute / clear-avatar
// commands rather than running them, the same split rmchat already makes.

type CaseView = {
  id: string;
  targetId: string;
  targetName: string;
  categoryLabel: string;
  open: boolean;
  reporters: number;
  firstAt: number;
  lastAt: number;
  subjects: { channel: string; text: string; authoredAt: number; messageId: string }[];
  resolutions: { at: number; by: string; note: string; reporters: number }[];
};

const ago = (t: number): string => {
  if (!t) return "-";
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 60) return `${mins}m`;
  const h = Math.round(mins / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
};

type AbuseView = {
  accountId: string;
  name: string | null;
  reasons: Array<{ label: string; detail: string; related: string[] }>;
  linked: Array<{ accountId: string; name: string | null; via: string[] }>;
  reviewed: { at: number; by: string; note: string } | null;
  minigame: { played: number; passRate: number | null; medianMs: number | null } | null;
};

function printAbuse(v: AbuseView): void {
  console.log(`  ${v.name ?? "?"} (${v.accountId})${v.reviewed ? `  reviewed by ${v.reviewed.by}: ${v.reviewed.note}` : ""}`);
  for (const r of v.reasons) console.log(`      - ${r.label}: ${r.detail}`);
  if (v.linked.length) {
    console.log(`      linked: ${v.linked.map((l) => `${l.name ?? "?"} (${l.accountId}, ${l.via.join("+")})`).join(", ")}`);
  }
  if (v.minigame) {
    console.log(`      arena minigames: ${v.minigame.played} played, pass rate ${v.minigame.passRate}, median ${v.minigame.medianMs} ms`);
  }
}

if (args[0] === "abuse" || args[0] === "abuse-show") {
  const show = args[0] === "abuse-show";
  if (show && !args[1]) fail("usage: npm run admin -- abuse-show <accountId>   (list them with: npm run admin -- abuse)");
  const path = show ? `/api/admin/abuse/${encodeURIComponent(args[1]!)}` : `/api/admin/abuse${args.includes("--open") ? "?open=1" : ""}`;
  const res = await fetch(`${url}${path}`, { headers: { "x-admin-secret": secret } }).catch((e: unknown) =>
    fail(`could not reach ${url} — is the server running? (${(e as Error).message})`),
  );
  const body = (await res.json().catch(() => ({}))) as { error?: string; flagged?: AbuseView[] } & Partial<AbuseView>;
  if (!res.ok) fail(`${args[0]} failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  if (show) {
    printAbuse(body as AbuseView);
  } else {
    const list = body.flagged ?? [];
    console.log(list.length ? `${list.length} marked account(s) - nothing was done to any of them:\n` : "no marked accounts. ✓");
    for (const v of list) printAbuse(v);
  }
  await done(res);
}

if (args[0] === "abuse-reviewed") {
  const accountId = args[1];
  const nIdx = args.indexOf("--note");
  const note = nIdx >= 0 ? args[nIdx + 1] : undefined;
  if (!accountId || !note) fail('usage: npm run admin -- abuse-reviewed <accountId> --note "why"');
  const res = await fetch(`${url}/api/admin/abuse-reviewed`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify({ accountId, note }),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) fail(`abuse-reviewed failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log(`reviewed: ${accountId}`);
  await done(res);
}

// --- the launch event (src/game/trial.ts) ---------------------------------------
async function trialPost(route: string, payload: unknown): Promise<{ res: Response; body: Record<string, unknown> }> {
  const res = await fetch(`${url}/api/admin/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret! },
    body: JSON.stringify(payload),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) fail(`${route} failed (HTTP ${res.status}): ${(body.error as string | undefined) ?? JSON.stringify(body)}`);
  return { res, body };
}
const iso = (t: unknown) => (typeof t === "number" ? new Date(t).toISOString() : "-");

if (args[0] === "trial") {
  const res = await fetch(`${url}/api/admin/trial`, { headers: { "x-admin-secret": secret } })
    .catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const v = (await res.json().catch(() => ({}))) as {
    error?: string; phase?: string;
    event?: { id: string; name: string; startsAt: number; endsAt: number; on: boolean; finalizedAt?: number } | null;
    ladder?: Array<{ rank: number; accountId: string; name: string; points: number; wins: number; losses: number; bestStreak: number }>;
    excluded?: Array<{ accountId: string; at: number; by: string; note: string }>;
  };
  if (!res.ok) fail(`trial failed (HTTP ${res.status}): ${v.error ?? JSON.stringify(v)}`);
  if (!v.event) console.log("no event");
  else {
    console.log(`${v.event.name} (${v.event.id}) - ${v.phase}${v.event.on ? "" : ", switched OFF"}`);
    console.log(`  starts ${iso(v.event.startsAt)}  ends ${iso(v.event.endsAt)}${v.event.finalizedAt ? `  paid ${iso(v.event.finalizedAt)}` : ""}`);
  }
  console.log(`\nladder (${v.ladder?.length ?? 0}):`);
  for (const r of v.ladder ?? []) {
    console.log(`  #${String(r.rank).padEnd(4)} ${String(r.points).padStart(6)} pts  ${r.wins}W ${r.losses}L  best streak ${r.bestStreak}  ${r.name}  [${r.accountId}]`);
  }
  if (v.excluded?.length) {
    console.log("\nexcluded:");
    for (const x of v.excluded) console.log(`  ${x.accountId}  by ${x.by} ${iso(x.at)}  ${x.note}`);
  }
  await done(res);
}

if (args[0] === "trial-start") {
  const dIdx = args.indexOf("--days");
  const aIdx = args.indexOf("--at");
  const payload: Record<string, unknown> = {};
  if (dIdx >= 0) payload.days = num("--days", args[dIdx + 1]);
  if (aIdx >= 0) payload.startsAt = args[aIdx + 1];
  const { res, body } = await trialPost("trial-start", payload);
  console.log(`started ${body.id as string}: ${iso(body.startsAt)} .. ${iso(body.endsAt)}`);
  await done(res);
}

if (args[0] === "trial-on" || args[0] === "trial-off") {
  const { res } = await trialPost("trial-switch", { on: args[0] === "trial-on" });
  console.log(`event switched ${args[0] === "trial-on" ? "ON" : "OFF"}`);
  await done(res);
}

if (args[0] === "trial-end") {
  if (!args[1]) fail("usage: npm run admin -- trial-end <ISO time>");
  const { res, body } = await trialPost("trial-end", { endsAt: args[1] });
  console.log(`event now ends ${iso(body.endsAt)}`);
  await done(res);
}

if (args[0] === "trial-exclude" || args[0] === "trial-include") {
  const accountId = args[1];
  const nIdx = args.indexOf("--note");
  const note = nIdx >= 0 ? args[nIdx + 1] : undefined;
  const excluded = args[0] === "trial-exclude";
  if (!accountId || (excluded && !note)) fail('usage: npm run admin -- trial-exclude <accountId> --note "why"  |  trial-include <accountId>');
  const { res } = await trialPost("trial-exclude", { accountId, excluded, ...(note ? { note } : {}) });
  console.log(`${accountId}: ${excluded ? "excluded from" : "back in"} the event`);
  await done(res);
}

if (args[0] === "reports") {
  const q = new URLSearchParams();
  if (args.includes("--all")) q.set("all", "1");
  if (args.includes("--sort=age")) q.set("sort", "age");
  const tIdx = args.indexOf("--target");
  if (tIdx >= 0 && args[tIdx + 1]) q.set("target", args[tIdx + 1]!);
  const res = await fetch(`${url}/api/admin/reports?${q}`, {
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { error?: string; cases?: CaseView[] };
  if (!res.ok) fail(`reports failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  const cases = body.cases ?? [];
  if (cases.length === 0) {
    console.log(args.includes("--all") ? "no report cases at all." : "no open report cases. ✓");
    process.exit(0);
  }
  console.log(`${cases.length} case(s):
`);
  for (const c of cases) {
    const state = c.open ? `${c.reporters} reporter(s)` : "resolved";
    console.log(
      `  ${c.id.padEnd(7)} ${state.padEnd(14)} ${c.categoryLabel.padEnd(32)} ` +
        `${c.targetName} (${c.targetId})  last ${ago(c.lastAt)} ago`,
    );
  }
  console.log(`
open one: npm run admin -- report-show ${cases[0]!.id}`);
  await done(res);
}

if (args[0] === "report-show") {
  const id = args[1];
  if (!id) fail("usage: npm run admin -- report-show <caseId>   (list ids with: npm run admin -- reports)");
  const res = await fetch(`${url}/api/admin/reports/${encodeURIComponent(id)}`, {
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as CaseView & { error?: string };
  if (res.status === 404) fail(`no case ${id} (list them with: npm run admin -- reports)`);
  if (!res.ok) fail(`report-show failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);

  console.log(`${body.id}  ${body.open ? "OPEN" : "RESOLVED"}`);
  console.log(`  about:      ${body.targetName} (${body.targetId})`);
  console.log(`  category:   ${body.categoryLabel}`);
  console.log(`  reporters:  ${body.reporters}`);
  console.log(`  first/last: ${ago(body.firstAt)} ago / ${ago(body.lastAt)} ago`);
  if (body.subjects.length) {
    // Copied into the report when it was filed: chat is a ring buffer of 80
    // messages per channel, so by now the original is almost certainly gone.
    console.log(`
  reported messages (snapshotted when reported):`);
    for (const sub of body.subjects) {
      console.log(`    [${sub.channel}] ${ago(sub.authoredAt)} ago  ${sub.messageId}`);
      console.log(`      "${sub.text}"`);
    }
  }
  if (body.resolutions.length) {
    console.log(`
  history:`);
    for (const r of body.resolutions) {
      console.log(`    ${new Date(r.at).toISOString()}  by ${r.by}  (${r.reporters} reporter(s))`);
      console.log(`      ${r.note}`);
    }
  }
  console.log(`
what you can do about it:`);
  console.log(`  ban:            npm run admin -- banacct ${body.targetId}`);
  console.log(`  mute chat:      npm run admin -- chatban ${body.targetId}`);
  console.log(`  remove photo:   npm run admin -- clear-avatar ${body.targetId}`);
  console.log(`  take the name:  npm run admin -- force-rename ${body.targetId}`);
  for (const sub of body.subjects) {
    console.log(`  delete message: npm run admin -- rmchat ${sub.messageId}`);
  }
  console.log(`  close it:       npm run admin -- report-resolve ${body.id} --note "why"`);
  await done(res);
}

if (args[0] === "report-resolve") {
  const caseId = args[1];
  const nIdx = args.indexOf("--note");
  const note = nIdx >= 0 ? args[nIdx + 1] : undefined;
  if (!caseId || !note) {
    fail('usage: npm run admin -- report-resolve <caseId> --note "why"');
  }
  const res = await fetch(`${url}/api/admin/report-resolve`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify({ caseId, note }),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as CaseView & { error?: string };
  if (!res.ok) fail(`report-resolve failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log(`✓ ${body.id} resolved — ${body.targetName} (${body.targetId}), ${body.categoryLabel}`);
  // Not a threat: it genuinely reopens by itself, so the operator does not have
  // to remember to re-check somebody they have already dealt with once.
  console.log(`  it reopens on its own if this happens again.`);
  await done(res);
}

// Delete one chat message:  npm run admin -- rmchat <messageId>
if (args[0] === "rmchat") {
  const id = args[1];
  if (!id) fail("usage: npm run admin -- rmchat <messageId>   (list ids with: npm run admin -- chat)");
  const res = await fetch(`${url}/api/admin/chat/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { error?: string; accountId?: string };
  if (!res.ok) fail(`rmchat failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log(`✓ deleted ${id}:`);
  console.log(JSON.stringify(body, null, 2));
  // Deleting the message does not stop the author. Say so here, where the
  // operator is already looking at their id.
  console.log(`\nto silence them: npm run admin -- chatban ${body.accountId}`);
  await done(res);
}

// Chat-ban subcommand:  npm run admin -- chatban <accountId>  |  unchatban <accountId>
if (args[0] === "chatban" || args[0] === "unchatban") {
  const muted = args[0] === "chatban";
  const accountId = args[1];
  if (!accountId) fail(`usage: npm run admin -- ${args[0]} <accountId>`);
  const res = await fetch(`${url}/api/admin/chatban`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify({ accountId, muted }),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) fail(`chatban failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log(`✓ ${muted ? "chat-muted" : "chat-unmuted"} ${accountId}`);
  await done(res);
}

// Clear-avatar subcommand: npm run admin -- clear-avatar <accountId>
if (args[0] === "clear-avatar") {
  const accountId = args[1];
  if (!accountId) fail("usage: npm run admin -- clear-avatar <accountId>");
  const res = await fetch(`${url}/api/admin/clear-avatar`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify({ accountId }),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) fail(`clear-avatar failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log(`✓ cleared avatar for ${accountId}:\n` + JSON.stringify(body, null, 2));
  await done(res);
}

// Force-rename subcommand: npm run admin -- force-rename <accountId>
if (args[0] === "force-rename") {
  const accountId = args[1];
  if (!accountId) fail("usage: npm run admin -- force-rename <accountId>   (the id from: npm run admin -- find <code-or-name>)");
  const res = await fetch(`${url}/api/admin/force-rename`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify({ accountId }),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { error?: string; previousName?: string; name?: string };
  if (!res.ok) fail(`force-rename failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log(`✓ "${body.previousName}" taken away from ${accountId}: now "${body.name}".`);
  console.log(`  The game asks them for a new name on their next load; "${body.previousName}" is refused to them.`);
  await done(res);
}

// Lookup: npm run admin -- find <code-or-name>
//
// The code is what the PLAYER can give you; the name is what a third party
// gives you when they report someone. Both, because they answer different
// questions.
if (args[0] === "find") {
  const q = args.slice(1).join(" ").trim();
  if (!q) fail("usage: npm run admin -- find <code-or-name>");
  const res = await fetch(`${url}/api/admin/lookup?q=${encodeURIComponent(q)}`, {
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { error?: string; matchedBy?: string };
  if (res.status === 404) fail(`no account matches "${q}" (tried code, then exact name)`);
  if (!res.ok) fail(`find failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log(`✓ matched by ${body.matchedBy}:
` + JSON.stringify(body, null, 2));
  await done(res);
}

// Reset subcommand: npm run admin -- reset-all-accounts [--dry-run] [--confirm=RESET-ALL-ACCOUNTS]
// Irreversible — wipes every account. Every run first prints the server's own
// dry run (what it wipes, keeps and refuses over); --dry-run stops there. The
// confirm value must match exactly (as one --confirm=VALUE token, not a
// separate flag+value pair) so this can never fire from a bare
// `reset-all-accounts` with nothing after it. The server backs the snapshot
// up before it wipes and refuses when the backup fails.
if (args[0] === "reset-all-accounts") {
  const RESET_CONFIRM = "RESET-ALL-ACCOUNTS";
  const planRes = await fetch(`${url}/api/admin/reset-all-accounts/plan`, {
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const plan = (await planRes.json().catch(() => ({}))) as { blockers?: string[]; warnings?: string[] };
  if (!planRes.ok) fail(`reset plan failed (HTTP ${planRes.status}): ${JSON.stringify(plan)}`);
  console.log("What a reset would do now:\n" + JSON.stringify(plan, null, 2));
  if (args.includes("--dry-run")) {
    console.log("\n(dry run - nothing changed)");
    await done(planRes);
  }
  if ((plan.blockers ?? []).length > 0) {
    fail("\nthe server would refuse this reset (blockers above) - nothing was changed");
  }
  if (!args.includes(`--confirm=${RESET_CONFIRM}`)) {
    fail(
      "\nthis permanently deletes every account (redeem codes, battle scenes and the audit log are kept).\n" +
        "Take a copy of the backups first (docs/RESTORE.md), then re-run with:\n" +
        `  npm run admin -- reset-all-accounts --confirm=${RESET_CONFIRM}`,
    );
  }
  const res = await fetch(`${url}/api/admin/reset-all-accounts`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify({ confirm: RESET_CONFIRM }),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) fail(`reset failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log("✓ all accounts reset:\n" + JSON.stringify(body, null, 2));
  console.log("\nNow restart the server (live matches in memory still name the old accounts).");
  await done(res);
}

// Guild tags: npm run admin -- guild-tags
// Tags held by more than one guild (compared case-insensitively), from before
// tags were unique. Read-only: nothing is renamed or deleted.
if (args[0] === "guild-tags") {
  const res = await fetch(`${url}/api/admin/guild-tags`, {
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { duplicates?: unknown[] };
  if (!res.ok) fail(`guild-tags failed (HTTP ${res.status}): ${JSON.stringify(body)}`);
  console.log((body.duplicates ?? []).length === 0 ? "no guild tag is held twice" : JSON.stringify(body, null, 2));
  await done(res);
}

// Seed bots: npm run admin -- remove-seed-bots [--dry-run] [--confirm=REMOVE-SEED-BOTS]
// Aria, Borin, Cleo, Dax and their guilds (src/server/seedBots.ts). Prints the
// dry run every time; --dry-run stops there.
if (args[0] === "remove-seed-bots") {
  const CONFIRM = "REMOVE-SEED-BOTS";
  const planRes = await fetch(`${url}/api/admin/seed-bots`, {
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const plan = (await planRes.json().catch(() => ({}))) as { bots?: unknown[] };
  if (!planRes.ok) fail(`seed-bots plan failed (HTTP ${planRes.status}): ${JSON.stringify(plan)}`);
  console.log("Seed bots and what removing them does:\n" + JSON.stringify(plan, null, 2));
  if (args.includes("--dry-run")) {
    console.log("\n(dry run - nothing changed)");
    await done(planRes);
  }
  if ((plan.bots ?? []).length === 0) {
    console.log("\nno seed bots on this server - nothing to do");
    await done(planRes);
  }
  if (!args.includes(`--confirm=${CONFIRM}`)) {
    fail(`\nre-run with:\n  npm run admin -- remove-seed-bots --confirm=${CONFIRM}`);
  }
  const res = await fetch(`${url}/api/admin/remove-seed-bots`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify({ confirm: CONFIRM }),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) fail(`remove-seed-bots failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
  console.log("✓ seed bots removed:\n" + JSON.stringify(body, null, 2));
  await done(res);
}

// listcodes: npm run admin -- listcodes
if (args[0] === "listcodes") {
  const res = await fetch(`${url}/api/admin/redeem-codes`, {
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = await res.json().catch(() => ({}));
  if (!res.ok) fail(`listcodes failed (HTTP ${res.status}): ${JSON.stringify(body)}`);
  console.log(JSON.stringify(body, null, 2));
  await done(res);
}

// removecode: npm run admin -- removecode <CODE>
if (args[0] === "removecode") {
  const code = args[1];
  if (!code) fail("usage: npm run admin -- removecode <CODE>");
  const res = await fetch(`${url}/api/admin/redeem-codes/${encodeURIComponent(code)}`, {
    method: "DELETE",
    headers: { "x-admin-secret": secret },
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const body = await res.json().catch(() => ({}));
  if (!res.ok) fail(`removecode failed (HTTP ${res.status}): ${JSON.stringify(body)}`);
  console.log(`✓ removed: ${JSON.stringify(body)}`);
  await done(res);
}

// addcode: npm run admin -- addcode <CODE> [--gold N] [--scrolls N] [--premium-scrolls N]
//          [--energy N] [--item id:N] [--max-uses N] [--expires-in-hours N]
if (args[0] === "addcode") {
  const code = args[1];
  if (!code) fail("usage: npm run admin -- addcode <CODE> [--gold N] [--scrolls N] ...");
  const reward: RedeemCodeReward = {};
  let maxUses: number | undefined;
  let expiresAt: number | undefined;
  for (let i = 2; i < args.length; i++) {
    const a = args[i]!;
    const val = () => args[++i];
    switch (a) {
      case "--gold":
        reward.gold = num("--gold", val());
        break;
      case "--scrolls":
        reward.scrolls = num("--scrolls", val());
        break;
      case "--premium-scrolls":
        reward.premiumScrolls = num("--premium-scrolls", val());
        break;
      case "--energy":
        reward.energy = num("--energy", val());
        break;
      case "--item": {
        const [id, n] = (val() ?? "").split(":");
        if (!id) fail("--item: expected itemId:N");
        (reward.items ??= {})[id] = num("--item", n ?? "1");
        break;
      }
      case "--max-uses":
        maxUses = num("--max-uses", val());
        break;
      case "--expires-in-hours":
        expiresAt = Date.now() + num("--expires-in-hours", val()) * 3600_000;
        break;
      default:
        fail(`unknown flag ${a}`);
    }
  }
  if (Object.keys(reward).length === 0) {
    fail("addcode: nothing to reward — pass at least one of --gold/--scrolls/--premium-scrolls/--energy/--item");
  }
  const reqBody: { code: string; reward: RedeemCodeReward; maxUses?: number; expiresAt?: number } = { code, reward };
  if (maxUses !== undefined) reqBody.maxUses = maxUses;
  if (expiresAt !== undefined) reqBody.expiresAt = expiresAt;
  const res = await fetch(`${url}/api/admin/redeem-codes`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": secret },
    body: JSON.stringify(reqBody),
  }).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));
  const resBody = await res.json().catch(() => ({}));
  if (!res.ok) fail(`addcode failed (HTTP ${res.status}): ${JSON.stringify(resBody)}`);
  console.log("✓ code added:\n" + JSON.stringify(resBody, null, 2));
  await done(res);
}

let accountId: string | undefined;
const grant: AdminGrant = {};

for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  const val = () => args[++i];
  switch (a) {
    case "--gold":
      grant.gold = num("--gold", val());
      break;
    case "--energy":
      grant.energy = num("--energy", val());
      break;
    case "--scrolls":
      grant.scrolls = num("--scrolls", val());
      break;
    case "--xp":
      grant.playerXp = num("--xp", val());
      break;
    case "--premium-scrolls":
      grant.premiumScrolls = num("--premium-scrolls", val());
      break;
    case "--hero-xp": {
      const [id, n] = (val() ?? "").split(":");
      if (!id || n === undefined) fail("--hero-xp: expected instanceId:N");
      grant.heroXp = { instanceId: id, amount: num("--hero-xp", n) };
      break;
    }
    case "--item": {
      const [id, n] = (val() ?? "").split(":");
      if (!id) fail("--item: expected itemId:N");
      (grant.items ??= {})[id] = num("--item", n ?? "1");
      break;
    }
    case "--hero": {
      const [id, lvl] = (val() ?? "").split(":");
      if (!id) fail("--hero: expected heroId[:level]");
      grant.addHero = lvl ? { heroId: id, level: num("--hero level", lvl) } : { heroId: id };
      break;
    }
    default:
      if (a.startsWith("--")) fail(`unknown flag ${a}`);
      else if (!accountId) accountId = a;
      else fail(`unexpected argument ${a}`);
  }
}

if (!accountId) {
  fail("usage: npm run admin -- <accountId> [--gold N] [--energy N] [--scrolls N] [--xp N] ...");
}
if (Object.keys(grant).length === 0) {
  fail("nothing to grant — pass at least one flag (e.g. --gold 1000)");
}

const res = await fetch(`${url}/api/admin/grant`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-admin-secret": secret },
  body: JSON.stringify({ accountId, grant }),
}).catch((e: unknown) => fail(`could not reach ${url} — is the server running? (${(e as Error).message})`));

const body = (await res.json().catch(() => ({}))) as { error?: string };
if (!res.ok) {
  fail(`grant failed (HTTP ${res.status}): ${body.error ?? JSON.stringify(body)}`);
}
console.log("✓ granted:\n" + JSON.stringify(body, null, 2));
