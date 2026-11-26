/**
 * Painted VFX (round 4, item 8): a painted file, when it is there, is what the
 * effect shows - in its own colours, at the effect's size - and without it the
 * drawing stays exactly as it was.
 */
import { FIRE_GLOW } from "./celestialLife";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpellFx, FX_TEXTURES, BUFF_SYMBOL_PX } from "./spellFx";
import { SYMBOL_TINT } from "./spellLooks";
import { fakeFxScene, SLOT } from "./fxTestScene";
import { _resetPainted, arrowArt, buffArtOf, celestialArtOf, PAINTED, PAINTED_DIR_FOUND, paintedArt, paintedFiles, paintedKey, registerPainted } from "./paintedVfx";

afterEach(() => _resetPainted());

/** The fake scene, with `names` loaded as painted files of `w` x `h` (the whole file). */
function withPainted(names: (keyof typeof PAINTED)[], w = 512, h = 512) {
  const f = fakeFxScene();
  const cut: Record<string, number[][]> = {};
  const anims: Record<string, unknown>[] = [];
  for (const n of names) f.textures.add(paintedKey(n));
  const scene = {
    ...f.scene,
    textures: {
      exists: (k: string) => f.textures.has(k),
      get: (k: string) => ({ getSourceImage: () => ({ width: w, height: h }), add: (...a: number[]) => { (cut[k] ??= []).push(a); } }),
    },
    anims: { exists: () => false, create: (cfg: Record<string, unknown>) => anims.push(cfg) },
  };
  registerPainted(scene, names.map((name) => ({ name, key: paintedKey(name), url: `/x/${name}.png` })));
  return { ...f, scene, cut, anims };
}

describe("the painted files there are", () => {
  it("are looked for in the real folder, web/src/assets/vfx/painted", () => {
    expect(PAINTED_DIR_FOUND).toBe(true);
  });

  it("by name, from the build's file list; a name no effect has is left out, and said", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const files = paintedFiles({ "../../assets/vfx/painted/celestial_fire.png": "/assets/fire-1a2b.png", "../../assets/vfx/painted/sun.png": "/assets/sun.png" });
    expect(files).toEqual([{ name: "celestial_fire", key: "painted_celestial_fire", url: "/assets/fire-1a2b.png" }]);
    expect(warn.mock.calls[0]![0]).toMatch(/no effect is called "sun"/);
    warn.mockRestore();
  });

  it("a strip is cut into its frames and loops at its fps; a still image is one frame", () => {
    const f = withPainted(["celestial_fire", "celestial_moon_dark"], 512 * PAINTED.celestial_fire.frames, 512);
    expect(f.cut.painted_celestial_fire).toHaveLength(PAINTED.celestial_fire.frames);
    expect(f.cut.painted_celestial_fire![1]).toEqual([1, 0, 512, 0, 512, 512]);
    expect(f.anims).toEqual([expect.objectContaining({ key: "painted_celestial_fire@loop", frameRate: PAINTED.celestial_fire.fps, repeat: -1 })]);
    expect(paintedArt(f.scene, "celestial_moon_dark")).toMatchObject({ frames: 1, frameW: 512 * PAINTED.celestial_fire.frames, anim: null });
  });

  // round 4: the generator painted the celestial bodies as stills
  it("a still in place of a strip is one frame, never cut into slivers", () => {
    const f = withPainted(["celestial_fire"], 512, 512);
    expect(f.cut.painted_celestial_fire, "not cut").toBeUndefined();
    expect(f.anims, "no loop").toEqual([]);
    expect(paintedArt(f.scene, "celestial_fire")).toMatchObject({ frames: 1, frameW: 512, frameH: 512, anim: null });
  });

  it("nothing registered: no art, the drawing stays", () => {
    expect(paintedArt(fakeFxScene().scene, "arrow")).toBeNull();
  });
});

describe("Mohan 3's body, painted", () => {
  const far = [{ ...SLOT, x: 700, gx: 700, bodyY: 300 }, { ...SLOT, x: 900, gx: 900, bodyY: 300 }];

  it("each element its own file, light and dark their moon", () => {
    expect(["fire", "water", "ice", "wind", "earth", "lightning", "light", "dark", null].map(celestialArtOf)).toEqual([
      "celestial_fire", "celestial_water", "celestial_ice", "celestial_wind", "celestial_earth", "celestial_lightning",
      "celestial_moon_light", "celestial_moon_dark", "celestial_moon_light"]);
  });

  it("when the file is there: the painted body, in its own colours, instead of the drawn sphere and its motes", () => {
    const f = withPainted(["celestial_fire"], 512 * PAINTED.celestial_fire.frames, 512);
    new SpellFx(f.scene as never, 1).celestial({ x: 550, y: 405 }, far, "fire", 0xff7a2a, 300, 860);
    const body = f.drawn.find((d) => d.key === "painted_celestial_fire")!;
    expect([body.x, body.y]).toEqual([550, 405]);
    // in its own colours - only fire's warmth on it (round 7, the developer: "the ball glows more")
    expect(body.tint, "never tinted but by fire's warmth").toBe(FIRE_GLOW.tint);
    expect(body.sx! * 512, "as wide as the drawn body's glow").toBeCloseTo(SLOT.bodyH * 1.1 * 1.3, 6);
    // the body's own rising flames would be a particle emitter at its middle with a spread round it (x/y ranges);
    // the burning rays' flames (elementFx.ts beam) run along the rays instead (an emit zone)
    expect(f.drawn.some((d) => d.key === "fx_ball"), "no drawn sphere").toBe(false);
    expect(f.drawn.some((d) => d.key === "fx_flame" && !(d as { config?: { emitZone?: unknown } }).config?.emitZone), "no motes round the body").toBe(false);
    // round 6: a stream of fire per enemy (elementShot.ts) - without its painted stream, a streak of its colour
    expect(f.drawn.filter((d) => d.key === "fx_streak" && d.x === 550), "a stream of fire per enemy").toHaveLength(far.length);
  });

  it("without it: the drawing, as before", () => {
    const f = withPainted(["celestial_water"]);
    new SpellFx(f.scene as never, 1).celestial({ x: 550, y: 405 }, far, "fire", 0xff7a2a, 300, 860);
    expect(f.drawn.some((d) => d.key.startsWith("painted_"))).toBe(false);
    expect(f.drawn.some((d) => d.key === "fx_ball")).toBe(true);
  });
});

describe("a buff's symbols, painted", () => {
  it("the painted symbol, untinted, as big as the drawn one; a symbol with no file stays drawn", () => {
    expect(buffArtOf("fx_sym_axe")).toBe("buff_axe");
    const f = withPainted(["buff_axe"], 256, 256);
    new SpellFx(f.scene as never, 1).buffSymbols(SLOT, ["fx_sym_axe", "fx_sym_sword"]);
    const axe = f.drawn.filter((d) => d.key === "painted_buff_axe");
    expect(axe.length).toBeGreaterThan(0);
    expect(axe.every((d) => d.tint === 0xffffff && Math.abs(d.sx! * 256 - BUFF_SYMBOL_PX) < 1e-9)).toBe(true);
    const sword = f.drawn.filter((d) => d.key === "fx_sym_sword");
    expect(sword.every((d) => d.tint === SYMBOL_TINT.fx_sym_sword && Math.abs(d.sx! * FX_TEXTURES.fx_sym_sword! - BUFF_SYMBOL_PX) < 1e-9)).toBe(true);
  });
});

describe("the arrow, painted", () => {
  it("a shot takes the painted arrow; the rain its own, else the shot's; none: the drawn one", () => {
    expect(arrowArt(withPainted([]).scene, false)).toBeNull();
    expect(arrowArt(withPainted(["arrow"], 512, 128).scene, true)?.key, "the rain borrows the shot's").toBe("painted_arrow");
    expect(arrowArt(withPainted(["arrow", "arrow_rain"], 512, 160).scene, true)?.key).toBe("painted_arrow_rain");
    expect(arrowArt(withPainted(["arrow_rain"], 512, 160).scene, false), "a shot never takes the rain's").toBeNull();
  });
});
