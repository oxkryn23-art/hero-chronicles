/**
 * An idempotency key lives exactly as long as the process that minted it.
 *
 * That is the property the in-game idempotency store is built on, and the
 * reason it is not part of the snapshot. Every key is a UUID created
 * immediately before the call that uses it and kept nowhere afterwards, so
 * once its request is finished nothing in the world can present it again.
 * A record that survived a restart would be a record nobody could ever hit.
 *
 * These tests pin both halves, because only the pair is an argument:
 *
 *   - what the store still does — a DUPLICATE DELIVERY of one request applies
 *     once. That is the whole remaining job, and it happens inside one process.
 *   - what it stops doing — the same key after a restart applies AGAIN. That
 *     is stated here on purpose rather than hidden, together with the reason it
 *     is not a defect: the request that would carry that key cannot exist.
 *
 * NOT covered by this file, and worth saying: Gold shop spends dedupe on their
 * own request id in the spend path (src/game/spend.ts,
 * tests/game/spend.test.ts), which is persisted with the account.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { ManualBattles } from "../../src/server/manual";
import { SubmitError } from "../../src/server/sessions";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const STARTER = ["h-dagerna", "h-lena", "h-flena"];
const DUNGEON = Object.keys(DEFAULT_CONFIG.dungeons)[0]!;

/** Full energy and the dungeon already mastered, so neither gate is what fails. */
function readyToPlay(a: Account): void {
  a.energy = DEFAULT_CONFIG.energy.cap;
  a.dungeonWins[DUNGEON] = DEFAULT_CONFIG.quickPlay.unlockWins;
}

/**
 * One server process. `restart()` rebuilds everything a restart rebuilds —
 * a fresh idempotency store, fresh battle sessions — over the SAME account
 * repository, which is the part that really is on disk.
 */
function bootServer(prep?: (a: Account) => void) {
  const accounts = new InMemoryAccountRepository();
  const account = createAccount("p1", NOW, DEFAULT_CONFIG, referenceTeam());
  account.activeTeam = [...STARTER];
  prep?.(account);
  accounts.save(account);

  const boot = () => {
    const game = new GameService({ notify: new NotificationStore(50),
      accounts,
      idempotency: new InMemoryIdempotencyStore<unknown>(),
      clock: fixedClock(NOW),
      config: DEFAULT_CONFIG,
      officialScenes: NO_SCENES,
    });
    return { game, manual: new ManualBattles(game) };
  };

  let current = boot();
  return {
    accounts,
    get game() {
      return current.game;
    },
    get manual() {
      return current.manual;
    },
    restart() {
      current = boot();
    },
    energy: () => accounts.get("p1")!.energy,
  };
}

describe("within one process, a repeated key applies once", () => {
  it("a duplicate delivery of the same request spends energy once", () => {
    // The window this store actually covers: the same HTTP request arriving
    // twice, carrying the body — and therefore the id — it was built with.
    const s = bootServer(readyToPlay);
    const before = s.energy();

    const first = s.game.quickPlay({ accountId: "p1", dungeonId: DUNGEON, runId: "the-same-id" });
    const spent = before - s.energy();
    expect(spent, "the operation really costs something").toBeGreaterThan(0);

    const again = s.game.quickPlay({ accountId: "p1", dungeonId: DUNGEON, runId: "the-same-id" });
    expect(s.energy(), "the replay must not spend again").toBe(before - spent);
    expect(again, "and it hands back the first result, not a new roll").toEqual(first);
  });
});

describe("across a restart, the same key applies again", () => {
  it("is the honest cost of not persisting the store", () => {
    // Stated rather than hidden. It is safe only because of the tests below:
    // nothing can present that key to the restarted server.
    const s = bootServer(readyToPlay);
    const before = s.energy();
    s.game.quickPlay({ accountId: "p1", dungeonId: DUNGEON, runId: "the-same-id" });
    const spent = before - s.energy();

    s.restart();
    s.game.quickPlay({ accountId: "p1", dungeonId: DUNGEON, runId: "the-same-id" });
    expect(s.energy(), "the record is gone, so the operation runs again").toBe(before - 2 * spent);
  });
});

describe("no request can carry a key to a restarted server", () => {
  it("a battle started before the restart cannot be acted on after it", () => {
    // This is what closes the `manual-start` / `manual-settle` keys. Battle
    // sessions are in-memory too, so the restarted server refuses the id before
    // anything reaches the settle path where an idempotency key would be read.
    const s = bootServer(readyToPlay);
    const { battleId } = s.manual.start("p1", DUNGEON, STARTER);

    s.restart();

    expect(() => s.manual.state(battleId, "p1")).toThrow(SubmitError);
    expect(() => s.manual.submit(battleId, "p1", { skillId: "basic", targetId: "e0" })).toThrow(SubmitError);
  });

  it("every start mints its own key, so two identical requests never collide", () => {
    // The client sends no id at all here — the server generates one per call.
    // Two presses of the same button are therefore two different keys, in one
    // process or across a restart, which is why the store never sees a repeat
    // of these in the first place.
    const s = bootServer(readyToPlay);
    const first = s.manual.start("p1", DUNGEON, STARTER);
    const second = s.manual.start("p1", DUNGEON, STARTER);
    expect(second.battleId).not.toBe(first.battleId);

    s.restart();
    const third = s.manual.start("p1", DUNGEON, STARTER);
    expect([first.battleId, second.battleId]).not.toContain(third.battleId);
  });

  it("a key that survived would still be unreachable — the battle behind it is gone", () => {
    // The inverse of the pair above, said as one claim: even handing the
    // restarted server the OLD idempotency store changes nothing, because the
    // request that would use the key cannot be made.
    const accounts = new InMemoryAccountRepository();
    const account = createAccount("p1", NOW, DEFAULT_CONFIG, referenceTeam());
    account.activeTeam = [...STARTER];
    readyToPlay(account);
    accounts.save(account);

    const survivingStore = new InMemoryIdempotencyStore<unknown>();
    const deps = () => ({
      notify: new NotificationStore(50),
      accounts,
      idempotency: survivingStore,
      clock: fixedClock(NOW),
      config: DEFAULT_CONFIG,
      officialScenes: NO_SCENES,
    });
    const before = new ManualBattles(new GameService(deps()));
    const { battleId } = before.start("p1", DUNGEON, STARTER);
    expect(survivingStore.get(`p1:manual-start:${battleId}`), "the record is there").toBeTruthy();

    const after = new ManualBattles(new GameService(deps()));
    expect(() => after.submit(battleId, "p1", { skillId: "basic", targetId: "e0" })).toThrow(SubmitError);
  });
});
