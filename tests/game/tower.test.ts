/**
 * Tower: floors scale with depth, a boss every Nth floor, the generated floor
 * builds a real engine team (exercising the new shaman/ogre monsters), and a win
 * advances the player's highest floor (idempotent).
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { towerDungeon } from "../../src/game/tower";
import { buildEnemyTeam } from "../../src/game/heroes";
import { resolveBattle } from "../../src/engine/index";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const T = DEFAULT_CONFIG.tower;

describe("towerDungeon", () => {
  it("scales enemy level + loot with the floor", () => {
    const f1 = towerDungeon(1, DEFAULT_CONFIG);
    const f6 = towerDungeon(6, DEFAULT_CONFIG);
    expect(f1.enemies[0]!.level).toBe(T.baseLevel);
    expect(f6.enemies[0]!.level).toBe(T.baseLevel + 5 * T.levelPerFloor);
    expect(f6.loot.goldMin).toBeGreaterThan(f1.loot.goldMin);
    expect(f1.enemies.length).toBe(T.enemyCount);
  });

  it("fields the boss every Nth floor only", () => {
    const boss = towerDungeon(T.bossEvery, DEFAULT_CONFIG);
    expect(boss.name).toContain("Boss");
    expect(boss.enemies.some((e) => e.heroId === T.boss)).toBe(true);
    const normal = towerDungeon(1, DEFAULT_CONFIG);
    expect(normal.enemies.some((e) => e.heroId === T.boss)).toBe(false);
  });

  it("builds a real engine team incl. the new monsters and resolves", () => {
    const floor = towerDungeon(T.bossEvery, DEFAULT_CONFIG); // boss floor → ogre present
    const team = buildEnemyTeam(floor.enemies, DEFAULT_CONFIG);
    expect(team).toHaveLength(T.enemyCount);
    const battle = resolveBattle({ allies: team, enemies: team, seed: "tower-smoke" });
    expect(["win", "lose", "draw"]).toContain(battle.outcome);
  });
});

describe("Tower service", () => {
  // The Tower is closed in the shipped config (see the block below); these
  // tests are about how a climb works once it is open.
  function setup(config = { ...DEFAULT_CONFIG, tower: { ...DEFAULT_CONFIG.tower, open: true } }) {
    const accounts = new InMemoryAccountRepository();
    const svc = new GameService({ notify: new NotificationStore(50),
      accounts,
      idempotency: new InMemoryIdempotencyStore<unknown>(),
      clock: fixedClock(NOW),
      config,
      officialScenes: NO_SCENES,
    });
    accounts.save(createAccount("demo", NOW, DEFAULT_CONFIG, referenceTeam(), "Player"));
    return { accounts, svc };
  }

  it("starts the next floor + spends energy; a win advances towerFloor (idempotent)", () => {
    const { accounts, svc } = setup();
    const energy0 = accounts.get("demo")!.energy;
    const started = svc.startTowerBattle({ accountId: "demo", battleId: "t1" });
    expect(started.floor).toBe(1);
    expect(accounts.get("demo")!.energy).toBe(energy0 - DEFAULT_CONFIG.tower.energyCost);

    expect(svc.advanceTower({ accountId: "demo", floor: 1 }).towerFloor).toBe(1);
    expect(svc.advanceTower({ accountId: "demo", floor: 1 }).towerFloor).toBe(1); // no double-advance
    expect(accounts.get("demo")!.towerFloor).toBe(1);
  });

  // the world map keeps the Tower's island locked (it has no
  // unlock rule yet), but POST /api/tower/battle had no gate at all - a new
  // account with a team and energy climbed it. Closed on the server until the
  // chapter progression decides when it opens.
  it("is closed in the shipped config: no battle starts, no energy is spent, the floor stays", () => {
    const { accounts, svc } = setup(DEFAULT_CONFIG);
    const energy0 = accounts.get("demo")!.energy;
    let code: string | undefined;
    try {
      svc.startTowerBattle({ accountId: "demo", battleId: "t-closed" });
    } catch (err) {
      code = (err as { code?: string }).code;
    }
    expect(code).toBe("TOWER_LOCKED");
    expect(accounts.get("demo")!.energy).toBe(energy0);
    expect(accounts.get("demo")!.towerFloor).toBe(0);
  });
});
