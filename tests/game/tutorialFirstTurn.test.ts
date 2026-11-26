/**
 * In the tutorial's fight the player moves first (the designer, 2026-10-13),
 * whatever line-up the published scene gives it (2026-10-18).
 *
 * The knight teaches the bars, the speed and a skill before anyone moves, and a
 * witch opening Nelychbo 1-1 read as the enemy attacking while he still talked.
 * It was a speed cut (the row's `spdScale`, x0.8) against the config's grave
 * diggers and witches; the published 1-1 scene fields skeletons, which outrun
 * 21 summonable heroes even cut. So the rule is the turn order now: round 1 is
 * every hero, then every enemy, whatever their SPD (BattleInput.alliesFirst,
 * atb.ts); the cut stays as it was. This starts the REAL fight - the release's
 * scenes, `startManualBattle` - and asks the engine who acts, with every hero
 * a new account can summon alone at level 1, with a whole team, and against a
 * monster at SPD 200 that no cut could slow enough.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { createAccount, DEFAULT_CONFIG, referenceTeam } from "../../src/game/config";
import { resolveBattle } from "../../src/engine/index";
import { resolveManual } from "../../src/engine/manual";
import { buildEnemyTeam } from "../../src/game/heroes";
import { dungeonForRow } from "../../src/game/dungeonRows";
import { sceneDungeon } from "../../src/game/scene-dungeon";
import type { GameConfig } from "../../src/game/types";
import { RELEASE_SCENES } from "./scenes.fixture";

const NOW = 1_700_000_000_000;
const TUTORIAL = "nelychbo-1";
const TUTORIAL_ROW = 1;

function startWith(heroIds: string[], n: number, config: GameConfig = DEFAULT_CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount(`p${n}`, NOW, config, referenceTeam());
  a.heroes = heroIds.map((heroId, i) => ({ instanceId: `h${i}`, heroId, level: 1, xp: 0, unlockedSpells: 1 }));
  a.activeTeam = a.heroes.map((h) => h.instanceId);
  accounts.save(a);
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore(), clock: fixedClock(NOW), config, officialScenes: RELEASE_SCENES });
  return game.startManualBattle({
    accountId: a.id, battleId: `b${n}`, dungeonId: TUTORIAL, teamHeroInstanceIds: a.activeTeam, location: TUTORIAL_ROW,
  });
}

function firstTurnWith(heroId: string, n: number) {
  const started = startWith([heroId], n);
  const out = resolveManual(started.battleInput, []);
  const first = out.status === "awaiting" ? out.log.find((e) => e.type === "turn-start") : undefined;
  return { first: first && "unitId" in first ? String(first.unitId) : null, enemies: started.battleInput.enemies };
}

/** Who took the first `count` turns of the whole fight played on auto. */
function openingTurns(battleInput: Parameters<typeof resolveBattle>[0], count: number): string[] {
  return resolveBattle(battleInput).log.flatMap((e) => (e.type === "turn-start" ? [String(e.unitId)] : [])).slice(0, count);
}

describe("Nelychbo 1-1, the tutorial's fight", () => {
  const pool = [...new Set(Object.values(DEFAULT_CONFIG.summon.pool).flat())];
  // the four slowest heroes a new account can summon
  const slowest = [...pool].sort((x, y) => DEFAULT_CONFIG.heroes[x]!.base.spd - DEFAULT_CONFIG.heroes[y]!.base.spd).slice(0, 4);

  it("fields the published scene's line-up, not the config's", () => {
    const want = (RELEASE_SCENES.get("nelychbo-1-1") as { enemies: { id: string; slot: number }[] }).enemies
      .sort((x, y) => x.slot - y.slot).map((f) => DEFAULT_CONFIG.heroes[f.id]!.name);
    expect(startWith([pool[0]!], 0).battleInput.enemies.map((e) => e.name)).toEqual(want);
    expect(want).not.toEqual(DEFAULT_CONFIG.dungeons[TUTORIAL]!.rows![1]!.enemies!.map((e) => DEFAULT_CONFIG.heroes[e.heroId]!.name));
  });

  it("the player takes the first turn with any summonable hero, alone at level 1", () => {
    expect(pool.length).toBeGreaterThan(10);
    const enemyFirst = pool.filter((heroId, n) => {
      const { first } = firstTurnWith(heroId, n);
      // ally unit ids are the player's side; an enemy's would be the miss
      return first === null || !first.startsWith("ally");
    });
    expect(enemyFirst, "heroes an enemy moves before").toEqual([]);
  });

  it("round 1 is the whole team, then the enemies - the four slowest heroes against the scene", () => {
    const started = startWith(slowest, 1);
    expect(started.battleInput.alliesFirst).toBe(true);
    const turns = openingTurns(started.battleInput, 6);
    expect(turns.slice(0, 4).every((id) => id.startsWith("ally")), turns.join(" ")).toBe(true);
    expect(new Set(turns.slice(0, 4)).size).toBe(4);
    // then the enemies the heroes left standing (atb.test / alliesFirst.test hold round 2)
    expect(turns[4]!.startsWith("enemy"), turns.join(" ")).toBe(true);
  });

  it("even against a monster at SPD 200, the heroes all move first", () => {
    const scene = RELEASE_SCENES.get("nelychbo-1-1") as { enemies: { id: string }[] };
    const fast = scene.enemies[0]!.id;
    const config: GameConfig = {
      ...DEFAULT_CONFIG,
      heroes: { ...DEFAULT_CONFIG.heroes, [fast]: { ...DEFAULT_CONFIG.heroes[fast]!, base: { ...DEFAULT_CONFIG.heroes[fast]!.base, spd: 200 } } },
    };
    const started = startWith(slowest, 2, config);
    // the cut leaves it at 160 and more, far past every hero here
    expect(Math.max(...started.battleInput.enemies.map((e) => e.stats.spd))).toBeGreaterThan(150);
    expect(Math.max(...started.battleInput.allies.map((u) => u.stats.spd))).toBeLessThan(150);
    const turns = openingTurns(started.battleInput, 5);
    expect(turns.slice(0, 4).every((id) => id.startsWith("ally")), turns.join(" ")).toBe(true);
    expect(new Set(turns.slice(0, 4)).size).toBe(4);
    expect(turns[4]!.startsWith("enemy"), turns.join(" ")).toBe(true);
    // without the opening the same fight starts with the fast one
    expect(openingTurns({ ...started.battleInput, alliesFirst: false }, 1)[0]!.startsWith("enemy")).toBe(true);
  });

  it("the speed cut stays x0.8 on the fight that is fielded, and only there", () => {
    const row = dungeonForRow(DEFAULT_CONFIG.dungeons[TUTORIAL]!, TUTORIAL_ROW);
    const fight = sceneDungeon(row, TUTORIAL_ROW, DEFAULT_CONFIG, RELEASE_SCENES) ?? row;
    const plain = buildEnemyTeam(fight.enemies, DEFAULT_CONFIG, row.id, row.hpScale ?? 1);
    const { enemies } = firstTurnWith(pool[0]!, 0);
    expect(enemies.map((e) => e.stats.spd)).toEqual(plain.map((e) => Math.round(e.stats.spd * 0.8)));
    // no other dungeon, and no other row, carries a speed cut or the opening
    const elsewhere = Object.values(DEFAULT_CONFIG.dungeons).flatMap((d) => [
      ...(d.spdScale !== undefined || d.alliesFirst ? [d.id] : []),
      ...Object.entries(d.rows ?? {})
        .filter(([r, f]) => (f.spdScale !== undefined || f.alliesFirst) && !(d.id === TUTORIAL && Number(r) === TUTORIAL_ROW))
        .map(([r]) => `${d.id} row ${r}`),
    ]);
    expect(elsewhere).toEqual([]);
  });

  it("row 2 of the same dungeon plays by the ATB from the first turn", () => {
    const accounts = new InMemoryAccountRepository();
    const a = createAccount("p9", NOW, DEFAULT_CONFIG, referenceTeam());
    a.stageClears = { nightfallen: { normal: 1, hard: 0 } };
    accounts.save(a);
    const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore(), clock: fixedClock(NOW), config: DEFAULT_CONFIG, officialScenes: RELEASE_SCENES });
    const started = game.startManualBattle({ accountId: a.id, battleId: "r2", dungeonId: TUTORIAL, teamHeroInstanceIds: a.activeTeam, location: 2 });
    expect(started.battleInput.alliesFirst).toBeUndefined();
  });
});
