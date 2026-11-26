/**
 * The run pipeline: energy is spent on win AND loss, wins grant audited loot,
 * validation fails cleanly without mutating state, and the whole thing is
 * deterministic (server-derived seeds).
 */

import { describe, it, expect } from "vitest";
import { runDungeon, startRun, settleRun } from "../../src/game/run";
import { resolveBattle } from "../../src/engine/index";
import { DEFAULT_CONFIG, createAccount, referenceTeam, DUNGEON_ENERGY } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import type { Account, GameConfig } from "../../src/game/types";
import { seedFor } from "../../src/game/seed";

const NOW = 1_000_000;
// Roster unification (2026-08-28): matches createAccount()'s new default starters.
const STARTER = ["h-dagerna", "h-lena", "h-flena"];

function freshAccount(): Account {
  return createAccount("p1", NOW, undefined, referenceTeam());
}

describe("runDungeon — happy path", () => {
  it("spends energy, wins, and grants audited loot", () => {
    const account = freshAccount();
    const startEnergy = account.energy;

    const result = runDungeon({
      account, dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER,
      runId: "r1", now: NOW, config: DEFAULT_CONFIG,
    });

    expect(result.outcome).toBe("win");
    expect(result.energySpent).toBe(DUNGEON_ENERGY.normal);
    expect(account.energy).toBe(startEnergy - DUNGEON_ENERGY.normal);
    expect(result.rewards.gold).toBeGreaterThan(0);
    expect(account.gold).toBe(result.rewards.gold);
    expect(result.dropLog.some((e) => e.kind === "gold")).toBe(true);
    expect(account.runCounter).toBe(1);
    // A web win counts toward the quick-play unlock.
    expect(account.dungeonWins["nelychbo-1"]).toBe(1);
    // Battle log is the full engine audit trail.
    expect(result.battle.log[0]!.type).toBe("battle-start");
  });

  it("is deterministic (same server state => same result)", () => {
    const a = runDungeon({ account: freshAccount(), dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, runId: "r1", now: NOW, config: DEFAULT_CONFIG });
    const b = runDungeon({ account: freshAccount(), dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, runId: "r1", now: NOW, config: DEFAULT_CONFIG });
    expect(a.battle.log).toEqual(b.battle.log);
    expect(a.rewards).toEqual(b.rewards);
    expect(a.seeds).toEqual(b.seeds);
  });

  it("a gear drop carries the new 6-slot/class/multi-substat shape, requiredLevel from the dungeon's toughest wave", () => {
    // Force a drop so the test doesn't depend on the 35%-chance roll.
    const alwaysDrop: GameConfig = { ...DEFAULT_CONFIG, gear: { ...DEFAULT_CONFIG.gear, dropChance: 100 } };
    const result = runDungeon({
      account: freshAccount(), dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER,
      runId: "r1", now: NOW, config: alwaysDrop,
    });
    const gear = result.rewards.gear[0];
    expect(gear).toBeDefined();
    expect(["weapon", "armor", "boots", "gloves", "helmet", "ring"]).toContain(gear!.slot);
    expect(["mage", "hunter", "warrior", "cleric"]).toContain(gear!.class);
    // requiredLevel tracks the dungeon's toughest enemy across ALL waves, so it
    // is read from the config rather than hardcoded — balance tuning moves these
    // levels, and this test is about the gear SHAPE, not the tutorial's numbers.
    const d = DEFAULT_CONFIG.dungeons["nelychbo-1"]!;
    const toughest = Math.max(...[d.enemies, ...(d.stages ?? [])].flat().map((e) => e.level));
    // ...never below the level its rarity requires.
    const expected = Math.max(toughest, DEFAULT_CONFIG.gear.requiredLevelByRarity[gear!.rarity]);
    expect(gear!.requiredLevel).toBe(expected);
    expect(gear!.substats.length).toBeGreaterThanOrEqual(1);
    const logEntry = result.dropLog.find((e) => e.kind === "gear");
    expect(logEntry).toMatchObject({ kind: "gear", class: gear!.class, requiredLevel: expected, itemId: gear!.itemId });
  });
});

describe("runDungeon — loss still costs energy", () => {
  const brutal: GameConfig = {
    ...DEFAULT_CONFIG,
    dungeons: {
      ...DEFAULT_CONFIG.dungeons,
      nightmare: {
        id: "nightmare", name: "Nightmare", energyCost: 10,
        // Roster unification, Phase 2 (2026-08-28): "orc"/"knight" were
        // removed (see config.ts's own HEROES comment) — gargoyle/dagerna
        // instead, same test intent (a hopeless mismatch).
        enemies: [
          { heroId: "gargoyle", level: 20 },
          { heroId: "gargoyle", level: 20 },
          { heroId: "gargoyle", level: 20 },
        ],
        loot: { goldMin: 999, goldMax: 999, scrollChance: 100, items: [] },
        rewardXp: 500,
        heroXp: 500,
      },
    },
  };

  it("spends energy and grants nothing on a loss", () => {
    // A single level-1 hero vs three level-20 gargoyles -> certain loss.
    const account = createAccount("weak", NOW, brutal, [
      { instanceId: "h1", heroId: "dagerna", level: 1, xp: 0, unlockedSpells: 1 },
    ]);
    const startEnergy = account.energy;

    const result = runDungeon({
      account, dungeonId: "nightmare", teamHeroInstanceIds: ["h1"],
      runId: "r1", now: NOW, config: brutal,
    });

    expect(result.outcome).toBe("lose");
    expect(account.energy).toBe(startEnergy - 10);
    expect(result.rewards.gold).toBe(0);
    expect(account.gold).toBe(0);
    expect(result.dropLog).toEqual([]);
    expect(account.runCounter).toBe(1);
    // A loss does NOT count toward the quick-play unlock.
    expect(account.dungeonWins["nightmare"] ?? 0).toBe(0);
  });
});

describe("runDungeon — validation never mutates state", () => {
  function expectRejected(mutate: (a: Account) => void, code: string, teamOrDungeon: Partial<{ dungeonId: string; team: string[] }> = {}) {
    const account = freshAccount();
    mutate(account);
    const before = { energy: account.energy, gold: account.gold, runCounter: account.runCounter };
    try {
      runDungeon({
        account,
        dungeonId: teamOrDungeon.dungeonId ?? "nelychbo-1",
        teamHeroInstanceIds: teamOrDungeon.team ?? STARTER,
        runId: "r1", now: NOW, config: DEFAULT_CONFIG, // now == anchor: no regen
      });
      throw new Error("expected RunError");
    } catch (err) {
      expect(err).toBeInstanceOf(RunError);
      expect((err as RunError).code).toBe(code);
    }
    expect(account.energy).toBe(before.energy);
    expect(account.gold).toBe(before.gold);
    expect(account.runCounter).toBe(before.runCounter);
  }

  it("rejects an unknown dungeon", () => expectRejected(() => {}, "UNKNOWN_DUNGEON", { dungeonId: "nope" }));
  it("rejects an empty team", () => expectRejected(() => {}, "EMPTY_TEAM", { team: [] }));
  it("rejects an oversized team", () =>
    expectRejected(() => {}, "TEAM_TOO_LARGE", { team: ["h-knight", "h-cleric", "h-rogue", "h-knight", "h-cleric"] }));
  it("rejects an unowned hero", () => expectRejected(() => {}, "UNOWNED_HERO", { team: ["h-ghost"] }));
  it("rejects a duplicate hero (anti-glitch)", () =>
    expectRejected(() => {}, "DUPLICATE_HERO", { team: ["h-knight", "h-knight"] }));
  it("rejects when energy is insufficient", () =>
    expectRejected((a) => { a.energy = 0; a.energyUpdatedAt = NOW; }, "NOT_ENOUGH_ENERGY"));
});

describe("startRun / settleRun split (backs both auto and manual)", () => {
  const start = (account: Account) =>
    startRun({ account, dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, now: NOW, config: DEFAULT_CONFIG });

  it("startRun commits energy + runCounter + seeds, but no rewards yet", () => {
    const account = freshAccount();
    const startEnergy = account.energy;
    const started = start(account);

    expect(account.energy).toBe(startEnergy - DUNGEON_ENERGY.normal); // energy spent up front
    expect(account.runCounter).toBe(1); // nonce consumed at start
    expect(account.gold).toBe(0); // no loot until settle
    // pre-increment nonce: the seed is keyed on run 0 (seed.ts; a keyed hash, so
    // compared against the same derivation rather than read as text)
    expect(started.seeds.loot).toBe(seedFor(DEFAULT_CONFIG.seedSalt, account.id, "run", 0, "loot"));
    expect(started.battleInput.seed).toBe(started.seeds.battle);
    expect(started.energySpent).toBe(DUNGEON_ENERGY.normal);
  });

  it("settleRun grants loot on a win", () => {
    const account = freshAccount();
    const started = start(account);
    const settled = settleRun({
      account, dungeon: started.dungeon, outcome: "win",
      participantIds: started.participantIds, lootSeed: started.seeds.loot,
      now: NOW, config: DEFAULT_CONFIG,
    });
    expect(settled.rewards.gold).toBeGreaterThan(0);
    expect(account.gold).toBe(settled.rewards.gold);
  });

  it("settleRun grants nothing on a loss but still records the run", () => {
    const account = freshAccount();
    const started = start(account);
    const goldAfterStart = account.gold;
    const settled = settleRun({
      account, dungeon: started.dungeon, outcome: "lose",
      participantIds: started.participantIds, lootSeed: started.seeds.loot,
      now: NOW, config: DEFAULT_CONFIG,
    });
    expect(settled.rewards.gold).toBe(0);
    expect(account.gold).toBe(goldAfterStart);
  });

  it("start -> resolve -> settle is identical to monolithic runDungeon", () => {
    const mono = runDungeon({
      account: freshAccount(), dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER,
      runId: "r1", now: NOW, config: DEFAULT_CONFIG,
    });

    const account = freshAccount();
    const started = start(account);
    const battle = resolveBattle(started.battleInput);
    const settled = settleRun({
      account, dungeon: started.dungeon, outcome: battle.outcome,
      participantIds: started.participantIds, lootSeed: started.seeds.loot,
      now: NOW, config: DEFAULT_CONFIG,
    });

    expect(battle.log).toEqual(mono.battle.log);
    expect(settled.rewards).toEqual(mono.rewards);
    expect(account.gold).toBe(mono.rewards.gold);
  });
});
