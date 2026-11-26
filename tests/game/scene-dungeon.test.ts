/**
 * scene-dungeon.ts: a published Sprite Lab scene may override which monsters
 * a dungeon fields (and how many), per wave — but never their level, and an
 * unknown heroId never crashes anything, it just drops that one slot.
 * Fallback is per-wave (a wave with no usable scene falls back to config's
 * own wave for that part, independently of every other wave).
 *
 * Also covers the wiring at the GameService layer: a published scene changes
 * the real battle's roster, on every server (the DEV_TOOLS-only `sceneAware`
 * switch is gone since 2026-10-18), and nothing published, or no `location`,
 * leaves the config's own fight.
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { sceneDungeon, type SceneReader } from "../../src/game/scene-dungeon";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";

const NOW = 1_000_000;
// Roster unification (2026-08-28): matches createAccount()'s new default starters.
const STARTER = ["h-dagerna", "h-lena", "h-flena"];
// A LOCAL 3-wave fixture, deliberately not DEFAULT_CONFIG's nelychbo-1.
//
// It used to be the real nelychbo-1, and every balance change broke this file —
// these tests are about the RESOLVER (which wave comes from a scene, which
// falls back to config, how levels are borrowed), not about whatever levels
// the tutorial happens to ship this month. The shape below is the one the
// assertions reason about:
//   wave 1 (enemies):   [{skeleton, 3}]
//   wave 2 (stages[0]): [{skeleton, 3}, {gargoyle, 3}]
//   wave 3 (stages[1]): [{deathknight, 4}]  (boss)
const FOREST1 = {
  ...DEFAULT_CONFIG.dungeons["nelychbo-1"]!,
  enemies: [{ heroId: "skeleton", level: 3 }],
  stages: [
    [{ heroId: "skeleton", level: 3 }, { heroId: "gargoyle", level: 3 }],
    [{ heroId: "deathknight", level: 4 }],
  ],
};

function scenes(map: Record<string, unknown>): SceneReader {
  return { get: (key) => map[key] };
}

describe("sceneDungeon — pure resolver", () => {
  it("returns null when no location is given", () => {
    expect(sceneDungeon(FOREST1, undefined, DEFAULT_CONFIG, scenes({}))).toBeNull();
  });

  it("returns null when this dungeon has no mapped region", () => {
    const unmapped = { ...FOREST1, id: "verdanthia-1" };
    expect(sceneDungeon(unmapped, 1, DEFAULT_CONFIG, scenes({ "nelychbo-1-1": { enemies: [{ id: "witch", slot: 0 }] } }))).toBeNull();
  });

  it("returns null when nothing published covers any wave (pure fallback)", () => {
    expect(sceneDungeon(FOREST1, 1, DEFAULT_CONFIG, scenes({}))).toBeNull();
  });

  it("1:1 scene: builds the wave from the scene, level from config's matching index", () => {
    const result = sceneDungeon(
      FOREST1,
      1,
      DEFAULT_CONFIG,
      scenes({ "nelychbo-1-1": { enemies: [{ id: "witch", slot: 0 }] } }),
    );
    expect(result).not.toBeNull();
    expect(result!.enemies).toEqual([{ heroId: "witch", level: 3 }]); // level from config wave1 slot 0
    // dungeon identity (id/name/energyCost/unlockLevel/loot) is unchanged —
    // only the roster differs.
    expect(result!.id).toBe(FOREST1.id);
    expect(result!.energyCost).toBe(FOREST1.energyCost);
    expect(result!.loot).toBe(FOREST1.loot);
  });

  it("a wave with no published scene falls back to config for THAT wave only", () => {
    // only part 1 published — parts 2 and 3 must fall back to config's own
    // wave2/wave3 independently, not to the whole dungeon collapsing.
    const result = sceneDungeon(
      FOREST1,
      1,
      DEFAULT_CONFIG,
      scenes({ "nelychbo-1-1": { enemies: [{ id: "witch", slot: 0 }] } }),
    );
    expect(result).not.toBeNull();
    expect(result!.enemies).toEqual([{ heroId: "witch", level: 3 }]); // from scene
    expect(result!.stages).toEqual([
      [{ heroId: "skeleton", level: 3 }, { heroId: "gargoyle", level: 3 }], // config wave2, untouched
      [{ heroId: "deathknight", level: 4 }], // config wave3, untouched
    ]);
  });

  it("an unknown heroId drops just that slot — the rest of the wave still builds", () => {
    const result = sceneDungeon(
      FOREST1,
      1,
      DEFAULT_CONFIG,
      scenes({
        "nelychbo-1-1": {
          enemies: [
            { id: "witch", slot: 0 },
            { id: "not-a-real-hero-id", slot: 1 },
            { id: "gargoyle", slot: 2 },
          ],
        },
      }),
    );
    expect(result).not.toBeNull();
    expect(result!.enemies).toEqual([
      { heroId: "witch", level: 3 },
      { heroId: "gargoyle", level: 3 }, // config wave1 has no slot 2 -> falls back to slot 0's level
    ]);
  });

  it("if EVERY figure in every wave is unknown/unpublished, nothing differs from config: null", () => {
    // wave1's only figure is invalid, waves 2/3 have no scene at all — every
    // wave falls back to config, so nothing ACTUALLY came from a scene.
    // Correct result is null (use the plain dungeon), not a rebuilt-but-
    // identical clone.
    const result = sceneDungeon(
      FOREST1,
      1,
      DEFAULT_CONFIG,
      scenes({ "nelychbo-1-1": { enemies: [{ id: "nope", slot: 0 }] } }),
    );
    expect(result).toBeNull();
  });

  it("an unknown figure in wave1 alongside a REAL scene on wave2: wave1 falls back, wave2 comes from the scene", () => {
    const result = sceneDungeon(
      FOREST1,
      1,
      DEFAULT_CONFIG,
      scenes({
        "nelychbo-1-1": { enemies: [{ id: "nope", slot: 0 }] }, // all-invalid -> falls back
        "nelychbo-1-2": { enemies: [{ id: "witch", slot: 0 }] }, // real -> used
      }),
    );
    expect(result).not.toBeNull(); // wave2 DID come from a scene, so this is no longer a no-op
    expect(result!.enemies).toEqual(FOREST1.enemies); // wave1: fell back to config
    expect(result!.stages![0]).toEqual([{ heroId: "witch", level: 3 }]); // wave2: from the scene
    expect(result!.stages![1]).toEqual(FOREST1.stages![1]); // wave3: unpublished -> config
  });

  it("scene has MORE figures than config: extras get level from config's slot 0", () => {
    const result = sceneDungeon(
      FOREST1,
      1,
      DEFAULT_CONFIG,
      scenes({
        "nelychbo-1-1": {
          enemies: [
            { id: "witch", slot: 0 }, // config wave1 slot0 = level 3
            { id: "witch", slot: 1 }, // config wave1 has no slot1 -> falls back to slot0 (3)
            { id: "skeleton", slot: 2 },
            { id: "skeleton", slot: 3 },
          ],
        },
      }),
    );
    expect(result).not.toBeNull();
    expect(result!.enemies).toEqual([
      { heroId: "witch", level: 3 },
      { heroId: "witch", level: 3 },
      { heroId: "skeleton", level: 3 },
      { heroId: "skeleton", level: 3 },
    ]);
  });

  it("scene has FEWER figures than config: the unmatched config slots simply don't appear", () => {
    // config wave2 has 2 enemies (skeleton, gargoyle); scene places only 1
    const result = sceneDungeon(
      FOREST1,
      1,
      DEFAULT_CONFIG,
      scenes({
        "nelychbo-1-2": { enemies: [{ id: "witch", slot: 0 }] },
      }),
    );
    expect(result).not.toBeNull();
    expect(result!.enemies).toEqual(FOREST1.enemies); // wave1 unpublished -> config
    expect(result!.stages![0]).toEqual([{ heroId: "witch", level: 3 }]); // NOT padded back to 2
    expect(result!.stages![1]).toEqual(FOREST1.stages![1]); // wave3 unpublished -> config
  });

  it("falls back to the dungeon's first enemy level when config has zero enemies for that wave at all", () => {
    // a dungeon with an EMPTY wave1 in config, so levelForSlot has no config
    // entry to read at all (not even slot 0) -> the dungeon's first enemy,
    // then 1. Dungeons have no unlockLevel since 2026-10-11 (stageGate.ts).
    const { stages: _s, ...forest1WithoutStages } = FOREST1;
    const bare = { ...forest1WithoutStages, enemies: [], stages: [[{ heroId: "zombie", level: 9 }]] };
    const result = sceneDungeon(bare, 1, DEFAULT_CONFIG, scenes({ "nelychbo-1-1": { enemies: [{ id: "witch", slot: 0 }] } }));
    expect(result).not.toBeNull();
    expect(result!.enemies).toEqual([{ heroId: "witch", level: 9 }]);
  });

  it("real live data reproduced: 4-figure scene (2 zombie art + 2 skeleton) against config's real 1-enemy wave1", () => {
    // Exactly the shape fetched from the running app's own /api/official-scenes
    // for nelychbo-1-1 while diagnosing the original bug.
    const result = sceneDungeon(
      FOREST1,
      1,
      DEFAULT_CONFIG,
      scenes({
        "nelychbo-1-1": {
          enemies: [
            { id: "zombie", slot: 0 },
            { id: "zombie", slot: 1 },
            { id: "skeleton", slot: 2 },
            { id: "skeleton", slot: 3 },
          ],
        },
      }),
    );
    expect(result).not.toBeNull();
    expect(result!.enemies).toHaveLength(4); // config only ever had 1 — scene decides the count
    expect(result!.enemies.map((e) => e.heroId)).toEqual(["zombie", "zombie", "skeleton", "skeleton"]);
    expect(result!.enemies.every((e) => e.level === 3)).toBe(true); // level always from config, never the scene
  });
});

// ---- GameService wiring ----------------------------------------------------

/** Every Nelychbo row open: these tests start rows 2+ (stageGate.ts). */
function clearedAccount() {
  const a = createAccount("p1", NOW, undefined, referenceTeam());
  a.stageClears = { nightfallen: { normal: 8, hard: 0 } };
  return a;
}

function makeService(publishedScenes: Record<string, unknown> = {}) {
  const accounts = new InMemoryAccountRepository();
  const idempotency = new InMemoryIdempotencyStore<unknown>();
  const clock = fixedClock(NOW);
  accounts.save(clearedAccount());
  const service = new GameService({ notify: new NotificationStore(50),
    accounts, idempotency, clock, config: DEFAULT_CONFIG,
    officialScenes: scenes(publishedScenes),
  });
  return { service, accounts };
}

const SCENE_4 = {
  "nelychbo-1-1": {
    enemies: [
      { id: "zombie", slot: 0 }, { id: "zombie", slot: 1 },
      { id: "skeleton", slot: 2 }, { id: "skeleton", slot: 3 },
    ],
  },
};

// The same four figures, published for Nelychbo's SECOND row. Row 1 has a
// fight of its own since 2026-10-03 (dungeonRows.ts, tested below), so the
// "plain config" cases here start from row 2, which still plays nelychbo-1 as it
// is written.
const SCENE_4_ROW2 = { "nelychbo-2-1": SCENE_4["nelychbo-1-1"] };

describe("GameService.startManualBattle — the published scenes", () => {
  it("a published scene: the real battle fields its 4 enemies, not config's 1", () => {
    const { service } = makeService(SCENE_4_ROW2);
    const started = service.startManualBattle({
      accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER,
      battleId: "b1", location: 2,
    });
    expect(started.dungeon).toBeDefined();
    expect(started.battleInput.enemies).toHaveLength(4);
    expect(started.dungeon!.enemies.map((e) => e.heroId)).toEqual(["zombie", "zombie", "skeleton", "skeleton"]);
  });

  it("no location: falls back to config (1 enemy)", () => {
    const { service } = makeService(SCENE_4_ROW2);
    const started = service.startManualBattle({
      accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: "b1",
    });
    expect(started.dungeon).toBeUndefined();
    expect(started.battleInput.enemies).toHaveLength(1);
  });

  it("nothing published for that location: falls back to config (1 enemy)", () => {
    const { service } = makeService({});
    const started = service.startManualBattle({
      accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: "b1", location: 2,
    });
    // the config's own wave - row 2 sets only its curve's scales and a level
    // for a published scene (NELYCHBO_ROWS), never enemies of its own
    expect(started.dungeon?.enemies).toEqual(DEFAULT_CONFIG.dungeons["nelychbo-1"]!.enemies);
    expect(started.battleInput.enemies).toHaveLength(1);
  });

  it("scene-built dungeon threads into settlement — same enemy set fought, no loot amplification", () => {
    const { service } = makeService(SCENE_4_ROW2);
    const started = service.startManualBattle({
      accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: "b1", location: 2,
    });
    expect(started.dungeon!.enemies).toHaveLength(4);
    const settlement = service.settleManualBattle({
      accountId: "p1", dungeonId: "nelychbo-1", outcome: "win",
      teamHeroInstanceIds: STARTER, lootSeed: started.lootSeed,
      energySpent: started.energySpent, battleId: "b1", dungeon: started.dungeon!,
    });
    // loot is one fixed roll off dungeon.loot/rewardXp — NOT scaled by
    // enemies.length. Confirmed against a plain-config settle (1 enemy) below:
    // both draw from the identical dungeon.loot/rewardXp table.
    const plainSettlement = service.settleManualBattle({
      accountId: "p1", dungeonId: "nelychbo-1", outcome: "win",
      teamHeroInstanceIds: STARTER, lootSeed: started.lootSeed,
      energySpent: started.energySpent, battleId: "b2", // different battleId -> not the cached idempotent result
    });
    expect(settlement.rewards.gold).toBe(plainSettlement.rewards.gold); // same seed, same fixed loot table
  });
});

// Nelychbo 1-1 is the tutorial's stage (the designer, 2026-10-03): four
// enemies at a quarter of the HP (half until 2026-10-19), in production too - not a scene, the game. Row 2 of
// the same dungeon is unchanged, and the run stays nelychbo-1 for everything
// keyed on the id (wins, quests, autofarm).
describe("Nelychbo 1-1's own fight", () => {
  const ROW = DEFAULT_CONFIG.dungeons["nelychbo-1"]!.rows![1]!;

  it("row 1 fields the row's four enemies when no scene is published", () => {
    const { service } = makeService({});
    const started = service.startManualBattle({
      accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: "b1", location: 1,
    });
    expect(started.battleInput.enemies).toHaveLength(4);
    expect(started.dungeon?.enemies).toEqual(ROW.enemies);
    expect(started.dungeonId).toBe("nelychbo-1");
  });

  it("at a quarter of the HP the same monsters have in the rest of nelychbo-1", () => {
    const { service } = makeService({});
    const row1 = service.startManualBattle({
      accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: "b1", location: 1,
    });
    // the same monster through the plain dungeon: a one-wave stand-in built
    // like the row, minus its hpScale
    const { stages: _s, rows: _r, ...base } = DEFAULT_CONFIG.dungeons["nelychbo-1"]!;
    const plain = { ...base, enemies: ROW.enemies! };
    const plainCfg = { ...DEFAULT_CONFIG, dungeons: { ...DEFAULT_CONFIG.dungeons, "nelychbo-1": plain } };
    const accounts = new InMemoryAccountRepository();
    accounts.save(clearedAccount());
    const other = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: plainCfg, officialScenes: scenes({}) });
    const full = other.startManualBattle({ accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: "b1" });
    const hp = (s: typeof row1) => s.battleInput.enemies.map((e) => e.stats.hp);
    // cut before rounding, so within a point of a quarter of the full value
    const quarter = hp(full).map((h) => h * 0.25);
    hp(row1).forEach((h, i) => expect(Math.abs(h - quarter[i]!)).toBeLessThanOrEqual(1));
    expect(hp(row1).reduce((a, b) => a + b)).toBeLessThan(hp(full).reduce((a, b) => a + b) * 0.3);
  });

  it("row 2 and a battle with no row play nelychbo-1 as written", () => {
    const { service } = makeService({});
    for (const location of [2, undefined]) {
      const s = service.startManualBattle({
        accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: `b${location}`,
        ...(location ? { location } : {}),
      });
      expect(s.battleInput.enemies).toHaveLength(DEFAULT_CONFIG.dungeons["nelychbo-1"]!.enemies.length);
    }
  });
});

describe("a scene figure's own level (2026-10-28)", () => {
  // wave 3 of FOREST1 is the lone deathknight at 4; the scene adds two golems
  const wave3 = (golem: Record<string, unknown> = {}) =>
    scenes({ "nelychbo-1-3": { enemies: [{ id: "deathknight", slot: 0 }, { id: "bonegolem", slot: 1, ...golem }, { id: "bonegolem", slot: 2 }] } });
  const levels = (d: ReturnType<typeof sceneDungeon>) => d!.stages![1]!.map((e) => `${e.heroId}@${e.level}`);

  it("without one, a monster the config wave does not list takes slot 0's level (the 8-3 golems at the lich's)", () => {
    expect(levels(sceneDungeon(FOREST1, 1, DEFAULT_CONFIG, wave3()))).toEqual(["deathknight@4", "bonegolem@4", "bonegolem@4"]);
  });

  it("the config's sceneLevels name a level by wave and hero; the slot rule stands for the rest", () => {
    const d = { ...FOREST1, sceneLevels: { 3: { bonegolem: 7 } } };
    expect(levels(sceneDungeon(d, 1, DEFAULT_CONFIG, wave3()))).toEqual(["deathknight@4", "bonegolem@7", "bonegolem@7"]);
    // another wave's number does not leak into wave 3
    const other = { ...FOREST1, sceneLevels: { 2: { bonegolem: 7 } } };
    expect(levels(sceneDungeon(other, 1, DEFAULT_CONFIG, wave3()))).toEqual(["deathknight@4", "bonegolem@4", "bonegolem@4"]);
  });

  it("the figure's own level wins over sceneLevels, for that figure only", () => {
    const d = { ...FOREST1, sceneLevels: { 3: { bonegolem: 7 } } };
    expect(levels(sceneDungeon(d, 1, DEFAULT_CONFIG, wave3({ level: 9 })))).toEqual(["deathknight@4", "bonegolem@9", "bonegolem@7"]);
  });

  it("a level that is no whole number inside the hero level cap is ignored, never clamped", () => {
    const max = DEFAULT_CONFIG.heroLevel.maxLevel;
    for (const bad of [0, -3, 2.5, "12", max + 1, 999, null]) {
      expect(levels(sceneDungeon(FOREST1, 1, DEFAULT_CONFIG, wave3({ level: bad })))[1]).toBe("bonegolem@4");
    }
    expect(levels(sceneDungeon(FOREST1, 1, DEFAULT_CONFIG, wave3({ level: max })))[1]).toBe(`bonegolem@${max}`);
  });

  it("a row's own sceneLevels replace the dungeon's (dungeonForRow)", async () => {
    const { dungeonForRow } = await import("../../src/game/dungeonRows");
    const d = { ...FOREST1, sceneLevels: { 3: { bonegolem: 7 } }, rows: { 5: { enemies: FOREST1.enemies, stages: FOREST1.stages, sceneLevels: { 3: { bonegolem: 11 } } } } };
    expect(levels(sceneDungeon(dungeonForRow(d, 5), 1, DEFAULT_CONFIG, wave3()))).toEqual(["deathknight@4", "bonegolem@11", "bonegolem@11"]);
    expect(levels(sceneDungeon(dungeonForRow(d, 6), 1, DEFAULT_CONFIG, wave3()))).toEqual(["deathknight@4", "bonegolem@7", "bonegolem@7"]);
  });

  it("a row with only sceneLevels keeps the dungeon's own waves (nelychbo-2's rows 3-7)", async () => {
    const { dungeonForRow } = await import("../../src/game/dungeonRows");
    const d = { ...FOREST1, rows: { 5: { sceneLevels: { 3: { bonegolem: 11 } } } } };
    const row = dungeonForRow(d, 5);
    expect(row.enemies).toEqual(FOREST1.enemies);
    expect(row.stages).toEqual(FOREST1.stages);
    expect(levels(sceneDungeon(row, 1, DEFAULT_CONFIG, wave3()))).toEqual(["deathknight@4", "bonegolem@11", "bonegolem@11"]);
  });
});

describe("Nelychbo's scene levels in the config (2026-10-29)", async () => {
  const { RELEASE_SCENES } = await import("./scenes.fixture");
  const service = new GameService({ notify: new NotificationStore(50),
    accounts: new InMemoryAccountRepository(), idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: fixedClock(NOW), config: DEFAULT_CONFIG, officialScenes: RELEASE_SCENES,
  });
  const wave = (dungeonId: string, row: number, w: number) => {
    const f = service.fightAt(dungeonId, row)!;
    return [f.enemies, ...(f.stages ?? [])][w - 1]!.map((e) => `${e.heroId}@${e.level}`);
  };

  const levelsOf = (dungeonId: string, row: number) =>
    new Set([1, 2, 3].flatMap((w) => wave(dungeonId, row, w)).map((s) => Number(s.split("@")[1])));

  // Every level asserted here is one no config wave of that dungeon has
  // (nelychbo-1: 2, nelychbo-2: 8 / 11, nelychbo-boss: 16 / 17 / 22), so only
  // the row's sceneLevel can have put it there.
  it.each([
    [2, "nelychbo-1", 5], [3, "nelychbo-2", 3], [4, "nelychbo-2", 4], [5, "nelychbo-2", 5],
    [6, "nelychbo-2", 6], [7, "nelychbo-2", 7],
  ])("row %i fields every scene monster at the curve's level", (row, dungeonId, level) => {
    expect(levelsOf(dungeonId, row)).toEqual(new Set([level]));
  });

  it("Lord's Grave: the row at 8, its boss the lich at 10 - the level his third spell, Raise the Fallen, needs", () => {
    expect(new Set([1, 2].flatMap((w) => wave("nelychbo-boss", 8, w)).map((s) => s.split("@")[1]))).toEqual(new Set(["8"]));
    expect(wave("nelychbo-boss", 8, 3).sort()).toEqual(["bonegolem@8", "bonegolem@8", "lich@10"]);
    const f = service.fightAt("nelychbo-boss", 8)!;
    expect(f.stages![1]!.filter((e) => e.boss).map((e) => e.heroId)).toEqual(["lich"]);
  });

  it("a battle with no row is the config's dungeon, untouched (difficulty.targets)", () => {
    expect(service.fightAt("nelychbo-boss", undefined)).toBeUndefined();
    expect(service.fightAt("nelychbo-2", undefined)).toBeUndefined();
  });
});
