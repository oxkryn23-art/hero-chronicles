/**
 * Sizes on a published scene, and Try Spells' Layout (round 3): a kind's size
 * multiplies every figure of that kind; a scene without sizes stands exactly
 * as before; Line up moves only the anchor's side and never the anchor;
 * Publish sends the sides lined up and the sizes changed, nothing else.
 */
import { describe, it, expect } from "vitest";
import { projectFigureFeet, sizeOf, type OfficialScene } from "./officialScene";
import { layoutPatch, layoutScene, sceneKeyOf } from "./trySpells";

const MAP = { leftPct: 0, topPct: 0, widthPct: 100, heightPct: 100 };
const scene = (over: Partial<OfficialScene> = {}): OfficialScene => ({
  bg: "/bg.jpg", cam: { zoom: 1, panX: 0, panY: 0 }, ground: { groundTop: 1.5, groundBottom: -4.8, scaleFar: 0.8, scaleNear: 1.1 },
  shadow: { opacity: 0.5, size: 1 },
  heroes: [0, 1, 2, 3].map((slot) => ({ id: "mesna", slot, x: -4 + slot * 2.6, y: -3.6 + (slot % 2) * 0.4, scaleMult: 1, rotDeg: 0 })),
  enemies: [0, 1, 2].map((slot) => ({ id: "skeleton", slot, x: -3 + slot * 3, y: -0.4, scaleMult: 1.1, rotDeg: 0 })),
  savedAt: 1, ...over,
});

describe("a scene's sizes", () => {
  it("a kind's size multiplies every figure of that kind; the others stand as they were", () => {
    const s = scene({ sizes: { monster: 1.5, boss: 0.8 } });
    const fig = s.enemies[0]!;
    const plain = projectFigureFeet(scene(), fig, 16 / 9, MAP).scale;
    expect(projectFigureFeet(s, fig, 16 / 9, MAP, "monster").scale).toBeCloseTo(plain * 1.5, 9);
    expect(projectFigureFeet(s, fig, 16 / 9, MAP, "boss").scale).toBeCloseTo(plain * 0.8, 9);
    expect(projectFigureFeet(s, fig, 16 / 9, MAP, "hero").scale, "no hero size set").toBeCloseTo(plain, 9);
  });

  it("a scene published before has none, and stands exactly as it did", () => {
    const old = scene();
    expect(sizeOf(old, "hero")).toBe(1);
    expect(projectFigureFeet(old, old.heroes[1]!, 16 / 9, MAP, "hero")).toEqual(projectFigureFeet(old, old.heroes[1]!, 16 / 9, MAP));
    expect(sizeOf({ sizes: { hero: -2 } }, "hero"), "nonsense is ignored").toBe(1);
  });

  // round 4: Publish must not overwrite what it did not change
  it("Try Spells' Publish sends the side it lined up and the size it changed, nothing else", () => {
    const published = scene({ sizes: { monster: 1.2, boss: 0.9 } });
    let draft = layoutScene(published, { side: "enemies", anchor: 1, gapPct: 30, tiltDeg: 6, mapAspect: 16 / 9, sizes: { hero: 1, monster: 1.4, boss: 0.9 } });
    // this browser's copy of the heroes is older than the server's: they must not go
    draft = { ...draft, heroes: draft.heroes.map((f) => ({ ...f, x: f.x + 1 })) };
    const patch = layoutPatch(draft, published, ["enemies"]);
    expect(Object.keys(patch).sort()).toEqual(["enemies", "sizes"]);
    expect(patch.sizes).toEqual({ monster: 1.4 });
    expect(Object.keys(patch.enemies!)).toEqual(["0", "1", "2"]);
    expect(patch.enemies!["1"]).toEqual({ id: "skeleton", x: published.enemies[1]!.x, y: published.enemies[1]!.y, scaleMult: 1.1, rotDeg: 0 });
    expect(layoutPatch(published, published, []), "nothing changed").toEqual({});
  });
});

describe("Try Spells' Layout", () => {
  it("lines up the anchor's side round it, leaves the anchor and the other side alone", () => {
    const s = scene();
    const out = layoutScene(s, { side: "heroes", anchor: 2, gapPct: 15, tiltDeg: 0, mapAspect: 16 / 9 });
    expect(out.heroes[2]).toEqual(s.heroes[2]);
    expect(out.enemies).toEqual(s.enemies);
    const xs = out.heroes.map((f) => f.x);
    const gap = (15 / 100) * 10 * (16 / 9);
    xs.slice(1).forEach((x, i) => expect(x - xs[i]!).toBeCloseTo(gap, 2));
    expect(out.heroes.every((f) => f.y === s.heroes[2]!.y), "on the anchor's row, flat at 0 deg").toBe(true);
    expect(s.heroes[0]!.x, "the scene it was given is untouched").toBe(-4);
  });

  it("sets the sizes it is given and keeps the rest", () => {
    const out = layoutScene(scene({ sizes: { boss: 1.3 } }), { side: null, anchor: 0, gapPct: 15, tiltDeg: 6, mapAspect: 16 / 9, sizes: { hero: 0.9 } });
    expect(out.sizes).toEqual({ boss: 1.3, hero: 0.9 });
  });

  it("reads the scene the battle reads: region, location, wave", () => {
    expect(sceneKeyOf("nelychbo", 3, 0)).toBe("nelychbo-3-1");
  });
});
