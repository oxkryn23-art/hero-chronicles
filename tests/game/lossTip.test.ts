/**
 * The knight's word after the first lost PvE fight (Account.lossTip). The
 * server decides when it is due - a PvE run settled as a loss with the
 * tutorial finished - and remembers it was shown, so it comes once per
 * account whatever device plays it.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { settleRun } from "../../src/game/run";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1;
const DUNGEON = DEFAULT_CONFIG.dungeons["nelychbo-1"]!;

function player(tutorialDone: boolean): Account {
  const a = createAccount("p1", NOW, DEFAULT_CONFIG, referenceTeam(1));
  a.tutorialDone = tutorialDone;
  return a;
}

function settle(a: Account, outcome: "win" | "lose" | "draw") {
  settleRun({
    account: a, dungeon: DUNGEON, outcome, participantIds: a.activeTeam,
    lootSeed: "loss-tip", now: NOW, config: DEFAULT_CONFIG,
  });
}

describe("settleRun and the first lost PvE fight", () => {
  it("makes the knight's word due on the first loss after the tutorial", () => {
    const a = player(true);
    settle(a, "lose");
    expect(a.lossTip).toBe("due");
  });

  it("not during the tutorial, whose own lost battle is fought again", () => {
    const a = player(false);
    settle(a, "lose");
    expect(a.lossTip).toBeUndefined();
  });

  it("not on a win", () => {
    const a = player(true);
    settle(a, "win");
    expect(a.lossTip).toBeUndefined();
  });

  it("never again once it has been shown", () => {
    const a = player(true);
    a.lossTip = "seen";
    settle(a, "lose");
    expect(a.lossTip).toBe("seen");
  });
});

describe("GameService.lossTipSeen", () => {
  function make(lossTip: Account["lossTip"]) {
    const accounts = new InMemoryAccountRepository();
    const service = new GameService({ notify: new NotificationStore(50),
      accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: DEFAULT_CONFIG,
      officialScenes: NO_SCENES,
    });
    const a = player(true);
    if (lossTip) a.lossTip = lossTip;
    accounts.save(a);
    return { service, accounts };
  }

  it("moves a due word to seen", () => {
    const { service, accounts } = make("due");
    expect(service.lossTipSeen("p1")).toEqual({ lossTipDue: false, scrolls: DEFAULT_CONFIG.firstLossScrolls });
    expect(accounts.get("p1")!.lossTip).toBe("seen");
  });

  it("leaves an account that has not lost yet without one, so its first loss still shows it", () => {
    const { service, accounts } = make(undefined);
    service.lossTipSeen("p1");
    expect(accounts.get("p1")!.lossTip).toBeUndefined();
  });
});
