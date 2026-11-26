/**
 * Finishing a chapter: what it takes, who records it, and what it opens.
 *
 * Three things used to be wrong or fixed in place:
 *   - nothing recorded that a chapter had been finished at all;
 *   - the hero level cap was one config number for every account;
 *   - the second region (hellvorge) opened after ONE win in the tutorial
 *     dungeon — the easiest fight in the game.
 */

import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG as C, createAccount, referenceTeam } from "../../src/game/config";
import { settleRun } from "../../src/game/run";
import { canUnlockRegion } from "../../src/game/regions";
import { chapterEndedBy, hasCompletedChapter, heroLevelCapFor, recordChapterCompletion } from "../../src/game/chapters";
import { grantHeroXp } from "../../src/game/progression";
import type { Account } from "../../src/game/types";

const NOW = 1_000_000;
const CHAPTER = C.progression.chapters[0]!;
const BOSS = C.dungeons[CHAPTER.bossDungeonId]!;

function account(level = 10): Account {
  const a = createAccount("p1", NOW, C, referenceTeam(level));
  a.activeTeam = a.heroes.map((h) => h.instanceId);
  a.playerLevel = 20;
  a.energy = C.energy.cap;
  return a;
}

describe("a chapter is finished by beating its boss, on the server", () => {
  it("settling a WIN on the boss records the chapter", () => {
    const a = account();
    expect(hasCompletedChapter(a, CHAPTER.id), "nothing finished to begin with").toBe(false);

    const settled = settleRun({
      account: a, dungeon: BOSS, outcome: "win",
      participantIds: a.activeTeam, lootSeed: "seed", now: NOW, config: C,
    });

    expect(hasCompletedChapter(a, CHAPTER.id)).toBe(true);
    expect(settled.chapterCompleted?.id, "the settlement says which chapter it was").toBe(CHAPTER.id);
  });

  it("a LOSS on the boss records nothing", () => {
    const a = account();
    const settled = settleRun({
      account: a, dungeon: BOSS, outcome: "lose",
      participantIds: a.activeTeam, lootSeed: "seed", now: NOW, config: C,
    });
    expect(hasCompletedChapter(a, CHAPTER.id)).toBe(false);
    expect(settled.chapterCompleted).toBeUndefined();
  });

  it("winning any OTHER dungeon of the chapter does not finish it", () => {
    // The chapter ends at its boss, not at whatever the player happens to
    // clear in the region — this is the S10 failure in miniature.
    const a = account();
    for (const id of ["nelychbo-1", "nelychbo-2"]) {
      settleRun({
        account: a, dungeon: C.dungeons[id]!, outcome: "win",
        participantIds: a.activeTeam, lootSeed: `seed:${id}`, now: NOW, config: C,
      });
    }
    expect(hasCompletedChapter(a, CHAPTER.id)).toBe(false);
    expect(chapterEndedBy("nelychbo-2", C), "nelychbo-2 ends no chapter").toBeUndefined();
  });

  it("records it once, however many times the boss is farmed", () => {
    const a = account();
    for (let i = 0; i < 3; i++) {
      settleRun({
        account: a, dungeon: BOSS, outcome: "win",
        participantIds: a.activeTeam, lootSeed: `seed:${i}`, now: NOW, config: C,
      });
    }
    expect(a.completedChapters).toEqual([CHAPTER.id]);
    // And a second call adds nothing, so a replayed settlement is harmless.
    expect(recordChapterCompletion(a, BOSS.id, C)).toBeUndefined();
  });
});

describe("the hero level cap comes from the chapter reached", () => {
  it("is the first chapter's cap on a fresh account", () => {
    const a = account();
    expect(heroLevelCapFor(a, C)).toBe(CHAPTER.heroLevelCap);
  });

  it("is what hero XP actually stops at", () => {
    // Prove it BEHAVIOURALLY: pour in far more XP than the cap needs and see
    // where the hero stops. A cap nobody enforces is just a number.
    const a = account(1);
    grantHeroXp(a, a.activeTeam, C.heroLevel.xpPerLevel * 500, C);
    for (const h of a.heroes) {
      expect(h.level, `${h.heroId} stops at the chapter cap`).toBe(heroLevelCapFor(a, C));
      expect(h.xp, "no XP banked past the cap").toBe(0);
    }
  });

  it("follows the table: a further chapter would raise it", () => {
    // Chapter 2 is not shipped, so simulate one — the mechanism is what this
    // asserts, and it is the reason the cap is no longer a constant.
    const withSecond = {
      ...C,
      progression: {
        ...C.progression,
        chapters: [
          ...C.progression.chapters,
          {
            id: "fenrirs", name: "Fenrirs", regionId: "hellvorge", bossDungeonId: "hellvorge-1",
            heroLevelCap: 40, dropLevels: { min: 20, max: 40 }, requires: CHAPTER.id,
          },
        ],
      },
    };
    const a = account();
    expect(heroLevelCapFor(a, withSecond), "chapter 1 not finished yet").toBe(CHAPTER.heroLevelCap);
    a.completedChapters = [CHAPTER.id];
    expect(heroLevelCapFor(a, withSecond), "finishing chapter 1 opens the next stretch").toBe(40);
  });
});

describe("the second region waits for the chapter", () => {
  const facts = (a: Account) => ({
    playerLevel: a.playerLevel,
    dungeonWins: a.dungeonWins,
    completedChapters: a.completedChapters ?? [],
  });

  it("a pile of tutorial wins does not open hellvorge any more", () => {
    // The old rule was `dungeonWins["nelychbo-1"] >= 1`: the game's easiest
    // fight, reachable at level 1, opened a whole region.
    const a = account();
    for (let i = 0; i < 20; i++) {
      settleRun({
        account: a, dungeon: C.dungeons["nelychbo-1"]!, outcome: "win",
        participantIds: a.activeTeam, lootSeed: `seed:${i}`, now: NOW, config: C,
      });
    }
    expect(a.dungeonWins["nelychbo-1"]).toBe(20);
    expect(canUnlockRegion("hellvorge", facts(a), C)).toBe(false);
  });

  it("beating the chapter boss does", () => {
    const a = account();
    settleRun({
      account: a, dungeon: BOSS, outcome: "win",
      participantIds: a.activeTeam, lootSeed: "seed", now: NOW, config: C,
    });
    // As it plays once Fenrirs' coming-soon switch is off; shipped, it stays
    // shut (tests/game/coming-soon-region.test.ts).
    const open = { ...C, progression: { ...C.progression, comingSoonRegions: [] } };
    expect(canUnlockRegion("hellvorge", facts(a), open)).toBe(true);
    expect(canUnlockRegion("hellvorge", facts(a), C)).toBe(false);
  });

  it("and the account's own record is the only thing that counts", () => {
    // A client can send an unlock request; the server checks these same facts
    // against its OWN account copy (service.unlockRegion), so claiming the
    // chapter without the win proves nothing.
    const a = account();
    expect(canUnlockRegion("hellvorge", { ...facts(a), completedChapters: [] }, C)).toBe(false);
    expect(canUnlockRegion("hellvorge", { ...facts(a), completedChapters: ["something-else"] }, C)).toBe(false);
  });
});
