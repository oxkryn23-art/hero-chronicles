/**
 * A flush must never be able to leave a SHORT file.
 *
 * The failure this rules out: `writeFileSync(target)` truncates the target to
 * zero and then writes. A kill -9 between those two — or a full disk — leaves a
 * file that parses as nothing, and one store's entire contents are gone. The
 * boot then refuses to start (which is the right refusal, and the only reason
 * that failure would be survivable at all), but the data is still gone.
 *
 * So the write goes to `<target>.tmp` and is renamed over the target. Rename is
 * one filesystem operation: an interrupted flush leaves either the previous
 * complete file or the new complete file, never half of either.
 *
 * `node:fs` is mocked here because that is the only way to be the kill. Making
 * `renameSync` throw IS the process dying in the window between the two calls,
 * as far as the target file is concerned — and the assertion is then about what
 * the target still holds.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Persistable } from "../../src/game/repository";

/** Hoisted so the vi.mock factory below can reach it — vi.mock is lifted to the top. */
const control = vi.hoisted(() => ({
  /** Target basenames whose rename should throw, i.e. "die here". */
  failRenameFor: new Set<string>(),
  /** Every path passed to writeFileSync, in order. */
  written: [] as string[],
}));

vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs")>();
  return {
    ...real,
    default: real,
    writeFileSync: (path: unknown, data: unknown) => {
      control.written.push(String(path));
      return real.writeFileSync(path as string, data as string);
    },
    renameSync: (from: unknown, to: unknown) => {
      const name = String(to).split(/[\\/]/).pop()!;
      if (control.failRenameFor.has(name)) {
        throw new Error("simulated crash before the rename");
      }
      return real.renameSync(from as string, to as string);
    },
  };
});

const { Persistence, storeDirFor } = await import("../../src/server/persistence");

let dir: string;
let storeDir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hc-atomic-"));
  file = join(dir, "state.json");
  storeDir = storeDirFor(file);
  control.failRenameFor.clear();
  control.written.length = 0;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/** Two stores, each holding one value, so a write is easy to aim at. */
function boxes() {
  const values: Record<string, unknown> = { accounts: "v1", bans: "v1" };
  const stores: Record<string, Persistable> = {};
  for (const name of Object.keys(values)) {
    stores[name] = {
      serialize: () => values[name],
      hydrate: (d) => {
        values[name] = d;
      },
    };
  }
  return { values, stores };
}

describe("the target file is only ever replaced, never opened for writing", () => {
  it("every write goes to a .tmp path", () => {
    const { stores } = boxes();
    new Persistence(stores, { file }).flush();

    expect(control.written.length).toBeGreaterThan(0);
    const straightAtTheTarget = control.written.filter((p) => !p.endsWith(".tmp"));
    expect(straightAtTheTarget, "a non-.tmp write is a truncate waiting to happen").toEqual([]);
    // …and the files are nonetheless there, so the rename is doing the work.
    expect(readFileSync(join(storeDir, "accounts.json"), "utf8")).toBe('"v1"');
  });
});

describe("a flush interrupted between the write and the rename", () => {
  it("leaves the previous file complete, not truncated", () => {
    const { values, stores } = boxes();
    const p = new Persistence(stores, { file, auditIntervalMs: 0 });
    p.flush(); // v1 on disk for both

    control.failRenameFor.add("accounts.json");
    values.accounts = "v2-much-longer-than-v1";
    values.bans = "v2";
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    p.flush();

    const still = readFileSync(join(storeDir, "accounts.json"), "utf8");
    expect(still, "the old value, whole").toBe('"v1"');
    expect(() => JSON.parse(still), "and parseable — a truncate would not be").not.toThrow();
    expect(errors.mock.calls.flat().join(" ")).toContain("accounts");
  });

  it("does not stop the other stores from being written", () => {
    const { values, stores } = boxes();
    const p = new Persistence(stores, { file, auditIntervalMs: 0 });
    p.flush();

    control.failRenameFor.add("accounts.json");
    values.accounts = "v2";
    values.bans = "v2";
    vi.spyOn(console, "error").mockImplementation(() => {});
    p.flush();

    expect(readFileSync(join(storeDir, "bans.json"), "utf8")).toBe('"v2"');
  });

  it("retries on the next flush, with no state of its own to remember it", () => {
    // The retry falls out of comparing the serialization against what is known
    // to be ON DISK: a write that failed simply never updated that, so the
    // difference is still there next time. No pending-write flag to get wrong.
    const { values, stores } = boxes();
    const p = new Persistence(stores, { file, auditIntervalMs: 0 });
    p.flush();

    control.failRenameFor.add("accounts.json");
    values.accounts = "v2";
    vi.spyOn(console, "error").mockImplementation(() => {});
    p.flush();
    control.failRenameFor.clear();
    p.flush(); // the store is CLEAN by now — the retry cannot depend on the flag

    expect(readFileSync(join(storeDir, "accounts.json"), "utf8")).toBe('"v2"');
  });

  it("leaves a .tmp behind that the next boot ignores", () => {
    const { values, stores } = boxes();
    const p = new Persistence(stores, { file, auditIntervalMs: 0 });
    p.flush();

    control.failRenameFor.add("accounts.json");
    values.accounts = "v2";
    vi.spyOn(console, "error").mockImplementation(() => {});
    p.flush();
    expect(existsSync(join(storeDir, "accounts.json.tmp")), "the debris is real").toBe(true);

    const fresh = boxes();
    expect(new Persistence(fresh.stores, { file }).load()).toBe(true);
    expect(fresh.values.accounts, "loaded from the target, not the debris").toBe("v1");
  });
});
