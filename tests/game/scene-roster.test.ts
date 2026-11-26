/**
 * ONE RULE, TWO READERS — AND A TEST THAT THEY REALLY ARE THE SAME ONE.
 *
 * `sceneDungeon()` decides, server-side, which of a published scene's figures
 * become enemies in the fight. Sprite Lab's "Make live" warns the developer
 * about the ones that will not. Those two answers must be identical, and the
 * failure when they are not is silent on both ends: the lab says nothing and
 * the fight quietly fields something else.
 *
 * So this does not check that both sides call a function with the same name.
 * It runs `sceneDungeon` — the real decision — over a scene and checks that
 * the shared predicate predicted its output, id for id. A copied rule that
 * drifted would disagree here even while both files still compiled.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { sceneDungeon } from "../../src/game/scene-dungeon";
import { LAST_STAGE, dungeonIdForStage } from "../../src/game/regionStages";
import {
  DUNGEON_REGION, REGION_PARTS, battleAcceptsEnemy, dungeonsForRegion,
  parseSceneKey, regionIsFought, sceneRosterWarnings, waveCountOf,
} from "../../src/game/sceneRoster";

// A dungeon the region table actually routes, so the scene is read at all.
const DUNGEON_ID = Object.keys(DUNGEON_REGION)[0]!;
const REGION = DUNGEON_REGION[DUNGEON_ID]!;
const base = () => DEFAULT_CONFIG.dungeons[DUNGEON_ID]!;

const fig = (id: string, slot: number) => ({ id, slot, x: 0, y: 0, scaleMult: 1, rotDeg: 0 });
const readerFor = (enemies: { id: string; slot: number }[]) => ({
  get: (key: string) => (key === `${REGION}-1-1` ? { enemies } : undefined),
});

/** Which ids `sceneDungeon` really kept, in the wave it built. */
const keptBy = (ids: string[]): string[] => {
  const d = sceneDungeon(base(), 1, DEFAULT_CONFIG, readerFor(ids.map((id, i) => fig(id, i))));
  return (d?.enemies ?? []).map((e) => e.heroId);
};

describe("the rule the lab warns with is the rule the battle applies", () => {
  // Real ids from the config, a hero, and two that cannot exist. The ids are
  // read out of the config rather than typed, so this keeps testing real
  // characters after someone renames one.
  const known = Object.keys(DEFAULT_CONFIG.heroes);

  it("has something to test with", () => {
    expect(known.length).toBeGreaterThan(4);
    expect(DUNGEON_ID).toBeTruthy();
    expect(REGION).toBeTruthy();
  });

  it("predicts sceneDungeon's own output, id for id", () => {
    const sample = [...known.slice(0, 6), "no-such-monster", ...known.slice(6, 9), "also-not-real"];
    const kept = keptBy(sample);
    const predicted = sample.filter((id) => battleAcceptsEnemy(id, DEFAULT_CONFIG));
    expect(kept).toEqual(predicted);
    // and the prediction has to be doing work — not just echoing the input
    expect(predicted.length).toBeLessThan(sample.length);
  });

  it("agrees on every id in the config, one at a time", () => {
    const disagreed: string[] = [];
    for (const id of [...known, "definitely-not-a-character"]) {
      const survived = keptBy([id]).includes(id);
      if (survived !== battleAcceptsEnemy(id, DEFAULT_CONFIG)) disagreed.push(id);
    }
    expect(disagreed).toEqual([]);
  });

  it("drops the whole wave to config when nothing is usable", () => {
    // sceneDungeon returns null (→ caller keeps the config dungeon) rather
    // than an empty wave, which is the fallback the warning describes.
    const d = sceneDungeon(base(), 1, DEFAULT_CONFIG, readerFor([fig("nope", 0), fig("still-nope", 1)]));
    expect(d).toBeNull();
  });
});

describe("what the developer is warned about", () => {
  const heroSlotIds = ["flena", "memfis"]; // the lab's own hero list, passed in

  it("names each dropped figure and its slot", () => {
    const w = sceneRosterWarnings(`${REGION}-1-1`, [fig("gargoyle", 0), fig("nope", 1)], DEFAULT_CONFIG, heroSlotIds);
    expect(w.some((s) => s.includes('"nope"') && s.includes("slot 2"))).toBe(true);
    expect(w.some((s) => s.includes("gargoyle"))).toBe(false);
  });

  it("says the fight falls back when nothing survives", () => {
    const w = sceneRosterWarnings(`${REGION}-1-1`, [fig("nope", 0)], DEFAULT_CONFIG, heroSlotIds);
    expect(w.some((s) => s.includes("dungeon's own roster"))).toBe(true);
  });

  it("says a region nothing routes to is published but never read", () => {
    // A key whose region is not one of the world's regions at all — there is
    // no stage row to look up, so this is the only thing that can be said.
    const w = sceneRosterWarnings("not-a-region-1-1", [fig("gargoyle", 0)], DEFAULT_CONFIG, heroSlotIds);
    expect(w.some((s) => s.includes("no dungeon routes to region") && s.includes("not-a-region"))).toBe(true);
    // ...and stays quiet for a region that IS fought
    const ok = sceneRosterWarnings(`${REGION}-1-1`, [fig("gargoyle", 0)], DEFAULT_CONFIG, heroSlotIds);
    expect(ok.some((s) => s.includes("no dungeon routes"))).toBe(false);
  });

  it("mentions a hero in an enemy slot without forbidding it", () => {
    const w = sceneRosterWarnings(`${REGION}-1-1`, [fig("flena", 0)], DEFAULT_CONFIG, heroSlotIds);
    expect(w.some((s) => s.includes("fight as enemies"))).toBe(true);
    // it is allowed, so it is NOT reported as dropped
    expect(w.some((s) => s.includes("will drop it"))).toBe(false);
    // and the battle really does keep it — the note must not contradict it
    expect(keptBy(["flena"])).toEqual(["flena"]);
  });

  it("says nothing at all about a clean scene", () => {
    const clean = ["gargoyle", "witch", "deathknight", "zombie"].filter((id) => DEFAULT_CONFIG.heroes[id]);
    expect(clean.length).toBe(4);
    expect(sceneRosterWarnings(`${REGION}-1-1`, clean.map(fig2), DEFAULT_CONFIG, heroSlotIds)).toEqual([]);
  });
  function fig2(id: string, i: number) { return fig(id, i); }
});

describe("whether THIS location's battle reads the scene", () => {
  // A region being routed says nothing about a location within it: Nelychbo's
  // rows 1-2 run nelychbo-1, 3-7 nelychbo-2, 8 nelychbo-boss. All three are in
  // the table now; the warning exists for the next row that is not.
  const heroSlotIds: string[] = [];
  const warnFor = (loc: number, part = 1) =>
    sceneRosterWarnings(`${REGION}-${loc}-${part}`, [fig("gargoyle", 0)], DEFAULT_CONFIG, heroSlotIds);

  it("is quiet on every one of Nelychbo's eight rows", () => {
    for (let loc = 1; loc <= LAST_STAGE; loc++) {
      expect(warnFor(loc), `location ${loc}`).toEqual([]);
    }
  });

  it("and every one really is read — checked against sceneDungeon itself", () => {
    // The claim the silence makes. Runs the real resolver per location with
    // that location's own dungeon, exactly as startManualBattle would.
    for (let loc = 1; loc <= LAST_STAGE; loc++) {
      const dungeonId = dungeonIdForStage("nightfallen", loc)!;
      const dungeon = DEFAULT_CONFIG.dungeons[dungeonId]!;
      const scenes = { get: (k: string) => (k === `${REGION}-${loc}-1` ? { enemies: [fig("gargoyle", 0)] } : undefined) };
      const out = sceneDungeon(dungeon, loc, DEFAULT_CONFIG, scenes);
      expect(out?.enemies.map((e) => e.heroId), `location ${loc} (${dungeonId})`).toEqual(["gargoyle"]);
    }
  });

  it("names the dungeon when a location's own dungeon reads no scene", () => {
    // windhaven runs windhaven-1 on every row, and windhaven-1 is not in the table.
    const w = sceneRosterWarnings("windhaven-1-1", [fig("gargoyle", 0)], DEFAULT_CONFIG, heroSlotIds);
    expect(w.some((s) => s.includes("no battle reads it") && s.includes("location 1") && s.includes("windhaven-1"))).toBe(true);
  });

  it("says so when a location runs no dungeon at all", () => {
    // frosthold and mirehollow are real islands with no content yet.
    for (const region of ["frosthold", "mirehollow"]) {
      const w = sceneRosterWarnings(`${region}-1-1`, [fig("gargoyle", 0)], DEFAULT_CONFIG, heroSlotIds);
      expect(w.some((s) => s.includes("runs no dungeon at all")), region).toBe(true);
    }
  });

  it("warns that a part past the dungeon's waves ADDS one", () => {
    // nelychbo-1 has 2 waves; the lab offers 3 parts. A part-3 scene there does
    // not replace a wave, it appends one - and that wave has no config level.
    expect(waveCountOf(DEFAULT_CONFIG.dungeons["nelychbo-1"]!)).toBe(2);
    const w = warnFor(1, 3);
    expect(w.some((s) => s.includes("Part 3") && s.includes("nelychbo-1") && s.includes("ADDS a wave"))).toBe(true);
    // ...and it is true: sceneDungeon really does grow the dungeon a stage
    const scenes = { get: (k: string) => (k === `${REGION}-1-3` ? { enemies: [fig("gargoyle", 0)] } : undefined) };
    const out = sceneDungeon(DEFAULT_CONFIG.dungeons["nelychbo-1"]!, 1, DEFAULT_CONFIG, scenes)!;
    expect(1 + (out.stages?.length ?? 0)).toBe(3);
  });

  it("stays quiet for a part the dungeon does have", () => {
    expect(waveCountOf(DEFAULT_CONFIG.dungeons["nelychbo-2"]!)).toBe(3);
    expect(warnFor(3, 3)).toEqual([]);
  });

  it("parses a scene key without splitting the region's own dash", () => {
    expect(parseSceneKey("nelychbo-1-1")).toEqual({ region: "nelychbo", location: 1, part: 1 });
    expect(parseSceneKey("two-part-name-8-3")).toEqual({ region: "two-part-name", location: 8, part: 3 });
    expect(parseSceneKey("not-a-key")).toBeNull();
  });
});

describe("the region tables", () => {
  it("route at least one dungeon, and answer about it consistently", () => {
    expect(Object.keys(DUNGEON_REGION).length).toBeGreaterThan(0);
    expect(regionIsFought(REGION)).toBe(true);
    expect(dungeonsForRegion(REGION)).toContain(DUNGEON_ID);
    expect(regionIsFought("a-region-nothing-maps-to")).toBe(false);
    expect(dungeonsForRegion("a-region-nothing-maps-to")).toEqual([]);
  });

  it("name real dungeons", () => {
    for (const id of Object.keys(DUNGEON_REGION)) {
      expect(DEFAULT_CONFIG.dungeons[id], id).toBeTruthy();
    }
  });

  it("give every routed region a part count", () => {
    for (const region of Object.values(DUNGEON_REGION)) {
      expect(REGION_PARTS[region], region).toBeGreaterThan(0);
    }
  });
});

describe("neither side keeps its own copy of the rule", () => {
  // The point of the module. A re-inlined `config.heroes[...]` check in
  // scene-dungeon.ts is exactly the drift this file exists to prevent, and it
  // would pass every behavioural test above on the day it was written.
  it("scene-dungeon.ts imports it and does not re-test config.heroes", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(process.cwd(), "src", "game", "scene-dungeon.ts"), "utf8");
    expect(src).toContain('from "./sceneRoster"');
    expect(src).toContain("battleAcceptsEnemy(");
    expect(src).not.toMatch(/config\.heroes\[[^\]]+\]/);
    // and the tables are no longer declared there
    expect(src).not.toMatch(/const DUNGEON_REGION\b/);
    expect(src).not.toMatch(/const REGION_PARTS\b/);
  });

  it("Sprite Lab imports the same module rather than its own check", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const lab = readFileSync(resolve(process.cwd(), "web", "src", "lib", "SpriteLab.svelte"), "utf8");
    expect(lab).toContain("src/game/sceneRoster");
    expect(lab).toContain("sceneRosterWarnings(");
    // the publish path must actually carry them out to the caller
    expect(lab).toContain("warnings");
    expect(lab).toContain("published.warnings");
  });
});
