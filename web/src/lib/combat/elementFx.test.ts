/**
 * The element set (2026-10-08, the developer's night list, block A): every
 * blow of an element leaves that element's painted splash in one of three
 * sizes with its motes flung off it, a shot drags the element's motes, a blade
 * draws a cut along its own stroke in the striker's colour, and a beam runs in
 * its element's way - and with no painted file, the drawing that was there
 * before stays.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SpellFx, FX_CUTS } from "./spellFx";
import { BEAM, HIT_SIZE, HIT_MOTES } from "./elementFx";
import { fakeFxScene, SLOT } from "./fxTestScene";
import { _resetPainted, ELEMENTS8, paintedKey, registerPainted, type PaintedName } from "./paintedVfx";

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

describe("an element's after-splash", () => {
  it("the painted splash of the striker's element, its size by what struck, and its motes flung off it", () => {
    for (const el of ELEMENTS8) {
      const f = withPainted([`hit_${el}`, `mote_${el}`] as PaintedName[]);
      for (const [power, size] of [[0.35, "s"], [0.7, "m"], [1, "l"]] as const) {
        f.drawn.length = 0;
        f.fx.afterSplash(SLOT, el, 0xffffff, power, true);
        const hit = f.drawn.find((d) => d.key === paintedKey(`hit_${el}` as PaintedName))!;
        expect(hit, `${el} ${size}`).toBeDefined();
        expect(hit.tint, "in its own colours").toBeUndefined();
        const grow = [...f.tweens].reverse().find((t) => "scale" in t) as { scale: number };
        expect(grow.scale * 320, `${el} ${size}: its size`).toBeCloseTo(SLOT.bodyH * HIT_SIZE[size] * (0.8 + 0.2 * power), 6);
        const motes = f.drawn.find((d) => d.key === paintedKey(`mote_${el}` as PaintedName))!;
        expect(motes.count, `${el} ${size}: its motes`).toBe(Math.round(HIT_MOTES[size] * power));
        expect(f.drawn.some((d) => d.key.startsWith("fx_")), "nothing drawn beside it").toBe(false);
      }
    }
  });

  it("without the painted file: the drawn splash, as before", () => {
    const f = withPainted([]);
    f.fx.afterSplash(SLOT, "fire", 0xff7a2a, 1, true);
    expect(f.drawn.some((d) => d.key === "fx_flame")).toBe(true);
    expect(f.drawn.some((d) => d.key.startsWith("painted_"))).toBe(false);
  });

  it("a shot's trail: the element's painted motes following it; without them, nothing from this layer", () => {
    const f = withPainted(["mote_water"]);
    const shot = { x: 0, y: 0 };
    const em = f.fx.el.trail(shot, "water", 1, 600);
    expect(em, "a trail").not.toBeNull();
    expect(f.drawn.find((d) => d.type === "particles")!.key).toBe(paintedKey("mote_water"));
    expect(withPainted([]).fx.el.trail(shot, "water", 1, 600)).toBeNull();
  });
});

describe("a cut", () => {
  it("drawn in code when no file is painted: the striker's colour under a white edge, opened along its stroke", () => {
    const f = withPainted([]);
    expect(f.fx.el.cut(SLOT, "diag", 0xff7a2a, { mirror: true })).toBe(true);
    const layers = f.drawn.filter((d) => d.key === "fx_slash_diag");
    expect(layers.map((d) => d.tint), "the element under, white over").toEqual([0xff7a2a, 0xffffff]);
    expect(layers.every((d) => (d.sx ?? 0) < 0), "mirrored by a negative scale, never flipX").toBe(true);
    expect(Math.abs(layers[0]!.sx!) * FX_CUTS.fx_slash_diag![0]).toBeCloseTo(SLOT.bodyH * 1.25, 6);
  });

  it("every cut and the rune are drawn once, as the layer starts", () => {
    const f = withPainted([]);
    expect(Object.keys(FX_CUTS).filter((k) => !f.textures.has(k))).toEqual([]);
  });
});

describe("a beam", () => {
  it("each element its own colour and way; it reaches the far point when it has grown, then fades", () => {
    expect(new Set(Object.values(BEAM).map((b) => b.style)).size, "eight ways").toBe(8);
    expect(BEAM.lightning.tint >> 16, "lightning violet: red").toBeGreaterThan(0x90);
    for (const pace of [1, 3]) {
      const f = withPainted([]);
      f.fx.pace = pace;
      f.fx.el.beam({ x: 100, y: 100 }, { x: 500, y: 100 }, "lightning", { k: 1, depth: 600, growMs: 300, holdMs: 100, fadeMs: 200, delay: 60 });
      const run = f.tweens.find((t) => "onUpdate" in t && t.duration === 600 / pace)!;
      expect(run, `paced at ${pace}x`).toBeDefined();
      expect(run.delay).toBe(60 / pace);
      expect(f.drawn.filter((d) => d.key === "fx_streak").length, "a jagged beam is made of pieces").toBeGreaterThan(2);
    }
  });
});
