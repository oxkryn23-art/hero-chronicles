/**
 * Losing on purpose never pays better than winning - on the REAL config.
 *
 * defeatRewards.test.ts holds the arithmetic of `config.defeatShare` on a
 * dungeon and fractions of its own. This file holds the economy the players
 * actually get: on every dungeon the game ships, a lost fight costs the same
 * energy as a won one (it is charged at the start, before anyone knows the
 * outcome, and settling a loss gives none of it back) and pays less than the
 * WORST win - so no outcome of losing beats any outcome of winning, and a
 * loss cannot be turned into a cheaper grind.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1;
const CONFIG = DEFAULT_CONFIG;
const DUNGEONS = Object.values(CONFIG.dungeons);

function setup(): { service: GameService; accounts: InMemoryAccountRepository; a: Account } {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("p1", NOW, CONFIG, referenceTeam(1));
  a.tutorialDone = true;
  accounts.save(a);
  const service = new GameService({ notify: new NotificationStore(50),
    accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: CONFIG,
    officialScenes: NO_SCENES,
  });
  return { service, accounts, a };
}

function settle(dungeonId: string, outcome: "win" | "lose" | "draw") {
  const { service, accounts, a } = setup();
  const s = service.settleManualBattle({
    accountId: a.id, dungeonId, outcome, teamHeroInstanceIds: a.activeTeam,
    lootSeed: `econ-${dungeonId}`, energySpent: CONFIG.dungeons[dungeonId]!.energyCost, battleId: "b1",
  });
  const after = accounts.get(a.id)!;
  return { s, gold: after.gold - a.gold, gear: after.gear.length - a.gear.length, scrolls: after.inventory.scrolls - a.inventory.scrolls };
}

describe("a lost PvE fight on the shipped config", () => {
  it("shares are fractions below one", () => {
    expect(CONFIG.defeatShare.goldFrac).toBeGreaterThanOrEqual(0);
    expect(CONFIG.defeatShare.goldFrac).toBeLessThan(1);
    expect(CONFIG.defeatShare.xpFrac).toBeGreaterThanOrEqual(0);
    expect(CONFIG.defeatShare.xpFrac).toBeLessThan(1);
  });

  it("a fight given up pays no more than one lost to the end (forfeitShare <= defeatShare)", () => {
    for (const k of ["goldFrac", "xpFrac"] as const) {
      expect(CONFIG.forfeitShare[k]).toBeGreaterThanOrEqual(0);
      expect(CONFIG.forfeitShare[k], k).toBeLessThanOrEqual(CONFIG.defeatShare[k]);
    }
  });

  it.each(DUNGEONS.map((d) => d.id))("%s: a loss or a draw pays less Gold than the worst win, less XP than any win, and no loot", (id) => {
    const dungeon = CONFIG.dungeons[id]!;
    const win = settle(id, "win");
    for (const outcome of ["lose", "draw"] as const) {
      const loss = settle(id, outcome);
      expect(loss.gold, `${outcome}: Gold above the lowest roll a win can make`).toBeLessThan(dungeon.loot.goldMin);
      expect(loss.gold).toBeLessThan(win.gold);
      expect(loss.s.rewards.xp).toBeLessThan(win.s.rewards.xp);
      for (const h of loss.s.heroXp) {
        expect(h.xp).toBeLessThan(win.s.heroXp.find((w) => w.instanceId === h.instanceId)!.xp);
      }
      expect(loss.gear).toBe(0);
      expect(loss.scrolls).toBe(0);
      expect(loss.s.rewards.items).toEqual({});
    }
  });

  it("costs the same energy as a win, charged at the start, and settling the loss gives none of it back", () => {
    const { service, accounts, a } = setup();
    const dungeon = CONFIG.dungeons["nelychbo-1"]!;
    const before = accounts.get(a.id)!.energy;
    const started = service.startManualBattle({
      accountId: a.id, dungeonId: dungeon.id, teamHeroInstanceIds: a.activeTeam, battleId: "lost-1",
    });
    expect(started.energySpent).toBe(dungeon.energyCost);
    expect(accounts.get(a.id)!.energy).toBe(before - dungeon.energyCost);

    service.settleManualBattle({
      accountId: a.id, dungeonId: dungeon.id, outcome: "lose", teamHeroInstanceIds: a.activeTeam,
      lootSeed: started.lootSeed, energySpent: started.energySpent, battleId: "lost-1",
    });
    const after = accounts.get(a.id)!;
    expect(after.energy, "the loss refunded energy").toBe(before - dungeon.energyCost);
    // ...and no restart can refund it later either: the open-battle claim is gone.
    expect((after.openBattles ?? []).map((b) => b.battleId)).not.toContain("lost-1");
  });

  it("pays once for one battle: a repeated settlement is the same answer and nothing more", () => {
    const { service, accounts, a } = setup();
    const req = {
      accountId: a.id, dungeonId: "nelychbo-2", outcome: "lose" as const, teamHeroInstanceIds: a.activeTeam,
      lootSeed: "once", energySpent: 4, battleId: "b-once",
    };
    const first = service.settleManualBattle(req);
    const gold = accounts.get(a.id)!.gold;
    expect(service.settleManualBattle(req)).toEqual(first);
    expect(service.settleManualBattle({ ...req, outcome: "win" })).toEqual(first);
    expect(accounts.get(a.id)!.gold).toBe(gold);
  });
});
