/**
 * Rotating snapshot backups.
 *
 * The ordering assertions are the ones that matter. A backup system that
 * writes is easy; one that never destroys a good copy on its way to failing is
 * the whole point, so every failure case below asserts what did NOT happen —
 * no file written, nothing deleted — alongside the error.
 *
 * Rotation is driven through an injected clock rather than real time. Nobody
 * waits two weeks for a test, and a rotation test that only ever sees "now"
 * proves nothing about the generational part.
 */
import { describe, it, expect, vi } from "vitest";

/**
 * A real truncated write, not a spy. vi.spyOn(require("node:fs"), ...) does
 * NOT reach the binding backup.ts already imported — an ESM import is resolved
 * once — so the first version of this file passed the mock and tested nothing.
 * vi.mock intercepts the module itself, which does.
 */
const fsControl = vi.hoisted(() => ({ truncateNextWrite: false }));
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs")>();
  return {
    ...real,
    default: real,
    writeFileSync: (path: any, data: any, opts?: any) => {
      if (fsControl.truncateNextWrite && typeof path === "string" && path.endsWith(".tmp")) {
        return real.writeFileSync(path, (data as Buffer).subarray(0, 8), opts);
      }
      return real.writeFileSync(path, data, opts);
    },
  };
});
import { gunzipSync } from "node:zlib";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SnapshotBackups, survivors, restoreHint, type BackupFile } from "../../src/server/backup";
import { Persistence, SnapshotCorruptError } from "../../src/server/persistence";

const SNAPSHOT = JSON.stringify({ accounts: [{ id: "a" }], guilds: [] });

function withDirs<T>(fn: (ctx: { src: string; dir: string; root: string }) => T): T {
  const root = mkdtempSync(join(tmpdir(), "backups-"));
  try {
    const src = join(root, "state.json");
    const dir = join(root, "state-backups");
    return fn({ src, dir, root });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** A clock the test drives by hand. */
function clock(startIso: string) {
  let t = Date.parse(startIso);
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
    set: (iso: string) => {
      t = Date.parse(iso);
    },
  };
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function names(dir: string): string[] {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
}

describe("taking a backup", () => {
  it("writes a copy that gunzips back to the source, byte for byte", () => {
    withDirs(({ src, dir }) => {
      writeFileSync(src, SNAPSHOT);
      const b = new SnapshotBackups({ sourceFile: src, dir });
      const out = b.backupNow("boot");
      expect(out.ok).toBe(true);
      const files = b.list();
      expect(files).toHaveLength(1);
      const back = gunzipSync(readFileSync(join(dir, files[0]!.name))).toString("utf8");
      expect(back).toBe(SNAPSHOT);
    });
  });

  it("names copies so they sort chronologically and carry their own hash", () => {
    withDirs(({ src, dir }) => {
      writeFileSync(src, SNAPSHOT);
      const c = clock("2026-09-04T16:47:32Z");
      new SnapshotBackups({ sourceFile: src, dir, now: c.now }).backupNow("boot");
      expect(names(dir)[0]).toMatch(/^state-20260904-164732-[0-9a-f]{12}\.json\.gz$/);
    });
  });

  it("skips an unchanged snapshot — an identical copy would evict an older, more useful one", () => {
    withDirs(({ src, dir }) => {
      writeFileSync(src, SNAPSHOT);
      const c = clock("2026-09-04T10:00:00Z");
      const b = new SnapshotBackups({ sourceFile: src, dir, now: c.now });
      expect(b.backupNow("boot").ok).toBe(true);
      c.advance(HOUR);
      // A crash-looping server would otherwise burn a day of history on
      // identical restarts.
      expect(b.backupNow("boot")).toEqual({ ok: true, skipped: "unchanged" });
      expect(b.list()).toHaveLength(1);
      c.advance(HOUR);
      writeFileSync(src, JSON.stringify({ accounts: [{ id: "b" }] }));
      expect(b.backupNow("interval").ok).toBe(true);
      expect(b.list()).toHaveLength(2);
    });
  });
});

describe("a backup is never taken of something that cannot be loaded", () => {
  it("refuses a corrupt source, writes nothing, deletes nothing", () => {
    withDirs(({ src, dir }) => {
      writeFileSync(src, SNAPSHOT);
      const b = new SnapshotBackups({ sourceFile: src, dir });
      b.backupNow("boot");
      const before = names(dir);
      expect(before).toHaveLength(1);

      writeFileSync(src, '{"accounts":[{"id"'); // truncated
      const out = b.backupNow("interval");
      expect(out.ok).toBe(false);
      expect((out as { error: string }).error).toContain("not valid JSON");
      // The good copy is still there. This is the whole reason deletion
      // happens last: a failed backup must not cost you the previous one.
      expect(names(dir)).toEqual(before);
    });
  });

  it("refuses a source that is valid JSON but not an object", () => {
    withDirs(({ src, dir }) => {
      writeFileSync(src, "[1,2,3]");
      const out = new SnapshotBackups({ sourceFile: src, dir }).backupNow("boot");
      expect(out.ok).toBe(false);
      expect((out as { error: string }).error).toContain("an array");
      expect(names(dir)).toHaveLength(0);
    });
  });

  it("refuses a missing source", () => {
    withDirs(({ src, dir }) => {
      const out = new SnapshotBackups({ sourceFile: src, dir }).backupNow("boot");
      expect(out.ok).toBe(false);
      expect((out as { error: string }).error).toContain("cannot read");
    });
  });
});

describe("a failed write is reported, not thrown", () => {
  it("an unwritable target does not throw and does not delete", () => {
    withDirs(({ src, root }) => {
      writeFileSync(src, SNAPSHOT);
      // A real, portable failure rather than a mock: the backup dir's parent is
      // a FILE, so mkdir cannot create it (ENOTDIR/EEXIST). The code path is
      // the same one a full disk or a permissions problem takes.
      const blocker = join(root, "blocked");
      writeFileSync(blocker, "not a directory");
      const dir = join(blocker, "state-backups");

      const b = new SnapshotBackups({ sourceFile: src, dir });
      const out = b.backupNow("boot");
      expect(out.ok, "a failed backup must never throw — it must not stop the server").toBe(false);
      expect(b.list(), "nothing was written").toEqual([]);
      expect(b.status().lastError, "and it is visible afterwards").toBeTruthy();
    });
  });

  it("a copy that cannot be read back is deleted again, and nothing else is touched", () => {
    withDirs(({ src, dir }) => {
      writeFileSync(src, SNAPSHOT);
      const c = clock("2026-09-04T10:00:00Z");
      // Retention of 1+1 and a DAY between the two copies, so rotation would
      // genuinely delete the good one if it ran. That is what makes this test
      // able to catch the ordering: with the default retention nothing is ever
      // evicted here and swapping steps 3 and 4 would pass unnoticed.
      const b = new SnapshotBackups({ sourceFile: src, dir, hourly: 1, daily: 1, now: c.now });
      b.backupNow("boot");
      const before = names(dir);
      expect(before).toHaveLength(1);

      // Truncate the NEXT write only. Without the read-back step this file
      // would sit in rotation until the day someone needs it.
      c.advance(DAY);
      writeFileSync(src, JSON.stringify({ accounts: [{ id: "changed" }] }));
      fsControl.truncateNextWrite = true;
      const out = b.backupNow("interval");
      fsControl.truncateNextWrite = false;

      expect(out.ok).toBe(false);
      expect((out as { error: string }).error).toContain("could not read it back");
      // Both halves matter: the bad copy is gone AND the good one survived.
      // Rotating before the read-back would have evicted the good one to make
      // room for a copy that then turned out to be unreadable — leaving none.
      expect(names(dir), "the bad copy is removed and the good one kept").toEqual(before);
    });
  });
});

describe("rotation keeps the right generations", () => {
  /** Build a file list by hand — the same shape list() produces. */
  function file(iso: string, n: number): BackupFile {
    const at = Date.parse(iso);
    const d = new Date(at);
    const p = (x: number) => String(x).padStart(2, "0");
    const name =
      `state-${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
      `-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}` +
      `-${String(n).padStart(12, "0")}.json.gz`;
    return { name, at, sha: String(n).padStart(12, "0"), bytes: 1 };
  }

  it("keeps the newest N regardless of day", () => {
    const files = Array.from({ length: 30 }, (_, i) =>
      file(new Date(Date.parse("2026-09-04T00:00:00Z") + i * HOUR).toISOString(), i),
    );
    const keep = survivors(files, 24, 14);
    // 24 newest, plus the first of the only day present (already the oldest
    // of that day, which is outside the newest 24) => 25.
    const newest24 = [...files].sort((a, b) => b.at - a.at).slice(0, 24);
    for (const f of newest24) expect(keep.has(f.name), `${f.name} is in the newest 24`).toBe(true);
    expect(keep.has(files[0]!.name), "the first copy of the day is promoted").toBe(true);
  });

  it("keeps the FIRST copy of each of the newest 14 days and drops older days", () => {
    // 20 days, 3 copies each, all outside the hourly window.
    const files: BackupFile[] = [];
    let n = 0;
    for (let day = 0; day < 20; day++) {
      for (const hour of [2, 9, 20]) {
        files.push(file(new Date(Date.parse("2026-08-01T00:00:00Z") + day * DAY + hour * HOUR).toISOString(), n++));
      }
    }
    const keep = survivors(files, 24, 14);

    const dayOf = (f: BackupFile) => new Date(f.at).toISOString().slice(0, 10);
    const kept = files.filter((f) => keep.has(f.name));
    const keptDays = new Set(kept.map(dayOf));
    const allDays = [...new Set(files.map(dayOf))].sort();

    // The oldest 6 days are gone entirely (20 days, 14 kept — minus whatever
    // the hourly window happens to also hold at the newest end).
    for (const d of allDays.slice(0, 6)) {
      const survivingThatDay = kept.filter((f) => dayOf(f) === d);
      expect(survivingThatDay, `day ${d} should be rotated out`).toHaveLength(0);
    }
    expect(keptDays.size).toBeGreaterThanOrEqual(14);

    // For a day kept ONLY by the daily rule (old enough to be outside the
    // newest 24), exactly its earliest copy survives.
    const oldKeptDay = allDays[6]!;
    const thatDay = files.filter((f) => dayOf(f) === oldKeptDay).sort((a, b) => a.at - b.at);
    expect(keep.has(thatDay[0]!.name), "the first copy of the day is the one kept").toBe(true);
    expect(keep.has(thatDay[1]!.name), "later copies of an old day are dropped").toBe(false);
  });

  it("rotates for real on disk, driven by a simulated clock", () => {
    withDirs(({ src, dir }) => {
      const c = clock("2026-08-01T00:00:00Z");
      const b = new SnapshotBackups({ sourceFile: src, dir, hourly: 3, daily: 2, now: c.now });
      // 10 backups, one per day, each with different content so none is skipped.
      for (let i = 0; i < 10; i++) {
        writeFileSync(src, JSON.stringify({ accounts: [{ id: `a${i}` }] }));
        expect(b.backupNow("interval").ok, `backup ${i}`).toBe(true);
        c.advance(DAY);
      }
      // hourly 3 (the newest 3 days) + daily 2 (first-of-day for the newest 2
      // days, which the hourly window already covers) => 3.
      const left = b.list();
      expect(left).toHaveLength(3);
      expect(left[0]!.at).toBe(Date.parse("2026-08-10T00:00:00Z"));
      expect(left[2]!.at).toBe(Date.parse("2026-08-08T00:00:00Z"));
    });
  });
});

describe("status", () => {
  it("reports the last error so a silently broken backup is visible", () => {
    withDirs(({ src, dir }) => {
      const b = new SnapshotBackups({ sourceFile: src, dir });
      expect(b.status().lastError).toBeNull();
      b.backupNow("boot"); // missing source
      const s = b.status();
      expect(s.lastError).toContain("cannot read");
      expect(s.lastErrorAt).toBeTruthy();
      expect(s.count).toBe(0);
      expect(s.dir).toBe(dir);
    });
  });

  it("counts and sizes what is on disk", () => {
    withDirs(({ src, dir }) => {
      const c = clock("2026-09-01T00:00:00Z");
      const b = new SnapshotBackups({ sourceFile: src, dir, now: c.now });
      for (let i = 0; i < 3; i++) {
        writeFileSync(src, JSON.stringify({ n: i }));
        b.backupNow("interval");
        c.advance(HOUR);
      }
      const s = b.status();
      expect(s.count).toBe(3);
      expect(s.totalBytes).toBeGreaterThan(0);
      expect(s.newest).not.toBe(s.oldest);
      expect(s.lastSuccessAt).toBeTruthy();
    });
  });

  it("an empty or missing directory is not an error", () => {
    withDirs(({ src, dir }) => {
      const b = new SnapshotBackups({ sourceFile: src, dir });
      expect(b.list()).toEqual([]);
      expect(b.status().count).toBe(0);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "not-a-backup.txt"), "x");
      expect(b.list(), "unrecognised filenames are ignored").toEqual([]);
    });
  });
});

describe("the refusal points at the backups", () => {
  it("SnapshotCorruptError carries the backup directory and how to use it", () => {
    withDirs(({ src, dir }) => {
      writeFileSync(src, "{broken");
      const p = new Persistence({}, { file: src, restoreHint: restoreHint(dir) });
      try {
        p.load();
        throw new Error("expected a refusal");
      } catch (err) {
        expect(err).toBeInstanceOf(SnapshotCorruptError);
        const msg = (err as Error).message;
        // Restore happens when the server is broken — the worst moment to be
        // looking things up. The message that fires then has to carry it.
        expect(msg, "the backup directory").toContain(dir);
        expect(msg, "the command").toContain("gunzip -c");
        expect(msg, "where to read more").toContain("docs/RESTORE.md");
      }
    });
  });
});
