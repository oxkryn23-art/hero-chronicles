/**
 * State is one file per store now. Three things about that can lose data, and
 * this file is about all three.
 *
 * MIGRATION. The old layout was one `state.json`. Boot turns it into per-store
 * files — and the same path is how a RESTORE works, because a backup is a copy
 * of that combined document. So the migration is not a one-off upgrade step
 * that stops mattering after the deploy; it is the restore path, forever.
 *
 * A MISSING file is not damage. A store added in a newer version has no file
 * the first time it boots, and that has to start empty rather than stop the
 * server. It is logged, because "empty" and "lost" look identical afterwards.
 *
 * A DAMAGED file is damage, and it stops the boot naming the file. The
 * alternative is a store silently coming up empty and the next flush writing
 * that emptiness over the only copy — which is exactly how a ban list, or an
 * account, disappears for good.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Persistence, SnapshotCorruptError, storeDirFor } from "../../src/server/persistence";
import type { Persistable } from "../../src/game/repository";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "hc-split-"));
  dirs.push(d);
  return d;
}

/** A store whose whole state is one value, so a round trip is one comparison. */
function box(initial: unknown = null) {
  let value: unknown = initial;
  const store: Persistable = {
    serialize: () => value,
    hydrate: (d) => {
      value = d;
    },
  };
  return { store, get: () => value };
}

function setup(dir: string, names: string[]) {
  const boxes = Object.fromEntries(names.map((n) => [n, box()]));
  const stores = Object.fromEntries(names.map((n) => [n, boxes[n]!.store]));
  return { boxes, stores, file: join(dir, "state.json"), storeDir: storeDirFor(join(dir, "state.json")) };
}

describe("migrating a legacy state.json", () => {
  it("splits it into one file per store, hydrates, and keeps the original", () => {
    const dir = tempDir();
    const s = setup(dir, ["accounts", "bans"]);
    const legacy = JSON.stringify({ accounts: [{ id: "a1" }], bans: { accounts: ["W1"] } });
    writeFileSync(s.file, legacy);

    expect(new Persistence(s.stores, { file: s.file }).load()).toBe(true);

    expect(s.boxes.accounts!.get()).toEqual([{ id: "a1" }]);
    expect(s.boxes.bans!.get()).toEqual({ accounts: ["W1"] });
    expect(readFileSync(join(s.storeDir, "accounts.json"), "utf8")).toBe('[{"id":"a1"}]');
    expect(readFileSync(join(s.storeDir, "bans.json"), "utf8")).toBe('{"accounts":["W1"]}');

    // Renamed, never deleted: until somebody has looked, it is the only copy.
    expect(existsSync(s.file)).toBe(false);
    const kept = readdirSync(dir).filter((n) => n.startsWith("state.json.migrated-"));
    expect(kept).toHaveLength(1);
    expect(readFileSync(join(dir, kept[0]!), "utf8")).toBe(legacy);
  });

  it("keeps a key that belongs to no configured store", () => {
    // Forward/backward compatibility: a store this build does not know about
    // must not be dropped on the floor by the upgrade that splits the file.
    const dir = tempDir();
    const s = setup(dir, ["accounts"]);
    writeFileSync(s.file, JSON.stringify({ accounts: [], somethingNewer: { keep: true } }));

    new Persistence(s.stores, { file: s.file }).load();
    expect(JSON.parse(readFileSync(join(s.storeDir, "somethingNewer.json"), "utf8"))).toEqual({
      keep: true,
    });
  });

  it("does not run again once the per-store files are there", () => {
    const dir = tempDir();
    const s = setup(dir, ["accounts"]);
    writeFileSync(s.file, JSON.stringify({ accounts: [{ id: "from-legacy" }] }));
    new Persistence(s.stores, { file: s.file }).load();

    // Second boot: no legacy file left, the per-store file is the source.
    const s2 = setup(dir, ["accounts"]);
    expect(new Persistence(s2.stores, { file: s2.file }).load()).toBe(true);
    expect(s2.boxes.accounts!.get()).toEqual([{ id: "from-legacy" }]);
  });

  it("refuses when a legacy file AND per-store files both exist", () => {
    // Either a migration was interrupted or somebody dropped a snapshot back
    // by hand. Both are recoverable and they want opposite things, so guessing
    // is the one unacceptable option — and quietly ignoring the legacy file
    // (the failure mode of just preferring the newer layout) looks like success.
    const dir = tempDir();
    const s = setup(dir, ["accounts"]);
    mkdirSync(s.storeDir, { recursive: true });
    writeFileSync(join(s.storeDir, "accounts.json"), '[{"id":"current"}]');
    const legacy = JSON.stringify({ accounts: [{ id: "old" }] });
    writeFileSync(s.file, legacy);

    let message = "";
    try {
      new Persistence(s.stores, { file: s.file }).load();
      throw new Error("expected a refusal");
    } catch (err) {
      expect(err).toBeInstanceOf(SnapshotCorruptError);
      message = (err as Error).message;
    }
    expect(message, "must name both places").toContain(s.storeDir);
    expect(message).toContain(s.file);

    // And nothing moved, in either direction.
    expect(readFileSync(s.file, "utf8")).toBe(legacy);
    expect(readFileSync(join(s.storeDir, "accounts.json"), "utf8")).toBe('[{"id":"current"}]');
    expect(s.boxes.accounts!.get()).toBeNull();
  });

  it("a damaged legacy file stops the boot and is left exactly as it was", () => {
    const dir = tempDir();
    const s = setup(dir, ["accounts"]);
    const raw = '{"accounts":[{"id"';
    writeFileSync(s.file, raw);

    expect(() => new Persistence(s.stores, { file: s.file }).load()).toThrow(SnapshotCorruptError);
    expect(readFileSync(s.file, "utf8")).toBe(raw);
    expect(existsSync(s.storeDir), "nothing may be half-migrated").toBe(false);
    expect(s.boxes.accounts!.get()).toBeNull();
  });
});

describe("a store file that is not there", () => {
  it("starts that store empty, loads the others, and says so", () => {
    const dir = tempDir();
    const s = setup(dir, ["accounts", "bans", "sessions"]);
    mkdirSync(s.storeDir, { recursive: true });
    writeFileSync(join(s.storeDir, "accounts.json"), '[{"id":"a1"}]');
    writeFileSync(join(s.storeDir, "sessions.json"), "[]");

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(new Persistence(s.stores, { file: s.file }).load()).toBe(true);

    expect(s.boxes.accounts!.get()).toEqual([{ id: "a1" }]);
    expect(s.boxes.bans!.get(), "no file = empty, not a crash").toBeNull();
    expect(warn.mock.calls.flat().join(" ")).toContain("bans");
  });

  it("says nothing on a genuinely fresh boot", () => {
    // Every file is missing there, and fifteen warnings would be noise that
    // trains the reader to skip the one that matters.
    const dir = tempDir();
    const s = setup(dir, ["accounts", "bans"]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(new Persistence(s.stores, { file: s.file }).load()).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it("is still not a fresh boot when the only files belong to unknown stores", () => {
    // Otherwise the caller seeds a fresh world on top of data it simply does
    // not recognise yet.
    const dir = tempDir();
    const s = setup(dir, ["accounts"]);
    mkdirSync(s.storeDir, { recursive: true });
    writeFileSync(join(s.storeDir, "somethingNewer.json"), "{}");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(new Persistence(s.stores, { file: s.file }).load()).toBe(true);
  });
});

describe("a store file that is damaged", () => {
  it("stops the boot and names THAT file", () => {
    const dir = tempDir();
    const s = setup(dir, ["accounts", "bans"]);
    mkdirSync(s.storeDir, { recursive: true });
    writeFileSync(join(s.storeDir, "accounts.json"), "[]");
    writeFileSync(join(s.storeDir, "bans.json"), '{"accounts":["W1"');

    try {
      new Persistence(s.stores, { file: s.file }).load();
      throw new Error("expected a refusal");
    } catch (err) {
      expect(err).toBeInstanceOf(SnapshotCorruptError);
      const msg = (err as Error).message;
      expect(msg, "must say what happened").toContain("not valid JSON");
      expect(msg, "must say which file").toContain(join(s.storeDir, "bans.json"));
    }
  });

  it("hydrates NOTHING, not even the files that were fine", () => {
    // A half-applied snapshot is worse than none: the server would come up
    // looking healthy with one store silently rolled back to empty.
    const dir = tempDir();
    const s = setup(dir, ["accounts", "bans"]);
    mkdirSync(s.storeDir, { recursive: true });
    writeFileSync(join(s.storeDir, "accounts.json"), '[{"id":"a1"}]');
    writeFileSync(join(s.storeDir, "bans.json"), "{oops");

    try {
      new Persistence(s.stores, { file: s.file }).load();
    } catch {
      /* expected */
    }
    expect(s.boxes.accounts!.get()).toBeNull();
  });

  it("an empty file is damage — the write is atomic, so 0 bytes never happens by design", () => {
    const dir = tempDir();
    const s = setup(dir, ["accounts"]);
    mkdirSync(s.storeDir, { recursive: true });
    writeFileSync(join(s.storeDir, "accounts.json"), "");
    expect(() => new Persistence(s.stores, { file: s.file }).load()).toThrow(SnapshotCorruptError);
  });

  it("leaves the damaged file exactly as it was", () => {
    const dir = tempDir();
    const s = setup(dir, ["accounts"]);
    mkdirSync(s.storeDir, { recursive: true });
    const raw = '{"half';
    writeFileSync(join(s.storeDir, "accounts.json"), raw);
    try {
      new Persistence(s.stores, { file: s.file }).load();
    } catch {
      /* expected */
    }
    expect(readFileSync(join(s.storeDir, "accounts.json"), "utf8")).toBe(raw);
  });
});

describe("a store name has to be a filename", () => {
  it("is rejected at construction, not at the first write", () => {
    // A name with a separator in it would put a store's data somewhere else
    // entirely, and the first anyone would hear of it is a flush failing.
    const dir = tempDir();
    for (const bad of ["../escape", "with/slash", "with\\slash", "", "dots.in.name"]) {
      expect(() => new Persistence({ [bad]: box().store }, { file: join(dir, "state.json") })).toThrow(
        /cannot be a filename/,
      );
    }
  });
});
