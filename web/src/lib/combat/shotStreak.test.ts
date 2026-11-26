/**
 * A shot drags a streak of its element (2026-10-08, round 5, the developer).
 * Each test fails on the code before it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SpellFx } from "./spellFx";
import { ELEMENT_BITS, BEAM, PUFF_SIZE, PUFF_SCALE, ARROW_WAKE } from "./elementFx";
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

// round 5, the developer: "a trail behind a projectile by its element - e.g. Lena's light shot: a line of light, rays or
// glitter behind it"
describe("a shot's streak of its element", () => {
  it("its painted band stretched behind the shot as far as it has flown, up to its length, its bits shed off it", () => {
    const f = withPainted(["band_light"], 320);
    const s = f.fx.el.streak(0, 0, "light", { k: 1, depth: 10, len: 200, width: 30 });
    const band = f.drawn.find((d) => d.key === paintedKey("band_light"))!;
    expect(band.tint, "in its own colours").toBeUndefined();
    s.move(50, 0, 0);
    expect(band.sx! * 320, "as far as it has flown").toBeCloseTo(50, 6);
    s.move(600, 0, 0);
    expect(band.sx! * 320, "no longer than its length").toBeCloseTo(200, 6);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === ELEMENT_BITS.light.key), "light's glitter").toBe(true);
    const before = f.tweens.length;
    s.end();
    expect(f.tweens.length, "it shrinks into the target as the shot lands").toBe(before + 1);
    expect((f.tweens.at(-1) as { scaleX: number }).scaleX).toBeLessThan(0.01);
  });

  it("every element has one: its band when painted, else a streak of its beam colour", () => {
    for (const el of ["fire", "water", "ice", "wind", "earth", "lightning", "light", "dark"] as const) {
      const f = withPainted([]);
      f.fx.el.streak(0, 0, el, { k: 1, depth: 10, len: 200, width: 30 });
      expect(f.drawn.find((d) => d.key === "fx_streak")!.tint, el).toBe(BEAM[el].tint);
      expect(f.drawn.find((d) => d.type === "particles")!.key, el).toBe(ELEMENT_BITS[el].key);
    }
  });

  // round 6, the developer: "for water and fire more kinds by use - the band along a cut, the stream, the ball's
  // surface, the TRAIL, the impact"
  it("water and fire drag their own painted wake, before their band", () => {
    for (const el of ["water", "fire"] as const) {
      const f = withPainted([`band_${el}`, `trail_${el}`]);
      f.fx.el.streak(0, 0, el, { k: 1, depth: 10, len: 200, width: 30 });
      expect(f.drawn.some((d) => d.key === paintedKey(`trail_${el}`)), el).toBe(true);
      expect(f.drawn.some((d) => d.key === paintedKey(`band_${el}`)), el).toBe(false);
    }
  });
});

// round 6, the developer: "at Mohan's water cut single big drops stick out and it looks bad"
describe("water sheds a spray, not drops", () => {
  it("what a cut, a streak or a stream of water throws off is soft spray, small and slow to fall", () => {
    const f = withPainted([]);
    f.fx.el.shed(0, 0, "water", null, { k: 1, depth: 10, rate: 60 });
    const em = f.drawn.find((d) => d.type === "particles")!;
    expect(em.key, "no drop shapes").not.toBe("fx_drop");
    expect(em.key).toBe("fx_soft");
    expect(ELEMENT_BITS.water.size, "smaller than a mote of the others").toBeLessThan(1);
    expect(ELEMENT_BITS.water.gravity, "drifting, not falling like a stone").toBeLessThan(ELEMENT_BITS.ice.gravity);
  });
});

// round 7, the developer: "the elements' effects use the generated painted pictures, not shapes drawn in code; no
// cheap emoji-like shapes - drawn flamelets, stars"
describe("an element's bits are its painted puffs", () => {
  it("with its puff there, what a cut, a streak or a stream throws off is that picture, in its own colours", () => {
    for (const el of ["fire", "water", "ice", "wind", "earth", "lightning", "light", "dark"] as const) {
      const f = withPainted([`puff_${el}` as PaintedName], 256);
      f.fx.el.shed(0, 0, el, null, { k: 1, depth: 10, rate: 60, px: 20 });
      const em = f.drawn.find((d) => d.type === "particles")!;
      expect(em.key, el).toBe(paintedKey(`puff_${el}` as PaintedName));
      expect(em.tint, `${el}: never tinted`).toBeUndefined();
      const sc = (em.config!.scale as { start: number }).start;
      expect(sc * 256, `${el}: a puff bigger than a drawn bit, for its soft margin`).toBeCloseTo(20 * PUFF_SIZE * (PUFF_SCALE[el] ?? 1), 6);
    }
  });

  it("only a missing file falls back to the drawn shape", () => {
    const f = withPainted([]);
    f.fx.el.shed(0, 0, "fire", null, { k: 1, depth: 10, rate: 60 });
    expect(f.drawn.find((d) => d.type === "particles")!.key).toBe(ELEMENT_BITS.fire.key);
  });
});

// 2026-10-12, the developer: "the line behind the arrows is one colour - colour it by the element". Its wisps were
// added on over the dark map, so an ice or a lightning wake went near white, and it was ~8 px across against the
// cannonball's ~29
describe("an arrow's wake in its element's own colour", () => {
  it("its wisps keep their colour (no additive blend) - a cannonball's are still added on", () => {
    const f = withPainted(["puff_ice"]);
    const arrow = f.fx.el.wake(0, 0, "ice", { k: 1, depth: 10, width: 20, wispsAdd: ARROW_WAKE.wispsAdd });
    arrow.move(200, 0, 0);
    const puffs = f.drawn.filter((d) => d.key === paintedKey("puff_ice"));
    expect(puffs.length, "puffs left along the way").toBeGreaterThan(10);
    expect(puffs.filter((d) => d.blend !== undefined), "no wisp added on").toEqual([]);
    const g = withPainted(["puff_ice"]);
    g.fx.el.wake(0, 0, "ice", { k: 1, depth: 10, width: 20 }).move(200, 0, 0);
    expect(g.drawn.some((d) => d.key === paintedKey("puff_ice") && d.blend !== undefined), "the default still adds its wisps").toBe(true);
  });

  it("is as broad as an arrow's length takes it - no thread", () => {
    expect(ARROW_WAKE.wispsAdd).toBe(false);
    expect(ARROW_WAKE.width, "twice the old third of an arrow, at least").toBeGreaterThanOrEqual(0.68);
  });
});
