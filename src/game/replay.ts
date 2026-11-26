/**
 * Battle replays. The combat engine already produces a fully deterministic
 * `BattleResult` (seed + log), so "rewatch a battle" is almost free — we just
 * keep the last few results per account in a **capped ring buffer** (oldest
 * evicted). Manual battles + Arena matches record here; reward-only paths
 * (autofarm/quickplay) have no battle.
 *
 * ONE FILE PER ACCOUNT, in `<DATA_DIR>/replays/`, written once when a battle
 * ends and read when someone opens their replays. Not part of the snapshot.
 *
 * WHY. Replays used to be one store of the snapshot (`state-stores/replays.json`).
 * A store is written whole, so every battle anyone finished re-serialized every
 * replay of every account on the next 3-second flush: 17 MB of the 20 MB state
 * at 400 accounts, synchronously, ~1 s stalls while people played (measured in
 * a load test). A replay never changes after it is recorded, so a finished battle now
 * costs one write of ONE account's file (~40 KB at ten replays), and nothing
 * here grows with the number of accounts. Nothing is held in memory either.
 *
 * Kept: the last `maxPerAccount` per account, none older than `maxAgeMs`. An
 * expired replay is never served; `sweep()` deletes the files of accounts whose
 * newest replay has expired (each file's mtime is set to its newest replay's
 * time, so the sweep needs no read).
 *
 * The old `replays.json` is moved in by `migrateLegacy()` at boot.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import type { BattleResult } from "../types/io";

export type ReplayKind = "manual" | "arena";

/** A stored replay (full battle log for playback). */
export interface ReplayRecord {
  id: string;
  accountId: string;
  kind: ReplayKind;
  /** Who/what was fought (dungeon name or opponent name). */
  opponent: string;
  outcome: "win" | "lose" | "draw";
  turns: number;
  createdAt: number;
  battle: BattleResult;
}

/** Light list row (no heavy battle log). */
export interface ReplaySummary {
  id: string;
  kind: ReplayKind;
  opponent: string;
  outcome: "win" | "lose" | "draw";
  turns: number;
  createdAt: number;
}

export interface ReplayStoreOptions {
  /** Where the per-account files live (`<DATA_DIR>/replays`). Created on the first write. */
  dir: string;
  /** Max stored replays per account (oldest evicted). */
  maxPerAccount: number;
  /** A replay older than this is never served and its file is swept. */
  maxAgeMs: number;
  /** Server time. Never a client's. */
  now: () => number;
}

/**
 * An account id as a filename: `[a-z0-9-]` kept, every other character as
 * `_` + its bytes in hex (`guest:1f..` -> `guest_3a1f..`). Reversible and
 * readable, and lowercase only - NTFS does not tell `A` from `a`, so an
 * uppercase letter kept as itself could share a file with its lowercase twin.
 * A very long id is hashed instead; the file names its account inside.
 */
export function replayFileName(accountId: string): string {
  const safe = accountId.replace(/[^a-z0-9-]/g, (ch) =>
    [...Buffer.from(ch, "utf8")].map((b) => `_${b.toString(16).padStart(2, "0")}`).join(""),
  );
  const stem = safe.length <= 120 ? safe : `h_${createHash("sha256").update(accountId).digest("hex")}`;
  return `${stem}.json`;
}

/** UTC `YYYYMMDD-HHMMSS`, for naming the migrated-away original. */
function stamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

export class ReplayStore {
  constructor(private readonly opts: ReplayStoreOptions) {}

  private pathFor(accountId: string): string {
    return join(this.opts.dir, replayFileName(accountId));
  }

  /** An account's replays as on disk, newest first, the expired left out. */
  private read(accountId: string): ReplayRecord[] {
    let raw: string;
    try {
      raw = readFileSync(this.pathFor(accountId), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
    let list: unknown;
    try {
      list = JSON.parse(raw);
    } catch (err) {
      // One account's replays are not worth a refused request, let alone a
      // refused boot: say so, and the next record() writes over it.
      console.error(`[replays] ${this.pathFor(accountId)} is not valid JSON: ${(err as Error).message}`);
      return [];
    }
    if (!Array.isArray(list)) return [];
    const oldest = this.opts.now() - this.opts.maxAgeMs;
    return (list as ReplayRecord[]).filter((r) => r.createdAt >= oldest);
  }

  /**
   * Write one account's file: temp file, then rename over it, so a kill
   * mid-write leaves the previous file, never a short one. Its mtime becomes
   * its newest replay's time, which is what `sweep()` reads.
   */
  private write(accountId: string, list: ReplayRecord[]): void {
    const path = this.pathFor(accountId);
    if (list.length === 0) {
      rmSync(path, { force: true });
      return;
    }
    mkdirSync(this.opts.dir, { recursive: true });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(list));
    const newest = new Date(Math.max(...list.map((r) => r.createdAt)));
    utimesSync(tmp, newest, newest);
    renameSync(tmp, path);
  }

  /**
   * Record a finished battle (newest first); evicts the oldest past the cap.
   * Never throws: a replay that could not be written must not cost the battle
   * its result, which is already settled by the time this runs.
   */
  record(rec: ReplayRecord): void {
    try {
      const list = this.read(rec.accountId).filter((r) => r.id !== rec.id);
      list.unshift(rec);
      if (list.length > this.opts.maxPerAccount) list.length = this.opts.maxPerAccount; // drop the oldest
      this.write(rec.accountId, list);
    } catch (err) {
      console.error(`[replays] could not record ${rec.id} for ${rec.accountId}: ${(err as Error).message}`);
    }
  }

  /** Light summaries for an account (newest first, no logs). */
  list(accountId: string): ReplaySummary[] {
    return this.read(accountId).map((r) => ({
      id: r.id,
      kind: r.kind,
      opponent: r.opponent,
      outcome: r.outcome,
      turns: r.turns,
      createdAt: r.createdAt,
    }));
  }

  /** One full replay (with the battle log) for an account. */
  get(accountId: string, id: string): ReplayRecord | undefined {
    return this.read(accountId).find((r) => r.id === id);
  }

  /** Drop every replay of one account; returns how many. Account deletion. */
  clear(accountId: string): number {
    const n = this.read(accountId).length;
    rmSync(this.pathFor(accountId), { force: true });
    return n;
  }

  /** Drop every replay of every account. The world reset only. */
  clearAll(): void {
    rmSync(this.opts.dir, { recursive: true, force: true });
  }

  /**
   * Delete the file of every account whose newest replay is past `maxAgeMs`,
   * and any `.tmp` a kill left behind. Returns how many files went.
   */
  sweep(): number {
    if (!existsSync(this.opts.dir)) return 0;
    const oldest = this.opts.now() - this.opts.maxAgeMs;
    let removed = 0;
    for (const name of readdirSync(this.opts.dir)) {
      const path = join(this.opts.dir, name);
      try {
        if (name.endsWith(".tmp") || (name.endsWith(".json") && statSync(path).mtimeMs < oldest)) {
          unlinkSync(path);
          removed++;
        }
      } catch (err) {
        console.error(`[replays] sweep could not remove ${path}: ${(err as Error).message}`);
      }
    }
    return removed;
  }

  /** `sweep()` now and every `everyMs`; the timer never keeps the process alive. */
  startSweeping(everyMs: number): void {
    const run = () => {
      const n = this.sweep();
      if (n > 0) console.log(`[replays] swept ${n} expired file(s)`);
    };
    run();
    setInterval(run, everyMs).unref?.();
  }

  /**
   * Move the old snapshot store (`state-stores/replays.json`, the
   * `[accountId, ReplayRecord[]][]` its `serialize()` wrote) into per-account
   * files, then rename it to `replays.json.migrated-<stamp>` - never deleted,
   * the same as the snapshot's own migration keeps `state.json`.
   *
   * An account that already has a file (a backup restored over a newer data
   * dir puts an older `replays.json` back) is MERGED by replay id, newest
   * first, capped - the newer replays are not overwritten by older ones.
   *
   * A file that is not valid JSON is left where it is and the boot goes on:
   * replays are a convenience, not a reason to refuse every account. Returns
   * how many replays are kept after the move, or null when there was nothing
   * to migrate.
   */
  migrateLegacy(file: string): number | null {
    if (!existsSync(file)) return null;
    let entries: unknown;
    try {
      entries = JSON.parse(readFileSync(file, "utf8"));
    } catch (err) {
      console.error(`[replays] ${file} is not valid JSON and was left as it is: ${(err as Error).message}`);
      return null;
    }
    const oldest = this.opts.now() - this.opts.maxAgeMs;
    let kept = 0;
    let accounts = 0;
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!Array.isArray(entry) || typeof entry[0] !== "string" || !Array.isArray(entry[1])) continue;
      const [accountId, legacy] = entry as [string, ReplayRecord[]];
      const byId = new Map<string, ReplayRecord>();
      for (const r of [...this.read(accountId), ...legacy]) if (!byId.has(r.id)) byId.set(r.id, r);
      const list = [...byId.values()]
        .filter((r) => r.createdAt >= oldest)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, this.opts.maxPerAccount);
      this.write(accountId, list);
      kept += list.length;
      accounts++;
    }
    const original = `${file}.migrated-${stamp(this.opts.now())}`;
    renameSync(file, original);
    console.log(
      `[replays] moved ${accounts} account(s) out of ${file} into ${this.opts.dir} (${kept} replay(s) kept); ` +
        `the original is kept as ${basename(original)}`,
    );
    return kept;
  }
}
