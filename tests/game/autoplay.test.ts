/**
 * Autoplay economy (redesigned): a ONE-TIME unlock gated by player level + gold,
 * idempotent (never double-charged). Once unlocked, auto runs cost NO per-run
 * fee — only energy (and they grant the same loot as manual). A failed unlock or
 * a failed auto run never mutates the account.
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { runDungeon } from "../../src/game/run";
import { GameService } from "../../src/game/service";
import {
  InMemoryAccountRepository,
  InMemoryIdempotencyStore,
} from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam, DUNGEON_ENERGY } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
// Roster unification (2026-08-28): starter ids swapped from h-knight/h-cleric/
// h-rogue to h-dagerna/h-lena/h-flena — this only needs 3 valid starter
// instance ids to build a legal team, not any particular ones.
const STARTER = ["h-dagerna", "h-lena", "h-flena"];
const COST = DEFAULT_CONFIG.autoplay.unlockCost;

function makeService(prep?: (a: Account) => void) {
  const accounts = new InMemoryAccountRepository();
  const idempotency = new InMemoryIdempotencyStore<unknown>();
  const a = createAccount("p1", NOW, undefined, referenceTeam());
  prep?.(a);
  accounts.save(a);
  return new GameService({ notify: new NotificationStore(50), accounts, idempotency, clock: fixedClock(NOW), config: DEFAULT_CONFIG, officialScenes: NO_SCENES });
}

describe("unlockAutoplay (one-time purchase)", () => {
  it("has no level gate: a level-1 account with the Gold unlocks it (the designer, 2026-11-12)", () => {
    const service = makeService((a) => { a.playerLevel = 1; a.gold = COST; });
    expect(service.unlockAutoplay({ accountId: "p1" }).goldSpent).toBe(40_000);
    expect(service.getAccount("p1")!.autoplayUnlocked).toBe(true);
    expect(service.getAccount("p1")!.gold).toBe(0);
  });

  it("rejects when gold can't cover the cost (stays locked, gold untouched)", () => {
    const service = makeService((a) => { a.playerLevel = 1; a.gold = COST - 1; });
    try {
      service.unlockAutoplay({ accountId: "p1" });
      throw new Error("expected RunError");
    } catch (err) {
      expect((err as RunError).code).toBe("NOT_ENOUGH_GOLD");
    }
    const acct = service.getAccount("p1")!;
    expect(acct.autoplayUnlocked).toBe(false);
    expect(acct.gold).toBe(COST - 1);
  });

  it("unlocks once charging the cost, then is idempotent (no second charge)", () => {
    const service = makeService((a) => { a.playerLevel = 1; a.gold = COST + 500; });

    const first = service.unlockAutoplay({ accountId: "p1" });
    expect(first.autoplayUnlocked).toBe(true);
    expect(first.goldSpent).toBe(COST);
    expect(service.getAccount("p1")!.gold).toBe(500);

    const second = service.unlockAutoplay({ accountId: "p1" });
    expect(second.goldSpent).toBe(0);
    expect(service.getAccount("p1")!.gold).toBe(500); // not charged again
  });
});

describe("auto run gating (no per-run fee)", () => {
  const params = (account: Account) => ({
    account, dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER,
    runId: "r1", now: NOW, config: DEFAULT_CONFIG, auto: true,
  });

  it("rejects an auto run when autoplay is not unlocked (no mutation)", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    account.playerLevel = 1; // NOT unlocked
    const before = { energy: account.energy, gold: account.gold, runCounter: account.runCounter };
    try {
      runDungeon(params(account));
      throw new Error("expected RunError");
    } catch (err) {
      expect((err as RunError).code).toBe("AUTOPLAY_LOCKED");
    }
    expect({ energy: account.energy, gold: account.gold, runCounter: account.runCounter }).toEqual(before);
  });

  it("an unlocked auto run needs no level: a level-1 account runs it", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    account.autoplayUnlocked = true;
    account.playerLevel = 1;
    expect(() => runDungeon(params(account))).not.toThrow();
  });

  it("an unlocked auto run charges energy but NO gold fee (gold only changes by loot)", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    account.autoplayUnlocked = true;
    account.playerLevel = 1;
    account.gold = 1000;
    const startEnergy = account.energy;

    const result = runDungeon({ ...params(account), runId: "rA" });

    expect(result.outcome).toBe("win");
    expect(account.energy).toBe(startEnergy - DUNGEON_ENERGY.normal);
    expect(account.gold).toBe(1000 + result.rewards.gold); // no fee subtracted
  });
});
