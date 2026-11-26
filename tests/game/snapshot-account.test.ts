/**
 * `GameService.snapshotAccount` is a READ. It reconciles energy regen for the
 * caller and writes nothing.
 *
 * WHY IT EXISTS. It used to `save()`, which made a GET a write: the web client
 * polls this endpoint every 4s, so one idle player dirtied the accounts store
 * forever and the 3s persistence flush rewrote the whole 5.1MB snapshot to
 * record ~154KB of change.
 *
 * The property worth protecting is not "it does not call save" — that is the
 * implementation. It is that dropping the write CHANGES NOTHING a player can
 * observe, and in particular that it cannot bank regen time. At the energy cap
 * `regenerate()` moves the anchor to now precisely so overflow time is not
 * banked; if reading stopped persisting that and nothing else fixed it, a
 * player could sit at full energy for hours and then refill instantly after
 * spending. It does not happen, because every spend path re-runs `regenerate()`
 * against the stored anchor immediately before `spendEnergy()`. These tests
 * pin that down from the outside.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import { regenerate, spendEnergy } from "../../src/game/energy";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_700_000_000_000;
const REGEN_MS = DEFAULT_CONFIG.energy.regenMs;
const CAP = DEFAULT_CONFIG.energy.cap;

function setup(startAt = NOW) {
  let now = startAt;
  const accounts = new InMemoryAccountRepository();
  const game = new GameService({ notify: new NotificationStore(50),
    accounts,
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: { now: () => now },
    config: DEFAULT_CONFIG,
    officialScenes: NO_SCENES,
  });
  const put = (patch: Partial<Account>) => {
    const a = { ...createAccount("p1", startAt, DEFAULT_CONFIG), ...patch };
    accounts.save(a);
    return a;
  };
  return { accounts, game, put, setNow: (t: number) => (now = t) };
}

describe("snapshotAccount writes nothing", () => {
  it("returns regenerated energy while the stored row keeps its old anchor", () => {
    const s = setup();
    s.put({ energy: 10, energyUpdatedAt: NOW });
    s.setNow(NOW + 3 * REGEN_MS);

    const view = s.game.snapshotAccount("p1");
    expect(view.energy).toBe(13); // the caller sees current energy

    const stored = s.accounts.get("p1")!;
    expect(stored.energy).toBe(10); // …and nothing was written
    expect(stored.energyUpdatedAt).toBe(NOW);
  });

  it("reading a hundred times leaves the stored row byte-identical", () => {
    const s = setup();
    s.put({ energy: 40, energyUpdatedAt: NOW });
    const before = JSON.stringify(s.accounts.get("p1"));

    for (let i = 1; i <= 100; i++) {
      s.setNow(NOW + i * REGEN_MS);
      s.game.snapshotAccount("p1");
    }
    expect(JSON.stringify(s.accounts.get("p1"))).toBe(before);
  });

  it("repeated reads never change what the NEXT read reports", () => {
    const s = setup();
    s.put({ energy: 10, energyUpdatedAt: NOW });
    s.setNow(NOW + 5 * REGEN_MS);

    const once = s.game.snapshotAccount("p1").energy;
    for (let i = 0; i < 20; i++) s.game.snapshotAccount("p1");
    expect(s.game.snapshotAccount("p1").energy).toBe(once);
  });
});

describe("no regen time is banked at the cap", () => {
  /**
   * The regression the removed write could have caused, written as the thing a
   * player would actually do: sit at full energy, be read many times, then
   * spend. If the anchor were stale at spend time, the spend path's own
   * regenerate() would credit every banked interval at once and the energy gate
   * would be gone.
   */
  it("a full account read for hours does not refill instantly after spending", () => {
    const s = setup();
    s.put({ energy: CAP, energyUpdatedAt: NOW });

    const hours = 10;
    for (let i = 1; i <= hours * 6; i++) {
      s.setNow(NOW + i * REGEN_MS);
      s.game.snapshotAccount("p1");
    }

    // What a spend path does: regenerate against the stored anchor, spend, save.
    const spendAt = NOW + hours * 6 * REGEN_MS;
    const acc = s.accounts.get("p1")!;
    regenerate(acc, spendAt, DEFAULT_CONFIG);
    spendEnergy(acc, 30);
    s.accounts.save(acc);
    expect(s.accounts.get("p1")!.energy).toBe(CAP - 30);

    // A read straight afterwards must not hand back a refilled account.
    expect(s.game.snapshotAccount("p1").energy).toBe(CAP - 30);

    // …and one regen interval later, exactly one point is back. Not ten hours' worth.
    s.setNow(spendAt + REGEN_MS);
    expect(s.game.snapshotAccount("p1").energy).toBe(CAP - 29);
  });

  it("the same account never read at all behaves identically", () => {
    // The control: reads are the thing under test, so a run with none of them
    // has to land on the same number. A difference here would mean reading
    // still leaves a trace somewhere.
    const s = setup();
    s.put({ energy: CAP, energyUpdatedAt: NOW });
    const spendAt = NOW + 10 * 6 * REGEN_MS;
    const acc = s.accounts.get("p1")!;
    regenerate(acc, spendAt, DEFAULT_CONFIG);
    spendEnergy(acc, 30);
    s.accounts.save(acc);

    s.setNow(spendAt + REGEN_MS);
    expect(s.game.snapshotAccount("p1").energy).toBe(CAP - 29);
  });
});
