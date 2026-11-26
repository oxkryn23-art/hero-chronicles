/**
 * `npm run audit:list` — who did what through the admin surface.
 *
 * A standalone file reader, like `backup:list` and for the same reason: you
 * read the audit when something is wrong, so anything that needs the server up
 * is the wrong tool for the moment it is needed. It also needs no admin secret
 * — it reads the log, it cannot cause anything.
 *
 * There is deliberately NO HTTP route for this. The audit records what the
 * holder of an admin secret did; handing that holder an endpoint to check what
 * was recorded about them works against the point of having it.
 *
 * Usage:
 *   npm run audit:list                       last 50 entries
 *   npm run audit:list -- --limit 200
 *   npm run audit:list -- --actor alice
 *   npm run audit:list -- --action reset-all-accounts
 *   npm run audit:list -- --failed           only failed auth + failed actions
 */
import { AdminAuditLog } from "../src/server/audit";
import { DATA_DIR } from "../src/server/persistence";

const args = process.argv.slice(2);
function flag(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

const log = new AdminAuditLog({ dir: DATA_DIR });
const filter: { actor?: string; action?: string; limit?: number } = {};
const actor = flag("actor");
const action = flag("action");
if (actor) filter.actor = actor;
if (action) filter.action = action;
filter.limit = Number(flag("limit") ?? 50);

let entries = log.read(filter);
if (args.includes("--failed")) {
  entries = entries.filter(
    (e) => e.action === "auth-failed" || ("ok" in e && e.ok === false),
  );
}

console.log(`admin audit: ${log.path}`);
if (entries.length === 0) {
  console.log("  (nothing recorded)");
  console.log("\nIf you expected entries: the log is written only when the admin");
  console.log("surface is mounted (ADMIN_SECRET or ADMIN_SECRETS set), and reads");
  console.log("(GET routes) are deliberately not recorded.");
  process.exit(0);
}

for (const e of entries) {
  const when = e.at.replace("T", " ").replace(/\.\d+Z$/, "Z");
  if (e.action === "auth-failed" && "count" in e) {
    console.log(`  ${when}  auth-failed  x${e.count}  from-hint=${e.fromHint}  (header, not identity)`);
    continue;
  }
  if (!("phase" in e)) continue;
  const verdict = e.phase === "attempt" ? "→" : e.ok ? "ok" : "FAILED";
  const target = e.target ? ` ${e.target}` : "";
  console.log(`  ${when}  ${e.rid}  ${e.actor}  ${e.action}${target}  ${verdict}`);
  if (e.phase === "result" && e.detail !== undefined) {
    console.log(`      ${JSON.stringify(e.detail)}`);
  }
}

console.log(`\n${entries.length} entries (oldest first).`);
console.log("An `attempt` with no matching `result` means the action started and the");
console.log("outcome was never recorded — look there first.");
