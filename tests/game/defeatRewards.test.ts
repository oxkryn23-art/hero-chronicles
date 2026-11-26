/**
 * What a lost PvE fight pays (config.defeatShare): a share of the win's gold
 * (its average roll) and XP - the player's and each fighting hero's - counted
 * and granted by the SERVER, never loot, and nothing inside the tutorial.
 *
 * The fractions and the dungeon here are this file's own, unlike anything in
 * the config: 0.37 of the gold and 0.13 of the XP, on a dungeon whose gold,
 * player XP and hero XP are all different numbers. A share taken of the wrong
 * base, the wrong fraction, a rolled gold, or a client-side copy of the 0.2
 * default all come out as some other number.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { settleRun } from "../../src/game/run";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { Account, DungeonDef, GameConfig } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1;
const BASE = DEFAULT_CONFIG.dungeons["nelychbo-2"]!;
/** Gold 1000..1300 (a win's average 1150), player XP 700, hero XP 300; and
 *  every drop certain on a win, so a loss that rolled loot would show it. */
const DUNGEON: DungeonDef = {
  ...BASE,
  loot: { goldMin: 1000, goldMax: 1300, scrollChance: 100, items: [{ itemId: "mat-ore", chance: 100 }] },
  rewardXp: 700,
  heroXp: 300,
};
const CONFIG: GameConfig = {
  ...DEFAULT_CONFIG,
  defeatShare: { goldFrac: 0.37, xpFrac: 0.13 },
  gear: { ...DEFAULT_CONFIG.gear, dropChance: 100 },
  dungeons: { ...DEFAULT_CONFIG.dungeons, [DUNGEON.id]: DUNGEON },
};
// floor(1150 * 0.37) = floor(425.5); floor(700 * 0.13) = floor(91.00000000000001); floor(300 * 0.13) = floor(39)
const GOLD = 425;
const PLAYER_XP = 91;
const HERO_XP = 39;

function player(tutorialDone: boolean): Account {
  const a = createAccount("p1", NOW, CONFIG, referenceTeam(1));
  a.tutorialDone = tutorialDone;
  return a;
}

function serviceWith(a: Account) {
  const accounts = new InMemoryAccountRepository();
  accounts.save(a);
  const service = new GameService({ notify: new NotificationStore(50),
    accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: CONFIG,
    officialScenes: NO_SCENES,
  });
  return { service, accounts };
}

function settleLoss(service: GameService, a: Account, outcome: "lose" | "draw" = "lose", battleId = "b1") {
  return service.settleManualBattle({
    accountId: a.id, dungeonId: DUNGEON.id, outcome, teamHeroInstanceIds: a.activeTeam,
    lootSeed: "defeat-rewards", energySpent: 6, battleId,
  });
}

describe("a lost PvE fight after the tutorial", () => {
  it("pays exactly the configured share of the win's gold and XP, on the account", () => {
    const a = player(true);
    const { service, accounts } = serviceWith(a);
    const s = settleLoss(service, a);

    expect(s.rewards.gold).toBe(GOLD);
    expect(s.rewards.xp).toBe(PLAYER_XP);
    expect(s.heroXp.map((h) => h.xp)).toEqual(a.activeTeam.map(() => HERO_XP));

    const after = accounts.get("p1")!;
    expect(after.gold - a.gold).toBe(GOLD);
    // No level-up at these amounts, so the XP lands whole where it was counted.
    expect(s.playerLevelUps).toEqual([]);
    expect(after.playerXp - a.playerXp).toBe(PLAYER_XP);
    for (const id of a.activeTeam) {
      const before = a.heroes.find((h) => h.instanceId === id)!;
      const now = after.heroes.find((h) => h.instanceId === id)!;
      expect(now.xp - before.xp).toBe(HERO_XP);
    }
  });

  it("only the heroes who fought take hero XP", () => {
    const a = player(true);
    const bench = a.heroes.find((h) => !a.activeTeam.includes(h.instanceId));
    const { service, accounts } = serviceWith(a);
    settleLoss(service, a);
    if (bench) expect(accounts.get("p1")!.heroes.find((h) => h.instanceId === bench.instanceId)!.xp).toBe(bench.xp);
  });

  it("never drops loot: no scroll, no material, no gear - though a win here drops all three", () => {
    const won = player(true);
    const win = settleRun({ account: won, dungeon: DUNGEON, outcome: "win", participantIds: won.activeTeam, lootSeed: "defeat-rewards", now: NOW, config: CONFIG });
    // The control: this dungeon's win really does drop everything.
    expect(win.rewards.scrolls).toBe(1);
    expect(win.rewards.items).toEqual({ "mat-ore": 1 });
    expect(win.rewards.gear).toHaveLength(1);

    const a = player(true);
    const { service, accounts } = serviceWith(a);
    const s = settleLoss(service, a);
    expect(s.rewards.scrolls).toBe(0);
    expect(s.rewards.items).toEqual({});
    expect(s.rewards.gear).toEqual([]);
    expect(s.dropLog).toEqual([{ kind: "gold", amount: GOLD }]);
    const after = accounts.get("p1")!;
    expect(after.inventory.scrolls).toBe(a.inventory.scrolls);
    expect(after.inventory.items).toEqual(a.inventory.items);
    expect(after.gear.length).toBe(a.gear.length);
  });

  it("records no clear and no win", () => {
    const a = player(true);
    const { service, accounts } = serviceWith(a);
    settleLoss(service, a);
    expect(accounts.get("p1")!.dungeonWins[DUNGEON.id] ?? 0).toBe(a.dungeonWins[DUNGEON.id] ?? 0);
  });

  it("a draw is not a win either, and pays the same share", () => {
    const a = player(true);
    const { service } = serviceWith(a);
    expect(settleLoss(service, a, "draw").rewards.gold).toBe(GOLD);
  });

  it("pays once for one battle, however often its settlement is asked for", () => {
    const a = player(true);
    const { service, accounts } = serviceWith(a);
    settleLoss(service, a);
    settleLoss(service, a);
    expect(accounts.get("p1")!.gold - a.gold).toBe(GOLD);
  });
});

describe("a lost fight inside the tutorial", () => {
  it("pays nothing at all - the tutorial sends the player back to fight it again", () => {
    const a = player(false);
    const { service, accounts } = serviceWith(a);
    const s = settleLoss(service, a);
    expect(s.rewards).toEqual({ gold: 0, xp: 0, scrolls: 0, items: {}, gear: [] });
    expect(s.heroXp).toEqual([]);
    const after = accounts.get("p1")!;
    expect(after.gold).toBe(a.gold);
    expect(after.playerXp).toBe(a.playerXp);
    expect(after.heroes.map((h) => h.xp)).toEqual(a.heroes.map((h) => h.xp));
  });
});
