/**
 * A cut is drawn as it is cut, its element along it (2026-10-08, round 5, the developer).
 * Each test fails on the code before it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SpellFx, FX_CUTS } from "./spellFx";
import { ELEMENT_BITS, CUT_DRAW_MS, CUT_DRAW_MIN_MS, CUT_BAND_POINTS, BAND_BOOST, cutPathAt } from "./elementFx";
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

// round 5, the developer: "the wound is drawn gradually in the direction of the cut - briefly you see it start on one
// side and run to the other - not the whole line at once; the element along the wound on both sides of the line"
describe("a cut is drawn as it is cut, its element along it", () => {
  type Tw = { duration: number; delay?: number; onUpdate?: (t: unknown) => void; onStart?: () => void };
  const runs = (f: { tweens: Record<string, unknown>[] }) => f.tweens.filter((t) => "onUpdate" in t) as unknown as Tw[];

  it("its tip runs from where the stroke starts to where it ends over CUT_DRAW_MS - a mirrored stroke from the right", () => {
    for (const mirror of [false, true]) {
      const f = withPainted([]);
      f.fx.el.cut(SLOT, "diag", 0xffffff, { mirror });
      const tip = f.drawn.find((d) => d.key === "fx_glow" && d.tint === 0xffffff)!;
      const draw = runs(f).filter((t) => t.duration === CUT_DRAW_MS);
      expect(draw.length, "the blade and its trace, both over CUT_DRAW_MS").toBe(2);
      const xs: number[] = [], ys: number[] = [];
      for (const v of [0, 0.5, 1]) { for (const t of draw) t.onUpdate!({ getValue: () => v }); xs.push(tip.x); ys.push(tip.y); }
      if (mirror) expect(xs[0]!).toBeGreaterThan(xs[2]!); else expect(xs[0]!).toBeLessThan(xs[2]!);
      expect(ys[0]!, "from the top down").toBeLessThan(ys[2]!);
      expect(ys[1]!, "along its curve, not a straight line").not.toBeCloseTo((ys[0]! + ys[2]!) / 2, 0);
    }
    expect(cutPathAt("diag", 0.1)[0]).toBeCloseTo(0.1, 3);
    expect(cutPathAt("diag", 0.9)[1]).toBeCloseTo(0.9, 3);
  });

  it("the blade's crop opens with it: a part of it at the start, all of it at the end", () => {
    const f = withPainted([]);
    f.fx.el.cut(SLOT, "flat", 0xffffff, {});
    const blade = f.drawn.find((d) => d.key === "fx_slash_flat")!;
    const W = FX_CUTS.fx_slash_flat![0];
    expect(blade.crop![2], "nothing of it before it starts").toBeLessThanOrEqual(1);
    const draw = runs(f).filter((t) => t.duration === CUT_DRAW_MS)[0]!;
    draw.onUpdate!({ getValue: () => 0.25 });
    const quarter = blade.crop![2]!;
    expect(quarter).toBeGreaterThan(W * 0.2);
    expect(quarter).toBeLessThan(W * 0.4);
    draw.onUpdate!({ getValue: () => 1 });
    expect(blade.crop![2]).toBeGreaterThanOrEqual(W * 0.96);
  });

  // round 7, the developer: "the cut is badly cut out, a rectangle shows" - round 5's six rectangular slices
  it("with its element: the element's band ONE picture bent along it, opening with the tip, and its bits off both sides", () => {
    const f = withPainted(["band_earth"], 320);
    f.fx.el.cut(SLOT, "diag", 0xd8a040, { element: "earth" });
    const bands = f.drawn.filter((d) => d.key === paintedKey("band_earth"));
    expect(bands, "one picture, no slices").toHaveLength(1);
    const band = bands[0]!;
    expect(band.type).toBe("rope");
    expect(band.crop, "never cropped into a rectangle").toBeUndefined();
    expect(band.tint, "in its own colours").toBeUndefined();
    expect(band.points).toHaveLength(CUT_BAND_POINTS);
    // it follows the curve: the stretches between its points turn
    const ang = band.points!.slice(1).map((q, i) => Math.atan2(q.y - band.points![i]!.y, q.x - band.points![i]!.x));
    expect(Math.max(...ang) - Math.min(...ang)).toBeGreaterThan(0.2);
    // shown only up to the tip
    const draw = runs(f).filter((t) => t.duration === CUT_DRAW_MS).at(-1)!;
    draw.onUpdate!({ getValue: () => 0.5 });
    expect(band.alphas![0]).toBeGreaterThan(0.9);
    expect(band.alphas!.at(-1), "not past the tip").toBe(0);
    draw.onUpdate!({ getValue: () => 1 });
    expect(band.alphas!.at(-1)).toBeGreaterThan(0.9);
    const bits = f.drawn.filter((d) => d.type === "particles");
    expect(bits.map((b) => b.key)).toEqual([ELEMENT_BITS.earth.key]);
    expect(f.drawn.some((d) => d.key.startsWith("painted_hit_")), "no painted burst").toBe(false);
  });

  // round 7, the developer of lightning's Mohan 1-2: "the bolts a little more pronounced"
  it("lightning's band is wider than another element's and lit", () => {
    const w = (el: string) => {
      const f = withPainted([`band_${el}` as never], 320);
      f.fx.el.cut(SLOT, "diag", 0xffffff, { element: el });
      return f.drawn.find((d) => d.key === paintedKey(`band_${el}` as never))!;
    };
    const lit = w("lightning"), plain = w("fire");
    expect(lit.sy!).toBeCloseTo(plain.sy! * BAND_BOOST.lightning!.width, 6);
    expect(BAND_BOOST.lightning!.width).toBeGreaterThan(1);
  });

  it("a cross is its two slants, the second after the first", () => {
    const f = withPainted([]);
    f.fx.el.cut(SLOT, "cross", 0xffffff, {});
    expect(f.drawn.filter((d) => d.key === "fx_slash_diag")).toHaveLength(4); // two strokes, each a blade and its white edge
    const delays = runs(f).filter((t) => t.duration === CUT_DRAW_MS).map((t) => t.delay ?? 0);
    expect(Math.max(...delays)).toBeGreaterThan(0);
  });
  // round 5 check, the developer: "does 190 ms get shorter with the game's speed? If under ~120 ms, give the cut a minimum
  // so the gradual drawing is seen at 3x too" - paced it was 95 ms at 2x and 63 ms at 3x
  it("at 2x and 3x a cut still takes CUT_DRAW_MIN_MS to draw, and a cross's second slant waits for it", () => {
    expect(CUT_DRAW_MIN_MS).toBeGreaterThanOrEqual(120);
    for (const pace of [2, 3]) {
      const f = withPainted([]);
      f.fx.pace = pace;
      f.fx.el.cut(SLOT, "cross", 0xffffff, {});
      const draws = runs(f).filter((t) => t.duration === CUT_DRAW_MIN_MS);
      expect(draws.length, `${pace}x: both slants, blade and trace, at the minimum`).toBe(4);
      const second = Math.max(...draws.map((t) => t.delay ?? 0));
      expect(second, `${pace}x: the second slant at 60 % of the first's drawing`).toBeCloseTo(CUT_DRAW_MIN_MS * 0.6, 6);
    }
    const f = withPainted([]);
    f.fx.el.cut(SLOT, "diag", 0xffffff, {});
    expect(runs(f).filter((t) => t.duration === CUT_DRAW_MS).length, "1x as it was").toBe(2);
  });
});
