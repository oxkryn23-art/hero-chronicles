/**
 * What was happening when the server died, or stopped answering.
 *
 * THE PROBLEM THIS SOLVES. Nothing caught `uncaughtException` or
 * `unhandledRejection`, so Node's default applied: print a stack to stderr and
 * exit. stderr goes to whichever terminal launched the process and is kept
 * nowhere, so after a crash the only evidence on disk was the store files with
 * a stale mtime. Worse, `beforeExit` — where the shutdown flush lives — does
 * NOT fire on an uncaught exception, so a crash also silently threw away up to
 * one flush interval of state that a clean stop would have kept.
 *
 * WHAT THIS IS NOT. Not an APM, not metrics, not tracing. Three counters, a
 * ring of the last few errors, and one JSON file written at the moment things
 * go wrong. The whole point is that it answers "what was going on" without
 * needing infrastructure that does not exist.
 *
 * THE THREE RULES IT LIVES BY, because a diagnostic that hurts is worse than
 * none:
 *
 *   1. It must not be able to cause a crash or a stall. Every handler is
 *      wrapped, and the catch does NOTHING — there is no second line of
 *      defence to reach for while the process is already dying, and throwing
 *      from a crash handler replaces a diagnosable death with a confusing one.
 *   2. It must not fill the disk. One report is a few KB, reports are capped
 *      at `KEEP` files with the oldest deleted first, and stalls additionally
 *      have a minimum spacing so a server that is thrashing writes one report
 *      a minute rather than one a second.
 *   3. It must not contain a secret, and that is enforced in three places
 *      rather than promised once. Headers and request bodies are never read at
 *      all. Paths are reduced to their ROUTE SHAPE (`/api/battles/:id/actions`)
 *      before being stored. And the finished report is passed through
 *      `redact()` on the way to disk, which removes the values of the secret
 *      env vars and any 24+ character token run — because error MESSAGES are
 *      recorded verbatim (a message with the detail cut out answers nothing),
 *      and a message is the one field this module does not control the shape
 *      of.
 *
 * ORDER, which is the part that has to be right: on a crash the report is
 * written FIRST and the state flush comes second. If the flush is the thing
 * that is broken — a full disk, a failing rename — the diagnostic explaining
 * that is already safe on disk before the attempt is made.
 */

import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Reports live beside the snapshot, in their own directory. */
export const CRASH_DIR_NAME = "crashes";

/** Hard cap on report files. Oldest go first; a crash loop cannot grow this. */
const KEEP = 20;

/** How long the event loop may be blocked before it counts as a stall. */
const STALL_MS = 5000;

/** How often the watchdog checks in. */
const WATCHDOG_MS = 1000;

/** Minimum gap between two stall reports, so thrashing writes one a minute. */
const STALL_QUIET_MS = 60_000;

/**
 * A tick later than this is counted as late, though on its own it is not a
 * stall. Below it is ordinary timer jitter and GC.
 */
const LATE_MS = 1000;

/**
 * The window in which late ticks add up. Lateness summed over it past
 * `STALL_MS` is a stall as surely as one long gap is: a server starved of CPU
 * answers a request 6.4 s late through a run of 2-4 s gaps, none of which was
 * 5 s on its own, and that went unreported. Same length as the quiet period,
 * so a window never reaches back past the previous report by much.
 */
const LATE_WINDOW_MS = 60_000;

/**
 * Hard cap on late ticks held for the window. Ticks are at least
 * `WATCHDOG_MS` apart, so a real clock cannot exceed ~60; this is the bound
 * for a clock that does something unreal, so the array can never grow.
 */
const LATE_KEEP = 64;

/** Errors kept for the report. Small on purpose — the last few are the useful ones. */
const ERROR_RING = 20;

/** Stack frames kept per error. Enough to name the call site, not a novel. */
const STACK_LINES = 4;

export interface RecordedError {
  /** What the player was shown for it (recordError), and what the log line starts with. */
  id: string;
  at: string;
  /** Route SHAPE, not the URL. See `routeShape`. */
  route: string;
  status: number | null;
  name: string;
  message: string;
  stack: string[];
}

/**
 * Live counters. Everything here is an integer bumped in place — no allocation
 * per request, nothing that grows without a bound.
 */
const counters = {
  startedAt: Date.now(),
  requests: 0,
  byStatusClass: { "2xx": 0, "4xx": 0, "429": 0, "5xx": 0, other: 0 } as Record<string, number>,
  byRoute: new Map<string, number>(),
  errors: [] as RecordedError[],
};

/**
 * Collapse a concrete path to its route shape.
 *
 * This is the ONLY field in the whole report carrying text a caller supplied,
 * so it is the only place a secret could ride in — which is why it is written
 * as a whitelist and not a list of things to strip. A query string is dropped
 * outright (never read, never recorded), and a segment survives ONLY if it
 * looks like a route word this router actually defines: lowercase, starting
 * with a letter, at most 24 characters. Everything else — a uuid, a hex token,
 * a number, a `guest:` account id, anything with an
 * uppercase letter in it — becomes `:id`.
 *
 * The residual, stated rather than glossed: a secret that happens to be short
 * and lowercase would pass this. It is not a sanitiser for arbitrary strings
 * and must not be used as one. What it is is a guarantee that the ids and
 * tokens this server puts in its OWN urls cannot reach a report — verified in
 * crash.test.ts against real session- and admin-shaped values.
 */
export function routeShape(path: string): string {
  const withoutQuery = path.split("?")[0] ?? "";
  const parts = withoutQuery.split("/").map((seg) => {
    if (seg === "") return seg;
    return /^[a-z][a-z0-9-]{0,23}$/.test(seg) ? seg : ":id";
  });
  return parts.join("/").slice(0, 120);
}

/** A count is a count. Anything else the probe hands over is dropped. */
function numberOr(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * Environment variables whose VALUE must never appear in a report, whatever
 * path it took to get there.
 *
 * The route shape above stops an id arriving through a URL. This stops one
 * arriving through an error MESSAGE, which is recorded verbatim on purpose —
 * a message stripped of its detail is a report with no answer in it.
 *
 * Named explicitly rather than "anything that looks secret", because these are
 * the values the process actually holds and there is no guessing involved. The
 * shape rule below is the second layer, for the ones nobody listed.
 */
const SECRET_ENV_KEYS = [
  "ADMIN_SECRET",
  "ADMIN_SECRETS",
  "SEED_SALT",
  "ABUSE_SALT",
];

/**
 * A run of 24+ token characters is not prose. Session tokens (48 hex),
 * uuids with their dashes removed and API keys all land
 * here; an English sentence and a route shape do not.
 *
 * Deliberately applied to the WHOLE serialized report as the last thing before
 * it is written, so it covers fields added later by someone who never read
 * this comment. That is the point: a redaction that has to be remembered is a
 * redaction that will be forgotten.
 */
const TOKEN_RUN = /[A-Za-z0-9_-]{24,}/g;

export function redact(text: string): string {
  let out = text;
  for (const key of SECRET_ENV_KEYS) {
    const value = process.env[key];
    // 8 characters is the floor for treating a value as distinctive enough to
    // search for; below that a "secret" would match ordinary words.
    if (!value || value.length < 8) continue;
    out = out.split(value).join("[redacted]");
  }
  return out.replace(TOKEN_RUN, "[redacted]");
}

/** Count one finished request. Called from a middleware; must stay trivial. */
export function recordRequest(path: string, status: number): void {
  try {
    counters.requests += 1;
    const cls =
      status === 429 ? "429" : status >= 500 ? "5xx" : status >= 400 ? "4xx" : status >= 200 ? "2xx" : "other";
    counters.byStatusClass[cls] = (counters.byStatusClass[cls] ?? 0) + 1;
    const shape = routeShape(path);
    counters.byRoute.set(shape, (counters.byRoute.get(shape) ?? 0) + 1);
  } catch {
    /* a counter must never break a request */
  }
}

/**
 * Remember an error for the report. Ring-buffered, so it cannot grow.
 *
 * Returns the error's id: the one thing about it a player may be shown
 * (internalError.ts). The same id is in the ring - and so in any crash report
 * written after it - and on the server log line written here, which carries
 * the message (redacted), so the id a player quotes finds the detail.
 */
export function recordError(path: string, status: number | null, err: unknown): string {
  const id = randomBytes(6).toString("hex");
  try {
    const e = err as Error;
    const entry: RecordedError = {
      id,
      at: new Date().toISOString(),
      route: routeShape(path),
      status,
      name: e?.name ?? typeof err,
      // Redacted BEFORE the cut: a key cut in half no longer matches the key.
      message: redact(String(e?.message ?? err)).slice(0, 300),
      stack: redact(String(e?.stack ?? ""))
        .split("\n")
        .slice(1, 1 + STACK_LINES)
        .map((l) => l.trim().slice(0, 200)),
    };
    counters.errors.push(entry);
    if (counters.errors.length > ERROR_RING) counters.errors.splice(0, counters.errors.length - ERROR_RING);
    console.error(redact(`[error ${id}] ${entry.route} ${status ?? "-"} ${entry.name}: ${entry.message}`));
  } catch {
    /* see above */
  }
  return id;
}

/** The errors the ring holds now, oldest first (a copy). */
export function recentErrors(): RecordedError[] {
  return counters.errors.map((e) => ({ ...e, stack: [...e.stack] }));
}

/**
 * What the server can say about itself right now. Supplied by the caller
 * (world.ts owns the stores; this module must not import them, or it cannot be
 * installed before them).
 */
export interface LiveCounts {
  battlesInProgress?: number;
  rankedMatches?: number;
  activeSessions?: number;
}

export interface CrashReporterOptions {
  /** Where reports go (a `crashes/` directory is created inside it). */
  dir: string;
  /** Asked for at report time, wrapped — a throwing probe must not stop the report. */
  counts?: () => LiveCounts;
  /**
   * Flush state to disk. Called AFTER the report is written, never before:
   * if flushing is what is broken, the report explaining it is already safe.
   */
  flush?: () => void;
  /** Injectable for tests. */
  now?: () => number;
  /** Injectable for tests; `process.cpuUsage` otherwise. Microseconds, cumulative. */
  cpuUsage?: () => { user: number; system: number };
  /** Test hook: skip `process.exit` so a test can assert on what was written. */
  exit?: (code: number) => void;
}

function stamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-` +
    `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}-${String(ms % 1000).padStart(3, "0")}`
  );
}

export class CrashReporter {
  readonly dir: string;
  private readonly counts: () => LiveCounts;
  private readonly flush: (() => void) | undefined;
  private readonly now: () => number;
  private readonly cpuUsage: () => { user: number; system: number };
  private readonly exit: (code: number) => void;
  private timer: ReturnType<typeof setInterval> | undefined;
  private lastTick = 0;
  /** CPU time (user + system, µs) the process had used at `lastTick`. */
  private lastCpuUs = 0;
  private lastStallAt = 0;
  /** Ticks more than `LATE_MS` late since the last stall report, quiet period included. */
  private lateSinceReport = 0;
  /** Late ticks inside `LATE_WINDOW_MS`, oldest first. Bounded by `LATE_KEEP`. */
  private lateWindow: { at: number; lateMs: number; cpuMs: number }[] = [];
  private installed = false;

  constructor(options: CrashReporterOptions) {
    this.dir = join(options.dir, CRASH_DIR_NAME);
    this.counts = options.counts ?? (() => ({}));
    this.flush = options.flush;
    this.now = options.now ?? Date.now;
    this.cpuUsage = options.cpuUsage ?? (() => process.cpuUsage());
    this.exit = options.exit ?? ((code) => process.exit(code));
  }

  private cpuUs(): number {
    const c = this.cpuUsage();
    return numberOr(c?.user) + numberOr(c?.system);
  }

  /** The snapshot that goes into a report. No headers, no bodies, no tokens. */
  private snapshot(): Record<string, unknown> {
    // Picked field by field, never spread. The probe is a closure supplied by
    // world.ts, and copying whatever it returns would make this module's
    // "no secrets" promise depend on a caller in a different file getting it
    // right — which is not a promise, it is a hope. Its own test plants a
    // token on the probe's result and asserts it does not reach the file.
    let live: LiveCounts = {};
    try {
      const raw = this.counts() as LiveCounts;
      live = {
        battlesInProgress: numberOr(raw?.battlesInProgress),
        rankedMatches: numberOr(raw?.rankedMatches),
        activeSessions: numberOr(raw?.activeSessions),
      };
    } catch {
      /* a broken probe must not cost the whole report */
    }
    const mem = process.memoryUsage();
    return {
      uptimeSeconds: Math.round((this.now() - counters.startedAt) / 1000),
      node: process.version,
      pid: process.pid,
      rssMB: +(mem.rss / 1048576).toFixed(1),
      heapUsedMB: +(mem.heapUsed / 1048576).toFixed(1),
      heapTotalMB: +(mem.heapTotal / 1048576).toFixed(1),
      requests: counters.requests,
      byStatusClass: { ...counters.byStatusClass },
      // Busiest routes only: the whole map would grow the report without
      // making it more useful.
      topRoutes: [...counters.byRoute.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([route, n]) => ({ route, n })),
      live,
      recentErrors: [...counters.errors],
    };
  }

  /**
   * Write one report. Never throws — the caller is usually a dying process.
   * Returns the path written, or null.
   */
  write(kind: "crash" | "stall", detail: Record<string, unknown>): string | null {
    try {
      mkdirSync(this.dir, { recursive: true });
      const name = `${kind}-${stamp(this.now())}.json`;
      const target = join(this.dir, name);
      const body = redact(
        JSON.stringify({ kind, at: new Date(this.now()).toISOString(), ...detail, ...this.snapshot() }, null, 2),
      );
      // Same temp-then-rename as the snapshot: a report truncated by the very
      // failure it describes would be the one file nobody can read.
      const tmp = `${target}.tmp`;
      writeFileSync(tmp, body);
      renameSync(tmp, target);
      this.rotate();
      return target;
    } catch {
      return null; // rule 1: the catch does nothing
    }
  }

  /** Keep at most KEEP reports, oldest deleted first. Names sort chronologically. */
  private rotate(): void {
    try {
      const names = readdirSync(this.dir)
        .filter((n) => /^(crash|stall)-\d{8}-\d{6}-\d{3}\.json$/.test(n))
        .sort();
      for (const n of names.slice(0, Math.max(0, names.length - KEEP))) {
        try {
          unlinkSync(join(this.dir, n));
        } catch {
          /* an undeletable old report is untidy, not dangerous */
        }
      }
    } catch {
      /* see above */
    }
  }

  /**
   * Install the process handlers and start the stall watchdog.
   *
   * The handlers deliberately still END the process. An uncaught exception
   * leaves the program in a state nobody reasoned about; carrying on would
   * turn a crash into corrupted data, which is the one outcome worse than
   * stopping. What changes is that it now stops having said why, and having
   * written the state it was holding.
   */
  install(): void {
    if (this.installed) return;
    this.installed = true;

    const fatal = (kind: string) => (err: unknown) => {
      try {
        const e = err as Error;
        this.write("crash", {
          cause: kind,
          error: {
            name: e?.name ?? typeof err,
            message: redact(String(e?.message ?? err)).slice(0, 500),
            stack: redact(String(e?.stack ?? ""))
              .split("\n")
              .slice(0, 12)
              .map((l) => l.trim().slice(0, 300)),
          },
        });
        // AFTER the report, never before. See the module comment.
        this.flush?.();
        // Redacted too. Node's own default would have printed the raw stack
        // here, but this line is ours, and a console a human is looking at is
        // as good a place to leak a secret as a file.
        console.error(
          redact(`[crash] ${kind}: ${(err as Error)?.message ?? String(err)} — report in ${this.dir}`),
        );
      } catch {
        /* rule 1 */
      }
      this.exit(1);
    };

    process.on("uncaughtException", fatal("uncaughtException"));
    process.on("unhandledRejection", fatal("unhandledRejection"));

    this.lastTick = this.now();
    try {
      this.lastCpuUs = this.cpuUs();
    } catch {
      /* rule 1: the first stall then reads high CPU, which is wrong but harmless */
    }
    this.timer = setInterval(() => {
      try {
        const now = this.now();
        const late = now - this.lastTick - WATCHDOG_MS;
        this.lastTick = now;
        // CPU the process spent over the same interval. This is what tells a
        // busy server from a starved one, which `stalledMs` alone cannot: a
        // blocking JS loop burns about as many CPU ms as it stalls, while a
        // process the OS gave no CPU to (or one parked on synchronous I/O)
        // burns close to none. On 2026-10-11 eleven stall reports from an
        // idle server took live process sampling to explain — they were the
        // second kind. Read in its own try: a broken reading must cost the
        // number, not the stall detection.
        let cpuMs: number | null = null;
        try {
          const cpuUs = this.cpuUs();
          cpuMs = Math.round((cpuUs - this.lastCpuUs) / 1000);
          this.lastCpuUs = cpuUs;
        } catch {
          /* rule 1 */
        }
        if (late <= LATE_MS) return;

        this.lateSinceReport += 1;
        this.lateWindow.push({ at: now, lateMs: late, cpuMs: cpuMs ?? 0 });
        while (this.lateWindow.length > 0 && this.lateWindow[0]!.at <= now - LATE_WINDOW_MS) this.lateWindow.shift();
        if (this.lateWindow.length > LATE_KEEP) this.lateWindow.splice(0, this.lateWindow.length - LATE_KEEP);
        const windowLateMs = this.lateWindow.reduce((s, e) => s + e.lateMs, 0);

        // The watchdog cannot run DURING a stall — it is the loop that is
        // blocked. So this fires on the far side of one, and reports how long
        // it lasted plus what the server was doing around it. That is the
        // answer to "why did it stop responding at 21:14", which is what does
        // not exist today. One gap over STALL_MS is the simplest case of the
        // window sum passing it; a run of shorter gaps is the other.
        if (windowLateMs > STALL_MS && now - this.lastStallAt > STALL_QUIET_MS) {
          this.lastStallAt = now;
          const stalledMs = Math.round(late);
          const lateInLast60s = {
            ticks: this.lateWindow.length,
            lateMs: Math.round(windowLateMs),
            cpuMs: this.lateWindow.reduce((s, e) => s + e.cpuMs, 0),
          };
          // Keys stay under 24 characters: `redact()` runs over the keys too,
          // and a longer one is a token run that comes out as "[redacted]".
          this.write("stall", {
            // How late THIS tick was.
            stalledMs,
            // CPU over this tick's whole interval, i.e. `stalledMs` plus the
            // 1 s the tick was due anyway. Near `stalledMs`: JS was busy.
            // Near 0: the process was waiting — starved or blocked on I/O.
            cpuMsDuringStall: cpuMs,
            // Every late tick since the previous report, including the ones
            // the quiet period kept from writing a report of their own.
            lateTicksSinceReport: this.lateSinceReport,
            // The late ticks that added up to this report, and their CPU.
            lateInLast60s,
          });
          this.lateSinceReport = 0;
          this.lateWindow = [];
          console.error(
            `[crash] event loop stalled for ${stalledMs}ms (cpu ${cpuMs ?? "?"}ms; ` +
              `${lateInLast60s.lateMs}ms late over ${lateInLast60s.ticks} ticks in 60 s) — report in ${this.dir}`,
          );
        }
      } catch {
        /* rule 1 */
      }
    }, WATCHDOG_MS);
    this.timer.unref?.();
  }

  /** Stop the watchdog (tests; it is unref'd otherwise). */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}

/** Test hook: forget every counter and recorded error. */
export function resetCountersForTest(): void {
  counters.startedAt = Date.now();
  counters.requests = 0;
  counters.byStatusClass = { "2xx": 0, "4xx": 0, "429": 0, "5xx": 0, other: 0 };
  counters.byRoute.clear();
  counters.errors.length = 0;
}
