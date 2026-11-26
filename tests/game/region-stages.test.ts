/**
 * WHICH DUNGEON EACH REGION-MENU ROW RUNS — and who is allowed to know it.
 *
 * This table used to live inside Adventure.svelte. Sprite Lab now needs the
 * same answer, to tell the developer whether a battle started from the location
 * they just published will read their scene; a second copy would drift and the
 * tool would promise a fight that never happens (sceneRoster.ts carries the
 * same argument about `battleAcceptsEnemy`).
 *
 * The move had to be behaviour-for-behaviour identical, so the row-by-row
 * expectations below are written out rather than derived from the table — a
 * test that recomputed them from ISLANDS would agree with any table at all,
 * including a broken one.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/game/config";
import {
  ISLANDS, LAST_STAGE, battleTitle, dungeonIdForStage, isChapterBossDungeon, islandOfSceneRegion,
  fightBoss, locationName, sceneRegionOf, stageDungeonCandidates,
} from "../../src/game/regionStages";
import { chapterEndedBy } from "../../src/game/chapters";

describe("Nelychbo's eight rows", () => {
  // Written down, not computed: stages 1-2 tutorial, 3-7 the harder dungeon,
  // 8 the chapter boss. This is the shape the region menu has always had.
  const EXPECTED: Record<number, string> = {
    1: "nelychbo-1", 2: "nelychbo-1",
    3: "nelychbo-2", 4: "nelychbo-2", 5: "nelychbo-2", 6: "nelychbo-2", 7: "nelychbo-2",
    8: "nelychbo-boss",
  };

  it("run the dungeons the menu has always run", () => {
    for (const [stage, id] of Object.entries(EXPECTED)) {
      expect(dungeonIdForStage("nightfallen", Number(stage)), `stage ${stage}`).toBe(id);
    }
  });

  it("fall back down a candidate list rather than going dead", () => {
    // What Adventure.svelte's own `dungeons.find(...) ?? ...` chain walks when
    // the server did not send the first choice.
    expect(stageDungeonCandidates("nightfallen", LAST_STAGE)).toEqual(["nelychbo-boss", "nelychbo-2", "nelychbo-1"]);
    expect(stageDungeonCandidates("nightfallen", 3)).toEqual(["nelychbo-2", "nelychbo-1"]);
    expect(stageDungeonCandidates("nightfallen", 1)).toEqual(["nelychbo-1"]);
  });

  it("name dungeons that exist", () => {
    for (let stage = 1; stage <= LAST_STAGE; stage++) {
      for (const id of stageDungeonCandidates("nightfallen", stage)) {
        expect(DEFAULT_CONFIG.dungeons[id], `stage ${stage} → ${id}`).toBeTruthy();
      }
    }
  });
});

describe("islands with no content", () => {
  it("answer with nothing rather than a wrong guess", () => {
    expect(stageDungeonCandidates("frosthold", 1)).toEqual([]);
    expect(dungeonIdForStage("frosthold", 1)).toBeUndefined();
    expect(stageDungeonCandidates("not-an-island", 1)).toEqual([]);
  });

  it("a region with one dungeon runs it on every row", () => {
    for (let stage = 1; stage <= LAST_STAGE; stage++) {
      expect(dungeonIdForStage("windhaven", stage), `stage ${stage}`).toBe("windhaven-1");
    }
  });
});

describe("the scene-key region is not the island key", () => {
  it("maps Nelychbo both ways", () => {
    expect(sceneRegionOf("nightfallen")).toBe("nelychbo");
    expect(islandOfSceneRegion("nelychbo")).toBe("nightfallen");
  });

  it("leaves every other island alone", () => {
    for (const key of Object.keys(ISLANDS)) {
      if (key === "nightfallen") continue;
      expect(sceneRegionOf(key), key).toBe(key);
      expect(islandOfSceneRegion(key), key).toBe(key);
    }
  });

  it("answers null for a region that is no island", () => {
    expect(islandOfSceneRegion("not-a-region")).toBeNull();
  });
});

describe("Adventure.svelte reads the shared table rather than its own", () => {
  // The whole point of the move. A re-declared `const ISLANDS = {...}` in the
  // component would pass every behavioural test above on the day it was written.
  it("imports it and declares none of it locally", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(process.cwd(), "web", "src", "lib", "Adventure.svelte"), "utf8");
    expect(src).toContain("src/game/regionStages");
    expect(src).toContain("stageDungeonCandidates(");
    expect(src).not.toMatch(/const ISLANDS\s*[:=]/);
    expect(src).not.toMatch(/const LAST_STAGE\s*=/);
    expect(src).not.toMatch(/const REGION_TO_DUNGEON\s*[:=]/);
  });
});

/**
 * WHAT A PLACE IS CALLED.
 *
 * The eight location names are Nelychbo's own; every other island wore them
 * only because the list was hardcoded in the region menu with no region to
 * hang it on. The designer's call (2026-09-27): they belong to Nelychbo, the
 * rest read "Stage n" until he names them. Since 2026-10-12 every island a
 * fight can be started in has eight of its own (placeholders for all but
 * Nelychbo), so the location intro names the place everywhere.
 */
describe("location names belong to an island", () => {
  it("gives Nelychbo its eight, in the order the rows are walked", () => {
    // Written out rather than read back out of LOCATION_NAMES — a test that
    // indexed the same table would agree with any table at all.
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((n) => locationName("nightfallen", n))).toEqual([
      "Outskirts", "South", "East", "Paths", "Left Wing", "Right Wing", "Square", "Lord's Grave",
    ]);
  });

  it("gives the other fighting islands their own first and last rows", () => {
    // written out, for the same reason as above
    expect([1, LAST_STAGE].map((n) => locationName("windhaven", n))).toEqual(["Gale Steps", "Tempest Spire"]);
    expect([1, LAST_STAGE].map((n) => locationName("verdanthia", n))).toEqual(["Mossy Glade", "Heartwood"]);
    expect([1, LAST_STAGE].map((n) => locationName("hellvorge", n))).toEqual(["Ash Gate", "Hellmouth"]);
  });

  it("names every row of every island a fight can be started in: its own, two words at most, never another's", () => {
    const seen = new Map<string, string>();
    for (const key of Object.keys(ISLANDS)) {
      if (!stageDungeonCandidates(key, 1).length) continue;
      for (let n = 1; n <= LAST_STAGE; n++) {
        const name = locationName(key, n);
        expect(name, `${key} ${n}`).not.toMatch(/^Stage \d+$/);
        expect(name.split(" ").length, `${key} ${n}: ${name}`).toBeLessThanOrEqual(2);
        expect(seen.get(name), `${name} on ${key} and ${seen.get(name)}`).toBeUndefined();
        seen.set(name, key);
      }
    }
  });

  it("numbers the rows of an island no fight is started in yet instead of lending it another's", () => {
    for (const key of Object.keys(ISLANDS)) {
      if (stageDungeonCandidates(key, 1).length) continue;
      for (let n = 1; n <= LAST_STAGE; n++) expect(locationName(key, n), `${key} ${n}`).toBe(`Stage ${n}`);
    }
  });

  it("numbers a row past the end of the list", () => {
    expect(locationName("nightfallen", LAST_STAGE + 1)).toBe(`Stage ${LAST_STAGE + 1}`);
  });
});

describe("the title a finished fight is announced under", () => {
  it("names the region and the location, from the SCENE region a run carries", () => {
    // "nelychbo" is the scene region; "Nelychbo" can only have come from
    // REGION_NAMES.nightfallen, which the caller has no other way to reach.
    expect(battleTitle("nelychbo", 1)).toBe("Nelychbo — Outskirts");
    expect(battleTitle("nelychbo", 8)).toBe("Nelychbo — Lord's Grave");
  });

  it("names the location on every fighting island, numbers it on one with no names yet", () => {
    expect(battleTitle("windhaven", 1)).toBe("Windhaven — Gale Steps");
    expect(battleTitle("frosthold", 2)).toBe("frosthold — Stage 2");
  });

  it("answers null for a region that is no island, so the caller can fall back", () => {
    expect(battleTitle("not-a-region", 1)).toBeNull();
  });

  it("never announces a dungeon's own name — that is the balance name", () => {
    // The bug this replaced: a fight the knight calls Nelychbo finished on a
    // screen reading the dungeon's name. Whatever nelychbo-1 is called, the
    // title must not be it.
    const dungeonName = DEFAULT_CONFIG.dungeons["nelychbo-1"]!.name;
    expect(battleTitle("nelychbo", 1)).not.toBe(dungeonName);
  });
});

describe("the region menu and Sprite Lab read the shared names rather than their own", () => {
  const read = async (...parts: string[]) => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    return readFileSync(resolve(process.cwd(), ...parts), "utf8");
  };
  // Both had their own copy of the eight, and a third would have been the
  // victory screen's. The names are one table now; a re-declared array would
  // pass every behavioural test above on the day it was written.
  it("Adventure.svelte declares neither the names nor the region nouns", async () => {
    const src = await read("web", "src", "lib", "Adventure.svelte");
    expect(src).toContain("src/game/regionStages");
    expect(src).toContain("locationName(");
    expect(src).not.toMatch(/const STAGE_NAMES\s*[:=]/);
    expect(src).not.toMatch(/const REGION_NAMES\s*[:=]/);
  });

  it("SpriteLab.svelte declares neither", async () => {
    const src = await read("web", "src", "lib", "SpriteLab.svelte");
    expect(src).toContain("src/game/regionStages");
    expect(src).toContain("locationName(");
    expect(src).not.toMatch(/const LOCATION_NAMES\s*[:=]/);
  });

  it("neither of them still spells the eight out", async () => {
    for (const file of ["Adventure.svelte", "SpriteLab.svelte"]) {
      expect(await read("web", "src", "lib", file), file).not.toContain('"Left Wing"');
    }
  });
});

// The boss bar (2026-10-06) shows only on a chapter's boss fight. The client
// asks this table; the server's own list is config.progression.chapters. They
// must name the same dungeons - the server's list is the origin, so a boss
// dungeon added to a chapter and not here fails, and so does the reverse.
describe("a chapter's boss fight", () => {
  it("is exactly the dungeons the server's chapters end on", () => {
    const server = DEFAULT_CONFIG.progression.chapters.map((c) => c.bossDungeonId).sort();
    expect(server.length).toBeGreaterThan(0);
    const client = Object.keys(DEFAULT_CONFIG.dungeons).filter((id) => isChapterBossDungeon(id)).sort();
    expect(client).toEqual(server);
    for (const id of Object.keys(DEFAULT_CONFIG.dungeons)) {
      expect(isChapterBossDungeon(id), id).toBe(chapterEndedBy(id, DEFAULT_CONFIG) !== undefined);
    }
  });

  it("is nelychbo-boss, and not 1-1's dungeon, nor nelychbo-2, nor nothing", () => {
    expect(isChapterBossDungeon("nelychbo-boss")).toBe(true);
    expect(isChapterBossDungeon("nelychbo-1")).toBe(false);
    expect(isChapterBossDungeon("nelychbo-2")).toBe(false);
    expect(isChapterBossDungeon(null)).toBe(false);
  });

  it("is what the game hands the battle - the dungeon it started, never a PvP fight", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const app = readFileSync(resolve(__dirname, "../../web/src/App.svelte"), "utf8");
    expect(app).toMatch(/chapterBoss=\{!pvpMode && isChapterBossDungeon\(battleDungeonId\)\}/);
  });
});

/**
 * The boss a location's pictures show (the team select's boss square, the
 * world map's Lord's Grave pin): the entry a chapter's boss fight MARKS,
 * wherever he stands - never its first enemy, a skeleton, which the pin drew
 * until 2026-10-18, and never a boss of a fight that is no chapter's finale.
 */
describe("fightBoss", () => {
  const e = (heroId: string, boss?: true) => ({ heroId, level: 1, ...(boss ? { boss } : {}) });
  const chapters = DEFAULT_CONFIG.progression.chapters;
  it("is the entry the chapter's boss fight marks, in any wave", () => {
    // a fight only this function reads: the mark on a wave-3 banshee, a skeleton first
    const fight = { id: "nelychbo-boss", enemies: [e("skeleton")], stages: [[e("witch")], [e("zombie"), e("banshee", true)]] };
    expect(fightBoss(fight, chapters)?.heroId).toBe("banshee");
    expect(fightBoss({ ...fight, id: "windhaven-1" }, chapters), "no chapter's boss fight").toBeNull();
    expect(fightBoss({ id: "nelychbo-boss", enemies: [e("skeleton")] }, chapters), "nobody marked").toBeNull();
  });
  it("is Lord's Grave's lich in the real config, and nobody in the dungeons that mark one outside a chapter", () => {
    expect(fightBoss(DEFAULT_CONFIG.dungeons["nelychbo-boss"]!, chapters)?.heroId).toBe("lich");
    for (const id of ["windhaven-1", "hellvorge-1", "verdanthia-1"]) {
      const d = DEFAULT_CONFIG.dungeons[id]!;
      // they do mark one - the reason the boss window must not follow the mark alone
      expect([d.enemies, ...(d.stages ?? [])].flat().some((x) => x.boss), id).toBe(true);
      expect(fightBoss(d, chapters), id).toBeNull();
    }
  });
});
