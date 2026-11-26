/**
 * Replay + notification stores: per-account capped ring buffers (newest first,
 * oldest evicted). Notifications round-trip through serialize/hydrate (the
 * snapshot); replays live in one file per account outside it (replay.ts), so
 * the replay checks read through a FRESH store on the same directory - a value
 * only the disk could have handed it.
 */

import { describe, it, expect } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReplayStore, replayFileName, type ReplayRecord } from "../../src/game/replay";
import { NotificationStore } from "../../src/game/notify";
import type { BattleResult } from "../../src/types/io";

const battle: BattleResult = {
  seed: "s",
  outcome: "win",
  turns: 5,
  log: [],
  survivors: { allies: [], enemies: [] },
  finalState: [],
};
const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const rec = (id: string, over: Partial<ReplayRecord> = {}): ReplayRecord => ({
  id,
  accountId: "a",
  kind: "manual",
  opponent: "Forest",
  outcome: "win",
  turns: 5,
  createdAt: NOW,
  battle,
  ...over,
});

/** A replay directory of its own, a server clock the test moves, and a way to open it afresh. */
function stores(max = 3) {
  const root = mkdtempSync(join(tmpdir(), "hc-replay-test-"));
  const dir = join(root, "replays");
  let now = NOW;
  const make = () => new ReplayStore({ dir, maxPerAccount: max, maxAgeMs: 30 * DAY, now: () => now });
  return { root, dir, make, setNow: (t: number) => (now = t) };
}

describe("ReplayStore", () => {
  it("keeps newest-first and caps the buffer, on disk", () => {
    const { make } = stores();
    const store = make();
    for (const [i, id] of ["r1", "r2", "r3", "r4"].entries()) store.record(rec(id, { createdAt: NOW + i }));
    const fresh = make(); // never saw a record() - it can only read the files
    expect(fresh.list("a").map((r) => r.id)).toEqual(["r4", "r3", "r2"]); // r1 evicted, newest first
    expect(fresh.get("a", "r4")?.battle.turns).toBe(5);
    expect(fresh.get("a", "r1")).toBeUndefined();
    expect(fresh.list("other")).toEqual([]);
  });

  it("one file per account; recording one account never rewrites another's file", () => {
    const { dir, make } = stores();
    const store = make();
    store.record(rec("r1", { accountId: "guest:1" }));
    const other = join(dir, replayFileName("guest:1"));
    const before = readFileSync(other, "utf8");
    writeFileSync(other, before.replace("Forest", "untouched")); // a rewrite would put "Forest" back
    store.record(rec("r2", { accountId: "player:2", createdAt: NOW + 5000 }));
    expect(readdirSync(dir).sort()).toEqual([replayFileName("guest:1"), replayFileName("player:2")].sort());
    expect(readFileSync(other, "utf8")).toContain("untouched");
  });

  it("an id is a safe, lowercase, collision-free filename", () => {
    expect(replayFileName("guest:1f2e")).toBe("guest_3a1f2e.json");
    // NTFS ignores case: "Guest_3a.." would be the same file as "guest_3a.."
    expect(replayFileName("Guest:1f2e")).toBe("_47uest_3a1f2e.json");
    expect(replayFileName("../x")).toBe("_2e_2e_2fx.json");
    expect(replayFileName("a".repeat(500))).toMatch(/^h_[0-9a-f]{64}\.json$/);
  });

  it("an expired replay is never served, and the sweep deletes only expired files", () => {
    const { dir, make, setNow } = stores();
    const store = make();
    store.record(rec("old", { accountId: "a", createdAt: NOW }));
    store.record(rec("new", { accountId: "b", createdAt: NOW + 20 * DAY }));
    setNow(NOW + 31 * DAY);
    expect(store.list("a")).toEqual([]);
    expect(store.list("b").map((r) => r.id)).toEqual(["new"]);
    writeFileSync(join(dir, "c.json.tmp"), "half");
    expect(store.sweep()).toBe(2); // a's file + the stray .tmp
    expect(readdirSync(dir)).toEqual([replayFileName("b")]);
  });

  it("the sweep goes by the server clock record() stamped on the file, not the OS clock", () => {
    const { dir, make, setNow } = stores();
    const store = make();
    store.record(rec("r1", { createdAt: NOW }));
    // NOW is years past today's OS clock: an mtime from the OS would sweep
    // nothing ever, or everything at once.
    expect(statSync(join(dir, replayFileName("a"))).mtimeMs).toBe(NOW);
    setNow(NOW + 29 * DAY);
    expect(store.sweep()).toBe(0);
    setNow(NOW + 31 * DAY);
    expect(store.sweep()).toBe(1);
  });

  it("clear() drops one account; a damaged file costs that account its replays, nothing else", () => {
    const { dir, make } = stores();
    const store = make();
    store.record(rec("r1", { accountId: "a" }));
    store.record(rec("r2", { accountId: "b" }));
    expect(store.clear("a")).toBe(1);
    expect(store.list("a")).toEqual([]);
    expect(store.list("b")).toHaveLength(1);
    writeFileSync(join(dir, replayFileName("b")), "{not json");
    expect(store.list("b")).toEqual([]);
    store.record(rec("r3", { accountId: "b" }));
    expect(make().list("b").map((r) => r.id)).toEqual(["r3"]);
  });

  describe("migrateLegacy (the old state-stores/replays.json)", () => {
    function legacyFile(root: string, entries: [string, ReplayRecord[]][]): string {
      const storeDir = join(root, "state-stores");
      mkdirSync(storeDir, { recursive: true });
      const file = join(storeDir, "replays.json");
      writeFileSync(file, JSON.stringify(entries)); // what the old serialize() wrote
      return file;
    }

    it("moves every account into its own file and renames the original, never deletes it", () => {
      const { root, make } = stores();
      const file = legacyFile(root, [
        ["guest:1", [rec("g2", { accountId: "guest:1", createdAt: NOW - 1 }), rec("g1", { accountId: "guest:1", createdAt: NOW - 2 })]],
        ["player:2", [rec("w1", { accountId: "player:2", opponent: "Mohan" })]],
      ]);
      expect(make().migrateLegacy(file)).toBe(3);
      expect(existsSync(file)).toBe(false);
      const kept = readdirSync(join(root, "state-stores")).filter((n) => n.startsWith("replays.json.migrated-"));
      expect(kept).toHaveLength(1);
      expect(JSON.parse(readFileSync(join(root, "state-stores", kept[0]!), "utf8"))).toHaveLength(2);
      const fresh = make();
      expect(fresh.list("guest:1").map((r) => r.id)).toEqual(["g2", "g1"]);
      expect(fresh.get("player:2", "w1")?.opponent).toBe("Mohan");
      expect(make().migrateLegacy(file)).toBeNull(); // nothing left to move
    });

    it("merges into an account that already has newer replays (a restored backup) instead of overwriting", () => {
      const { root, make } = stores();
      const store = make();
      store.record(rec("newer", { createdAt: NOW }));
      const file = legacyFile(root, [["a", [rec("newer", { createdAt: NOW, opponent: "stale copy" }), rec("older", { createdAt: NOW - DAY })]]]);
      store.migrateLegacy(file);
      const fresh = make();
      expect(fresh.list("a").map((r) => r.id)).toEqual(["newer", "older"]);
      expect(fresh.get("a", "newer")?.opponent).toBe("Forest"); // the newer file's copy won
    });

    it("drops what is past the cap or the age on the way in", () => {
      const { root, make } = stores(2);
      const file = legacyFile(root, [
        ["a", [rec("r3", { createdAt: NOW }), rec("r2", { createdAt: NOW - 1 }), rec("r1", { createdAt: NOW - 2 })]],
        ["b", [rec("ancient", { accountId: "b", createdAt: NOW - 40 * DAY })]],
      ]);
      expect(make().migrateLegacy(file)).toBe(2);
      expect(make().list("a").map((r) => r.id)).toEqual(["r3", "r2"]);
      expect(make().list("b")).toEqual([]);
    });

    it("a damaged legacy file is left in place and the boot goes on", () => {
      const { root, make } = stores();
      const file = join(root, "replays.json");
      writeFileSync(file, "{truncated");
      expect(make().migrateLegacy(file)).toBeNull();
      expect(readFileSync(file, "utf8")).toBe("{truncated");
    });
  });
});

describe("NotificationStore", () => {
  it("pushes, counts unread, marks read, caps", () => {
    const store = new NotificationStore(2);
    store.push("a", "info", "one", 1);
    store.push("a", "war-result", "two", 2);
    store.push("a", "arena-attacked", "three", 3);
    expect(store.list("a").map((n) => n.text)).toEqual(["three", "two"]); // "one" evicted
    expect(store.unreadCount("a")).toBe(2);
    store.markRead("a");
    expect(store.unreadCount("a")).toBe(0);
  });

  it("round-trips through serialize/hydrate (keeps the id counter)", () => {
    const store = new NotificationStore(5);
    store.push("a", "info", "hi", 1);
    const restored = new NotificationStore(5);
    restored.hydrate(JSON.parse(JSON.stringify(store.serialize())));
    expect(restored.list("a")[0]?.text).toBe("hi");
    restored.push("a", "info", "next", 2);
    // ids stay unique across the hydrate boundary (seq preserved).
    const ids = restored.list("a").map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("NotificationStore keys", () => {
  it("a push with a key replaces that account's earlier one of the key, read or not; no key always adds", () => {
    const s = new NotificationStore(20);
    s.push("a", "info", "plain 1", 1);
    s.push("a", "info", "rank 1", 2, "guild-rank:g1");
    s.markRead("a");
    s.push("a", "info", "rank 2", 3, "guild-rank:g1");
    s.push("a", "info", "other guild", 4, "guild-rank:g2");
    s.push("a", "info", "plain 2", 5);
    s.push("b", "info", "rank b", 6, "guild-rank:g1");
    expect(s.list("a").map((n) => n.text)).toEqual(["plain 2", "other guild", "rank 2", "plain 1"]);
    expect(s.list("b").map((n) => n.text)).toEqual(["rank b"]);
    // the key survives a restart, so the next change still replaces
    const t = new NotificationStore(20);
    t.hydrate(s.serialize());
    t.push("a", "info", "rank 3", 7, "guild-rank:g1");
    expect(t.list("a").filter((n) => n.key === "guild-rank:g1").map((n) => n.text)).toEqual(["rank 3"]);
  });
});
