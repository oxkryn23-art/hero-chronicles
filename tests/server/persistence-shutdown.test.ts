/**
 * Every signal that ends the server writes the state before the exit, and
 * the exit code is 0 (src/server/persistence.ts, SHUTDOWN_SIGNALS).
 *
 * The change is made after start() with an hour-long flush interval, so the
 * periodic flush cannot have written it: a value read back by a FRESH store
 * can only have come from the signal's handler. The handlers are called
 * directly rather than through process.emit - the vitest worker has signal
 * listeners of its own.
 *
 * The signal list is written out here, not taken from SHUTDOWN_SIGNALS: a
 * signal dropped from that list has to fail this test, not vanish from it.
 * The end-to-end stop through the :8787 service is
 * tests/server/api-service-stop.test.ts.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryBanStore } from "../../src/game/repository";
import { Persistence } from "../../src/server/persistence";

const dir = mkdtempSync(join(tmpdir(), "hc-shutdown-test-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const SIGNALS: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
if (process.platform === "win32") SIGNALS.push("SIGBREAK");
const EVENTS = [...SIGNALS, "beforeExit"] as const;

let before: Map<string, Function[]>;
const snapshot = () => new Map(EVENTS.map((e) => [e, process.listeners(e as NodeJS.Signals)]));

afterEach(() => {
  // drop whatever start() added, so no test leaves a handler on the worker
  for (const e of EVENTS) {
    for (const l of process.listeners(e as NodeJS.Signals)) {
      if (!before.get(e)!.includes(l)) process.removeListener(e, l as (...a: unknown[]) => void);
    }
  }
  vi.restoreAllMocks();
});

describe("shutdown signals", () => {
  it.each(SIGNALS)("%s: the whole state is on disk, then exit 0", (signal) => {
    const file = join(dir, `${signal}.json`);
    const bans = new InMemoryBanStore();
    before = snapshot();
    new Persistence({ bans }, { file }).start(3_600_000);
    const added = process.listeners(signal).filter((l) => !before.get(signal)!.includes(l));
    expect(added).toHaveLength(1);

    bans.banAccount(`banned-${signal}`);
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    (added[0] as (s: NodeJS.Signals) => void)(signal);
    expect(exit).toHaveBeenCalledWith(0);

    const fresh = new InMemoryBanStore();
    expect(new Persistence({ bans: fresh }, { file }).load()).toBe(true);
    expect(fresh.isAccountBanned(`banned-${signal}`)).toBe(true);
  });
});
