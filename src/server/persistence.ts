/**
 * File-snapshot persistence — durability across restarts WITHOUT a database.
 * ONE FILE PER STORE, in `<DATA_DIR>/state-stores/`. On boot it hydrates every
 * store from its own file; it then writes back only the files whose store
 * changed, periodically and on shutdown.
 *
 * WHY PER STORE. It used to be one `state.json` holding everything. A JSON
 * document has no partial write, so a slid session timestamp rewrote all 4.98MB
 * of it every three seconds for as long as anyone had the tab open. Splitting
 * the file is what turns "something changed" into "these bytes changed".
 *
 * The combined document has not disappeared, it is just no longer the storage
 * format: `diskSnapshotJson()` reassembles it, backups are still one gzipped
 * copy of it, and dropping one back as `state.json` is still how a restore
 * works — boot migrates it into per-store files (see `migrate`).
 *
 * This is a deliberate stepping stone: the stores are already behind interfaces,
 * so swapping to Postgres/Redis later is a drop-in (and makes this file obsolete).
 * Single-node only; a hard kill can lose up to one flush interval.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { DirtyTracked, Persistable } from "../game/repository";

export const DATA_DIR = process.env.DATA_DIR ?? join(process.cwd(), ".data");
const FILE = join(DATA_DIR, "state.json");

/** What `start()` uses if nobody says otherwise; also how the constructor turns `auditIntervalMs` into a flush count. */
const DEFAULT_FLUSH_MS = 3000;

/**
 * Every signal that ends the server; on each, `start()`'s handler writes the
 * whole state and exits with 0. With no handler Node dies on any of them
 * without a flush, losing up to DEFAULT_FLUSH_MS of state.
 * - SIGINT: Ctrl+C in the terminal that runs the server.
 * - SIGTERM: a service manager's or a container runtime's stop (`docker stop`).
 * - SIGHUP: the terminal closing; on Windows also a logoff or a shutdown
 *   (libuv turns the console's close, logoff and shutdown events into it).
 * - SIGBREAK: Ctrl+Break, Windows only.
 */
export const SHUTDOWN_SIGNALS: readonly NodeJS.Signals[] =
  process.platform === "win32" ? ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] : ["SIGINT", "SIGTERM", "SIGHUP"];

/**
 * A store's name becomes a filename, so it has to be one. Rejected at
 * construction rather than at the first write: a name with a slash or a `..` in
 * it would otherwise put a store's data outside the data directory, and the
 * first anyone would hear of it is a flush failing at three in the morning.
 */
const SAFE_STORE_NAME = /^[A-Za-z0-9_-]{1,64}$/;

/** `<dir>/state.json` -> `<dir>/state-stores/`. One rule, so a test's temp path derives the same way. */
export function storeDirFor(snapshotFile: string): string {
  return join(dirname(snapshotFile), `${basename(snapshotFile).replace(/\.json$/i, "")}-stores`);
}

/**
 * Thrown when a snapshot file EXISTS but cannot be loaded. Its own type (not a
 * plain Error) so a caller or a test can tell "the snapshot is damaged" from
 * any other boot failure without matching on the message text.
 */
/**
 * The one place a COMBINED snapshot's shape is judged. Shared with backup.ts so
 * a backup can never be taken of something the migration would refuse — two
 * separate validators would eventually disagree, and the disagreement would
 * show up as a backup nobody can restore from.
 *
 * Returns a verdict rather than throwing: the two callers want different
 * things from a failure (refuse to boot vs. skip this backup and log).
 */
export type SnapshotVerdict =
  | { ok: true; snapshot: Record<string, unknown> }
  | { ok: false; problem: string };

export function parseSnapshot(raw: string): SnapshotVerdict {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    return { ok: false, problem: `is not valid JSON: ${(err as Error).message}` };
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    // `typeof null` is "object", so null needs naming explicitly or the
    // message reads "got object" for the one case that is not one.
    const kind = data === null ? "null" : Array.isArray(data) ? "an array" : typeof data;
    return { ok: false, problem: `does not contain a JSON object (got ${kind})` };
  }
  return { ok: true, snapshot: data as Record<string, unknown> };
}

export class SnapshotCorruptError extends Error {
  override readonly name = "SnapshotCorruptError";
}

export interface PersistenceOptions {
  /**
   * The LEGACY single-file snapshot (default `<DATA_DIR>/state.json`). Not
   * written any more — it is what boot migrates from, and what a restored
   * backup is dropped back as.
   */
  file?: string;
  /** Where the per-store files live (default: derived from `file` by `storeDirFor`). */
  dir?: string;
  /**
   * Extra lines appended to the refusal message when a snapshot is damaged —
   * where the backups are and how to use one. Passed IN rather than imported,
   * so this module stays unaware that backups exist (backup.ts already depends
   * on this one, and a mutual import would be a cycle).
   */
  restoreHint?: string;
  /**
   * How often to ignore the dirty flags and re-serialize EVERYTHING, comparing
   * the result against what the flags said (default 60s; `start()` rounds it to
   * a whole number of flush intervals).
   *
   * This is the net under the flags. A store that mutates without calling
   * `touch()` would otherwise never be written again — silent, permanent data
   * loss, and worse than the every-flush serializing this replaces. With the
   * audit, such a store is written within one interval and named in the log, so
   * the exposure is a missed mutation AND a hard kill inside that window.
   *
   * 60s is 20x cheaper than serializing on every 3s flush and still far shorter
   * than the interval anyone would notice. Set to 0 to audit on every flush,
   * which is what the tests that exercise a store round-trip do.
   */
  auditIntervalMs?: number;
}

/** Flushes to run on the flags before one that ignores them. */
function auditEveryFor(auditIntervalMs: number, flushIntervalMs: number): number {
  return Math.max(0, Math.round(auditIntervalMs / flushIntervalMs) - 1);
}

/** The flags are an optimisation, so a store without them is simply always written. */
function dirtyTrackerOf(store: Persistable): DirtyTracked | undefined {
  const candidate = store as Partial<DirtyTracked>;
  return typeof candidate.isDirty === "function" && typeof candidate.markClean === "function"
    ? (candidate as DirtyTracked)
    : undefined;
}

/**
 * Write to a temp file and rename over the target.
 *
 * Never truncate-then-write: a kill between the truncate and the write leaves a
 * short file, and a short file is a store's whole contents gone. A rename is
 * one filesystem operation, so an interrupted flush leaves either the previous
 * complete file or the new complete file, and a `.tmp` nobody reads.
 */
function writeAtomic(target: string, text: string): void {
  const tmp = `${target}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, target);
}

/** UTC `YYYYMMDD-HHMMSS`, for naming the migrated-away original. */
function stamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-` +
    `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
  );
}

export class Persistence {
  private timer: ReturnType<typeof setInterval> | undefined;
  /** The legacy combined snapshot: migrated from, never written. */
  private readonly file: string;
  private readonly restoreHint: string;
  private readonly auditIntervalMs: number;
  /**
   * Each store's serialized JSON, kept between flushes so a store that says it
   * is clean costs nothing at all — not even the `serialize()` call.
   */
  private readonly parts = new Map<string, string | undefined>();
  /**
   * What is actually in each store's file. The difference from `parts` is the
   * write list — and a write that failed simply leaves this behind, so the next
   * flush retries it without needing a flag of its own.
   */
  private readonly onDisk = new Map<string, string>();
  /** Flushes between full audits. 0 means every flush is one. */
  private auditEvery = 0;
  /** Flushes still to go before the next full audit. */
  private auditIn = 0;

  /** Where the per-store files live. Public so the backup can name it. */
  readonly storeDir: string;

  constructor(
    private readonly stores: Record<string, Persistable>,
    options: PersistenceOptions = {},
  ) {
    this.file = options.file ?? FILE;
    this.storeDir = options.dir ?? storeDirFor(this.file);
    this.restoreHint = options.restoreHint ?? "";
    this.auditIntervalMs = options.auditIntervalMs ?? 60_000;
    // A provisional cadence, so a Persistence that is flushed by hand rather
    // than by `start()` still honours the interval. `start()` recomputes it
    // against the real flush interval.
    this.auditEvery = auditEveryFor(this.auditIntervalMs, DEFAULT_FLUSH_MS);

    for (const name of Object.keys(stores)) {
      if (SAFE_STORE_NAME.test(name)) continue;
      throw new Error(
        `persistence: store name ${JSON.stringify(name)} cannot be a filename ` +
          `(letters, digits, underscore and hyphen only, up to 64 characters)`,
      );
    }
  }

  private pathFor(name: string): string {
    return join(this.storeDir, `${name}.json`);
  }

  /**
   * Hydrate every store from its own file.
   *
   * Returns false ONLY for a genuinely fresh boot — nothing on disk at all. The
   * caller seeds a fresh world on false, so the distinction is the whole point:
   * a snapshot that exists but cannot be read used to return false as well,
   * which meant the server started empty and the 3s flush wrote that over the
   * only copy of every account. A recoverable situation became unrecoverable
   * inside three seconds. Refusing to start keeps the damaged files exactly as
   * they are, which is what makes them recoverable at all.
   *
   * Everything is read and parsed BEFORE anything is hydrated. A store file
   * that turns out to be damaged then stops the boot with the other stores
   * untouched — a half-applied snapshot would be worse than none.
   *
   * A MISSING file is not damage: that store starts empty and a line says so.
   * This is how a store added in a later version boots for the first time, and
   * it is why the log line only appears when some OTHER file was there — on a
   * fresh boot every file is missing and fifteen warnings would say nothing.
   */
  load(): boolean {
    const legacyExists = existsSync(this.file);
    const present = Object.keys(this.stores).filter((name) => existsSync(this.pathFor(name)));

    if (legacyExists && present.length > 0) {
      // Never guess between "a migration was interrupted" and "somebody put a
      // snapshot back by hand". Both are recoverable; picking the wrong one
      // silently is not.
      throw this.corrupt(
        this.file,
        `cannot be migrated: ${present.length} per-store file(s) already exist in ${this.storeDir}.\n` +
          `  Either the per-store files are current — move the legacy snapshot aside — or the\n` +
          `  legacy snapshot is the one you want, in which case remove the per-store directory`,
      );
    }
    if (legacyExists) this.migrate();

    // "Was there a snapshot?" is asked of the DIRECTORY, not of the stores this
    // build happens to configure: a file belonging to a store that was removed
    // (or added in a newer version) still means this is not a fresh clone, and
    // answering false there would seed a fresh world on top of real data.
    const hadFiles = existsSync(this.storeDir) && readdirSync(this.storeDir).some((n) => n.endsWith(".json"));

    // Pass one: read and parse. Nothing is hydrated until every file is known good.
    const values = new Map<string, unknown>();
    const raws = new Map<string, string>();
    const missing: string[] = [];
    for (const name of Object.keys(this.stores)) {
      const path = this.pathFor(name);
      let raw: string;
      try {
        raw = readFileSync(path, "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          missing.push(name);
          continue;
        }
        throw this.corrupt(path, `could not be read: ${(err as Error).message}`);
      }
      try {
        values.set(name, JSON.parse(raw));
      } catch (err) {
        // Includes a 0-byte file: the write is atomic, so empty is damage, not
        // a fresh start.
        throw this.corrupt(path, `is not valid JSON: ${(err as Error).message}`);
      }
      raws.set(name, raw);
    }

    // Pass two: hydrate.
    for (const [name, value] of values) {
      this.stores[name]!.hydrate(value);
      this.onDisk.set(name, raws.get(name)!);
    }
    if (missing.length > 0 && values.size > 0) {
      console.warn(
        `[persistence] no file for ${missing.join(", ")} in ${this.storeDir} — ` +
          `starting ${missing.length === 1 ? "it" : "them"} empty`,
      );
    }
    return hadFiles;
  }

  /**
   * Turn a legacy combined `state.json` into one file per store.
   *
   * Runs at boot when that file exists and no per-store file does, which covers
   * both the upgrade and a restore (a backup is a copy of the combined
   * document, so putting one back is putting a `state.json` back).
   *
   * ORDER: parse first, then write every file, and only then rename the
   * original away. A failure at any point leaves the original untouched and
   * under its own name, so the next boot tries again from the same source
   * rather than from a half-built directory. The original is RENAMED and never
   * deleted — it is the only copy of everything until somebody has looked.
   */
  private migrate(): void {
    const raw = readFileSync(this.file, "utf8");
    const parsed = parseSnapshot(raw);
    if (!parsed.ok) throw this.corrupt(this.file, parsed.problem);

    mkdirSync(this.storeDir, { recursive: true });
    const written: string[] = [];
    const skipped: string[] = [];
    for (const [name, value] of Object.entries(parsed.snapshot)) {
      if (!SAFE_STORE_NAME.test(name)) {
        skipped.push(name); // stays in the renamed original, which is not deleted
        continue;
      }
      const json = JSON.stringify(value);
      if (json === undefined) continue; // a key holding undefined has no file
      writeAtomic(this.pathFor(name), json);
      written.push(name);
    }

    const kept = `${this.file}.migrated-${stamp(Date.now())}`;
    renameSync(this.file, kept);
    console.log(
      `[persistence] migrated ${written.length} store(s) out of ${this.file} into ${this.storeDir}; ` +
        `the original is kept as ${basename(kept)}`,
    );
    if (skipped.length > 0) {
      console.warn(
        `[persistence] ${skipped.join(", ")} could not be migrated (not usable as a filename); ` +
          `that data is still in ${basename(kept)}`,
      );
    }
  }

  /** The refusal, phrased so the operator knows what happened and where. */
  private corrupt(path: string, what: string): Error {
    return new SnapshotCorruptError(
      `Refusing to start: the state snapshot ${what}
` +
        `  file: ${path}
` +
        `
` +
        `These files hold every account. The server has NOT started and has not
` +
        `written anything, so they are exactly as they were — restore from a
` +
        `backup, or move them aside to start with an empty world on purpose.` +
        this.restoreHint,
    );
  }

  /**
   * The combined document, as it is ON DISK right now — the shape `state.json`
   * used to have, and the shape a backup is taken in.
   *
   * Byte-identical to `JSON.stringify` over an object of the same store values,
   * insertion order and the omission of absent keys included, so a backup of
   * this can be dropped back as `state.json` and migrated straight back in. A
   * test pins both halves of that round trip.
   */
  diskSnapshotJson(): string {
    const pieces: string[] = [];
    for (const name of Object.keys(this.stores)) {
      const part = this.onDisk.get(name);
      if (part === undefined) continue; // no file for this store = no key
      pieces.push(`${JSON.stringify(name)}:${part}`);
    }
    return `{${pieces.join(",")}}`;
  }

  /**
   * Write the file of every store that changed.
   *
   * Only stores that report themselves dirty are re-serialized; everything else
   * is reused from `parts`. Pass `{ full: true }` to ignore the flags — the
   * shutdown path does, and so does the periodic audit.
   *
   * One store failing to write does not stop the others, and does not need a
   * retry flag: `onDisk` is only updated on success, so the next flush sees the
   * difference again and tries again.
   */
  flush(opts: { full?: boolean } = {}): void {
    const full = opts.full === true || this.auditIn <= 0;
    if (opts.full !== true) this.auditIn = full ? this.auditEvery : this.auditIn - 1;

    /** Stores that claimed to be clean while their bytes had moved. */
    const missed: string[] = [];
    for (const [name, store] of Object.entries(this.stores)) {
      const tracker = dirtyTrackerOf(store);
      const claimsClean = tracker !== undefined && !tracker.isDirty() && this.parts.has(name);
      if (claimsClean && !full) continue;

      const json = JSON.stringify(store.serialize()) as string | undefined;
      if (!this.parts.has(name) || this.parts.get(name) !== json) {
        if (claimsClean) missed.push(name); // only reachable on a full pass
        this.parts.set(name, json);
      }
      tracker?.markClean();
    }
    if (missed.length > 0) {
      console.error(
        `persistence: ${missed.join(", ")} changed without marking dirty — ` +
          `written anyway by the full audit, but the store is missing a touch() call`,
      );
    }

    const toWrite = Object.keys(this.stores).filter((name) => {
      const part = this.parts.get(name);
      return part !== undefined && part !== this.onDisk.get(name);
    });
    if (toWrite.length === 0) return;

    try {
      mkdirSync(this.storeDir, { recursive: true });
    } catch (err) {
      console.error("persistence flush failed:", (err as Error).message);
      return;
    }
    for (const name of toWrite) {
      const part = this.parts.get(name)!;
      try {
        writeAtomic(this.pathFor(name), part);
        this.onDisk.set(name, part);
      } catch (err) {
        // Left out of `onDisk`, so the next flush tries this one again.
        console.error(`persistence flush failed for ${name}:`, (err as Error).message);
      }
    }
  }

  /** Start the periodic flush + flush on shutdown. */
  start(intervalMs = DEFAULT_FLUSH_MS): void {
    this.auditEvery = auditEveryFor(this.auditIntervalMs, intervalMs);
    this.auditIn = this.auditEvery;
    this.timer = setInterval(() => this.flush(), intervalMs);
    this.timer.unref?.();
    // Shutdown never trusts a dirty flag: a missed touch() would turn a clean
    // stop into data loss, and there is no next flush to catch it.
    for (const signal of SHUTDOWN_SIGNALS) {
      process.once(signal, () => {
        this.flush({ full: true });
        process.exit(0);
      });
    }
    process.once("beforeExit", () => this.flush({ full: true }));
  }
}
