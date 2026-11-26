/**
 * Rotating local backups of the state snapshot.
 *
 * WHAT THIS IS FOR, and what it is not. It covers an application bug, a bad
 * deploy and a human mistake — the cases where the live snapshot becomes
 * wrong while the machine is fine. It does NOT cover the machine failing:
 * copies live on the same disk. That is a deliberate first step; an off-site
 * copy comes with the hosting decision, and `BACKUP_DIR` is the seam it will
 * hook into.
 *
 * WHEN. On boot, after a successful load and before the first write — that
 * single moment captures the last known-good state right before a new deploy
 * touches it, which is the "undo the deploy" button. Then hourly, because
 * boot-only would leave a week-old server with a week-old backup.
 *
 * NOT after a money-path flush, on purpose. Backing up per transaction makes
 * rotation depend on traffic: a busy hour would evict every older copy exactly
 * when depth matters. Backups are depth in TIME. Money-path durability is a
 * different problem, already solved by forcing the flush before the response.
 *
 * ORDER, which is the part that has to be right: validate the SOURCE, write,
 * read the written file back, and only THEN delete anything. Backups are never
 * overwritten (each is a new file), so the risk is not "replace a good copy
 * with a bad one" — it is "add a bad one and evict a good one". Deleting last
 * is what rules that out. Reading the copy back matters independently: a full
 * disk truncates the write, and without the read-back the truncated file sits
 * in rotation until someone needs it.
 *
 * FAILURE. Never fatal. A failed backup means there is no NEW safety copy
 * while the live data is untouched and correct; stopping the server would turn
 * a non-event into an outage. That is the opposite call from a damaged
 * snapshot, where continuing would destroy data — the two look like the same
 * question and get opposite answers for that reason. Failures are logged and
 * surfaced by `status()`, which `GET /api/admin/backups` reports: a log line
 * at boot scrolls away, so without a readable state "log loudly" is a promise
 * with nothing behind it.
 */
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, parseSnapshot } from "./persistence";

/**
 * A SIBLING of DATA_DIR, not a directory inside it: `.data/` is gitignored as
 * a unit and `rm -rf .data` is a normal move, so a backup living in there
 * would go with it. Override with BACKUP_DIR to point at a mounted volume —
 * which is also how this grows into an off-site copy later.
 */
export const BACKUP_DIR = process.env.BACKUP_DIR ?? join(DATA_DIR, "..", "state-backups");

/** `<prefix>-YYYYMMDD-HHMMSS-<sha12>.<ext>.gz`, UTC, sorts chronologically. */
function nameRe(prefix: string, ext: string): RegExp {
  // String.raw so `\d` stays a regex escape — a plain template literal would
  // eat the backslash and match a literal "d".
  return new RegExp(String.raw`^${prefix}-(\d{8})-(\d{6})-([0-9a-f]{12})\.${ext}\.gz$`);
}

export interface BackupOptions {
  /** The file to copy, and the path named when a copy fails. */
  sourceFile: string;
  /**
   * Where the bytes come from when they are not one file.
   *
   * The state snapshot is stored as one file per store now, so its backup is
   * assembled by `Persistence.diskSnapshotJson()` into the single combined
   * document backups have always held — the format, the rotation and the
   * restore procedure are all unchanged by the split. The audit log IS one
   * file and passes none of this.
   *
   * A caller that should pass it and does not gets a loud read failure on
   * every backup (there is no `state.json` any more), never a quiet copy of
   * the wrong thing.
   */
  readSource?: () => string;
  /** Where copies go. */
  dir: string;
  /** How many most-recent copies to keep regardless of day (default 24). */
  hourly?: number;
  /** How many calendar days to keep the FIRST copy of (default 14). */
  daily?: number;
  /** Injectable for rotation tests — nobody waits two weeks for a test. */
  now?: () => number;
  /** Filename prefix (default `state`). */
  prefix?: string;
  /** Filename extension before `.gz` (default `json`). */
  ext?: string;
  /**
   * What counts as a readable source. Default is `parseSnapshot` — one JSON
   * object. The audit log is JSONL, so it passes its own line-wise check;
   * without this the copy step would reject it as damaged.
   */
  validate?: (raw: string) => { ok: true } | { ok: false; problem: string };
  /**
   * A source file that is not there yet is nothing to copy, not a failure:
   * a file an admin writes by hand may not exist yet. Without this such a
   * server would log a FAILED backup every hour. (No source uses it today.)
   */
  sourceMayBeAbsent?: boolean;
}

export interface BackupFile {
  name: string;
  /** UTC epoch ms parsed from the name, not from the filesystem. */
  at: number;
  sha: string;
  bytes: number;
}

export interface BackupStatus {
  dir: string;
  count: number;
  totalBytes: number;
  newest: string | null;
  oldest: string | null;
  lastSuccessAt: number | null;
  lastSkippedAt: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
}

export type BackupOutcome =
  | { ok: true; written: string; deleted: string[] }
  | { ok: true; skipped: "unchanged" | "absent" }
  | { ok: false; error: string };

function stamp(ms: number): { date: string; time: string } {
  const d = new Date(ms);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return {
    date: `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`,
    time: `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`,
  };
}

function parseName(name: string, re: RegExp): { at: number; sha: string } | null {
  const m = re.exec(name);
  if (!m) return null;
  const [, date, time, sha] = m as unknown as [string, string, string, string];
  const at = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(4, 6)) - 1,
    Number(date.slice(6, 8)),
    Number(time.slice(0, 2)),
    Number(time.slice(2, 4)),
    Number(time.slice(4, 6)),
  );
  return { at, sha };
}

/**
 * Which files survive: the newest `hourly`, plus the FIRST copy of each of the
 * newest `daily` calendar days. Generational rather than "the last N", because
 * the failure backups exist for is usually "it broke days ago and nobody
 * noticed" — 24 hourly copies is one day of depth and would miss it. The union
 * of the two sets costs ~38 files for two weeks of reach.
 *
 * Membership is derived from the timestamps at rotation time, so nothing is
 * ever renamed or re-tagged.
 */
export function survivors(files: BackupFile[], hourly: number, daily: number): Set<string> {
  const byNewest = [...files].sort((a, b) => b.at - a.at);
  const keep = new Set(byNewest.slice(0, hourly).map((f) => f.name));

  const firstOfDay = new Map<string, BackupFile>();
  for (const f of [...files].sort((a, b) => a.at - b.at)) {
    const day = stamp(f.at).date;
    if (!firstOfDay.has(day)) firstOfDay.set(day, f);
  }
  const recentDays = [...firstOfDay.keys()].sort().slice(-daily);
  for (const day of recentDays) keep.add(firstOfDay.get(day)!.name);

  return keep;
}

export class SnapshotBackups {
  private readonly sourceFile: string;
  private readonly readSource: (() => string) | undefined;
  private readonly hourly: number;
  private readonly daily: number;
  private readonly now: () => number;
  private readonly prefix: string;
  private readonly ext: string;
  private readonly nameRe: RegExp;
  private readonly validate: (raw: string) => { ok: true } | { ok: false; problem: string };
  private readonly sourceMayBeAbsent: boolean;
  private timer: ReturnType<typeof setInterval> | undefined;

  private lastSuccessAt: number | null = null;
  private lastSkippedAt: number | null = null;
  private lastError: string | null = null;
  private lastErrorAt: number | null = null;

  readonly dir: string;

  constructor(options: BackupOptions) {
    this.sourceFile = options.sourceFile;
    this.readSource = options.readSource;
    this.dir = options.dir;
    this.hourly = options.hourly ?? 24;
    this.daily = options.daily ?? 14;
    this.now = options.now ?? Date.now;
    this.prefix = options.prefix ?? "state";
    this.ext = options.ext ?? "json";
    this.nameRe = nameRe(this.prefix, this.ext);
    this.validate = options.validate ?? ((raw) => parseSnapshot(raw));
    this.sourceMayBeAbsent = options.sourceMayBeAbsent ?? false;
  }

  /** Existing copies, newest first. Unrecognised filenames are ignored. */
  list(): BackupFile[] {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return []; // no directory yet is not an error — nothing has been backed up
    }
    const out: BackupFile[] = [];
    for (const name of names) {
      const parsed = parseName(name, this.nameRe);
      if (!parsed) continue;
      let bytes = 0;
      try {
        bytes = statSync(join(this.dir, name)).size;
      } catch {
        continue;
      }
      out.push({ name, at: parsed.at, sha: parsed.sha, bytes });
    }
    return out.sort((a, b) => b.at - a.at);
  }

  status(): BackupStatus {
    const files = this.list();
    return {
      dir: this.dir,
      count: files.length,
      totalBytes: files.reduce((n, f) => n + f.bytes, 0),
      newest: files[0]?.name ?? null,
      oldest: files[files.length - 1]?.name ?? null,
      lastSuccessAt: this.lastSuccessAt,
      lastSkippedAt: this.lastSkippedAt,
      lastError: this.lastError,
      lastErrorAt: this.lastErrorAt,
    };
  }

  /**
   * Take one backup. Never throws: every failure is returned, recorded and
   * logged. See the module comment for why a failed backup must not stop the
   * server, and why deletion happens last.
   */
  backupNow(reason: "boot" | "interval" | "manual" = "manual"): BackupOutcome {
    try {
      return this.run(reason);
    } catch (err) {
      return this.fail(reason, (err as Error).message);
    }
  }

  private run(reason: string): BackupOutcome {
    // 1. The SOURCE must be loadable. A copy of a damaged snapshot is worthless
    //    and silently so — and taking one would evict a good copy to make room.
    if (this.sourceMayBeAbsent && !this.readSource && !existsSync(this.sourceFile)) {
      return { ok: true, skipped: "absent" };
    }
    let raw: string;
    try {
      raw = this.readSource ? this.readSource() : readFileSync(this.sourceFile, "utf8");
    } catch (err) {
      return this.fail(reason, `cannot read ${this.sourceFile}: ${(err as Error).message}`);
    }
    const verdict = this.validate(raw);
    if (!verdict.ok) {
      return this.fail(reason, `refusing to back up: the snapshot ${verdict.problem}`);
    }

    // 2. Unchanged since the newest copy? Writing one anyway would evict an
    //    older, more useful copy — a crash-looping server would otherwise burn
    //    a day of history on identical restarts. The sha is in the filename so
    //    this costs a directory read, not a decompression.
    const sha = createHash("sha256").update(raw).digest("hex").slice(0, 12);
    const existing = this.list();
    if (existing[0]?.sha === sha) {
      this.lastSkippedAt = this.now();
      return { ok: true, skipped: "unchanged" };
    }

    // 3. Write, atomically, the same way the snapshot itself is written.
    const at = this.now();
    const { date, time } = stamp(at);
    const name = `${this.prefix}-${date}-${time}-${sha}.${this.ext}.gz`;
    const target = join(this.dir, name);
    try {
      mkdirSync(this.dir, { recursive: true });
      const tmp = `${target}.tmp`;
      writeFileSync(tmp, gzipSync(Buffer.from(raw, "utf8"), { level: 6 }));
      renameSync(tmp, target);
    } catch (err) {
      return this.fail(reason, `cannot write ${target}: ${(err as Error).message}`);
    }

    // 4. Read the copy BACK. A full disk truncates the write; without this the
    //    truncated file sits in rotation until the day someone needs it.
    try {
      const back = gunzipSync(readFileSync(target)).toString("utf8");
      const check = this.validate(back);
      if (!check.ok) throw new Error(`the copy ${check.problem}`);
    } catch (err) {
      try {
        unlinkSync(target); // remove the bad copy; nothing else is touched
      } catch {
        /* best effort — it is already being reported */
      }
      return this.fail(reason, `wrote ${name} but could not read it back: ${(err as Error).message}`);
    }

    // 5. ONLY NOW evict. Anything earlier could delete a good copy on the way
    //    to failing to produce a new one.
    const deleted: string[] = [];
    const files = this.list();
    const keep = survivors(files, this.hourly, this.daily);
    for (const f of files) {
      if (keep.has(f.name)) continue;
      try {
        unlinkSync(join(this.dir, f.name));
        deleted.push(f.name);
      } catch (err) {
        // A copy that will not delete is untidy, not dangerous. Report and move on.
        console.error(`[backup] could not delete ${f.name}: ${(err as Error).message}`);
      }
    }

    this.lastSuccessAt = at;
    this.lastError = null;
    this.lastErrorAt = null;
    console.log(
      `[backup] ${reason}: wrote ${name}` + (deleted.length ? ` (rotated out ${deleted.length})` : ""),
    );
    return { ok: true, written: name, deleted };
  }

  private fail(reason: string, error: string): BackupOutcome {
    this.lastError = error;
    this.lastErrorAt = this.now();
    // Loud, and readable back through status() — see the module comment.
    console.error(`[backup] ${reason} FAILED: ${error}`);
    return { ok: false, error };
  }

  /** Hourly by default. unref()'d so it can never hold a process open. */
  start(intervalMs = 60 * 60 * 1000): void {
    this.timer = setInterval(() => this.backupNow("interval"), intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}

/**
 * The lines appended to a damaged-snapshot refusal. Restore happens when the
 * server is broken, which is the worst moment to be looking things up, so the
 * message that fires at exactly that moment carries the directory and the two
 * commands.
 */
export function restoreHint(dir: string): string {
  return (
    `\n\n` +
    `Backups (newest last):\n` +
    `  ${dir}\n` +
    `\n` +
    `To restore one:\n` +
    `  gunzip -c <backup>.json.gz > state.json\n` +
    `put it in DATA_DIR, and remove the per-store directory beside it so the\n` +
    `boot migrates the restored copy in.\n` +
    `\`npm run backup:list\` prints what is available. See docs/RESTORE.md.`
  );
}
