/**
 * The boss of a fight is the unit its wave MARKS as the boss, never the whole
 * last wave (2026-10-18), and every way a location is played fields the same
 * fight there.
 *
 * Until then `buildEnemyTeam` flagged every unit of the last wave a boss -
 * `difficulty.bossStatMult` and the boss's debuff resistance - and the
 * published Nelychbo scenes put three or four monsters there (two death
 * knights and two grave diggers at row 6), all of them bosses. Now the
 * config's wave entry carries `boss` (DungeonEnemy.boss), and a scene's figure
 * is the boss only when the config's same wave marks that hero
 * (scene-dungeon.ts): at Lord's Grave the lich, not his two bone golems; at
 * rows 3-7, whose scenes end without a lich, nobody.
 *
 * The multiplier is 1.0 in the shipped config, so these tests raise it: a
 * stat that only `bossStatMult` could have moved is the proof of who got it.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { createAccount, DEFAULT_CONFIG, referenceTeam } from "../../src/game/config";
import { resolveBattle } from "../../src/engine/index";
import { dungeonIdForStage } from "../../src/game/regionStages";
import type { GameConfig } from "../../src/game/types";
import type { HeroConfig } from "../../src/types/entities";
import { NO_SCENES, RELEASE_SCENES } from "./scenes.fixture";
import type { SceneReader } from "../../src/game/scene-dungeon";

const NOW = 1_700_000_000_000;
const ISLAND = "nightfallen";
const BOSS_MULT = 3;
const RAISED: GameConfig = { ...DEFAULT_CONFIG, difficulty: { ...DEFAULT_CONFIG.difficulty, bossStatMult: BOSS_MULT } };

function serviceWith(config: GameConfig, scenes: SceneReader, id = "boss") {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount(id, NOW, config, referenceTeam(20));
  // every row of the island open, and the dungeons farmable
  a.stageClears = { [ISLAND]: { normal: 8, hard: 0 } };
  for (const d of Object.keys(config.dungeons)) a.dungeonWins[d] = config.quickPlay.unlockWins;
  a.tutorialDone = true;
  a.autoplayUnlocked = true;
  a.energy = 10_000;
  accounts.save(a);
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore(), clock: fixedClock(NOW), config, officialScenes: scenes });
  return { game, accounts, account: a };
}

/** Every enemy wave of the manual battle started at `row`. */
function wavesAt(row: number | undefined, dungeonId: string, config: GameConfig, scenes: SceneReader = RELEASE_SCENES): HeroConfig[][] {
  const { game, account } = serviceWith(config, scenes);
  const started = game.startManualBattle({
    accountId: account.id, battleId: "b", dungeonId, teamHeroInstanceIds: account.activeTeam,
    ...(row !== undefined ? { location: row } : {}),
  });
  return [started.battleInput.enemies, ...(started.battleInput.enemyWaves ?? [])];
}

const sceneWave = (row: number, part: number) =>
  (RELEASE_SCENES.get(`nelychbo-${row}-${part}`) as { enemies: { id: string; slot: number }[] }).enemies
    .sort((x, y) => x.slot - y.slot).map((f) => DEFAULT_CONFIG.heroes[f.id]!.name);

describe("the boss is the marked unit, not the last wave", () => {
  it("Lord's Grave (row 8, the release's scene): the lich alone is the boss, and alone gets bossStatMult", () => {
    const plain = wavesAt(8, "nelychbo-boss", DEFAULT_CONFIG);
    const raised = wavesAt(8, "nelychbo-boss", RAISED);
    const last = raised.at(-1)!;
    // the scene's own last wave, three units of it
    expect(last.map((u) => u.name)).toEqual(sceneWave(8, 3));
    expect(last.length).toBeGreaterThan(1);
    const lich = DEFAULT_CONFIG.heroes.lich!.name;
    expect(last.filter((u) => u.boss).map((u) => u.name)).toEqual([lich]);
    raised.flat().forEach((u, i) => {
      const p = plain.flat()[i]!;
      if (u.name === lich) {
        // x3 of the rounded plain stat, within the one rounding the multiplier comes before
        for (const k of ["hp", "atk", "def"] as const) {
          expect(Math.abs(u.stats[k] - p.stats[k] * BOSS_MULT), `${k} ${u.stats[k]} vs ${p.stats[k]}`).toBeLessThanOrEqual(BOSS_MULT);
        }
      } else {
        expect(u.boss, `${u.name} flagged boss`).toBeUndefined();
        expect(u.stats, `${u.name}'s stats moved with bossStatMult`).toEqual(p.stats);
      }
    });
  });

  it("rows 3-7 (scenes with no lich in the last wave): nobody is the boss, nobody is multiplied", () => {
    for (let row = 3; row <= 7; row++) {
      const dungeonId = dungeonIdForStage(ISLAND, row)!;
      const plain = wavesAt(row, dungeonId, DEFAULT_CONFIG).flat();
      const raised = wavesAt(row, dungeonId, RAISED);
      expect(raised.at(-1)!.map((u) => u.name), `row ${row}`).toEqual(sceneWave(row, 3));
      expect(raised.flat().filter((u) => u.boss).map((u) => u.name), `row ${row}`).toEqual([]);
      expect(raised.flat().map((u) => u.stats), `row ${row}`).toEqual(plain.map((u) => u.stats));
    }
  });

  it("a config fight (nothing published) keeps its marked boss, and nelychbo-1's unmarked last stage has none", () => {
    const n2 = wavesAt(undefined, "nelychbo-2", RAISED, NO_SCENES);
    expect(n2.flat().filter((u) => u.boss).map((u) => u.name)).toEqual([DEFAULT_CONFIG.heroes.lich!.name]);
    const n1 = wavesAt(undefined, "nelychbo-1", RAISED, NO_SCENES);
    expect(n1.length).toBeGreaterThan(1);
    expect(n1.flat().filter((u) => u.boss)).toEqual([]);
  });
});

describe("every way a location is played fields the same fight", () => {
  it("the instant run (/api/runs) at a location fights the manual battle's input there", () => {
    const manual = serviceWith(DEFAULT_CONFIG, RELEASE_SCENES);
    const started = manual.game.startManualBattle({
      accountId: manual.account.id, battleId: "b", dungeonId: "nelychbo-boss", teamHeroInstanceIds: manual.account.activeTeam, location: 8,
    });
    const run = serviceWith(DEFAULT_CONFIG, RELEASE_SCENES);
    const result = run.game.runDungeon({
      accountId: run.account.id, dungeonId: "nelychbo-boss", teamHeroInstanceIds: run.account.activeTeam, runId: "r", auto: true, location: 8,
    });
    // same account, same runCounter: the same seed, so the same battle only if the same line-up
    expect(result.battle).toEqual(resolveBattle(started.battleInput));
    // and without the location it is the config's fight, another battle
    const bare = serviceWith(DEFAULT_CONFIG, RELEASE_SCENES).game.runDungeon({
      accountId: "boss", dungeonId: "nelychbo-boss", teamHeroInstanceIds: manual.account.activeTeam, runId: "r", auto: true,
    });
    expect(bare.battle).not.toEqual(result.battle);
  });

  it("the instant run refuses a row its dungeon does not run", () => {
    const { game, account } = serviceWith(DEFAULT_CONFIG, RELEASE_SCENES);
    expect(() => game.runDungeon({
      accountId: account.id, dungeonId: "nelychbo-2", teamHeroInstanceIds: account.activeTeam, runId: "r", auto: true, location: 8,
    })).toThrow(/does not run/);
  });

});
