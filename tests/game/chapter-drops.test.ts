/**
 * Gear drops for WHERE it dropped.
 *
 * A piece's `requiredLevel` is its hero-level gate AND the scale of every
 * number on it. It used to come from the dungeon's own enemy levels and the
 * rarity floor alone, which is fine while there is one chapter and one level
 * cap — and wrong the moment a second chapter starts above the first: a
 * mythical from the tutorial would sit at the same level as one from the next
 * region's endgame. A chapter's band bounds it from both ends.
 */

import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG as C, createAccount, referenceTeam } from "../../src/game/config";
import { rollGearPiece } from "../../src/game/gear";
import { rollLoot } from "../../src/game/loot";
import { settleRun } from "../../src/game/run";
import { chapterForDungeon } from "../../src/game/chapters";
import { Rng } from "../../src/engine/rng";
import type { Account, GearSlot } from "../../src/game/types";

const NOW = 1_000_000;
const CHAPTER = C.progression.chapters[0]!;
const SLOTS: GearSlot[] = ["weapon", "armor", "boots", "gloves", "helmet", "ring"];

function account(): Account {
  const a = createAccount("p1", NOW, C, referenceTeam(20));
  a.activeTeam = a.heroes.map((h) => h.instanceId);
  a.playerLevel = 20;
  return a;
}

describe("the band bounds the piece, from both ends", () => {
  it("lifts a low roll to the band's floor and holds a high one to its ceiling", () => {
    const band = { min: 20, max: 40 };
    const low = rollGearPiece(new Rng("a"), C.gear, 3, "armor", band);
    expect(low.requiredLevel, "a level-3 dungeon inside a 20+ chapter").toBe(20);
    const high = rollGearPiece(new Rng("b"), C.gear, 60, "armor", band);
    expect(high.requiredLevel, "above the chapter's ceiling").toBe(40);
  });

  it("scales the piece by the level it ENDS UP with, not the one it asked for", () => {
    // The clamp has to happen before the substat value bands are computed. Same
    // seed, same slot: a piece pulled up to 20 must be the piece a level-20
    // roll produces — identical numbers, not a level-3 piece relabelled.
    const pulledUp = rollGearPiece(new Rng("same"), C.gear, 3, "weapon", { min: 20, max: 40 });
    const rolledThere = rollGearPiece(new Rng("same"), C.gear, 20, "weapon");
    expect(pulledUp).toEqual(rolledThere);
  });

  it("leaves a roll alone when no band is given", () => {
    // The Tower and the regions outside the chapter table must keep behaving
    // exactly as before.
    for (const seed of ["t1", "t2", "t3"]) {
      const withoutBand = rollGearPiece(new Rng(seed), C.gear, 13, "ring");
      const sameAgain = rollGearPiece(new Rng(seed), C.gear, 13, "ring", undefined);
      expect(withoutBand).toEqual(sameAgain);
    }
  });
});

describe("a chapter's dungeons drop inside the chapter", () => {
  const chapterDungeons = Object.values(C.dungeons).filter((d) => chapterForDungeon(d, C)?.id === CHAPTER.id);

  it("covers the whole of Nelychbo, boss included", () => {
    expect(chapterDungeons.map((d) => d.id).sort()).toEqual(["nelychbo-1", "nelychbo-2", "nelychbo-boss"]);
  });

  it("never drops outside the band, over many wins", () => {
    for (const dungeon of chapterDungeons) {
      const a = account();
      let seen = 0;
      for (let i = 0; i < 120; i++) {
        const settled = settleRun({
          account: a, dungeon, outcome: "win",
          participantIds: a.activeTeam, lootSeed: `drop:${dungeon.id}:${i}`, now: NOW, config: C,
        });
        for (const g of settled.rewards.gear) {
          seen += 1;
          expect(g.requiredLevel, `${dungeon.id} drop`).toBeGreaterThanOrEqual(CHAPTER.dropLevels.min);
          expect(g.requiredLevel, `${dungeon.id} drop`).toBeLessThanOrEqual(CHAPTER.dropLevels.max);
        }
      }
      expect(seen, `${dungeon.id} actually dropped gear to check`).toBeGreaterThan(0);
    }
  });

  it("settleRun really hands the band down — proved with a narrowed one", () => {
    // Nelychbo's shipped band is 1..20, which is what its drops already did,
    // so a settlement cannot show the difference. Narrow the band and it can:
    // the tutorial fields level-2 enemies, so every drop would sit far below
    // 15 if run.ts did not pass the chapter's band into the roll.
    const narrowed = {
      ...C,
      progression: {
        ...C.progression,
        chapters: [{ ...CHAPTER, dropLevels: { min: 15, max: 20 } }, ...C.progression.chapters.slice(1)],
      },
    };
    const a = account();
    let seen = 0;
    for (let i = 0; i < 120; i++) {
      const settled = settleRun({
        account: a, dungeon: C.dungeons["nelychbo-1"]!, outcome: "win",
        participantIds: a.activeTeam, lootSeed: `narrow:${i}`, now: NOW, config: narrowed,
      });
      for (const g of settled.rewards.gear) {
        seen += 1;
        expect(g.requiredLevel, "a tutorial drop, held to the narrowed band").toBeGreaterThanOrEqual(15);
        expect(g.requiredLevel).toBeLessThanOrEqual(20);
      }
    }
    expect(seen, "the tutorial dropped gear to check").toBeGreaterThan(0);
  });

  it("a dungeon outside the chapters is untouched", () => {
    // windhaven-1 (windhaven) has no chapter — its drops must be exactly what
    // they were, so this compares against a roll made with no band at all.
    const dungeon = C.dungeons["windhaven-1"]!;
    expect(chapterForDungeon(dungeon, C)).toBeUndefined();
    const hardest = Math.max(...[dungeon.enemies, ...(dungeon.stages ?? [])].flat().map((e) => e.level));
    for (const seed of ["f1", "f2", "f3"]) {
      const viaRun = rollLoot(dungeon.loot, dungeon.rewardXp, seed, C.gear, hardest, undefined);
      const bare = rollLoot(dungeon.loot, dungeon.rewardXp, seed, C.gear, hardest);
      expect(viaRun.gearDrops).toEqual(bare.gearDrops);
    }
  });
});

describe("what a second chapter would do", () => {
  it("drops from its region start where the first chapter stopped", () => {
    // Chapter 2 is not shipped (Fenrirs has no monsters yet), so simulate the
    // table entry: the mechanism is what this asserts.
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
    const caveTwo = C.dungeons["hellvorge-1"]!;
    const band = chapterForDungeon(caveTwo, withSecond)!.dropLevels;
    expect(band).toEqual({ min: 20, max: 40 });

    // hellvorge-1's own enemies top out at 17 — inside chapter 2 it drops at 20+.
    for (const slot of SLOTS) {
      const piece = rollGearPiece(new Rng(`c2:${slot}`), C.gear, 17, slot, band);
      expect(piece.requiredLevel, `${slot} from a chapter-2 dungeon`).toBeGreaterThanOrEqual(20);
      expect(piece.requiredLevel).toBeLessThanOrEqual(40);
    }
    // ...and the same dungeon today, outside any chapter, still drops at 17.
    expect(rollGearPiece(new Rng("c2:armor"), C.gear, 17, "armor").requiredLevel).toBe(17);
  });
});
