/**
 * The tutorial's fight is a sure win (the designer, 2026-10-19: "weaker
 * still, so the first fight cannot be lost").
 *
 * Nelychbo 1-1 is the first fight a new account plays, with whatever four
 * heroes its first summon gave it. This starts the REAL fight - the release's
 * published scene (its line-up), the row's own cuts, `startManualBattle` - and
 * plays it on auto with every hero a new account can summon ALONE at level 1:
 * if one hero by itself wins, any team of four does. At the old half HP
 * (0.5) 42 of the 77 lost alone.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { createAccount, DEFAULT_CONFIG, referenceTeam } from "../../src/game/config";
import { resolveBattle } from "../../src/engine/index";
import type { GameConfig } from "../../src/game/types";
import { RELEASE_SCENES } from "./scenes.fixture";

const NOW = 1_700_000_000_000;

function outcomeWith(heroIds: string[], n: number, config: GameConfig = DEFAULT_CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount(`p${n}`, NOW, config, referenceTeam());
  a.heroes = heroIds.map((heroId, i) => ({ instanceId: `h${i}`, heroId, level: 1, xp: 0, unlockedSpells: 1 }));
  a.activeTeam = a.heroes.map((h) => h.instanceId);
  accounts.save(a);
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore(), clock: fixedClock(NOW), config, officialScenes: RELEASE_SCENES });
  const started = game.startManualBattle({
    accountId: a.id, battleId: `b${n}`, dungeonId: "nelychbo-1", teamHeroInstanceIds: a.activeTeam, location: 1,
  });
  return resolveBattle(started.battleInput).outcome;
}

/** The same config with 1-1's HP cut set to `hpScale`. */
function withHpScale(hpScale: number): GameConfig {
  const d = DEFAULT_CONFIG.dungeons["nelychbo-1"]!;
  return { ...DEFAULT_CONFIG, dungeons: { ...DEFAULT_CONFIG.dungeons, "nelychbo-1": { ...d, rows: { ...d.rows, 1: { ...d.rows![1]!, hpScale } } } } };
}

describe("Nelychbo 1-1 is a sure win", () => {
  const pool = [...new Set(Object.values(DEFAULT_CONFIG.summon.pool).flat())];

  it("every summonable hero wins it alone at level 1", () => {
    expect(pool.length).toBeGreaterThan(10);
    const lost = pool.filter((heroId, n) => outcomeWith([heroId], n) !== "win");
    expect(lost, "heroes that lose 1-1 alone").toEqual([]);
  });

  it("at the old half HP the same check fails - the cut is what makes it sure", () => {
    const config = withHpScale(0.5);
    const lost = pool.filter((heroId, n) => outcomeWith([heroId], n, config) !== "win");
    expect(lost.length).toBeGreaterThan(0);
  });
});
