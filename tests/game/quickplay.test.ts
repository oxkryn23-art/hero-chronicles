/**
 * Web quickplay: gated by `quickPlay.unlockWins` (5) wins, grants the AVERAGE gold
 * (midpoint) with no battle, spends energy, and is idempotent by runId.
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const DUNGEON = "nelychbo-1";

function setup() {
  const accounts = new InMemoryAccountRepository();
  const svc = new GameService({ notify: new NotificationStore(50),
    accounts,
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: fixedClock(NOW),
    config: DEFAULT_CONFIG,
    officialScenes: NO_SCENES,
  });
  const account = createAccount("demo", NOW, DEFAULT_CONFIG, undefined, "Player");
  accounts.save(account);
  return { accounts, svc };
}

describe("quickPlay", () => {
  it("is locked until the dungeon is cleared enough on the web", () => {
    const { svc } = setup();
    try {
      svc.quickPlay({ accountId: "demo", dungeonId: DUNGEON, runId: "q1" });
      throw new Error("expected lock");
    } catch (err) {
      expect((err as RunError).code).toBe("QUICKPLAY_LOCKED");
    }
  });

  it("grants average gold + spends energy once it's unlocked, idempotent by runId", () => {
    const { accounts, svc } = setup();
    const a = accounts.get("demo")!;
    a.dungeonWins[DUNGEON] = DEFAULT_CONFIG.quickPlay.unlockWins; // unlock
    accounts.save(a);
    const energy0 = accounts.get("demo")!.energy;
    const dungeon = DEFAULT_CONFIG.dungeons[DUNGEON]!;
    const midGold = Math.floor((dungeon.loot.goldMin + dungeon.loot.goldMax) / 2);

    const res = svc.quickPlay({ accountId: "demo", dungeonId: DUNGEON, runId: "q1" });
    expect(res.rewards.gold).toBe(midGold); // average, not a random roll
    expect(res.energySpent).toBe(dungeon.energyCost);
    expect(accounts.get("demo")!.energy).toBe(energy0 - dungeon.energyCost);

    // Idempotent: same runId returns the same result, energy not spent twice.
    const again = svc.quickPlay({ accountId: "demo", dungeonId: DUNGEON, runId: "q1" });
    expect(again).toEqual(res);
    expect(accounts.get("demo")!.energy).toBe(energy0 - dungeon.energyCost);
  });
});
