/**
 * Admin audit log — who did what, when, to whom, and with what result.
 *
 * WHY IT IS ITS OWN FILE AND NOT PART OF THE SNAPSHOT. Backups and audit logs
 * want opposite things. A backup is a point-in-time COPY: restore it and you
 * lose everything after it. An audit log is an append-only SEQUENCE that must
 * never be rolled back — restoring a three-day-old snapshot with the audit
 * inside it would erase exactly the three days covering the incident that made
 * you restore. So it lives beside the snapshot, is copied by the same backup
 * rotation, and a restore never writes over it.
 *
 * (Size is a secondary reason and a weaker one than it first looked: audit
 * volume is driven by ADMIN traffic — a handful of actions a day — not by
 * player traffic like `idempotency`. 10k entries is about 2.5MB. The one place
 * volume can be driven by someone else is failed authentication, which is why
 * that is aggregated rather than logged one line per attempt.)
 *
 * WHAT IS RECORDED. State-changing actions, whether they succeed or fail —
 * a rejected grant is someone probing, and a log that omits it is misleading
 * by silence. Failed authentication, aggregated. NOT reads: they change
 * nothing, they are the routine half of moderation, and logging them buries
 * the state changes in noise, which is the failure mode where "log everything"
 * ends up meaning "find nothing".
 *
 * NEVER the secret, in any entry, including a failed one.
 *
 * TWO LINES PER ACTION, on purpose. `attempt` is written BEFORE the action
 * runs and the action is refused (503) if that write fails; `result` is
 * written after. An action can therefore never happen without a durable
 * record, which is the whole point of an audit — and it is the opposite call
 * from backups, where a failed write is not fatal because the live data is
 * still correct. Writing once after the fact would reopen exactly the
 * "between doing and recording" gap that the money-path flush closed.
 */
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { productionSignals } from "./seed-salt";

/** Roll at ~50MB for file hygiene. Rolls are NEVER deleted — see the header. */
export const ROTATE_BYTES = 50 * 1024 * 1024;
/** Failed-auth counters are flushed at most once per this window. */
export const AUTH_FAIL_WINDOW_MS = 60_000;
/** Hard cap on a single entry's `detail`, so one fat payload cannot make a line unreadable. */
const MAX_DETAIL_CHARS = 4000;

export type AuditPhase = "attempt" | "result";

export interface AuditEntry {
  at: string;
  /** Ties an `attempt` to its `result`. */
  rid: string;
  phase: AuditPhase;
  /**
   * WHICH CREDENTIAL was used, not which person. A named secret that two
   * people share reads as one name, so give each person a secret of their own.
   */
  actor: string;
  action: string;
  target?: string | null;
  ok?: boolean;
  detail?: unknown;
}

export interface AuthFailureEntry {
  at: string;
  actor: "unknown";
  action: "auth-failed";
  /**
   * Deliberately NOT called `from`: this is `x-forwarded-for`, a header the
   * CLIENT sets unless a trusted proxy overwrites it. It is a hint, the same
   * caveat the rate limiter's own comment carries — never read it as identity.
   */
  fromHint: string;
  count: number;
  windowStart: string;
}

/** sha256 both sides before comparing, so neither the value nor its LENGTH leaks. */
function secretMatches(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * `ADMIN_SECRETS=alice:s3cr3t,bob:hunter2`, with the legacy single
 * `ADMIN_SECRET` still accepted and reported as `admin` — no forced migration,
 * and the CLI does not change.
 */
export function parseAdminSecrets(
  named: string | undefined,
  legacy: string | undefined,
): Array<{ name: string; secret: string }> {
  const out: Array<{ name: string; secret: string }> = [];
  for (const pair of (named ?? "").split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(":");
    if (idx <= 0 || idx === trimmed.length - 1) {
      console.error(`[audit] ignoring malformed ADMIN_SECRETS entry (want name:secret): ${trimmed.slice(0, 12)}…`);
      continue;
    }
    out.push({ name: trimmed.slice(0, idx), secret: trimmed.slice(idx + 1) });
  }
  if (legacy) out.push({ name: "admin", secret: legacy });
  return out;
}

/** Shortest admin secret a real deployment accepts - `openssl rand -hex 16` is 32. */
export const ADMIN_SECRET_MIN_LENGTH = 32;

export class WeakAdminSecretError extends Error {
  override readonly name = "WeakAdminSecretError";
}

/**
 * Refuse a real deployment whose admin secrets are too short to stand guessing
 *. Nothing checked their strength, and the CLI's own
 * examples use `ADMIN_SECRET=dev` - a secret like that falls even to the ten
 * tries per 15 minutes the lockout allows. Same production signals, and the
 * same "never under vitest", as the seed salt; a dev machine only warns. The
 * message names the credential, never the secret.
 */
export function requireStrongAdminSecrets(
  secrets: Array<{ name: string; secret: string }>,
  env: NodeJS.ProcessEnv = process.env,
  warn: (msg: string) => void = console.warn,
): void {
  const weak = secrets.filter((s) => s.secret.length < ADMIN_SECRET_MIN_LENGTH).map((s) => s.name);
  if (weak.length === 0) return;
  const signals = productionSignals(env);
  const what = `admin secret(s) shorter than ${ADMIN_SECRET_MIN_LENGTH} characters: ${weak.join(", ")}`;
  if (signals.length > 0 && !env.VITEST) {
    throw new WeakAdminSecretError(
      `${what}, and this looks like a real deployment (${signals.join(", ")}).\n\n` +
        "Admin routes can grant anything and reset every account. Use long random\n" +
        "secrets, e.g. ADMIN_SECRETS=alice:$(openssl rand -hex 16)",
    );
  }
  if (!env.VITEST) warn(`⚠  ${what}. Fine on a dev machine, refused on a real deployment.`);
}

/**
 * Which credential matched, or null. Compares against EVERY entry with no
 * early return — bailing on the first match would let response timing say
 * which name was used.
 */
export function resolveActor(
  provided: string | undefined,
  secrets: Array<{ name: string; secret: string }>,
): string | null {
  if (!provided) return null;
  let matched: string | null = null;
  for (const { name, secret } of secrets) {
    if (secretMatches(provided, secret)) matched = name;
  }
  return matched;
}

export interface AuditOptions {
  /** Directory holding `admin-audit.log` (and its rolls). */
  dir: string;
  /** Injectable for tests. */
  now?: () => number;
  /** Injectable for tests — the default is a fresh uuid per action. */
  rid?: () => string;
  rotateBytes?: number;
}

export class AdminAuditLog {
  private readonly dir: string;
  private readonly now: () => number;
  private readonly newRid: () => string;
  private readonly rotateBytes: number;
  private readonly file: string;
  private timer: ReturnType<typeof setInterval> | undefined;

  /** In-flight failed-auth counters, keyed by the (untrusted) forwarded-for hint. */
  private authFails = new Map<string, { count: number; windowStart: number }>();

  constructor(options: AuditOptions) {
    this.dir = options.dir;
    this.now = options.now ?? Date.now;
    this.newRid = options.rid ?? (() => randomUUID().slice(0, 8));
    this.rotateBytes = options.rotateBytes ?? ROTATE_BYTES;
    this.file = join(this.dir, "admin-audit.log");
  }

  /** The live log's path — the CLI and the restore doc both name it. */
  get path(): string {
    return this.file;
  }

  /**
   * The live log for the backup rotation (world.ts `auditBackups`). A log
   * nothing has been written to yet does not exist as a file - the first
   * admin action creates it - and that is an EMPTY log, not a failure: read
   * straight, every interval backup of a server no admin had touched yet
   * failed with ENOENT and said so in its log (found 2026-10-17 on a fresh
   * data dir, tools/dungeon_walk). Any other read error still throws, and the
   * backup still reports it.
   */
  readForBackup(): string {
    try {
      return readFileSync(this.file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw err;
    }
  }

  /** A fresh id tying one action's two lines together. */
  nextRid(): string {
    return this.newRid();
  }

  /**
   * Append one line. THROWS on failure — callers decide what that means, and
   * for `attempt` it means the action does not happen.
   */
  private write(entry: AuditEntry | AuthFailureEntry): void {
    mkdirSync(this.dir, { recursive: true });
    this.rotateIfNeeded();
    appendFileSync(this.file, `${JSON.stringify(entry)}\n`, "utf8");
  }

  /** Roll for file hygiene only. Nothing is ever deleted. */
  private rotateIfNeeded(): void {
    let size = 0;
    try {
      size = statSync(this.file).size;
    } catch {
      return; // no file yet
    }
    if (size < this.rotateBytes) return;
    let n = 1;
    while (true) {
      const candidate = join(this.dir, `admin-audit-${n}.log`);
      try {
        statSync(candidate);
        n += 1;
      } catch {
        renameSync(this.file, candidate);
        console.log(`[audit] rolled to admin-audit-${n}.log (nothing deleted)`);
        return;
      }
    }
  }

  private trimDetail(detail: unknown): unknown {
    if (detail === undefined) return undefined;
    const json = JSON.stringify(detail);
    if (json === undefined) return undefined;
    if (json.length <= MAX_DETAIL_CHARS) return detail;
    return { truncated: true, bytes: json.length, head: json.slice(0, MAX_DETAIL_CHARS) };
  }

  /**
   * Record that an action is about to run. Throws if it cannot be written —
   * the caller must then refuse the action rather than perform it unrecorded.
   */
  attempt(rid: string, actor: string, action: string, target?: string | null, detail?: unknown): void {
    this.write({
      at: new Date(this.now()).toISOString(),
      rid,
      phase: "attempt",
      actor,
      action,
      target: target ?? null,
      detail: this.trimDetail(detail),
    });
  }

  /**
   * Record how it went. A failure here is logged loudly but NOT fatal: the
   * `attempt` line is already durable, so the action is not invisible — only
   * its outcome is, and that is recoverable by looking.
   */
  result(rid: string, actor: string, action: string, ok: boolean, target?: string | null, detail?: unknown): void {
    try {
      this.write({
        at: new Date(this.now()).toISOString(),
        rid,
        phase: "result",
        actor,
        action,
        target: target ?? null,
        ok,
        detail: this.trimDetail(detail),
      });
    } catch (err) {
      console.error(
        `[audit] could not record the RESULT of ${action} (rid ${rid}): ${(err as Error).message}` +
          ` — the attempt line is on disk, so the action is not invisible`,
      );
    }
  }

  /**
   * Count a rejected authentication. Aggregated rather than written per
   * attempt: one line per attempt would let anyone with a socket grow the file
   * without limit, which is the one way audit volume stops being driven by
   * admin traffic.
   */
  authFailed(fromHint: string): void {
    const key = fromHint || "unknown";
    const existing = this.authFails.get(key);
    if (existing) existing.count += 1;
    else this.authFails.set(key, { count: 1, windowStart: this.now() });
  }

  /** Flush any window that has closed. Called by the timer and by tests. */
  sweepAuthFailures(force = false): void {
    const now = this.now();
    for (const [fromHint, w] of [...this.authFails]) {
      if (!force && now - w.windowStart < AUTH_FAIL_WINDOW_MS) continue;
      this.authFails.delete(fromHint);
      try {
        this.write({
          at: new Date(now).toISOString(),
          actor: "unknown",
          action: "auth-failed",
          fromHint,
          count: w.count,
          windowStart: new Date(w.windowStart).toISOString(),
        });
      } catch (err) {
        console.error(`[audit] could not record failed auth: ${(err as Error).message}`);
      }
    }
  }

  start(): void {
    this.timer = setInterval(() => this.sweepAuthFailures(), AUTH_FAIL_WINDOW_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /**
   * Every entry, oldest first, across the live file and every roll. Reading
   * the audit is deliberately a FILE operation with no HTTP route: the audit
   * records what the holder of a secret did, so handing that holder an
   * endpoint to check what was recorded about them works against its purpose.
   */
  read(filter: { actor?: string; action?: string; limit?: number } = {}): Array<AuditEntry | AuthFailureEntry> {
    let names: string[];
    try {
      names = readdirSync(this.dir).filter((n) => /^admin-audit(-\d+)?\.log$/.test(n));
    } catch {
      return [];
    }
    // Rolls are older than the live file, and higher roll numbers are NEWER
    // (each roll takes the next free index), so: -1, -2, … then the live file.
    const rolls = names
      .filter((n) => n !== "admin-audit.log")
      .sort((a, b) => Number(/-(\d+)\.log$/.exec(a)?.[1] ?? 0) - Number(/-(\d+)\.log$/.exec(b)?.[1] ?? 0));
    const ordered = [...rolls, ...(names.includes("admin-audit.log") ? ["admin-audit.log"] : [])];

    const out: Array<AuditEntry | AuthFailureEntry> = [];
    for (const name of ordered) {
      let raw: string;
      try {
        raw = readFileSync(join(this.dir, name), "utf8");
      } catch {
        continue;
      }
      for (const line of raw.split("\n")) {
        if (!line.trim()) continue;
        let parsed: AuditEntry | AuthFailureEntry;
        try {
          parsed = JSON.parse(line) as AuditEntry | AuthFailureEntry;
        } catch {
          continue; // a torn last line is not a reason to hide the rest
        }
        if (filter.actor && parsed.actor !== filter.actor) continue;
        if (filter.action && parsed.action !== filter.action) continue;
        out.push(parsed);
      }
    }
    return filter.limit ? out.slice(-filter.limit) : out;
  }
}

/**
 * Validator for the backup mechanism: an audit log is JSONL, not one JSON
 * object, so `parseSnapshot` would reject it. Every non-empty line must parse.
 */
export function validateAuditLog(raw: string): { ok: true } | { ok: false; problem: string } {
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    try {
      JSON.parse(line);
    } catch (err) {
      return { ok: false, problem: `has an unparseable line ${i + 1}: ${(err as Error).message}` };
    }
  }
  return { ok: true };
}
