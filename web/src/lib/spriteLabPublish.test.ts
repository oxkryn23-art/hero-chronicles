/**
 * Sprite Lab's Make live publishes only what the developer changed at this
 * location since its last publish (round 4) - never the rest of this
 * browser's copy, which may be older than what is published.
 */
import { describe, expect, it } from "vitest";
import { mergeScenePatch } from "../../../src/game/official-scene-patch";
import { describePatch, readOfficialScenes, seedOfficialCache, writeOfficialScenes, OFFICIAL_KEY, _resetOfficialCache } from "./officialScene";
import { layoutChanges, mergeUnpublished, nothingUnpublished, publishPatch, type LabFigure, type LabLocation } from "./spriteLabPublish";

const f = (id: string, x: number, y = -3.6): LabFigure => ({ id, x, y, scaleMult: 1, rotDeg: 0 });
const loc = (over: Partial<LabLocation> = {}): LabLocation => ({
  enemies: [f("skeleton", -2, -0.4), f("skeleton", 0, -0.4), f("gargoyle", 2, -0.4), null],
  ground: { groundTop: 1.5, groundBottom: -4.8, scaleFar: 0.8, scaleNear: 1.1 },
  cam: { zoom: 1.2, panX: 0, panY: -0.5 },
  shadow: { opacity: 0.5, size: 1 },
  bg: "/maps/castle.jpg",
  ...over,
});
const heroes = () => [f("mesna", -4), f("lena", -1.4), f("flena", 1.2), f("feekin", 3.8)];

describe("what a save of the layout records as changed", () => {
  it("a dragged hero: that slot only", () => {
    const after = heroes();
    after[2] = { ...after[2]!, x: 1.5 };
    expect(layoutChanges({ heroes: heroes(), loc: loc() }, { heroes: after, loc: loc() })).toEqual({ heroes: [2], enemies: [], setup: [] });
  });

  it("an enemy swapped, removed or scaled, and the camera: those slots and that part", () => {
    const before = loc();
    const after = loc({ cam: { zoom: 1.3, panX: 0, panY: -0.5 } });
    after.enemies[0] = f("gargoyle", -2, -0.4);
    after.enemies[1] = null;
    after.enemies[2] = { ...after.enemies[2]!, scaleMult: 1.2 };
    expect(layoutChanges({ heroes: heroes(), loc: before }, { heroes: heroes(), loc: after })).toEqual({ heroes: [], enemies: [0, 1, 2], setup: ["cam"] });
  });

  it("nothing moved, or float noise from the 3D scene: nothing", () => {
    const after = loc();
    after.enemies[0] = { ...after.enemies[0]!, rotDeg: 1e-12 };
    expect(nothingUnpublished(layoutChanges({ heroes: heroes(), loc: loc() }, { heroes: heroes(), loc: after }))).toBe(true);
  });

  it("a location saved for the first time is the baseline, not an edit", () => {
    expect(layoutChanges({ heroes: heroes(), loc: undefined }, { heroes: heroes(), loc: loc() })).toEqual({ heroes: [], enemies: [], setup: [] });
  });

  it("changes add up until published", () => {
    expect(mergeUnpublished({ heroes: [2], enemies: [], setup: ["cam"] }, { heroes: [0, 2], enemies: [1], setup: ["bg"] }))
      .toEqual({ heroes: [0, 2], enemies: [1], setup: ["bg", "cam"] });
  });
});

describe("what Make live sends", () => {
  it("only the changed slots and parts, and the published scene keeps the rest", () => {
    // published: Try Spells lined the enemies up and set a monster size since this browser last looked
    const server = {
      bg: "/maps/castle.jpg", cam: { zoom: 1.2, panX: 0, panY: -0.5 }, ground: loc().ground, shadow: loc().shadow,
      heroes: heroes().map((h, slot) => ({ ...h!, slot })),
      enemies: [{ ...f("skeleton", -1.5, -0.3)!, slot: 0 }, { ...f("skeleton", 0.3, -0.3)!, slot: 1 }, { ...f("gargoyle", 2.1, -0.3)!, slot: 2 }],
      sizes: { monster: 1.3 },
      savedAt: 1,
    };
    // this browser: the old enemy spots, and hero 2 just moved
    const mine = heroes();
    mine[2] = { ...mine[2]!, x: 1.6 };
    const patch = publishPatch({ heroes: mine, loc: loc() }, { heroes: [2], enemies: [], setup: [] }, false);
    expect(patch).toEqual({ heroes: { 2: { id: "flena", x: 1.6, y: -3.6, scaleMult: 1, rotDeg: 0 } } });
    const out = mergeScenePatch(server, patch, 2) as Record<string, any>;
    expect(out.enemies).toEqual(server.enemies);
    expect(out.sizes).toEqual({ monster: 1.3 });
    expect(out.heroes[2].x).toBe(1.6);
    expect(out.heroes[1]).toEqual(server.heroes[1]);
  });

  it("a key with nothing published yet: the whole location", () => {
    const patch = publishPatch({ heroes: heroes(), loc: loc() }, undefined, true);
    expect(Object.keys(patch).sort()).toEqual(["bg", "cam", "enemies", "ground", "heroes", "shadow"]);
    expect(patch.enemies?.["3"]).toBeNull();
    expect(typeof mergeScenePatch(undefined, patch, 1)).toBe("object");
  });

  it("nothing changed: an empty patch", () => {
    expect(publishPatch({ heroes: heroes(), loc: loc() }, { heroes: [], enemies: [], setup: [] }, false)).toEqual({});
  });

  it("says what it sends", () => {
    expect(describePatch({ heroes: { 2: null }, enemies: { 0: null, 1: null }, cam: {}, bg: "x", sizes: { boss: 1 } }))
      .toBe("hero slot 3; enemy slot 1, 2; background, camera; size of boss");
  });
});

describe("the game reads the server's scenes, and only those", () => {
  it("a key only this browser has (an old local publish, one deleted on the server) is gone once the server's scenes arrive", () => {
    const scene = { bg: "/a.jpg", heroes: [], enemies: [] };
    writeOfficialScenes({ "nelychbo-1-1": scene as never, "local-only-1-1": scene as never });
    _resetOfficialCache();
    expect(Object.keys(readOfficialScenes()).sort(), "before the fetch: this browser's mirror").toEqual(["local-only-1-1", "nelychbo-1-1"]);
    seedOfficialCache({ "nelychbo-1-1": { ...scene, bg: "/b.jpg" } });
    expect(Object.keys(readOfficialScenes())).toEqual(["nelychbo-1-1"]);
    expect(readOfficialScenes()["nelychbo-1-1"]!.bg).toBe("/b.jpg");
    expect(Object.keys(JSON.parse(localStorage.getItem(OFFICIAL_KEY)!))).toEqual(["nelychbo-1-1"]);
  });
});
