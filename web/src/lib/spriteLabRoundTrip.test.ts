/**
 * EVERY PUBLISHED SCENE, LOADED INTO SPRITE LAB AND SAVED UNCHANGED, COMES BACK BYTE FOR BYTE
 * (the developer, 2026-11-11: "keep all published data - monsters, heroes, bosses, positions and
 * sizes must not change or be recomputed").
 *
 * The lab's path, with its own functions: Load published (layoutFromPublished) -> the live scene
 * read back by a save (roundTransform, the snapshot's rounding) -> what that save records as
 * changed (layoutChanges) -> what Make live sends (publishPatch) -> what the server stores
 * (mergeScenePatch, the route's own merge). Unchanged, Make live sends nothing at all; and even a
 * first-publish of the whole location rebuilds content/officialScenes.json to the byte.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { layoutChanges, layoutFromPublished, nothingUnpublished, publishPatch, roundTransform, type LabFigure } from "./spriteLabPublish";
import { isEmptyPatch, mergeScenePatch } from "../../../src/game/official-scene-patch";

const FILE = resolve(__dirname, "../../../content/officialScenes.json");
const TEXT = readFileSync(FILE, "utf8");
const ALL = JSON.parse(TEXT) as Record<string, Record<string, unknown> & { savedAt: number }>;
const KEYS = Object.keys(ALL);

/** A save's read-back of the live scene: every figure through the snapshot's rounding, `row` added as the lab adds it. */
function savedAgain<T extends LabFigure>(f: T): T {
  return f ? ({ ...f, ...roundTransform(f), row: "front" } as T) : f;
}

describe("Load published, then save without a change", () => {
  it("covers every published scene", () => expect(KEYS.length).toBeGreaterThanOrEqual(22));
  for (const key of KEYS) {
    it(`${key}: nothing to publish, and the whole location republished is the same bytes`, () => {
      const scene = ALL[key]!;
      const loaded = layoutFromPublished(scene as Parameters<typeof layoutFromPublished>[0]);
      // every published figure has a slot in the lab (it has 4 a side)
      expect(loaded.heroes.filter(Boolean).length).toBe((scene.heroes as unknown[]).length);
      expect(loaded.loc.enemies.filter(Boolean).length).toBe((scene.enemies as unknown[]).length);
      const saved = { heroes: loaded.heroes.map(savedAgain), loc: { ...loaded.loc, enemies: loaded.loc.enemies.map(savedAgain) } };
      // the save records no change, so Make live has nothing to send - the server's copy is not touched
      const changed = layoutChanges({ heroes: loaded.heroes, loc: loaded.loc }, saved);
      expect(nothingUnpublished(changed)).toBe(true);
      expect(isEmptyPatch(publishPatch(saved, changed, false))).toBe(true);
      // a whole-location publish of the same layout: onto nothing, and onto the scene itself
      const whole = publishPatch(saved, undefined, true);
      const fresh = mergeScenePatch(undefined, whole, scene.savedAt);
      const onto = mergeScenePatch(scene, whole, scene.savedAt);
      expect(JSON.stringify(fresh)).toBe(JSON.stringify(scene));
      expect(JSON.stringify(onto)).toBe(JSON.stringify(scene));
    });
  }
  it("the whole file, rebuilt from the round trip, is the file", () => {
    const rebuilt: Record<string, unknown> = {};
    for (const key of KEYS) {
      const scene = ALL[key]!;
      const loaded = layoutFromPublished(scene as Parameters<typeof layoutFromPublished>[0]);
      const saved = { heroes: loaded.heroes.map(savedAgain), loc: { ...loaded.loc, enemies: loaded.loc.enemies.map(savedAgain) } };
      rebuilt[key] = mergeScenePatch(undefined, publishPatch(saved, undefined, true), scene.savedAt);
    }
    const eol = TEXT.includes("\r\n") ? "\r\n" : "\n";
    const text = JSON.stringify(rebuilt, null, 2).replace(/\n/g, eol) + (TEXT.endsWith(eol) ? eol : "");
    expect(text === TEXT).toBe(true);
  });
  it("a figure's level stays with it (the server keeps a slot's level when Make live sends none)", () => {
    const scene = { ...ALL["nelychbo-8-3"]!, enemies: (ALL["nelychbo-8-3"]!.enemies as Record<string, unknown>[]).map((f, i) => (i === 0 ? { ...f, level: 10 } : f)) };
    const loaded = layoutFromPublished(scene as unknown as Parameters<typeof layoutFromPublished>[0]);
    expect(loaded.loc.enemies[0]).toMatchObject({ id: "lich", level: 10 });
    const onto = mergeScenePatch(scene, publishPatch(loaded, undefined, true), scene.savedAt) as { enemies: { level?: number }[] };
    expect(onto.enemies[0]!.level).toBe(10);
  });
});
