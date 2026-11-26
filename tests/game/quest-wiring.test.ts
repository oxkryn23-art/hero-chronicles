/**
 * The quest kinds added 2026-09-25, each driven through the REAL server path
 * that is meant to feed it — not through recordQuestProgress directly. A kind
 * whose event is never fired would still pass a unit test of advanceBy; these
 * fail instead, because the progress they read can only come from the path.
 *
 * Every quest here has a target far above anything the test reaches, so the
 * numbers read back are the raw counts, never a clamp.
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { CasualPvpService, type CasualSettlement } from "../../src/game/pvp-casual";
import { LivePvpService } from "../../src/game/pvp-live";
import { GoodsShopService } from "../../src/game/goodsShop";
import { DailyShopService } from "../../src/game/dailyShop";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock, type Clock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { settleRun } from "../../src/game/run";
import { grantGear } from "../../src/game/gear";
import { QUEST_VISIT_PLACES } from "../../src/game/quest";
import type { Account, GameConfig, QuestDef, QuestObjectiveKind } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const BIG = 1_000_000;

/** One daily quest per new kind, id = the kind (plus a second "visit" place). */
const KINDS: QuestObjectiveKind[] = [
  "defeat-enemies", "defeat-boss", "play-pvp", "win-pvp", "buy-item",
  "upgrade-gear", "unlock-spell", "sacrifice-heroes", "sell-heroes",
];
const QUESTS: QuestDef[] = [
  ...KINDS.map((kind) => ({ id: kind, description: kind, objective: { kind, target: BIG }, reward: { gold: 1 } })),
  { id: "visit-shop", description: "shop", objective: { kind: "visit", target: BIG, place: "shop" }, reward: { gold: 1 } },
];
// the Arena's minigames off: these matches are played on a fixed clock, which never reaches a reveal
const CONFIG: GameConfig = {
  ...DEFAULT_CONFIG,
  quests: { ...DEFAULT_CONFIG.quests, daily: QUESTS, weekly: [], monthly: [] },
  pvp: { ...DEFAULT_CONFIG.pvp, minigame: { ...DEFAULT_CONFIG.pvp.minigame, enabled: false } },
};

const progress = (accounts: InMemoryAccountRepository, accountId: string, questId: string): number =>
  accounts.get(accountId)!.dailyQuests[questId]?.progress ?? 0;

function player(accounts: InMemoryAccountRepository, id = "p1", prep?: (a: Account) => void): Account {
  const a = createAccount(id, NOW, CONFIG, referenceTeam(), id);
  a.playerLevel = 30;
  a.tutorialDone = true; // the Arena's gate (arenaGate.ts)
  a.gold = 1_000_000;
  a.energy = 500;
  prep?.(a);
  accounts.save(a);
  return accounts.get(id)!;
}

function game(accounts = new InMemoryAccountRepository()) {
  const service = new GameService({ notify: new NotificationStore(50),
    accounts,
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: fixedClock(NOW),
    config: CONFIG,
    officialScenes: NO_SCENES,
  });
  return { accounts, service };
}

describe("PvE battles feed defeat-enemies and defeat-boss", () => {
  const settle = (account: Account, dungeonId: string, outcome: "win" | "lose") =>
    settleRun({
      account, dungeon: CONFIG.dungeons[dungeonId]!, outcome,
      participantIds: account.activeTeam, lootSeed: "seed", now: NOW, config: CONFIG,
    });
  const enemiesIn = (dungeonId: string) => {
    const d = CONFIG.dungeons[dungeonId]!;
    return [d.enemies, ...(d.stages ?? [])].reduce((n, w) => n + w.length, 0);
  };
  const boss = CONFIG.progression.chapters[0]!.bossDungeonId;

  it("a win counts every enemy of every wave; a loss counts none", () => {
    const { accounts } = game();
    const a = player(accounts);
    settle(a, "nelychbo-1", "win");
    settle(a, "nelychbo-1", "lose");
    accounts.save(a);
    expect(enemiesIn("nelychbo-1")).toBeGreaterThan(1); // stages included, or this proves little
    expect(progress(accounts, "p1", "defeat-enemies")).toBe(enemiesIn("nelychbo-1"));
  });

  // nelychbo-1 has stages and is NOT a boss: the boss is what a chapter names.
  it("only the chapter's boss dungeon counts as a boss, and only on a win", () => {
    const { accounts } = game();
    const a = player(accounts);
    settle(a, "nelychbo-1", "win");
    settle(a, boss, "lose");
    expect(a.dailyQuests["defeat-boss"]?.progress ?? 0).toBe(0);
    settle(a, boss, "win");
    expect(a.dailyQuests["defeat-boss"]!.progress).toBe(1);
  });
});

describe("PvP feeds play-pvp and win-pvp", () => {
  it("casual: a forfeit is a match played, not a match won", () => {
    const accounts = new InMemoryAccountRepository();
    player(accounts, "p1", (a) => (a.activeTeam = [a.heroes[0]!.instanceId]));
    const casual = new CasualPvpService({
      minigameReview: () => {}, arenaScenes: null,
      accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock: fixedClock(NOW), config: CONFIG,
    });
    const m = casual.start("p1", "easy");
    casual.forfeit(m.matchId, "p1");
    expect(progress(accounts, "p1", "play-pvp")).toBe(1);
    expect(progress(accounts, "p1", "win-pvp")).toBe(0);
  });

  it("casual: a won match counts as a win", () => {
    const accounts = new InMemoryAccountRepository();
    // A mirror scaled down to level 1 against level-30 heroes: a win for sure,
    // so the test is about the quest and not about the fight.
    player(accounts, "p1", (a) => {
      for (const h of a.heroes) h.level = 30;
    });
    const weak: GameConfig = {
      ...CONFIG,
      pvp: {
        ...CONFIG.pvp,
        casual: {
          ...CONFIG.pvp.casual,
          difficulties: CONFIG.pvp.casual.difficulties.map((d) => ({ ...d, levelScale: 0.01 })),
        },
      },
    };
    const casual = new CasualPvpService({
      minigameReview: () => {}, arenaScenes: null,
      accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock: fixedClock(NOW), config: weak,
    });
    let view = casual.start("p1", "easy");
    for (let i = 0; i < 300 && view.state.status === "awaiting"; i++) {
      const s = view.state;
      view = casual.act(view.matchId, "p1", { skillId: s.availableSkills[0]!.id, targetId: s.enemies.find((u) => u.alive)!.id });
    }
    if (view.state.status !== "finished") throw new Error("the match did not finish");
    expect(view.state.result.outcome).toBe("win");
    expect(progress(accounts, "p1", "play-pvp")).toBe(1);
    expect(progress(accounts, "p1", "win-pvp")).toBe(1);
  });

  function ranked(config: GameConfig = CONFIG) {
    let t = NOW;
    const clock: Clock = { now: () => t };
    const accounts = new InMemoryAccountRepository();
    // A mesna mirror: his autoattack is plain damage (no DoT, no debuff), so a
    // match played on autoattacks is still running at minTurnsForReward and the
    // forfeit decides it. The reference team's first hero (dagerna) bleeds on
    // her autoattack since the 2026-10-05 kits, and her mirror ended earlier.
    for (const id of ["p1", "p2"]) {
      player(accounts, id, (a) => {
        a.heroes.push({ instanceId: `${id}-mesna`, heroId: "mesna", level: a.heroes[0]!.level, xp: 0, unlockedSpells: 1 });
        a.activeTeam = [`${id}-mesna`];
      });
    }
    const live = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock, config: { ...config, pvp: { ...config.pvp, live: { ...config.pvp.live, pickMs: 0 } } } });
    live.joinQueue("p1");
    let matchId = live.joinQueue("p2").match!.matchId;
    const rematch = () => {
      live.joinQueue("p1");
      matchId = live.joinQueue("p2").match!.matchId;
      return matchId;
    };
    const play = (turns: number) => {
      for (let i = 0; i < 400; i++) {
        const v = live.poll("p1").match!;
        if (v.state!.status !== "awaiting" || v.state!.turn - 1 >= turns) return;
        const actor = v.yourTurn ? "p1" : "p2";
        const mine = live.poll(actor).match!;
        if (mine.state!.status !== "awaiting") return;
        const foes = mine.youSide === "ally" ? mine.state!.enemies : mine.state!.allies;
        t += 5_000; // a move's worth of the server's time: a fight is a minute, not 2 s (minFightMs)
        live.act(matchId, actor, { skillId: mine.state!.availableSkills[0]!.id, targetId: (foes.find((u) => u.alive) ?? foes[0]!).id });
      }
    };
    return { accounts, live, get matchId() { return matchId; }, play, rematch, advance: (ms: number) => (t += ms) };
  }

  // Win-trading: two accounts forfeiting at once to each other would farm
  // every PvP quest with no fight. A match cut short counts for nothing.
  it("ranked: a match cut short counts for neither side", () => {
    const { accounts, live, matchId } = ranked();
    live.forfeit(matchId, "p1");
    for (const id of ["p1", "p2"]) {
      expect(progress(accounts, id, "play-pvp")).toBe(0);
      expect(progress(accounts, id, "win-pvp")).toBe(0);
    }
  });

  it("ranked: a real match counts as played for both and won for the winner", () => {
    const { accounts, live, matchId, play } = ranked();
    play(CONFIG.pvp.live.minTurnsForReward);
    // The forfeit is what decides it: the match must still be running here.
    expect(live.poll("p1").match!.state!.status).toBe("awaiting");
    live.forfeit(matchId, "p1"); // p2 wins
    expect(progress(accounts, "p1", "play-pvp")).toBe(1);
    expect(progress(accounts, "p2", "play-pvp")).toBe(1);
    expect(progress(accounts, "p1", "win-pvp")).toBe(0);
    expect(progress(accounts, "p2", "win-pvp")).toBe(1);
  });

  // The same verdict as the rewards: a win the win-trading cap left unpaid is
  // a match played, not a match won.
  it("ranked: a win past the per-opponent cap counts as played only", () => {
    const capped: GameConfig = { ...CONFIG, pvp: { ...CONFIG.pvp, live: { ...CONFIG.pvp.live, maxRewardedWinsPerPairPerDay: 1 } } };
    const r = ranked(capped);
    r.play(capped.pvp.live.minTurnsForReward);
    r.live.forfeit(r.matchId, "p1"); // p2's first win: paid
    r.rematch();
    r.play(capped.pvp.live.minTurnsForReward);
    r.live.forfeit(r.matchId, "p1"); // p2's second win over p1 today: over the cap
    expect(progress(r.accounts, "p2", "play-pvp")).toBe(2);
    expect(progress(r.accounts, "p2", "win-pvp")).toBe(1);
  });
});

describe("buying anything feeds buy-item", () => {
  it("gold (autoplay unlock) and Arena Points both count", () => {
    const { accounts, service } = game();
    player(accounts, "p1", (a) => (a.arenaPoints = 1000));
    service.unlockAutoplay({ accountId: "p1" });
    service.buyArenaItem("p1", CONFIG.pvp.arenaShop[0]!.item, "arena-req-0001");
    expect(progress(accounts, "p1", "buy-item")).toBe(2);
  });

  it("a shop purchase counts: the goods shop and a Daily Shop card; a refresh does not", () => {
    const accounts = new InMemoryAccountRepository();
    player(accounts, "p1", (a) => (a.gold = 10_000_000));
    new GoodsShopService({ accounts, clock: fixedClock(NOW), config: CONFIG }).buy("p1", "premiumScroll", "req-scroll-1");
    const daily = new DailyShopService({ accounts, clock: fixedClock(NOW), config: CONFIG, showcase: true });
    // Most shelves have a card on sale; refresh until one is buyable.
    let card = daily.shelf("p1").offers.find((o) => !o.soldOut);
    for (let i = 0; !card && i < 5; i++) card = daily.refresh("p1", `req-refresh-${i}`).offers.find((o) => !o.soldOut);
    daily.buy("p1", card!.id, "req-daily-1");
    expect(progress(accounts, "p1", "buy-item")).toBe(2);
    daily.refresh("p1", "req-refresh-after");
    expect(progress(accounts, "p1", "buy-item")).toBe(2);
  });

  // A refused purchase is not a purchase.
  it("a refused buy counts nothing", () => {
    const { accounts, service } = game();
    player(accounts, "p1", (a) => (a.arenaPoints = 0));
    expect(() => service.buyArenaItem("p1", CONFIG.pvp.arenaShop[0]!.item, "arena-req-0002")).toThrow();
    expect(progress(accounts, "p1", "buy-item")).toBe(0);
  });
});

describe("gear, spells and the sacrifice hall", () => {
  it("each Upgrade-building roll counts: an enhance, a rarity roll, a failure too", () => {
    const { accounts, service } = game();
    const a = player(accounts);
    const piece = () => grantGear(a, {
      slot: "weapon", rarity: "common", class: "hunter", requiredLevel: 1,
      itemId: "weapon-hunter-1", substats: [{ stat: "atk", percent: false, value: 100 }],
    }, CONFIG).id;
    const kept = piece();
    const staked = piece();
    const { iron, rekin } = CONFIG.gear.upgrade.materials;
    a.inventory.items[iron] = 100;
    a.inventory.items[rekin] = 100;
    accounts.save(a);
    service.enhanceGear({ accountId: "p1", gearId: kept, upgradeId: "u1" });
    service.enhanceGear({ accountId: "p1", gearId: kept, upgradeId: "u2" });
    // a rarity roll counts whether the piece survives it or not
    service.upgradeRarity({ accountId: "p1", gearId: staked, upgradeId: "u3" });
    // a retried request is one roll, and one tick
    service.enhanceGear({ accountId: "p1", gearId: kept, upgradeId: "u2" });
    expect(progress(accounts, "p1", "upgrade-gear")).toBe(3);
  });

  it("a spell unlock counts, once per unlock id", () => {
    const { accounts, service } = game();
    const a = player(accounts, "p1", (x) => {
      x.heroes[0]!.level = 30;
      x.heroes[0]!.unlockedSpells = 1;
    });
    const instanceId = a.heroes[0]!.instanceId;
    service.unlockSpell({ accountId: "p1", unlockId: "u1", instanceId });
    service.unlockSpell({ accountId: "p1", unlockId: "u1", instanceId }); // a retry of the same unlock
    expect(progress(accounts, "p1", "unlock-spell")).toBe(1);
  });

  it("sacrifice and sell count each hero they take", () => {
    const { accounts, service } = game();
    const a = player(accounts, "p1", (x) => {
      for (const id of ["f1", "f2", "f3", "s1", "s2"]) {
        x.heroes.push({ instanceId: id, heroId: "goblin", level: 1, xp: 0, unlockedSpells: 1 });
      }
    });
    service.fuseHeroes({ accountId: "p1", targetId: a.heroes[0]!.instanceId, fodderIds: ["f1", "f2", "f3"] });
    service.sellHeroes({ accountId: "p1", heroIds: ["s1", "s2"] });
    expect(progress(accounts, "p1", "sacrifice-heroes")).toBe(3);
    expect(progress(accounts, "p1", "sell-heroes")).toBe(2);
  });
});

describe("visits", () => {
  it("counts a visit to the quest's own place only", () => {
    const { accounts, service } = game();
    player(accounts);
    service.recordVisit({ accountId: "p1", place: "guild" });
    expect(progress(accounts, "p1", "visit-shop")).toBe(0);
    service.recordVisit({ accountId: "p1", place: "shop" });
    expect(progress(accounts, "p1", "visit-shop")).toBe(1);
  });

  // The visit is the client's word; the closed list keeps it to screens.
  it("refuses a place that is not on the list", () => {
    const { accounts, service } = game();
    player(accounts);
    expect(() => service.recordVisit({ accountId: "p1", place: "anything-at-all" })).toThrow(/unknown place/);
  });
});

describe("the default quest config", () => {
  const all = [...DEFAULT_CONFIG.quests.daily, ...DEFAULT_CONFIG.quests.weekly, ...DEFAULT_CONFIG.quests.monthly];

  it("has unique ids", () => {
    expect(new Set(all.map((q) => q.id)).size).toBe(all.length);
  });

  // A typo in `place` or `dungeonId` is a quest nobody can ever finish, and
  // nothing else would say so.
  it("names only places and dungeons that exist", () => {
    for (const q of all) {
      if (q.objective.kind === "visit") expect(QUEST_VISIT_PLACES, q.id).toContain(q.objective.place);
      if (q.objective.kind === "win-dungeon") expect(DEFAULT_CONFIG.dungeons[q.objective.dungeonId ?? ""], q.id).toBeDefined();
      expect(q.objective.target, q.id).toBeGreaterThan(0);
    }
  });
});
