/**
 * Player level: XP-driven pacing. Crossing thresholds levels the account up and
 * grants rewards; dungeons gate on player level; runs apply level-ups inline.
 */

import { describe, it, expect } from "vitest";
import { grantHeroXp, grantHeroXpDetailed, playerLevelForXp, reconcilePlayerLevel } from "../../src/game/progression";
import { runDungeon } from "../../src/game/run";
import { DEFAULT_CONFIG, createAccount, referenceTeam, STARTER_SCROLLS } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import type { GameConfig } from "../../src/game/types";

const NOW = 1_000_000;
// Roster unification (2026-08-28): matches createAccount()'s new default starters.
const STARTER = ["h-dagerna", "h-lena", "h-flena"];
const cfg = DEFAULT_CONFIG; // xpPerLevel 200, levelReward {gold 200, scrolls 1}

describe("playerLevelForXp", () => {
  it("maps total XP to level (capped)", () => {
    expect(playerLevelForXp(0, cfg)).toBe(1);
    expect(playerLevelForXp(199, cfg)).toBe(1);
    expect(playerLevelForXp(200, cfg)).toBe(2);
    expect(playerLevelForXp(650, cfg)).toBe(4);
    expect(playerLevelForXp(9_999_999, cfg)).toBe(cfg.player.maxLevel);
  });
});

describe("reconcilePlayerLevel", () => {
  it("grants a reward per level gained", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    account.playerXp = 650; // -> level 4 (3 level-ups)

    const scrollsBefore = account.inventory.scrolls;
    const ups = reconcilePlayerLevel(account, cfg);

    expect(ups.map((u) => u.level)).toEqual([2, 3, 4]);
    expect(account.playerLevel).toBe(4);
    expect(account.gold).toBe(3 * 200);
    expect(account.inventory.scrolls).toBe(scrollsBefore + 3);
  });

  it("does nothing when already at the right level", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam());
    account.playerXp = 100;
    expect(reconcilePlayerLevel(account, cfg)).toEqual([]);
    expect(account.playerLevel).toBe(1);
  });
});

describe("grantHeroXp (participation only)", () => {
  it("levels up only the heroes that fought", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam()); // starters at level 5, xp 0; heroLevel.xpPerLevel = 150
    const ups = grantHeroXp(account, ["h-dagerna"], 250, cfg);

    const dagerna = account.heroes.find((h) => h.instanceId === "h-dagerna")!;
    const lena = account.heroes.find((h) => h.instanceId === "h-lena")!;
    expect(dagerna.level).toBe(6); // 250 xp = 1 level (150), 100 carried
    expect(dagerna.xp).toBe(100);
    expect(lena.level).toBe(5); // did not participate
    expect(ups).toEqual([{ instanceId: "h-dagerna", level: 6 }]);
  });

  it("does not bank XP past the level cap", () => {
    const account = createAccount("p1", NOW, cfg, [
      { instanceId: "h1", heroId: "knight", level: 20, xp: 0, unlockedSpells: 1 },
    ]);
    const ups = grantHeroXp(account, ["h1"], 9999, cfg);
    expect(account.heroes[0]!.level).toBe(20);
    expect(account.heroes[0]!.xp).toBe(0);
    expect(ups).toEqual([]);
  });
});

describe("grantHeroXpDetailed: what each hero received", () => {
  it("the amount for a hero below the cap, 0 for one at it, nothing for one not owned", () => {
    const account = createAccount("p1", NOW, cfg, [
      { instanceId: "low", heroId: "dagerna", level: 5, xp: 0, unlockedSpells: 1 },
      { instanceId: "max", heroId: "lena", level: 20, xp: 0, unlockedSpells: 1 },
    ]);
    const r = grantHeroXpDetailed(account, ["low", "max", "ghost"], 37, cfg);
    expect(r.gained).toEqual([{ instanceId: "low", xp: 37, atCap: false }, { instanceId: "max", xp: 0, atCap: true }]);
    expect(account.heroes[0]!.xp).toBe(37); // the number shown is the number granted
  });

  it("a hero that REACHES the cap with this grant got its XP and is not marked", () => {
    const account = createAccount("p1", NOW, cfg, [
      { instanceId: "near", heroId: "dagerna", level: 1, xp: 0, unlockedSpells: 1 },
    ]);
    const r = grantHeroXpDetailed(account, ["near"], 99_999, cfg);
    expect(account.heroes[0]!.level).toBeGreaterThan(1); // it levelled, up to the cap
    expect(r.gained).toEqual([{ instanceId: "near", xp: 99_999, atCap: false }]);
  });

  it("its level-ups are grantHeroXp's", () => {
    const a = createAccount("p1", NOW, undefined, referenceTeam());
    const b = createAccount("p1", NOW, undefined, referenceTeam());
    const ids = ["h-dagerna", "h-lena"];
    expect(grantHeroXpDetailed(a, ids, 400, cfg).levelUps).toEqual(grantHeroXp(b, ids, 400, cfg));
    expect(a.heroes).toEqual(b.heroes);
  });
});

describe("dungeon unlock gate", () => {
  it("blocks a dungeon above the player's level", () => {
    const account = createAccount("p1", NOW, undefined, referenceTeam()); // level 1
    expect(() =>
      runDungeon({ account, dungeonId: "windhaven-1", teamHeroInstanceIds: STARTER, runId: "r1", now: NOW, config: cfg }),
    ).toThrowError(RunError);
    expect(account.energy).toBe(cfg.starting.energy); // untouched
  });
});

describe("runs apply player level-ups inline", () => {
  it("levels up from a win and reports it", () => {
    // Tiny xpPerLevel so a single win (nelychbo-1 grants 50 XP) levels up.
    const fast: GameConfig = { ...cfg, player: { ...cfg.player, xpPerLevel: 10 } };
    const account = createAccount("p1", NOW, fast, referenceTeam());

    const result = runDungeon({ account, dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, runId: "r1", now: NOW, config: fast });

    expect(result.outcome).toBe("win");
    expect(result.playerLevelUps.length).toBeGreaterThan(0);
    expect(account.playerLevel).toBeGreaterThan(1);
    // Gold = loot gold + level rewards.
    const levelGold = result.playerLevelUps.length * fast.player.levelReward.gold;
    expect(account.gold).toBe(result.rewards.gold + levelGold);
  });

  it("grants hero XP only to the participating team on a win", () => {
    // Roster unification, Phase 2 (2026-08-28): knight/cleric/rogue were
    // removed entirely (see config.ts's own HEROES comment) — using
    // dagerna/lena/flena instead, same test intent.
    // 3 starters fight; a 4th benched hero gains nothing.
    const account = createAccount("p1", NOW, cfg, [
      { instanceId: "h-dagerna", heroId: "dagerna", level: 5, xp: 0, unlockedSpells: 1 },
      { instanceId: "h-lena", heroId: "lena", level: 5, xp: 0, unlockedSpells: 1 },
      { instanceId: "h-flena", heroId: "flena", level: 5, xp: 0, unlockedSpells: 1 },
      { instanceId: "h-bench", heroId: "dagerna", level: 5, xp: 0, unlockedSpells: 1 },
    ]);
    const result = runDungeon({ account, dungeonId: "nelychbo-1", teamHeroInstanceIds: ["h-dagerna", "h-lena", "h-flena"], runId: "r1", now: NOW, config: cfg });

    expect(result.outcome).toBe("win");
    const dagerna = account.heroes.find((h) => h.instanceId === "h-dagerna")!;
    const bench = account.heroes.find((h) => h.instanceId === "h-bench")!;
    expect(dagerna.xp).toBe(cfg.dungeons["nelychbo-1"]!.heroXp); // fought
    expect(bench.xp).toBe(0); // benched
  });
});
