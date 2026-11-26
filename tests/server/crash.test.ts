/**
 * After a crash there has to be something on disk that says what happened.
 *
 * Before this existed there was not: nothing caught `uncaughtException` or
 * `unhandledRejection`, so Node printed a stack to a terminal nobody keeps and
 * exited — and because `beforeExit` does not fire on an uncaught exception, the
 * shutdown flush never ran either, so a crash also threw away up to one flush
 * interval of state.
 *
 * What these tests hold down is the set of promises a diagnostic has to keep,
 * because a diagnostic that breaks the thing it watches is worse than none:
 *
 *   - it writes a report, and the report contains what was going on
 *   - it NEVER contains a secret — the check is done against real secret
 *     values planted in the paths and errors it records, not against a list of
 *     field names somebody has to remember to update
 *   - the report is written BEFORE the state flush, so a broken flush is
 *     described rather than hidden
 *   - nothing it does can throw: a probe that fails, a flush that fails, an
 *     undeletable old file — the report still lands
 *   - it cannot fill the disk: a hard cap on files, and a quiet period between
 *     stall reports so a thrashing server writes one a minute
 */
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CrashReporter,
  CRASH_DIR_NAME,
  recordError,
  recordRequest,
  resetCountersForTest,
  routeShape,
} from "../../src/server/crash";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  resetCountersForTest();
});

function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "hc-crash-"));
  dirs.push(d);
  return d;
}

function reportsIn(dir: string): string[] {
  try {
    return readdirSync(join(dir, CRASH_DIR_NAME)).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return [];
  }
}

function readReport(dir: string, name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(dir, CRASH_DIR_NAME, name), "utf8"));
}

/** A reporter that never calls process.exit, so a test can look at what it wrote. */
function reporter(dir: string, opts: Partial<ConstructorParameters<typeof CrashReporter>[0]> = {}) {
  const exited: number[] = [];
  const r = new CrashReporter({ dir, exit: (c) => exited.push(c), ...opts });
  return { r, exited };
}

describe("a crash leaves a report saying what was going on", () => {
  it("writes the error, the counters and the live counts", () => {
    const dir = tempDir();
    const { r, exited } = reporter(dir, {
      counts: () => ({ battlesInProgress: 7, rankedMatches: 3, activeSessions: 42 }),
    });
    r.install();

    recordRequest("/api/account", 200);
    recordRequest("/api/account", 200);
    recordRequest("/api/battles", 429);
    recordError("/api/summon", 500, new Error("summon exploded"));

    process.emit("uncaughtException", new Error("boom in a route"));

    const files = reportsIn(dir);
    expect(files).toHaveLength(1);
    const rep = readReport(dir, files[0]!) as any;

    expect(rep.kind).toBe("crash");
    expect(rep.cause).toBe("uncaughtException");
    expect(rep.error.message).toBe("boom in a route");
    expect(rep.error.stack.length).toBeGreaterThan(0);

    expect(rep.requests).toBe(3);
    expect(rep.byStatusClass["2xx"]).toBe(2);
    expect(rep.byStatusClass["429"]).toBe(1);
    expect(rep.topRoutes).toContainEqual({ route: "/api/account", n: 2 });

    expect(rep.live).toEqual({ battlesInProgress: 7, rankedMatches: 3, activeSessions: 42 });
    expect(rep.recentErrors[0].message).toBe("summon exploded");
    expect(rep.recentErrors[0].route).toBe("/api/summon");

    expect(rep.uptimeSeconds).toBeTypeOf("number");
    expect(rep.rssMB).toBeGreaterThan(0);
    expect(rep.node).toBe(process.version);

    expect(exited, "an uncaught exception still ends the process").toEqual([1]);
    r.stop();
  });

  it("catches an unhandled rejection too, and names it as one", () => {
    const dir = tempDir();
    const { r } = reporter(dir);
    r.install();
    process.emit("unhandledRejection", new Error("a promise nobody awaited"), Promise.resolve());
    const rep = readReport(dir, reportsIn(dir)[0]!) as any;
    expect(rep.cause).toBe("unhandledRejection");
    expect(rep.error.message).toBe("a promise nobody awaited");
    r.stop();
  });
});

describe("the report never carries a secret", () => {
  it("keeps the route SHAPE, not the url, so ids cannot ride along", () => {
    // The shape check first, on its own, because it is the only field in the
    // whole report that carries anything a caller supplied.
    expect(routeShape("/api/battles/3f9a1c77-0d5e-4d1a-9c2b-1a2b3c4d5e6f/actions")).toBe(
      "/api/battles/:id/actions",
    );
    expect(routeShape("/api/pvp/ranked/7c1e9f2ab34d56789e/act")).toBe("/api/pvp/ranked/:id/act");
    expect(routeShape("/api/quests/42/claim")).toBe("/api/quests/:id/claim");
    expect(routeShape("/api/avatars/guest:8f2c1d90-aaaa-bbbb-cccc-ddddeeeeffff.png")).toBe(
      "/api/avatars/:id",
    );
    expect(routeShape("/api/account")).toBe("/api/account");
    // A query string is dropped, not collapsed: the path keeps its shape and
    // whatever was in the query is simply never looked at.
    expect(routeShape("/api/account?session=deadbeefdeadbeefdeadbeef")).toBe("/api/account");
    // Real route words survive, or the report says nothing useful.
    expect(routeShape("/api/battles/x/auto-step")).toBe("/api/battles/x/auto-step");
    expect(routeShape("/api/official-scenes")).toBe("/api/official-scenes");
  });

  it("no real secret planted in what it records comes out in the file", () => {
    // The inverse test, done with values only a leak could produce. Every one
    // of these is planted somewhere the reporter genuinely reads from, and the
    // assertion is on the FILE TEXT — so a new field added later that happens
    // to carry one of them fails this without anybody remembering to update a
    // list of field names.
    const SESSION_TOKEN = "e1f2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8";
    const ADMIN_SECRET = "super-secret-admin-value-9931";
    const API_KEY = "5Qk8vXcT2mNpR7wLbF3yHgJd4sA6zC1eB9nU0iO2pKlM";

    const dir = tempDir();
    const { r } = reporter(dir, {
      // Even a probe that tries to hand over a secret cannot: the reporter
      // takes only the numbers it declares.
      counts: () => ({ battlesInProgress: 1, rankedMatches: 0, activeSessions: 1, token: SESSION_TOKEN } as never),
    });
    r.install();

    // A url with a token in it, an error whose message quotes the secret, and
    // a path carrying a third-party API key.
    recordRequest(`/api/account?session=${SESSION_TOKEN}`, 200);
    recordError(`/api/admin/grant/${ADMIN_SECRET}`, 401, new Error(`rejected secret ${ADMIN_SECRET}`));
    recordRequest(`/api/keys/${API_KEY}/check`, 200);

    process.emit("uncaughtException", new Error(`failed while signing for ${API_KEY}`));

    const raw = readFileSync(join(dir, CRASH_DIR_NAME, reportsIn(dir)[0]!), "utf8");
    // Whole-file assertions, on values only a leak could have produced. The
    // API key shows why `redact()` exists at all: it arrives through a
    // thrown error's MESSAGE, which is recorded verbatim and is the one field
    // this module does not control the shape of.
    expect(raw, "a session token must never reach the file").not.toContain(SESSION_TOKEN);
    expect(raw, "nor an API key, even from an error message").not.toContain(API_KEY);
    expect(raw, "nor an admin secret").not.toContain(ADMIN_SECRET);
    // …and the report still says what happened, rather than being redacted to
    // uselessness — the redaction has to be surgical or it defeats the point.
    const parsed = JSON.parse(raw) as any;
    expect(parsed.error.message).toContain("failed while signing for");
    expect(parsed.recentErrors[0].message).toContain("rejected secret");
    // …and the probe's extra field is dropped rather than copied through.
    const rep = JSON.parse(raw) as any;
    expect(Object.keys(rep.live).sort()).toEqual(["activeSessions", "battlesInProgress", "rankedMatches"]);
    r.stop();
  });

  it("removes the value of a secret env var wherever it turns up", () => {
    // The layer the token-shape rule cannot cover: a secret that looks like an
    // ordinary word. Planted in the process environment the way the real one
    // is, and thrown in a message the way a driver error would carry it.
    const previous = process.env.ADMIN_SECRET;
    process.env.ADMIN_SECRET = "correct-horse-battery";
    try {
      const dir = tempDir();
      const { r } = reporter(dir);
      r.install();
      process.emit("uncaughtException", new Error("auth failed for correct-horse-battery"));
      const raw = readFileSync(join(dir, CRASH_DIR_NAME, reportsIn(dir)[0]!), "utf8");
      expect(raw).not.toContain("correct-horse-battery");
      expect(raw).toContain("auth failed for [redacted]");
      r.stop();
    } finally {
      if (previous === undefined) delete process.env.ADMIN_SECRET;
      else process.env.ADMIN_SECRET = previous;
    }
  });

  it("records no headers and no request bodies at all", () => {
    // Said as a property of the report's shape: the only string fields it has
    // are the ones listed here, so there is nowhere for a body to live.
    const dir = tempDir();
    const { r } = reporter(dir);
    r.install();
    recordRequest("/api/account", 200);
    process.emit("uncaughtException", new Error("x"));
    const rep = readReport(dir, reportsIn(dir)[0]!) as any;
    expect(Object.keys(rep).sort()).toEqual(
      [
        "at",
        "byStatusClass",
        "cause",
        "error",
        "heapTotalMB",
        "heapUsedMB",
        "kind",
        "live",
        "node",
        "pid",
        "recentErrors",
        "requests",
        "rssMB",
        "topRoutes",
        "uptimeSeconds",
      ].sort(),
    );
    r.stop();
  });
});

describe("the order the crash path runs in", () => {
  it("writes the report BEFORE flushing state", () => {
    // If flushing is what is broken, the report explaining it has to already
    // be safe on disk. Asserted by watching what exists when the flush runs.
    const dir = tempDir();
    let filesWhenFlushed = -1;
    const { r } = reporter(dir, {
      flush: () => {
        filesWhenFlushed = reportsIn(dir).length;
      },
    });
    r.install();
    process.emit("uncaughtException", new Error("disk is full"));
    expect(filesWhenFlushed, "the report must exist by the time flush is called").toBe(1);
    r.stop();
  });

  it("a flush that throws does not lose the report or stop the exit", () => {
    const dir = tempDir();
    const { r, exited } = reporter(dir, {
      flush: () => {
        throw new Error("ENOSPC");
      },
    });
    r.install();
    process.emit("uncaughtException", new Error("the original problem"));
    const rep = readReport(dir, reportsIn(dir)[0]!) as any;
    expect(rep.error.message).toBe("the original problem");
    expect(exited).toEqual([1]);
    r.stop();
  });

  it("a probe that throws costs the counts, not the report", () => {
    const dir = tempDir();
    const { r } = reporter(dir, {
      counts: () => {
        throw new Error("a store blew up while being counted");
      },
    });
    r.install();
    recordRequest("/api/account", 200);
    process.emit("uncaughtException", new Error("still worth a report"));
    const rep = readReport(dir, reportsIn(dir)[0]!) as any;
    expect(rep.error.message).toBe("still worth a report");
    expect(rep.live).toEqual({});
    expect(rep.requests).toBe(1);
    r.stop();
  });

  it("an unwritable directory is survived silently", () => {
    // The catch does nothing, on purpose: there is no second line of defence
    // to reach for inside a process that is already dying.
    const { r, exited } = reporter("\0not-a-path");
    r.install();
    expect(() => process.emit("uncaughtException", new Error("boom"))).not.toThrow();
    expect(exited).toEqual([1]);
    r.stop();
  });
});

describe("it cannot fill the disk", () => {
  it("keeps at most 20 reports, oldest first", () => {
    const dir = tempDir();
    let t = 1_700_000_000_000;
    const { r } = reporter(dir, { now: () => (t += 1000) });
    r.install();
    for (let i = 0; i < 30; i++) process.emit("uncaughtException", new Error(`crash ${i}`));

    const files = reportsIn(dir);
    expect(files).toHaveLength(20);
    // The survivors are the NEWEST: the last crash is the one being diagnosed.
    const last = readReport(dir, files[files.length - 1]!) as any;
    expect(last.error.message).toBe("crash 29");
    const first = readReport(dir, files[0]!) as any;
    expect(first.error.message).toBe("crash 10");
    r.stop();
  });

  it("ignores files it did not write when rotating", () => {
    const dir = tempDir();
    mkdirSync(join(dir, CRASH_DIR_NAME), { recursive: true });
    writeFileSync(join(dir, CRASH_DIR_NAME, "notes-from-the-operator.txt"), "do not delete me");
    let t = 1_700_000_000_000;
    const { r } = reporter(dir, { now: () => (t += 1000) });
    r.install();
    for (let i = 0; i < 25; i++) process.emit("uncaughtException", new Error(`crash ${i}`));
    expect(readdirSync(join(dir, CRASH_DIR_NAME))).toContain("notes-from-the-operator.txt");
    r.stop();
  });
});

describe("a stall is reported without being able to flood", () => {
  it("writes one report when the loop was blocked", () => {
    const dir = tempDir();
    let t = 1_700_000_000_000;
    const { r } = reporter(dir, { now: () => t });
    r.install();

    // Being the stall: the watchdog cannot run while the loop is blocked, so
    // the next tick it gets is a late one. Driving the clock forward and
    // letting the timer fire is exactly that shape.
    t += 12_000;
    // @ts-expect-error reaching the private timer is the only way to be the tick
    r.timer._onTimeout();

    const files = reportsIn(dir);
    expect(files).toHaveLength(1);
    const rep = readReport(dir, files[0]!) as any;
    expect(rep.kind).toBe("stall");
    expect(rep.stalledMs).toBeGreaterThan(10_000);
    // Every stall field by name, because `redact()` runs over the whole
    // serialized report KEYS included: a key of 24+ characters is a token run
    // and turns into "[redacted]", so the field silently disappears. That is
    // how `lateTicksSinceLastReport` was lost before this line existed.
    for (const key of ["stalledMs", "cpuMsDuringStall", "lateTicksSinceReport", "lateInLast60s"]) {
      expect(rep, `stall field ${key}`).toHaveProperty(key);
    }
    expect(Object.keys(rep.lateInLast60s).sort()).toEqual(["cpuMs", "lateMs", "ticks"]);
    r.stop();
  });

  it("a thrashing server writes one report a minute, not one a tick", () => {
    const dir = tempDir();
    let t = 1_700_000_000_000;
    const { r } = reporter(dir, { now: () => t });
    r.install();
    // Six consecutive stalls, eight seconds apart — 48 seconds, so all of them
    // land inside one quiet period of the first. Without the quiet period that
    // is six files; with it, one.
    for (let i = 0; i < 6; i++) {
      t += 8000;
      // @ts-expect-error same reason as above
      r.timer._onTimeout();
    }
    expect(reportsIn(dir).length).toBe(1);

    // …and once the quiet period has passed, the next one IS reported.
    t += 70_000;
    // @ts-expect-error same reason as above
    r.timer._onTimeout();
    t += 8000;
    // @ts-expect-error same reason as above
    r.timer._onTimeout();
    expect(reportsIn(dir).length).toBe(2);
    r.stop();
  });

  it("a run of 2-4 s gaps adds up to a report, though no single gap is a stall", () => {
    // The shape that went unreported on 2026-10-11: a CPU-starved server
    // answered a request 6.4 s late through several short gaps, and because
    // no single tick was 5 s late there was no report at all.
    const dir = tempDir();
    let t = 1_700_000_000_000;
    const { r } = reporter(dir, { now: () => t });
    r.install();
    const tick = (gapMs: number) => {
      t += gapMs;
      // @ts-expect-error same reason as above
      r.timer._onTimeout();
    };
    tick(3400); // 2.4 s late
    tick(1000);
    tick(3700); // 2.7 s late: 5.1 s summed, no gap over 5 s
    const files = reportsIn(dir);
    expect(files).toHaveLength(1);
    const rep = readReport(dir, files[0]!) as any;
    expect(rep.stalledMs).toBe(2700);
    expect(rep.lateInLast60s.ticks).toBe(2);
    expect(rep.lateInLast60s.lateMs).toBe(5100);
    expect(rep.lateTicksSinceReport).toBe(2);
    r.stop();
  });

  it("short gaps spread wider than a minute do not add up", () => {
    // Without the window, four 1.5 s blips across an hour would eventually
    // write a "stall" that never happened.
    const dir = tempDir();
    let t = 1_700_000_000_000;
    const { r } = reporter(dir, { now: () => t });
    r.install();
    for (let i = 0; i < 12; i++) {
      for (let k = 0; k < 70; k++) {
        t += 1000;
        // @ts-expect-error same reason as above
        r.timer._onTimeout();
      }
      t += 2500; // 1.5 s late, once every ~70 s
      // @ts-expect-error same reason as above
      r.timer._onTimeout();
    }
    expect(reportsIn(dir)).toHaveLength(0);
    r.stop();
  });

  it("counts the late ticks the quiet period kept out of a report", () => {
    const dir = tempDir();
    let t = 1_700_000_000_000;
    const { r } = reporter(dir, { now: () => t });
    r.install();
    const tick = (gapMs: number) => {
      t += gapMs;
      // @ts-expect-error same reason as above
      r.timer._onTimeout();
    };
    tick(7000); // a stall: report one
    // Inside the quiet period: three late ticks (1.5 s, 3 s, 6 s late) and
    // on-time ones between them. None may write; all must be counted. The
    // 0.9 s one is jitter, not lateness, and must not be.
    tick(2500);
    tick(1900);
    tick(4000);
    tick(1000);
    tick(7000);
    for (let i = 0; i < 40; i++) tick(1000);
    expect(reportsIn(dir)).toHaveLength(1);
    // Past the quiet period, a stall reports — and carries those three too.
    tick(8000);
    const files = reportsIn(dir);
    expect(files).toHaveLength(2);
    const second = readReport(dir, files[1]!) as any;
    expect(second.lateTicksSinceReport).toBe(4);
    const first = readReport(dir, files[0]!) as any;
    expect(first.lateTicksSinceReport).toBe(1);
    r.stop();
  });

  it("says how much CPU the process used over the stall", () => {
    // The number that tells a busy server from a starved one. Fed through
    // the injected reading with values only the subtraction can produce:
    // user + system at the stall, minus user + system at the tick before.
    const dir = tempDir();
    let t = 1_700_000_000_000;
    let cpu = { user: 5_000_000, system: 1_000_000 };
    const { r } = reporter(dir, { now: () => t, cpuUsage: () => cpu });
    r.install();
    t += 1000;
    cpu = { user: 5_100_000, system: 1_020_000 }; // a healthy second: 120 ms
    // @ts-expect-error same reason as above
    r.timer._onTimeout();
    t += 9000;
    cpu = { user: 12_334_000, system: 1_587_000 }; // +7234 ms user, +567 ms system
    // @ts-expect-error same reason as above
    r.timer._onTimeout();
    const rep = readReport(dir, reportsIn(dir)[0]!) as any;
    expect(rep.stalledMs).toBe(8000);
    expect(rep.cpuMsDuringStall).toBe(7801);
    expect(rep.lateInLast60s.cpuMs).toBe(7801);
    r.stop();
  });

  it("by default reads the process's real CPU: a busy stall and a starved one differ", () => {
    // The clock is faked to make both gaps the same 6 s, so the only thing
    // that can tell them apart is process.cpuUsage() — real CPU burnt here,
    // and none burnt there.
    const busy = (ms: number) => {
      const until = process.cpuUsage().user + ms * 1000;
      let x = 0;
      while (process.cpuUsage().user < until) for (let i = 0; i < 100_000; i++) x += Math.sqrt(x + 1);
      return x;
    };
    const run = (burnMs: number) => {
      const dir = tempDir();
      let t = 1_700_000_000_000;
      const { r } = reporter(dir, { now: () => t });
      r.install();
      busy(burnMs);
      t += 7000;
      // @ts-expect-error same reason as above
      r.timer._onTimeout();
      r.stop();
      return readReport(dir, reportsIn(dir)[0]!) as any;
    };
    const working = run(300);
    const waiting = run(0);
    expect(working.cpuMsDuringStall).toBeGreaterThanOrEqual(300);
    expect(waiting.cpuMsDuringStall).toBeLessThan(100);
  });

  it("a CPU reading that throws costs the number, not the report", () => {
    const dir = tempDir();
    let t = 1_700_000_000_000;
    const { r } = reporter(dir, {
      now: () => t,
      cpuUsage: () => {
        throw new Error("no cpu for you");
      },
    });
    r.install();
    t += 9000;
    // @ts-expect-error same reason as above
    r.timer._onTimeout();
    const rep = readReport(dir, reportsIn(dir)[0]!) as any;
    expect(rep.stalledMs).toBe(8000);
    expect(rep.cpuMsDuringStall).toBeNull();
    r.stop();
  });

  it("a healthy tick writes nothing", () => {
    const dir = tempDir();
    let t = 1_700_000_000_000;
    const { r } = reporter(dir, { now: () => t });
    r.install();
    for (let i = 0; i < 20; i++) {
      t += 1000;
      // @ts-expect-error same reason as above
      r.timer._onTimeout();
    }
    expect(reportsIn(dir)).toHaveLength(0);
    r.stop();
  });
});
