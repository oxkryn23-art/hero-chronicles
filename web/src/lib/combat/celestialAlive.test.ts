/**
 * Mohan 3's celestial body rocks and lives (2026-10-08, round 5, the developer).
 * Each test fails on the code before it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SpellFx, CELESTIAL_SWAY } from "./spellFx";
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

describe("Mohan 3's body rocks and lives", () => {
  it("it sways left and right with a tremble - never turning round - under a pulsing glow, sparks and flashes", () => {
    const f = withPainted(["celestial_fire"]);
    const far = [{ ...SLOT, x: 300 }, { ...SLOT, x: 700 }];
    const duration = 2000;
    f.fx.celestial({ x: 500, y: 200 }, far, "fire", 0xff6a1c, 900, duration);
    const body = f.drawn.find((d) => d.key === paintedKey("celestial_fire"))!;
    const run = f.tweens.find((t) => "onUpdate" in t && (t as { duration: number }).duration === duration) as { onUpdate: (tw: unknown) => void };
    const rots: number[] = [];
    for (let i = 0; i <= 100; i++) { run.onUpdate({ getValue: () => i / 100 }); rots.push(body.rot!); }
    const most = CELESTIAL_SWAY.rad + CELESTIAL_SWAY.tremble + 1e-9;
    expect(Math.max(...rots.map(Math.abs)), "never more than a sway either way").toBeLessThanOrEqual(most);
    expect(Math.max(...rots), "to the right").toBeGreaterThan(CELESTIAL_SWAY.rad * 0.8);
    expect(Math.min(...rots), "and to the left").toBeLessThan(-CELESTIAL_SWAY.rad * 0.8);
    // a glow of its element over it, its life through its time (round 6: fire's flame licking out of it, not
    // generic sparks and flashes - mohanBallShot.test.ts)
    expect(f.drawn.filter((d) => d.key === "fx_glow" && d.tint === 0xff6a1c).length, "the corona and the glow over it").toBeGreaterThanOrEqual(2);
    expect(f.delays.length, "its life through its time").toBeGreaterThan(5);
  });
});
