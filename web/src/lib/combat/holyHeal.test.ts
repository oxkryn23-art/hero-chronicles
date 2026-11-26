/**
 * Lena's holy heal (2026-10-08, round 5, the developer).
 * Each test fails on the code before it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SpellFx, HOLY_RINGS } from "./spellFx";
import { HOLY_HEALERS } from "./spellLooks";
import { fakeFxScene, SLOT } from "./fxTestScene";
import { _resetPainted, paintedKey, registerPainted, type PaintedName } from "./paintedVfx";

afterEach(() => _resetPainted());

function withPainted(names: PaintedName[], px = 320) {
  const f = fakeFxScene();
  for (const n of names) f.textures.add(paintedKey(n));
  const scene = {
    ...f.scene,
    textures: {
      exists: (k: string) => f.textures.has(k),
      get: () => ({ getSourceImage: () => ({ width: px, height: px }), add() {} }),
    },
  };
  registerPainted(scene, names.map((name) => ({ name, key: paintedKey(name), url: `/x/${name}.png` })));
  return { ...f, scene, fx: new SpellFx(scene as never, 1) };
}

// round 5, the developer: "Lena, Healing Light: the column gone altogether; round every healed ally bold, thick rings -
// the holy heal - in images of their own"
describe("Lena's holy heal", () => {
  it("no pillar: a rune on the floor and bold painted rings rising round the body, the far half behind it, the near before", () => {
    const f = withPainted(["heal_ring", "heal_rune"], 512);
    f.fx.holyHeal(SLOT);
    expect(f.drawn.some((d) => d.key === "fx_beam"), "no pillar").toBe(false);
    const rings = f.drawn.filter((d) => d.key === paintedKey("heal_ring"));
    expect(rings).toHaveLength(HOLY_RINGS * 2);
    const behind = rings.filter((r) => r.depth! < SLOT.depth), before = rings.filter((r) => r.depth! > SLOT.depth);
    expect(behind.map((r) => r.crop![1]), "the picture's top half behind").toEqual(Array(HOLY_RINGS).fill(0));
    expect(before.map((r) => r.crop![1]), "its bottom half before").toEqual(Array(HOLY_RINGS).fill(256));
    expect(rings.every((r) => r.tint === undefined), "in their own colours").toBe(true);
    expect(f.drawn.some((d) => d.key === paintedKey("heal_rune") && d.depth! < SLOT.depth), "the rune under the feet").toBe(true);
    // they rise: a ring's run lifts it from the feet to over the head
    const run = f.tweens.find((t) => "onUpdate" in t) as { onUpdate: (tw: unknown) => void };
    run.onUpdate({ getValue: () => 1 });
    expect(rings[0]!.y).toBeLessThan(SLOT.footY - SLOT.bodyH);
  });

  it("is Lena's: her heal, a variant's as hers; the death knight's drain keeps the heal it had", () => {
    expect([...HOLY_HEALERS]).toEqual(["lena"]);
    const f = withPainted([]);
    f.fx.heal(SLOT);
    expect(f.drawn.some((d) => d.key === "fx_beam"), "the old heal's pillar, for anyone else").toBe(true);
  });
});
