/**
 * A snapshot that exists but cannot be loaded must STOP the boot.
 *
 * WHY THIS EXISTS. `load()` used to answer false for both "no file yet" and
 * "the file is damaged", and the caller seeds a fresh world on false — so a
 * corrupt snapshot started an empty server, and the 3s flush wrote that empty
 * world over the only copy of every account. A recoverable situation became
 * unrecoverable inside three seconds. Refusing to start is what keeps the
 * damaged file intact, which is the only thing that makes it recoverable.
 *
 * The pairing is the point: every refusal case below sits next to a case that
 * MUST still boot (no file, empty dir), because a guard that stops a fresh
 * clone from starting would be a worse bug than the one it fixes.
 */
import { describe, it, expect } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Persistence, SnapshotCorruptError } from "../../src/server/persistence";

/** One store, enough to prove hydrate ran (or did not). */
function fakeStore() {
  const state = { value: null as unknown };
  return {
    store: {
      serialize: () => state.value,
      hydrate: (d: unknown) => {
        state.value = d;
      },
    },
    read: () => state.value,
  };
}

function withDir<T>(fn: (dir: string, file: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "snapshot-"));
  try {
    return fn(dir, join(dir, "state.json"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("a damaged snapshot stops the boot", () => {
  it("truncated JSON refuses, and names the file", () => {
    withDir((_dir, file) => {
      writeFileSync(file, '{"thing":{"a":1');
      const { store } = fakeStore();
      const p = new Persistence({ thing: store }, { file });
      expect(() => p.load()).toThrow(SnapshotCorruptError);
      try {
        p.load();
      } catch (err) {
        const msg = (err as Error).message;
        expect(msg, "must say what happened").toContain("not valid JSON");
        expect(msg, "must say where").toContain(file);
      }
    });
  });

  it("an empty file refuses — the atomic write means 0 bytes is damage, not a fresh start", () => {
    withDir((_dir, file) => {
      writeFileSync(file, "");
      const { store } = fakeStore();
      expect(() => new Persistence({ thing: store }, { file }).load()).toThrow(SnapshotCorruptError);
    });
  });

  it("valid JSON that is not an object refuses, and says which shape it got", () => {
    for (const [raw, described] of [
      ["null", "null"],
      ["[1,2]", "an array"],
      ['"a string"', "string"],
    ] as const) {
      withDir((_dir, file) => {
        writeFileSync(file, raw);
        const { store } = fakeStore();
        try {
          new Persistence({ thing: store }, { file }).load();
          throw new Error(`expected ${raw} to be refused`);
        } catch (err) {
          expect(err).toBeInstanceOf(SnapshotCorruptError);
          // `typeof null` is "object", so this also pins the one case whose
          // wording was wrong when first written.
          expect((err as Error).message).toContain(`got ${described}`);
        }
      });
    }
  });

  it("a damaged snapshot is left exactly as it was", () => {
    withDir((_dir, file) => {
      const raw = '{"thing":{"a":1';
      writeFileSync(file, raw);
      const { store } = fakeStore();
      try {
        new Persistence({ thing: store }, { file }).load();
      } catch {
        /* expected */
      }
      expect(readFileSync(file, "utf8"), "nothing may be written on the way out").toBe(raw);
    });
  });

  it("nothing is hydrated when the load refuses", () => {
    withDir((_dir, file) => {
      writeFileSync(file, "{oops");
      const { store, read } = fakeStore();
      try {
        new Persistence({ thing: store }, { file }).load();
      } catch {
        /* expected */
      }
      expect(read(), "a half-applied snapshot would be worse than none").toBeNull();
    });
  });
});

describe("a legitimately fresh boot still starts", () => {
  it("no file yet -> false, no throw (fresh clone)", () => {
    withDir((_dir, file) => {
      const { store } = fakeStore();
      expect(new Persistence({ thing: store }, { file }).load()).toBe(false);
    });
  });

  it("the directory does not exist either -> false, no throw", () => {
    withDir((dir) => {
      const file = join(dir, "nested", "deeper", "state.json");
      const { store } = fakeStore();
      expect(new Persistence({ thing: store }, { file }).load()).toBe(false);
    });
  });

  it("an intact snapshot loads and hydrates", () => {
    withDir((dir, file) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, JSON.stringify({ thing: { a: 1 } }));
      const { store, read } = fakeStore();
      expect(new Persistence({ thing: store }, { file }).load()).toBe(true);
      expect(read()).toEqual({ a: 1 });
    });
  });

  it("a store absent from the snapshot is left alone, not hydrated with undefined", () => {
    withDir((_dir, file) => {
      writeFileSync(file, JSON.stringify({ other: 1 }));
      const { store, read } = fakeStore();
      expect(new Persistence({ thing: store }, { file }).load()).toBe(true);
      expect(read(), "hydrate must not have been called").toBeNull();
    });
  });
});
