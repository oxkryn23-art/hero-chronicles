/**
 * Publishing part of an official scene (round 4, the designer: "Make live /
 * Make official in the Sprite Lab or Publish in Try Spells must not overwrite
 * anything I did not publish in that step"): a patch changes only what it
 * names - the slots, the setup parts, the size kinds - and the rest of the
 * scene the server holds stays exactly as it was.
 */
import { describe, expect, it } from "vitest";
import { OfficialSceneStore } from "../../src/game/official-scene";
import { isEmptyPatch, mergeScenePatch, parseScenePatch, type ScenePatch } from "../../src/game/official-scene-patch";

const fig = (id: string, slot: number, x: number) => ({ id, slot, x, y: -3.6, scaleMult: 1, rotDeg: 0 });
/** What the server holds: Sprite Lab's scene, then Try Spells' Layout on top (enemies lined up, a monster size). */
const published = () => ({
  bg: "/maps/castle.jpg",
  cam: { zoom: 1.2, panX: 0, panY: -0.5 },
  ground: { groundTop: 1.5, groundBottom: -4.8, scaleFar: 0.8, scaleNear: 1.1 },
  shadow: { opacity: 0.5, size: 1 },
  heroes: [fig("mesna", 0, -4), fig("lena", 1, -1.4), fig("flena", 2, 1.2), fig("feekin", 3, 3.8)],
  enemies: [fig("skeleton", 0, -2.2), fig("skeleton", 1, 0.1), fig("gargoyle", 2, 2.4)],
  sizes: { monster: 1.3, boss: 0.9 },
  savedAt: 1000,
});

function merged(patch: unknown, existing: unknown = published()): Record<string, any> {
  const p = parseScenePatch(patch);
  if (typeof p === "string") throw new Error(p);
  const out = mergeScenePatch(existing, p, 2000);
  if (typeof out === "string") throw new Error(out);
  return out;
}

describe("a patch onto the published scene", () => {
  it("one hero moved: that hero slot changes, every other figure, the setup and the sizes stay", () => {
    const out = merged({ heroes: { 1: { id: "lena", x: -1, y: -3.2, scaleMult: 1.1, rotDeg: 0 } } });
    const before = published();
    expect(out.heroes[1]).toEqual({ id: "lena", slot: 1, x: -1, y: -3.2, scaleMult: 1.1, rotDeg: 0 });
    expect(out.heroes.filter((_: unknown, i: number) => i !== 1)).toEqual(before.heroes.filter((_, i) => i !== 1));
    expect(out.enemies).toEqual(before.enemies);
    expect(out.sizes).toEqual(before.sizes);
    expect([out.bg, out.cam, out.ground, out.shadow]).toEqual([before.bg, before.cam, before.ground, before.shadow]);
  });

  it("Sprite Lab after Try Spells: a camera change keeps the enemies Try Spells lined up and its sizes", () => {
    // what the old whole-scene POST did: Sprite Lab's own copy, enemies as it last saw them, no sizes
    const stale = { ...published(), cam: { zoom: 1.4, panX: 0, panY: 0 }, enemies: [fig("skeleton", 0, -3), fig("skeleton", 1, 0), fig("gargoyle", 2, 3)] };
    delete (stale as { sizes?: unknown }).sizes;
    const out = merged({ cam: stale.cam });
    expect(out.cam).toEqual({ zoom: 1.4, panX: 0, panY: 0 });
    expect(out.enemies).toEqual(published().enemies);
    expect(out.sizes).toEqual({ monster: 1.3, boss: 0.9 });
  });

  it("a size kind: only that kind changes", () => {
    expect(merged({ sizes: { hero: 1.15 } }).sizes).toEqual({ hero: 1.15, monster: 1.3, boss: 0.9 });
  });

  it("null empties a slot; a slot not named stays; figures come back in slot order", () => {
    const out = merged({ enemies: { 1: null, 3: { id: "skeleton", x: 4, y: -0.4, scaleMult: 1, rotDeg: 0 } } });
    expect(out.enemies.map((f: { slot: number; id: string }) => `${f.slot}:${f.id}`)).toEqual(["0:skeleton", "2:gargoyle", "3:skeleton"]);
  });

  it("the server stamps the time; the rest of a figure the patch does not carry is not invented", () => {
    const out = merged({ heroes: { 0: { id: "mesna", x: 0, y: 0, scaleMult: 1, rotDeg: 0, extra: "dropped" } } });
    expect(out.savedAt).toBe(2000);
    expect(out.heroes[0]).not.toHaveProperty("extra");
  });

  it("a key with no scene yet takes only a whole setup", () => {
    const p = parseScenePatch({ heroes: { 0: { id: "mesna", x: 0, y: 0, scaleMult: 1, rotDeg: 0 } } }) as ScenePatch;
    expect(mergeScenePatch(undefined, p, 1)).toMatch(/first publish needs bg, cam, ground, shadow/);
    const { heroes, enemies, sizes: _s, savedAt: _t, ...setup } = published();
    const whole = merged({ ...setup, heroes: Object.fromEntries(heroes.map((f) => [f.slot, f])), enemies: Object.fromEntries(enemies.map((f) => [f.slot, f])) }, null);
    expect(whole.heroes).toHaveLength(4);
    expect(whole).not.toHaveProperty("sizes");
  });

  it("refuses what is not a patch", () => {
    for (const bad of [null, [], { heroes: [] }, { heroes: { 9: null } }, { heroes: { "01": null } }, { enemies: { 0: { id: "x" } } },
      { sizes: { giant: 2 } }, { sizes: { hero: 0 } }, { cam: { zoom: "1" } }, { bg: "" }, { whatever: 1 }]) {
      expect(typeof parseScenePatch(bad), JSON.stringify(bad)).toBe("string");
    }
    expect(isEmptyPatch(parseScenePatch({}) as ScenePatch)).toBe(true);
    expect(isEmptyPatch(parseScenePatch({ heroes: {} }) as ScenePatch)).toBe(true);
    expect(isEmptyPatch(parseScenePatch({ sizes: { boss: 1 } }) as ScenePatch)).toBe(false);
  });
});

describe("OfficialSceneStore.patch", () => {
  it("applies onto what it holds, per key, and leaves the other keys alone", () => {
    const store = new OfficialSceneStore();
    store.set("nelychbo-1-1", published());
    store.set("nelychbo-2-1", { ...published(), bg: "/maps/other.jpg" });
    const out = store.patch("nelychbo-1-1", { enemies: { 0: null } }, 5);
    expect(typeof out).not.toBe("string");
    expect((store.get("nelychbo-1-1") as { enemies: unknown[] }).enemies).toHaveLength(2);
    expect(store.get("nelychbo-2-1")).toEqual({ ...published(), bg: "/maps/other.jpg" });
  });

  it("stores nothing when the patch is refused", () => {
    const store = new OfficialSceneStore();
    expect(store.patch("nelychbo-3-1", { heroes: {} }, 5)).toMatch(/first publish/);
    expect(store.get("nelychbo-3-1")).toBeUndefined();
  });
});

describe("a figure's level (2026-10-28)", () => {
  const golem = (extra: Record<string, unknown> = {}) => ({ id: "bonegolem", x: 0, y: -0.4, scaleMult: 1, rotDeg: 0, ...extra });

  it("is taken when it is a whole number 1-200, refused otherwise", () => {
    expect(merged({ enemies: { 1: golem({ level: 18 }) } }).enemies[1]).toMatchObject({ id: "bonegolem", level: 18 });
    for (const bad of [0, 201, 2.5, "18", null]) {
      expect(parseScenePatch({ enemies: { 1: golem({ level: bad }) } })).toMatch(/level is an integer/);
    }
  });

  it("a republish without one keeps the slot's level while the same monster stands there", () => {
    const withLevel = merged({ enemies: { 1: golem({ level: 18 }) } });
    const moved = merged({ enemies: { 1: golem({ x: 1.5 }) } }, withLevel);
    expect(moved.enemies[1]).toMatchObject({ id: "bonegolem", x: 1.5, level: 18 });
    // another monster in the slot does not inherit it
    const swapped = merged({ enemies: { 1: { ...golem(), id: "witch" } } }, withLevel);
    expect(swapped.enemies[1].level).toBeUndefined();
    // a new level replaces the old one
    expect(merged({ enemies: { 1: golem({ level: 16 }) } }, withLevel).enemies[1].level).toBe(16);
  });
});
